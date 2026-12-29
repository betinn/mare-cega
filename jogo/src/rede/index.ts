// A conexão com o servidor: uma sala por aba, volta sozinha se cair.
import type { Rede } from '../contratos';
import type { Entrada, Saida } from '../protocolo';

type Abertura = Extract<Entrada, { t: 'criar' | 'entrar' | 'voltar' }>;
type Comando = Exclude<Entrada, Abertura>;
type Estado = 'ligada' | 'caiu' | 'perdida';

interface Guardada {
  codigo: string;
  ficha: string;
}

const CHAVE = 'mare-cega:sala';
/** Mensagens por segundo, bem abaixo do limite do servidor. */
const POR_SEGUNDO = 5;
/** Quanto tentar voltar antes de desistir. */
const DESISTE_MS = 60_000;
const ESPERA_MS = [500, 1000, 2000, 4000, 5000];
/** Sem resposta à abertura neste tempo, a conexão não serve. */
const RESPOSTA_MS = 8000;

function le(): Guardada | null {
  try {
    const g = JSON.parse(sessionStorage.getItem(CHAVE) ?? 'null') as Partial<Guardada> | null;
    return typeof g?.codigo === 'string' && typeof g.ficha === 'string' ? { codigo: g.codigo, ficha: g.ficha } : null;
  } catch {
    return null;
  }
}

function guarda(g: Guardada | null): void {
  try {
    if (g) sessionStorage.setItem(CHAVE, JSON.stringify(g));
    else sessionStorage.removeItem(CHAVE);
  } catch {
    // Sem armazenamento a sala só não sobrevive à recarga.
  }
}

export function criaRede(): Rede {
  let fio: WebSocket | null = null;
  /** A sala respondeu nesta conexão. */
  let dentro = false;
  let sala: Guardada | null = null;
  let tentativa = 0;
  let caiuEm = 0;
  let relogio = 0;
  let prazoResposta = 0;
  const enviadas: number[] = [];
  let fila: Comando[] = [];
  let relogioFila = 0;
  let recebe: (m: Saida) => void = () => {};
  let muda: (estado: Estado) => void = () => {};

  /** Larga a conexão atual sem disparar a volta. */
  function solta(): void {
    clearTimeout(relogio);
    clearTimeout(prazoResposta);
    clearTimeout(relogioFila);
    relogioFila = 0;
    fila = [];
    dentro = false;
    const velho = fio;
    fio = null;
    if (!velho) return;
    velho.onmessage = null;
    velho.onclose = null;
    if (velho.readyState === WebSocket.CONNECTING) velho.onopen = () => velho.close();
    else velho.close();
  }

  function liga(abertura: Abertura): void {
    solta();
    const protocolo = location.protocol === 'https:' ? 'wss' : 'ws';
    const novo = new WebSocket(`${protocolo}://${location.host}/ws`);
    fio = novo;
    const voltando = abertura.t === 'voltar';

    const fechou = () => {
      if (fio !== novo) return;
      const estava = dentro;
      solta();
      // Só há para onde voltar com a ficha de uma sala.
      if (sala && (estava || voltando)) cai(estava);
      else muda('perdida');
    };
    novo.onopen = () => novo.send(JSON.stringify(abertura));
    novo.onclose = fechou;
    prazoResposta = window.setTimeout(fechou, RESPOSTA_MS);

    novo.onmessage = (ev: MessageEvent<string>) => {
      let m: Saida;
      try {
        m = JSON.parse(ev.data) as Saida;
      } catch {
        return;
      }
      clearTimeout(prazoResposta);
      if (m.t === 'sala') {
        dentro = true;
        sala = { codigo: m.codigo, ficha: m.ficha };
        guarda(sala);
        tentativa = 0;
        caiuEm = 0;
        muda('ligada');
      } else if (m.t === 'encerrada') {
        // Acabou de vez (ou outra aba ficou com o lugar): não volta.
        esquece();
        solta();
      } else if (m.t === 'erro' && !dentro) {
        // Recusado na porta: o servidor fecha em seguida.
        if (voltando && (m.codigo === 'muitas_tentativas' || m.codigo === 'lotado')) return;
        if (m.codigo === 'sala_nao_existe') esquece();
        solta();
      }
      recebe(m);
    };
  }

  function cai(estava: boolean): void {
    if (!sala) return;
    const agora = Date.now();
    if (estava || !caiuEm) {
      caiuEm = agora;
      tentativa = 0;
    }
    if (agora - caiuEm >= DESISTE_MS) {
      caiuEm = 0;
      muda('perdida');
      return;
    }
    muda('caiu');
    const { codigo, ficha } = sala;
    const espera = ESPERA_MS[Math.min(tentativa++, ESPERA_MS.length - 1)]!;
    relogio = window.setTimeout(() => liga({ t: 'voltar', codigo, ficha }), espera);
  }

  function esquece(): void {
    sala = null;
    caiuEm = 0;
    guarda(null);
  }

  /** Manda o que couber no último segundo; o resto espera a vez. */
  function escoa(): void {
    relogioFila = 0;
    while (fila.length && dentro && fio?.readyState === WebSocket.OPEN) {
      const agora = performance.now();
      while (enviadas.length && agora - enviadas[0]! >= 1000) enviadas.shift();
      if (enviadas.length >= POR_SEGUNDO) {
        relogioFila = window.setTimeout(escoa, 1000 - (agora - enviadas[0]!) + 5);
        return;
      }
      enviadas.push(agora);
      fio.send(JSON.stringify(fila.shift()));
    }
  }

  return {
    abre(abertura) {
      const guardada = le();
      // O mesmo código já guardado nesta aba: é o nosso lugar, volta para ele.
      if (abertura.t === 'entrar' && guardada?.codigo === abertura.codigo) {
        sala = guardada;
        caiuEm = 0;
        liga({ t: 'voltar', ...guardada });
        return;
      }
      esquece();
      liga(abertura);
    },
    retoma() {
      sala = le();
      if (!sala) return false;
      caiuEm = 0;
      liga({ t: 'voltar', ...sala });
      return true;
    },
    envia(comando) {
      // Sem sala ligada o comando se perde: o retrato da volta mostra o que valeu.
      if (!dentro) return;
      fila.push(comando);
      if (!relogioFila) escoa();
    },
    renova() {
      if (!dentro) return;
      solta();
      cai(true);
    },
    larga() {
      // O que estava na fila (o `sair`) ainda vai antes de fechar.
      if (fio?.readyState === WebSocket.OPEN) for (const c of fila) fio.send(JSON.stringify(c));
      esquece();
      solta();
    },
    aoReceber(f) {
      recebe = f;
    },
    aoMudar(f) {
      muda = f;
    },
  };
}
