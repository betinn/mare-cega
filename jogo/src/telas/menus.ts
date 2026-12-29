// Carregando, abertura, escolha de modo e sala de duelo.

import type { Pedidos, Tela, Telas } from '../contratos';
import type { Nivel } from '../protocolo';
import { botao, pega } from './dom';

const limpaCodigo = (bruto: string): string => bruto.replace(/[\s.·]/g, '').toUpperCase();

const CHAVE_TIRO = 'mare-cega:tiro';
const TIROS = {
  classico: 'Toque na casa e o tiro cai nela.',
  canhao: 'Mire do convés e dispare. O vento desvia a bala.',
};
type Tiro = keyof typeof TIROS;

/** O tiro escolhido da última vez, se o navegador guarda. */
function tiroGuardado(): Tiro {
  try {
    return localStorage.getItem(CHAVE_TIRO) === 'canhao' ? 'canhao' : 'classico';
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
    if (tela !== 'modo' && tela !== 'sala' && tela !== 'fim') return;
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

  botao('#enfrentar').addEventListener('click', () => pedidos.contraMare(nivel, tiro === 'canhao'));
  botao('#abrir-sala').addEventListener('click', () => pedidos.abrirSala(tiro === 'canhao'));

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
