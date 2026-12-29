// O maestro: leva a pessoa de sala em sala e entrega cada mensagem a quem mostra.
import type { Cena, Pedidos, Ponteiro, Rede, Tela, Telas } from '../contratos';
import type { Casa, CodigoErro, Entrada, Modo, Saida } from '../protocolo';
import { criaTempestade, ehDoMar } from '../tempestade';
import { Batalha } from './batalha';
import { rivalDe } from './textos';

export type TelasJogo = Telas & {
  preparo: { aponta(casa: Casa | null): void; toca(casa: Casa): void };
};

export interface Maestro {
  pedidos: Pedidos;
  liga(telas: TelasJogo): void;
  /** Cena carregada: entra pelo link, retoma a sala da aba ou abre o jogo. */
  comeca(): void;
}

type Msg<T extends Saida['t']> = Extract<Saida, { t: T }>;

/** Recado que some sozinho. */
const RECADO_MS = 6000;
const LINK = /^#sala=([A-Za-z0-9]{1,16})$/;

export function criaMaestro(cena: Cena, rede: Rede): Maestro {
  let telas: TelasJogo;
  let batalha: Batalha | null = null;
  let modo: Modo = 'mare';
  /** A sala é de tiro de canhão. */
  let canhao = false;
  /** Há sala pedida ou ocupada. */
  let emSala = false;
  let codigo = '';
  /** A tela de preparo desta rodada já foi montada. */
  let preparando = false;
  /** Retomando a sala depois de queda ou recarga. */
  let voltando = false;
  let fimChegou = false;
  let fimNaTela = false;
  let rivalSaiu = false;
  let rivalChamou = false;
  let pedi = false;
  let relogioRival = 0;
  let relogioRecado = 0;
  let ignoraVolta = false;
  let ponteiro = '';
  const tempestade = criaTempestade(cena, () => telas, rede);

  // ── Recados ───────────────────────────────────────────────────────

  function recado(texto: string | null, some = false): void {
    clearTimeout(relogioRecado);
    telas.recado(texto);
    if (some) relogioRecado = window.setTimeout(() => telas.recado(null), RECADO_MS);
  }

  /** Rival caído: conta o tempo que ele ainda tem. Nulo para. */
  function contagem(ms: number | null): void {
    if (relogioRival) {
      clearInterval(relogioRival);
      relogioRival = 0;
      recado(null);
    }
    if (ms === null) return;
    const ate = performance.now() + ms;
    const conta = () => {
      const s = Math.max(0, Math.ceil((ate - performance.now()) / 1000));
      recado(`${rivalDe(modo).Nome} caiu · ${s} s`);
    };
    conta();
    relogioRival = window.setInterval(conta, 1000);
  }

  // ── Entrar e sair ─────────────────────────────────────────────────

  function zeraRodada(): void {
    batalha?.larga();
    batalha = null;
    preparando = false;
    fimChegou = false;
    fimNaTela = false;
    rivalChamou = false;
    pedi = false;
    cena.limpa();
    cena.naMao(null);
    cena.semRealce();
    telas.defesa(0);
    telas.prazo(null);
  }

  function limpa(): void {
    zeraRodada();
    tempestade.limpa();
    contagem(null);
    recado(null);
    emSala = false;
    voltando = false;
    rivalSaiu = false;
    codigo = '';
  }

  /** O botão voltar do navegador sai da sala em vez de sair do jogo. */
  function marcaHistorico(): void {
    const estado = history.state as { sala?: boolean } | null;
    if (!estado?.sala) history.pushState({ sala: true }, '');
  }

  function desmarcaHistorico(): void {
    if (!(history.state as { sala?: boolean } | null)?.sala) return;
    ignoraVolta = true;
    history.back();
  }

  function volta(tela: Tela, texto: string | null): void {
    limpa();
    telas.mostra(tela);
    recado(texto, true);
    desmarcaHistorico();
  }

  function abre(abertura: Extract<Entrada, { t: 'criar' | 'entrar' }>): void {
    if (emSala) return;
    limpa();
    emSala = true;
    if (abertura.t === 'criar') modo = abertura.modo;
    else modo = 'duelo';
    marcaHistorico();
    rede.abre(abertura);
  }

  /** Larga a sala a pedido da pessoa. */
  function larga(): void {
    rede.envia({ t: 'sair' });
    rede.larga();
    limpa();
  }

  function entraPeloLink(): boolean {
    const achado = LINK.exec(location.hash);
    if (!achado) return false;
    history.replaceState(history.state, '', location.pathname + location.search);
    const novo = achado[1]!.toUpperCase();
    if (emSala && novo === codigo) return true;
    if (emSala) larga();
    abre({ t: 'entrar', codigo: novo });
    return true;
  }

  // ── Fases ─────────────────────────────────────────────────────────

  function mostraSala(rival: 'esperando' | 'presente'): void {
    telas.sala(codigo, `${location.origin}${location.pathname}#sala=${codigo}`, rival);
    telas.mostra('sala');
  }

  function novaRodada(): void {
    const daSala = telas.atual === 'sala';
    zeraRodada();
    preparando = true;
    rivalSaiu = false;
    telas.limpaDiario();
    telas.novoPreparo(modo);
    telas.mostra('posicionar');
    if (daSala) telas.aviso('Adversário a bordo', { cor: 'medusa', sub: 'Entrou na sala' });
  }

  function estado(m: Msg<'estado'>): void {
    voltando = false;
    if (m.fase === 'batalha' && m.batalha) {
      const abertura = !batalha;
      if (!batalha) {
        preparando = false;
        fimChegou = false;
        fimNaTela = false;
        telas.limpaDiario();
        batalha = new Batalha(cena, telas, (c) => rede.envia(c), modo, canhao);
        telas.mostra('batalha');
      }
      batalha.retrato(m.batalha, abertura);
    } else if (m.fase === 'preparo') {
      if (!preparando) novaRodada();
      telas.esperandoRival(m.pronto);
    } else if (m.fase === 'espera') {
      mostraSala(m.rival_presente ? 'presente' : 'esperando');
    }
    // Em `fim`, a mensagem `fim` vem em seguida.
  }

  function estadoDaRevanche(): 'livre' | 'esperando' | 'chamado' | 'impossivel' {
    if (rivalSaiu) return 'impossivel';
    if (pedi) return 'esperando';
    return rivalChamou ? 'chamado' : 'livre';
  }

  function fim(m: Msg<'fim'>): void {
    // Repetido quando a conexão volta.
    if (fimChegou) return;
    fimChegou = true;
    preparando = false;
    voltando = false;
    contagem(null);
    const depois = () => {
      fimNaTela = true;
      telas.fim({ vitoria: m.resultado === 'vitoria', motivo: m.motivo, modo, numeros: m.numeros });
      telas.revanche(estadoDaRevanche());
    };
    if (batalha) batalha.termina(m.motivo, depois);
    else depois();
  }

  /** O rival não volta mais. */
  function semRival(texto: string): void {
    contagem(null);
    rivalSaiu = true;
    if (fimNaTela) telas.revanche('impossivel');
    recado(texto, true);
  }

  function rival(m: Msg<'rival'>): void {
    if (m.estado === 'ausente') return contagem(m.prazo_ms);
    contagem(null);
    if (m.estado === 'saiu') {
      // Depois do fim a tela fica; antes dele não há mais partida.
      if (fimChegou) return semRival(`${rivalDe(modo).Nome} saiu.`);
      rede.larga();
      return volta('modo', `${rivalDe(modo).Nome} saiu.`);
    }
    if (modo !== 'duelo' || preparando || batalha || fimChegou) return;
    if (m.estado === 'esperando' || telas.atual === 'sala') mostraSala(m.estado);
  }

  function encerrada(motivo: Msg<'encerrada'>['motivo']): void {
    if (motivo === 'outra_conexao') return volta('modo', 'A partida foi aberta em outra aba.');
    const texto = motivo === 'saiu' ? `${rivalDe(modo).Nome} saiu.` : 'A sala expirou.';
    if (fimChegou) return semRival(texto);
    volta('modo', texto);
  }

  function erro(cod: CodigoErro): void {
    switch (cod) {
      case 'sala_nao_existe':
        return voltando
          ? volta('abertura', 'A sala não existe mais.')
          : volta('modo', 'Sala não encontrada, cheia ou já encerrada.');
      case 'lotado':
        return volta('modo', 'O servidor está cheio. Tente daqui a pouco.');
      case 'muitas_tentativas':
        return volta('modo', 'Muitas tentativas. Espere um minuto.');
      case 'frota_invalida':
      case 'cartas_invalidas':
        telas.esperandoRival(false);
        return recado(cod === 'frota_invalida' ? 'Frota recusada. Posicione de novo.' : 'Cartas recusadas. Escolha de novo.', true);
      default:
        if (codigo && modo === 'tempestade') return tempestade.recusa(cod);
        if (batalha && !fimChegou) return batalha.recusa(cod);
        // Recusado antes de haver sala.
        if (!codigo) return volta('modo', 'Não deu para entrar.');
        if (fimNaTela) telas.revanche(estadoDaRevanche());
    }
  }

  function recebe(m: Saida): void {
    if (ehDoMar(m)) return tempestade.recebe(m);
    switch (m.t) {
      case 'sala':
        modo = m.modo;
        canhao = m.canhao === true;
        codigo = m.codigo;
        emSala = true;
        if (modo === 'tempestade') tempestade.entra(codigo);
        return;
      case 'saguao':
        voltando = false;
        return tempestade.saguao(m);
      case 'rival':
        return rival(m);
      case 'preparo':
        if (!preparando) novaRodada();
        return;
      case 'pronto':
        return telas.esperandoRival(true);
      case 'estado':
        return estado(m);
      case 'vez':
        return batalha?.recebeVez(m);
      case 'fim':
        return fim(m);
      case 'revanche':
        if (m.quem === 'voce') pedi = true;
        else rivalChamou = true;
        if (fimNaTela) telas.revanche(estadoDaRevanche());
        return;
      case 'encerrada':
        return encerrada(m.motivo);
      case 'erro':
        return erro(m.codigo);
      default:
        return batalha?.recebe(m);
    }
  }

  function mudou(ligacao: 'ligada' | 'caiu' | 'perdida'): void {
    if (ligacao === 'ligada') {
      if (voltando) recado(null);
    } else if (ligacao === 'caiu') {
      voltando = true;
      contagem(null);
      recado('Conexão caiu. Voltando…');
      batalha?.desliga();
      tempestade.desliga();
    } else {
      // A ficha fica guardada: recarregar ainda pode achar o lugar.
      const tela = telas.atual === 'carregando' ? 'abertura' : 'modo';
      volta(tela, voltando ? 'Conexão perdida.' : 'Sem conexão com o servidor.');
    }
  }

  const pedidos: Pedidos = {
    // Sala comum não fala de canhão: a mensagem segue igual à de sempre.
    contraMare: (nivel, comCanhao) => abre({ t: 'criar', modo: 'mare', nivel, ...(comCanhao ? { canhao: true } : {}) }),
    abrirSala: (comCanhao) => abre({ t: 'criar', modo: 'duelo', ...(comCanhao ? { canhao: true } : {}) }),
    tempestade: (nivel) => abre({ t: 'criar', modo: 'tempestade', ...(nivel ? { nivel } : {}) }),
    comecar: () => tempestade.comeca(),
    nome: (nome) => rede.envia({ t: 'nome', nome }),
    entrarSala: (cod) => abre({ t: 'entrar', codigo: cod }),
    sair() {
      larga();
      if (telas.atual !== 'abertura') telas.mostra('modo');
      desmarcaHistorico();
    },
    pronto: (frota, cartas) => rede.envia({ t: 'pronto', frota, cartas }),
    carta: (id) => batalha?.pedeCarta(id),
    girar: () => batalha?.gira(),
    defender: () => batalha?.defende(),
    carregarCanhao: () => batalha?.carregaCanhao(),
    dispararCanhao: () => batalha?.disparaCanhao(),
    cancelarCanhao: () => batalha?.cancelaCanhao(),
    tocarMeuMar: (casa) => batalha?.toca({ mar: 'voce', casa }, true),
    desistir: () => batalha?.desiste(),
    revanche() {
      if (rivalSaiu || !emSala) return telas.revanche('impossivel');
      pedi = true;
      telas.revanche('esperando');
      rede.envia({ t: 'revanche' });
    },
  };

  function aponta(p: Ponteiro | null): void {
    if (telas.atual === 'posicionar') telas.preparo.aponta(p?.mar === 'voce' ? p.casa : null);
    else if (telas.atual === 'batalha') batalha?.aponta(p);
  }

  function toca(p: Ponteiro): void {
    if (telas.atual === 'posicionar') {
      if (p.mar === 'voce') telas.preparo.toca(p.casa);
    } else if (telas.atual === 'batalha') {
      const toque = ponteiro ? ponteiro === 'touch' : matchMedia('(hover: none)').matches;
      batalha?.toca(p, toque);
    }
  }

  return {
    pedidos,
    liga(t) {
      telas = t;
      cena.aoApontar(aponta);
      cena.aoTocar(toca);
      rede.aoReceber(recebe);
      rede.aoMudar(mudou);
      window.addEventListener('pointerdown', (ev) => (ponteiro = ev.pointerType), true);
      // Aba escondida não acumula animação.
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) batalha?.apressa();
      });
      window.addEventListener('popstate', () => {
        if (ignoraVolta) ignoraVolta = false;
        else if (emSala && !LINK.test(location.hash)) pedidos.sair();
      });
      window.addEventListener('hashchange', () => void entraPeloLink());
    },
    comeca() {
      if (entraPeloLink()) return;
      if (rede.retoma()) {
        emSala = true;
        voltando = true;
        marcaHistorico();
        return;
      }
      telas.mostra('abertura');
    },
  };
}
