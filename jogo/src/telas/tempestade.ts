// As telas da Tempestade: a sala antes da partida, o que se vê por cima do mar e o pódio.
// Também é daqui a mão da pessoa: arrastar mira, Fogo atira; no computador, o mouse preso na tela.

import type { Cena, MedidaTempestade, Pedidos, Tela, TelasTempestade } from '../contratos';
import { guardaNome, nomeGuardado, NOME_MAX } from '../tempestade/nome';
import { botao, comConfirmacao, novo, pega } from './dom';

const VIDA = 5;
const NOTA_MS = 5000;
/** As cores dos cinco lugares, na ordem dos cascos da cena (cena/tempestade/medidas.ts). */
const CORES = ['#37f0cb', '#ff5c2e', '#ffc44d', '#a682ff', '#f4ecd9'];

function reanima(el: HTMLElement, classe: string): void {
  el.classList.remove(classe);
  el.getBoundingClientRect(); // medir obriga o navegador a reiniciar a animação
  el.classList.add(classe);
}

export function criaTelasTempestade(cena: Cena, pedidos: Pedidos, atual: () => Tela) {
  const { tempestade } = cena;
  const canvas = pega<HTMLCanvasElement>('#cena');

  // ── Sala ──────────────────────────────────────────────────────────

  let link = '';
  const copiar = pega('#tp-copiar span');
  const manual = pega<HTMLInputElement>('#tp-link');
  botao('#tp-copiar').addEventListener('click', async () => {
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
  const campoNome = pega<HTMLInputElement>('#tp-nome');
  campoNome.maxLength = NOME_MAX;
  campoNome.value = nomeGuardado();
  const mudaNome = () => {
    const nome = campoNome.value.trim();
    if (nome === nomeGuardado()) return;
    guardaNome(nome);
    pedidos.nome(nome);
  };
  campoNome.addEventListener('change', mudaNome);
  pega('#tp-form-nome').addEventListener('submit', (ev) => {
    ev.preventDefault();
    campoNome.blur();
  });
  botao('#tp-comecar').addEventListener('click', () => {
    mudaNome();
    pedidos.comecar();
  });
  botao('#tp-voltar').addEventListener('click', () => pedidos.sair());

  // ── No mar ────────────────────────────────────────────────────────

  const lista = pega('#tp-naus');
  const notas = pega('#tp-notas');
  const contagem = pega('#tp-contagem');
  const fogo = botao('#tp-fogo');
  const luneta = botao('#tp-luneta');
  const mina = pega('#tp-mina');
  const minaDito = pega('#tp-mina-dito');
  const golpeEl = pega('#tp-golpe');
  const mira = pega('.ponto-mira');
  const agua = pega('#tp-agua');
  const radar = pega<HTMLCanvasElement>('#tp-radar');
  const outraNoMar = botao('#tp-outra');
  const outraNoPodio = botao('#tp-revanche');
  const desarma = comConfirmacao(botao('#tp-sair'), 'Sair mesmo', () => pedidos.sair());
  outraNoMar.addEventListener('click', () => pedidos.comecar());
  outraNoPodio.addEventListener('click', () => pedidos.comecar());
  botao('#tp-largar').addEventListener('click', () => pedidos.sair());

  let visto = '';
  let fase: MedidaTempestade['fase'] = 'conves';

  function desenhaRadar(m: MedidaTempestade): void {
    const lado = radar.clientWidth;
    if (!lado) return;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    if (radar.width !== Math.round(lado * dpr)) radar.width = radar.height = Math.round(lado * dpr);
    const c = radar.getContext('2d')!;
    const meio = lado / 2;
    const [ox, oz, or] = m.olho;
    const minha = m.naus[m.eu] ?? { x: ox, z: oz, rumo: 0, vivo: false };
    // O mar calmo enche o radar; quem ficou de fora ainda cabe.
    const alcance = Math.max(9, or, Math.hypot(minha.x - ox, minha.z - oz)) + 2.5;
    const escala = (meio - 5) / alcance;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, lado, lado);
    c.save();
    c.beginPath();
    c.arc(meio, meio, meio - 1, 0, Math.PI * 2);
    c.clip();
    // Fora do mar calmo é tempestade.
    c.fillStyle = 'rgba(74, 52, 130, 0.62)';
    c.fillRect(0, 0, lado, lado);
    c.translate(meio, meio);
    // Para cima é sempre para onde o canhão aponta.
    c.rotate(-m.giro);
    c.scale(escala, escala);
    c.translate(-ox, -oz);
    c.beginPath();
    c.arc(ox, oz, Math.max(or, 0.01), 0, Math.PI * 2);
    c.fillStyle = '#04121a';
    c.fill();
    c.lineWidth = 1.6 / escala;
    c.strokeStyle = '#d4c2ff';
    c.stroke();
    // O cone do olhar.
    c.beginPath();
    c.moveTo(minha.x, minha.z);
    c.arc(minha.x, minha.z, 22.5, m.giro - Math.PI / 2 - 0.42, m.giro - Math.PI / 2 + 0.42);
    c.closePath();
    c.fillStyle = 'rgba(180, 205, 216, 0.14)';
    c.fill();
    for (const { x, z } of m.minas) {
      c.beginPath();
      c.arc(x, z, 2.6 / escala, 0, Math.PI * 2);
      c.fillStyle = '#ff5c2e';
      c.fill();
    }
    m.naus.forEach((n, i) => {
      if (!n.vivo) return;
      c.save();
      c.translate(n.x, n.z);
      c.rotate(n.rumo);
      const t = (i === m.eu ? 6.5 : 5.5) / escala;
      c.beginPath();
      c.moveTo(0, -t * 1.25);
      c.lineTo(t * 0.72, t);
      c.lineTo(-t * 0.72, t);
      c.closePath();
      c.fillStyle = CORES[i]!;
      c.fill();
      if (i === m.eu) {
        c.lineWidth = 1.5 / escala;
        c.strokeStyle = '#ffffff';
        c.stroke();
      }
      c.restore();
    });
    c.restore();
  }

  tempestade.aoMedir((m) => {
    if (atual() !== 'tempestade') return;
    if (m.fase !== 'fundo') desenhaRadar(m);
    agua.style.opacity = m.submerso.toFixed(2);
    const conta = m.contagem > 0 ? String(Math.ceil(m.contagem)) : '';
    const pronta = m.recarga >= 1;
    const chave = `${m.fase}|${conta}|${pronta}|${m.recarga.toFixed(2)}|${m.fora}|${m.luneta}`;
    if (chave === visto) return;
    visto = chave;
    if (conta !== contagem.textContent) {
      const largou = contagem.textContent === '1' && !conta;
      contagem.textContent = conta;
      if (conta) reanima(contagem, 'bate');
      if (largou) nota('Fogo livre', m.eu);
    }
    if (m.fase !== fase || document.body.dataset.tp !== m.fase) {
      fase = m.fase;
      document.body.dataset.tp = fase;
      if (fase !== 'conves') solta();
    }
    document.body.dataset.luneta = m.luneta ? '1' : '0';
    luneta.setAttribute('aria-pressed', String(m.luneta));
    pega('#tp-fora').hidden = !m.fora;
    fogo.style.setProperty('--carga', m.recarga.toFixed(3));
    fogo.classList.toggle('pronto', pronta && !conta);
    mina.style.setProperty('--carga', m.recarga.toFixed(3));
    minaDito.textContent = pronta ? 'Toque no mar para soltar uma mina' : 'Preparando a mina';
  });

  function nota(texto: string, de: number): void {
    const li = novo('li', '', texto);
    li.style.setProperty('--cor', CORES[de] ?? CORES[4]!);
    notas.prepend(li);
    while (notas.children.length > 3) notas.lastElementChild!.remove();
    window.setTimeout(() => li.remove(), NOTA_MS);
  }

  // ── A mão ─────────────────────────────────────────────────────────

  const noConves = (): boolean => atual() === 'tempestade' && fase === 'conves';
  const presa = (): boolean => document.pointerLockElement === canvas;
  const dedos = new Map<number, { x: number; y: number; em: number }>();
  let naLunetaPeloBotao = false;

  function solta(): void {
    dedos.clear();
    tempestade.gatilho(false);
    if (presa()) document.exitPointerLock();
  }

  function comecaArrasto(ev: PointerEvent, alvo: HTMLElement): void {
    dedos.set(ev.pointerId, { x: ev.clientX, y: ev.clientY, em: ev.timeStamp });
    try {
      alvo.setPointerCapture(ev.pointerId);
    } catch {
      // Ponteiro que já se foi: segue sem prender.
    }
  }

  function arrasto(ev: PointerEvent): void {
    const d = dedos.get(ev.pointerId);
    if (!d || !noConves()) return;
    const dx = ev.clientX - d.x;
    const dy = ev.clientY - d.y;
    const ms = Math.max(4, ev.timeStamp - d.em);
    Object.assign(d, { x: ev.clientX, y: ev.clientY, em: ev.timeStamp });
    // Devagar é ajuste fino; depressa, vira o canhão para o outro lado do mar.
    const ganho = 1.2 + Math.min(3.2, (Math.hypot(dx, dy) / ms) * 2.2);
    tempestade.arrasta(dx * ganho, dy * Math.min(ganho, 1.8));
  }

  canvas.addEventListener('pointerdown', (ev) => {
    if (!noConves()) return;
    if (ev.pointerType === 'mouse') {
      if (ev.button === 2) {
        naLunetaPeloBotao = true;
        return tempestade.luneta(true);
      }
      if (ev.button !== 0) return;
      if (presa()) return tempestade.gatilho(true);
      // Prende o mouse; se o navegador não deixar, arrastar mira do mesmo jeito.
      void (canvas.requestPointerLock() as Promise<void> | undefined)?.catch(() => {});
    }
    comecaArrasto(ev, canvas);
  });
  canvas.addEventListener('pointermove', (ev) => {
    if (presa()) {
      if (noConves()) tempestade.arrasta(ev.movementX * 1.5, ev.movementY * 1.2);
      return;
    }
    arrasto(ev);
  });
  const acaba = (ev: PointerEvent) => {
    dedos.delete(ev.pointerId);
    if (ev.pointerType !== 'mouse') return;
    if (ev.button === 0 && presa()) tempestade.gatilho(false);
    if (ev.button === 2 && naLunetaPeloBotao) {
      naLunetaPeloBotao = false;
      tempestade.luneta(false);
    }
  };
  canvas.addEventListener('pointerup', acaba);
  canvas.addEventListener('pointercancel', acaba);
  document.addEventListener('pointerlockchange', () => {
    document.body.dataset.presa = presa() ? '1' : '0';
    dedos.clear();
    if (!presa()) tempestade.gatilho(false);
  });

  // O dedo que segura o Fogo também mira.
  fogo.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    comecaArrasto(ev, fogo);
    tempestade.gatilho(true);
  });
  fogo.addEventListener('pointermove', arrasto);
  for (const fim of ['pointerup', 'pointercancel'] as const) {
    fogo.addEventListener(fim, (ev) => {
      dedos.delete(ev.pointerId);
      tempestade.gatilho(false);
    });
  }
  fogo.addEventListener('contextmenu', (ev) => ev.preventDefault());
  luneta.addEventListener('click', () => tempestade.luneta(luneta.getAttribute('aria-pressed') !== 'true'));

  // ── Outra partida ─────────────────────────────────────────────────

  let relogioOutra = 0;
  const outra: TelasTempestade['outra'] = (estado, prazo) => {
    clearInterval(relogioOutra);
    const ate = prazo === null ? 0 : performance.now() + prazo;
    const escreve = () => {
      const s = ate ? Math.max(0, Math.ceil((ate - performance.now()) / 1000)) : 0;
      const resto = s ? ` · ${s} s` : '';
      const texto = (estado === 'pedida' ? 'Esperando os outros' : 'Jogar de novo') + resto;
      for (const b of [outraNoMar, outraNoPodio]) pega(`#${b.id} span`).textContent = texto;
    };
    escreve();
    if (ate) relogioOutra = window.setInterval(escreve, 500);
    outraNoMar.hidden = estado === 'nao';
    for (const b of [outraNoMar, outraNoPodio]) b.disabled = estado === 'pedida';
  };

  const telas: TelasTempestade = {
    saguao(codigo, novoLink, lugares, eu) {
      if (novoLink !== link) {
        link = novoLink;
        copiar.textContent = 'Copiar link da sala';
        manual.hidden = true;
      }
      pega('#tp-codigo').textContent = `${codigo.slice(0, 3)}·${codigo.slice(3)}`;
      pega('#tp-lugares').replaceChildren(
        ...lugares.map((l, i) => {
          const li = novo('li', l.bot ? 'bot' : '');
          li.style.setProperty('--cor', CORES[i]!);
          let papel = l.bot ? 'Bot' : 'A bordo';
          if (i === eu) papel = 'Você';
          else if (!l.presente) papel = 'Caiu';
          li.append(novo('i'), novo('b', '', l.nome), novo('span', '', papel));
          return li;
        }),
      );
    },
    naus(naus) {
      lista.replaceChildren(
        ...naus.map((n, i) => {
          const li = novo('li', [n.eu ? 'eu' : '', n.vida ? '' : 'fundo'].join(' ').trim());
          li.style.setProperty('--cor', CORES[i]!);
          const casco = novo('span', 'casco');
          casco.setAttribute('role', 'img');
          casco.setAttribute('aria-label', n.vida ? `${n.vida} de ${VIDA}` : 'Afundou');
          for (let k = 0; k < VIDA; k++) casco.append(novo('i', k < n.vida ? 'cheio' : ''));
          li.append(novo('b', '', n.nome), casco);
          return li;
        }),
      );
    },
    golpe(direcao) {
      golpeEl.classList.toggle('sem-lado', direcao === null);
      golpeEl.style.setProperty('--lado', `${direcao ?? 0}rad`);
      reanima(golpeEl, 'bate');
      navigator.vibrate?.(120);
    },
    certeiro() {
      reanima(mira, 'certeiro');
      navigator.vibrate?.(30);
    },
    nota,
    outra,
    podio(ordem, nomes, eu) {
      const primeiro = ordem.find((c) => c.lugar === 1)!;
      const meu = ordem.find((c) => c.i === eu)!;
      const venceu = primeiro.i === eu;
      document.body.dataset.fim = venceu ? 'vitoria' : 'derrota';
      pega('#tp-podio-rotulo').textContent = venceu ? 'Último a boiar' : `Você ficou em ${meu.lugar}º`;
      pega('#tp-podio-titulo').textContent = venceu ? 'Você venceu' : `${nomes[primeiro.i]} venceu`;
      pega('#tp-ordem').replaceChildren(
        ...[...ordem].sort((a, b) => a.lugar - b.lugar).map((c) => {
          const tr = novo('tr', c.i === eu ? 'eu' : '');
          tr.style.setProperty('--cor', CORES[c.i]!);
          tr.append(novo('td', 'mc-numero', `${c.lugar}º`), novo('th', '', nomes[c.i]), novo('td', 'mc-numero', `${c.acertos}/${c.tiros}`), novo('td', 'mc-numero', String(c.afundou)));
          return tr;
        }),
      );
    },
  };

  return {
    telas,
    /** Tecla apertada ou solta. Verdadeiro se era do canhão. */
    tecla(ev: KeyboardEvent, baixa: boolean): boolean {
      if (!noConves()) return false;
      if (ev.code === 'Space') {
        if (!ev.repeat) tempestade.gatilho(baixa);
        return true;
      }
      if (tempestade.tecla(ev.code, baixa)) return true;
      if (ev.code !== 'KeyL' || !baixa || ev.repeat) return false;
      tempestade.luneta(luneta.getAttribute('aria-pressed') !== 'true');
      return true;
    },
    entra(): void {
      visto = '';
      notas.replaceChildren();
      contagem.textContent = '';
      desarma();
    },
    sai(): void {
      solta();
      delete document.body.dataset.tp;
      delete document.body.dataset.luneta;
      agua.style.opacity = '0';
    },
  };
}
