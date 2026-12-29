// O convés na tela: Fogo (segurar e soltar), luneta, força, vento e o mini mapa do seu mar.

import type { CasaMini, Cena, MedidaCanhao, Pedidos, Telas } from '../contratos';
import { coordenada } from '../dados';
import { botao, pega } from './dom';

/** O que o mini mapa diz de cada casa, para quem não vê. */
const NOMES: Partial<Record<CasaMini, string>> = {
  navio: 'navio seu',
  barril: 'isca',
  agua: 'tiro na água',
  acerto: 'navio atingido',
  fundo: 'navio afundado',
  defendido: 'tiro defendido',
  isca: 'isca mordida',
};
/** Marcas que são tiro do rival: ao chegar, a casa pisca. */
const TIROS: ReadonlySet<CasaMini> = new Set(['agua', 'acerto', 'fundo', 'defendido', 'isca']);

/** Soltar o Fogo até esta distância do botão ainda dispara; mais longe, desiste. */
const FOLGA = 56;

export function criaCanhao(cena: Cena, pedidos: Pedidos) {
  const caixa = pega('#canhao');
  const fogo = botao('#fogo');
  const luneta = botao('#luneta');
  const medidor = pega('#medidor');
  const mapa = pega('#minimapa');
  const mapaDito = pega('#minimapa-dito');
  const vento = pega('#vento');
  const seta = pega('#vento-seta');
  const nos = pega('#vento-nos');
  const corte = pega('#corte');

  let ativo = false;
  let visto = '';
  /** O Fogo está apertado, no botão ou no espaço. */
  let apertado = false;

  // ── Mini mapa: o seu mar, em tempo real ───────────────────────────

  const casas: HTMLElement[] = [];
  for (let casa = 0; casa < 100; casa++) {
    const i = document.createElement('i');
    i.dataset.casa = String(casa);
    mapa.append(i);
    casas.push(i);
  }
  let pintado: CasaMini[] = [];
  let vindo: number | null = null;

  function pinta(mar: CasaMini[], alvo: number | null): void {
    // Mapa recém-aberto: nada do que já estava lá é novidade.
    const novo = pintado.length === mar.length;
    mar.forEach((marca, casa) => {
      if (marca === pintado[casa]) return;
      const i = casas[casa]!;
      i.className = marca === 'nada' ? '' : `m-${marca}`;
      if (novo && TIROS.has(marca)) i.classList.add('caiu');
    });
    pintado = [...mar];
    if (alvo !== vindo) {
      if (vindo !== null) casas[vindo]!.classList.remove('vindo');
      if (alvo !== null) casas[alvo]!.classList.add('vindo');
      vindo = alvo;
    }
    const conta = (m: CasaMini) => mar.filter((c) => c === m).length;
    const feridas = conta('acerto') + conta('fundo');
    let texto = `Seu mar: ${conta('navio')} casas de navio inteiras, ${feridas} atingidas`;
    if (alvo !== null) texto += `. Bala vindo em ${coordenada(alvo)}`;
    mapaDito.textContent = texto;
  }

  mapa.addEventListener('click', (ev) => {
    const i = ev.target instanceof HTMLElement ? ev.target.closest<HTMLElement>('[data-casa]') : null;
    if (i) pedidos.tocarMeuMar(Number(i.dataset.casa));
  });
  mapa.addEventListener('pointermove', (ev) => {
    const i = ev.target instanceof HTMLElement ? ev.target.closest<HTMLElement>('[data-casa]') : null;
    const casa = i ? Number(i.dataset.casa) : null;
    mapa.title = casa === null ? '' : [coordenada(casa), NOMES[pintado[casa] ?? 'nada']].filter(Boolean).join(' · ');
  });

  function corta(): void {
    corte.classList.remove('passa');
    corte.getBoundingClientRect(); // medir obriga o navegador a reiniciar a animação
    corte.classList.add('passa');
  }

  function mostra(m: MedidaCanhao): void {
    if (!ativo) return;
    const chave = `${m.nivel.toFixed(3)}|${m.rumo}|${m.nos}|${m.fase}|${m.luneta}`;
    if (chave === visto) return;
    visto = chave;
    medidor.style.setProperty('--nivel', m.nivel.toFixed(3));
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
          pintado = [];
          for (const i of casas) i.className = '';
          vindo = null;
          delete document.body.dataset.canhao;
          delete document.body.dataset.fogo;
          delete document.body.dataset.luneta;
        }
      }
      if (!estado) return;
      pinta(estado.mar, estado.vindo);
      mapa.classList.toggle('escolhe', estado.escolhe);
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
      if (ev.code === 'Escape' && apertado) {
        // Com a força enchendo, esc desiste do tiro.
        solta(false);
        return true;
      }
      return false;
    },
    sai(): void {
      telas.canhao(null);
    },
  };
}
