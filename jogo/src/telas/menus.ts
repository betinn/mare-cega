// Carregando, abertura, escolha de modo e sala de duelo.

import type { Pedidos, Tela, Telas } from '../contratos';
import type { Nivel } from '../protocolo';
import { botao, pega } from './dom';

const limpaCodigo = (bruto: string): string => bruto.replace(/[\s.·]/g, '').toUpperCase();

const CHAVE_TIRO = 'mare-cega:tiro';
const TIROS = {
  classico: 'Toque na casa e o tiro cai nela.',
  canhao: 'Mire do convés e dispare. O vento desvia a bala.',
  tempestade: 'Cinco barcos em tempo real. O último a boiar vence.',
};
type Tiro = keyof typeof TIROS;

/** O que os dois cartões dizem: os modos de turno e a Tempestade. */
const CARTOES = {
  turnos: {
    passo: 'Passo 1 de 2',
    um: ['1 jogador', 'Contra a Maré', 'A Maré é a IA do jogo. Ela não vê sua frota: joga pelas mesmas regras que você.', 'Enfrentar a Maré'],
    varios: ['2 jogadores', 'Duelo', 'Cada um no seu aparelho. Abra uma sala e mande o link.'],
  },
  tempestade: {
    passo: 'Batalha em tempo real',
    um: ['1 jogador', 'Contra bots', 'Você e quatro bots no mesmo mar.', 'Entrar no mar'],
    varios: ['2 a 5 jogadores', 'Com amigos', 'Cada um no seu aparelho. Bots ocupam os lugares vagos.'],
  },
} as const;

/** O tiro escolhido da última vez, se o navegador guarda. */
function tiroGuardado(): Tiro {
  try {
    const guardado = localStorage.getItem(CHAVE_TIRO);
    return guardado && guardado in TIROS ? (guardado as Tiro) : 'classico';
  } catch {
    return 'classico';
  }
}

export function criaMenus(pedidos: Pedidos, mostra: (tela: Tela) => void, atual: () => Tela) {
  let nivel: Nivel = 'ressaca';
  let tiro: Tiro = 'classico';
  let link = '';

  botao('#zarpar').addEventListener('click', () => mostra('modo'));
  botao('#como-joga').addEventListener('click', () => pega<HTMLDialogElement>('#regras').showModal());
  botao('#modo-voltar').addEventListener('click', () => mostra('abertura'));

  // A marca volta ao começo, menos no meio de uma partida.
  pega('#marca').addEventListener('click', (ev) => {
    ev.preventDefault();
    const tela = atual();
    if (!['modo', 'sala', 'fim', 'saguao', 'podio'].includes(tela)) return;
    mostra('abertura');
    if (tela !== 'modo') pedidos.sair();
  });

  const niveis = [...document.querySelectorAll<HTMLButtonElement>('#nivel button')];
  for (const b of niveis) {
    b.addEventListener('click', () => {
      nivel = b.dataset.nivel as Nivel;
      for (const o of niveis) o.setAttribute('aria-pressed', String(o === b));
    });
  }
  const tiros = [...document.querySelectorAll<HTMLButtonElement>('#tiro button')];
  const escolheTiro = (novo: Tiro) => {
    tiro = novo;
    for (const b of tiros) b.setAttribute('aria-pressed', String(b.dataset.tiro === novo));
    pega('#tiro-texto').textContent = TIROS[novo];
    const { passo, um, varios } = CARTOES[novo === 'tempestade' ? 'tempestade' : 'turnos'];
    pega('#modo-passo').textContent = passo;
    [um[0], um[1], um[2]].forEach((texto, i) => (pega(`#modo-um-${i}`).textContent = texto));
    varios.forEach((texto, i) => (pega(`#modo-varios-${i}`).textContent = texto));
    pega('#enfrentar span').textContent = um[3];
  };
  for (const b of tiros) {
    b.addEventListener('click', () => {
      escolheTiro(b.dataset.tiro as Tiro);
      try {
        localStorage.setItem(CHAVE_TIRO, tiro);
      } catch {
        // Sem armazenamento a escolha só não fica para a próxima visita.
      }
    });
  }
  escolheTiro(tiroGuardado());

  botao('#enfrentar').addEventListener('click', () => {
    if (tiro === 'tempestade') pedidos.tempestade(nivel);
    else pedidos.contraMare(nivel, tiro === 'canhao');
  });
  botao('#abrir-sala').addEventListener('click', () => {
    if (tiro === 'tempestade') pedidos.tempestade(null);
    else pedidos.abrirSala(tiro === 'canhao');
  });

  const campo = pega<HTMLInputElement>('#codigo');
  const erro = pega('#codigo-erro');
  campo.addEventListener('input', () => {
    erro.hidden = true;
    campo.removeAttribute('aria-invalid');
  });
  pega('#form-codigo').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const codigo = limpaCodigo(campo.value);
    const vale = /^[A-Z0-9]{6}$/.test(codigo);
    erro.hidden = vale;
    campo.setAttribute('aria-invalid', String(!vale));
    if (!vale) return campo.focus();
    campo.value = codigo;
    pedidos.entrarSala(codigo);
  });

  // ── Sala ────────────────────────────────────────────────

  const copiar = pega('#copiar-link span');
  const manual = pega<HTMLInputElement>('#link-manual');
  botao('#copiar-link').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(link);
      copiar.textContent = 'Link copiado';
    } catch {
      // Sem área de transferência: o link fica à mão para copiar.
      manual.hidden = false;
      manual.value = link;
      manual.select();
    }
  });
  botao('#sala-voltar').addEventListener('click', () => {
    mostra('modo');
    pedidos.sair();
  });

  const sala: Telas['sala'] = (codigo, novoLink, rival) => {
    if (novoLink !== link) {
      link = novoLink;
      copiar.textContent = 'Copiar link da sala';
      manual.hidden = true;
    }
    pega('#codigo-sala').textContent = `${codigo.slice(0, 3)}·${codigo.slice(3)}`;
    pega('#vaga-rival').classList.toggle('esperando', rival === 'esperando');
    pega('#vaga-texto').textContent = rival === 'esperando' ? 'Esperando alguém abrir o link…' : 'Subiu a bordo';
  };

  const carregando: Telas['carregando'] = (k) => {
    const pct = Math.round(Math.min(1, Math.max(0, k)) * 100);
    pega('#carregando-pct').textContent = String(pct);
    pega('#carregando-barra').style.width = `${pct}%`;
  };

  return { sala, carregando };
}
