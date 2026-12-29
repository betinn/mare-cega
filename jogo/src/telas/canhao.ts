// Os controles do convés: Fogo (segurar e soltar), luneta, força, vento e a volta aos dois mares.

import type { Cena, MedidaCanhao, Pedidos, Telas } from '../contratos';
import { botao, pega } from './dom';

/** Soltar o Fogo até esta distância do botão ainda dispara; mais longe, desiste. */
const FOLGA = 56;

export function criaCanhao(cena: Cena, pedidos: Pedidos) {
  const caixa = pega('#canhao');
  const fogo = botao('#fogo');
  const luneta = botao('#luneta');
  const seloAlvo = pega('#selo-alvo');
  const dica = pega('#dica-canhao');
  const medidor = pega('#medidor');
  const marca = pega('#medidor-marca');
  const vento = pega('#vento');
  const seta = pega('#vento-seta');
  const nos = pega('#vento-nos');
  const corte = pega('#corte');

  let ativo = false;
  let visto = '';
  /** O Fogo está apertado, no botão ou no espaço. */
  let apertado = false;

  function corta(): void {
    corte.classList.remove('passa');
    corte.getBoundingClientRect(); // medir obriga o navegador a reiniciar a animação
    corte.classList.add('passa');
  }

  function mostra(m: MedidaCanhao): void {
    if (!ativo) return;
    const chave = `${m.nivel.toFixed(3)}|${m.marca?.toFixed(3)}|${m.rumo}|${m.nos}|${m.fase}|${m.luneta}`;
    if (chave === visto) return;
    visto = chave;
    medidor.style.setProperty('--nivel', m.nivel.toFixed(3));
    marca.hidden = m.marca === null;
    if (m.marca !== null) medidor.style.setProperty('--onde', m.marca.toFixed(3));
    vento.style.setProperty('--rumo', `${m.rumo}deg`);
    vento.classList.toggle('calmo', m.nos === 0);
    seta.setAttribute('aria-label', m.nos ? `Vento de ${m.nos} nós` : 'Sem vento');
    nos.textContent = String(m.nos);
    document.body.dataset.fogo = m.fase;
    document.body.dataset.luneta = m.luneta ? '1' : '0';
    luneta.setAttribute('aria-pressed', String(m.luneta));
  }
  cena.canhao.aoMedir(mostra);

  // ── Fogo: apertar começa a força, soltar dispara, soltar longe desiste ──

  function aperta(): void {
    if (apertado || fogo.disabled) return;
    apertado = true;
    pedidos.carregarCanhao();
  }

  function solta(dispara: boolean): void {
    if (!apertado) return;
    apertado = false;
    if (dispara) pedidos.dispararCanhao();
    else pedidos.cancelarCanhao();
  }

  fogo.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    try {
      fogo.setPointerCapture(ev.pointerId);
    } catch {
      // Ponteiro que já se foi: segue sem prender.
    }
    aperta();
  });
  fogo.addEventListener('pointerup', (ev) => {
    const r = fogo.getBoundingClientRect();
    const dentro =
      ev.clientX > r.left - FOLGA && ev.clientX < r.right + FOLGA && ev.clientY > r.top - FOLGA && ev.clientY < r.bottom + FOLGA;
    solta(dentro);
  });
  fogo.addEventListener('pointercancel', () => solta(false));
  fogo.addEventListener('contextmenu', (ev) => ev.preventDefault());
  // O teclado dispara pelo espaço, tratado em `tecla`: o clique sintético do botão não conta.
  fogo.addEventListener('click', (ev) => ev.preventDefault());

  luneta.addEventListener('click', () => cena.canhao.luneta(luneta.getAttribute('aria-pressed') !== 'true'));
  botao('#deixa-canhao').addEventListener('click', () => pedidos.deixarCanhao());
  window.addEventListener('blur', () => solta(false));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) solta(false);
  });

  const telas: Pick<Telas, 'canhao'> = {
    canhao(estado) {
      const agora = estado !== null;
      if (agora !== ativo) {
        ativo = agora;
        visto = '';
        caixa.hidden = !agora;
        corta();
        if (agora) document.body.dataset.canhao = '1';
        else {
          apertado = false;
          delete document.body.dataset.canhao;
          delete document.body.dataset.fogo;
          delete document.body.dataset.luneta;
        }
      }
      if (!estado) return;
      seloAlvo.textContent = estado.alvo ? `Alvo ${estado.alvo}` : 'Sem alvo';
      seloAlvo.classList.toggle('mc-selo--vivo', estado.alvo !== '');
      dica.textContent = estado.dica;
      fogo.disabled = !estado.armado;
      if (!estado.armado) apertado = false;
    },
  };

  return {
    telas,
    get ativo(): boolean {
      return ativo;
    },
    /** Tecla apertada ou solta no convés. Verdadeiro se era do canhão. */
    tecla(ev: KeyboardEvent, baixa: boolean): boolean {
      if (!ativo) return false;
      if (ev.code === 'Space') {
        if (baixa && !ev.repeat) aperta();
        else if (!baixa) solta(true);
        return true;
      }
      if (cena.canhao.tecla(ev.code, baixa)) return true;
      if (!baixa || ev.repeat) return false;
      if (ev.code === 'KeyL') {
        cena.canhao.luneta(luneta.getAttribute('aria-pressed') !== 'true');
        return true;
      }
      if (ev.code === 'Escape') {
        // Com a força enchendo, esc desiste do tiro; senão, volta aos dois mares.
        if (apertado) solta(false);
        else pedidos.deixarCanhao();
        return true;
      }
      return false;
    },
    sai(): void {
      telas.canhao(null);
    },
  };
}
