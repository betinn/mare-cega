// O mar em 3D. Implementa `Cena` (ver ../contratos.ts).

import * as THREE from 'three';
import type { Cena, CenaCanhao, CenaTempestade, MedidaCanhao, Ponteiro, Tela } from '../contratos';
import type { Quem } from '../protocolo';
import { Canhao } from './canhao';
import { MAR } from './canhao/medidas';
import { Cenario, VITRINE } from './cenario';
import { Efeitos } from './efeitos';
import { disposicao, vistaBatalha, vistaPreparo, type Disposicao } from './enquadro';
import { carregaModelos } from './modelos';
import { Palco } from './palco';
import { Partida, type DoConves } from './partida';
import { sorteio } from './util';
import { carregaFonte } from './tabuleiro';
import { MarDaTempestade } from './tempestade';
import { Relogio } from './tempo';

interface Montada {
  partida: Partida;
  cenario: Cenario;
  canhao: Canhao;
  tempestade: MarDaTempestade;
}

const MENUS: Tela[] = ['abertura', 'modo', 'sala', 'saguao'];
/** Telas do mar em tempo real, que cuida da própria câmera. */
const TEMPESTADE: Tela[] = ['tempestade', 'podio'];
/** Grades de cada tela: a sua e a do rival. */
const GRADES: Record<Tela, [number, number]> = {
  carregando: [0, 0], abertura: [0, 0], modo: [0, 0], sala: [0, 0],
  posicionar: [1, 0], cartas: [0.6, 0], batalha: [0.75, 1], fim: [0.6, 0.6],
  saguao: [0, 0], tempestade: [0, 0], podio: [0, 0],
};

const feito = Promise.resolve();

/** No convés, o seu mar fica atrás de você. */
const SEU_MAR = { x: MAR.x, z: MAR.z + 27 };

/** A bala do rival, vista do convés: sai de além do mar dele e o olhar a acompanha. */
function daLonge(canhao: Canhao): DoConves {
  return { de: new THREE.Vector3(MAR.x + sorteio(-2.5, 2.5), 1.4, MAR.z - 12.1), olho: (p) => canhao.acompanha(p) };
}

export function criaCena(canvas: HTMLCanvasElement): Cena {
  const palco = new Palco(canvas);
  const relogio = new Relogio();
  let m: Montada | null = null;
  let tela: Tela = 'carregando';
  let vitoria = false;
  let lugares: Disposicao = disposicao(palco.camera.aspect);
  let proxFesta = 0;
  /** No convés, ao canhão: só o mar rival à vista, no centro do mundo. */
  let noCanhao = false;
  let medir: (m: MedidaCanhao) => void = () => {};
  let apontar: (p: Ponteiro | null) => void = () => {};
  let tocar: (p: Ponteiro) => void = () => {};

  // ── Câmera ────────────────────────────────────────────────────────

  function aplicaCamera(): void {
    if (TEMPESTADE.includes(tela)) return;
    const { camera, cam } = palco;
    const estreita = camera.aspect < 0.8;
    if (MENUS.includes(tela) || tela === 'carregando') {
      const lado = tela === 'abertura' && camera.aspect > 1.25 ? 9 : 0;
      cam.orbitar({ centro: VITRINE, raio: estreita ? 30 : 23, altura: estreita ? 6 : 4.4, vel: 0.04, alvoY: estreita ? 5 : 2.4, rigidez: 1.3, lado });
    } else if (tela === 'posicionar' || tela === 'cartas') {
      const v = vistaPreparo(camera, lugares.mares.voce);
      cam.fixa(v.pos, v.alvo);
    } else if (tela === 'batalha') {
      const v = vistaBatalha(camera, lugares.ladoALado);
      cam.fixa(v.pos, v.alvo, 2.2);
    } else {
      const c = lugares.mares[vitoria ? 'rival' : 'voce'];
      cam.orbitar({ centro: new THREE.Vector3(c.x, 0, c.z), raio: estreita ? 34 : 26, altura: 7, vel: 0.07, alvoY: estreita ? 9 : 6.4, rigidez: 1.2 });
    }
  }

  palco.aoRedimensionar.push(() => {
    const nova = disposicao(palco.camera.aspect);
    const mudou = nova.ladoALado !== lugares.ladoALado;
    lugares = nova;
    // No convés os mares estão noutro lugar: a tela se acerta na volta.
    if (!m || noCanhao) return;
    if (mudou) {
      m.partida.disposicao(lugares);
      m.cenario.disposicao(lugares.ladoALado);
    }
    aplicaCamera();
    // Os mares trocaram de lugar: a câmera vai junto, sem viagem.
    if (mudou && palco.cam.parada) palco.cam.salta();
  });

  // ── Canhão ────────────────────────────────────────────────────────

  function saiDoCanhao(): void {
    if (!m || !noCanhao) return;
    noCanhao = false;
    m.canhao.liga(false);
    palco.campo(null);
    m.partida.semRealce();
    m.partida.disposicao(lugares);
    m.cenario.disposicao(lugares.ladoALado);
    const [voce, rival] = GRADES[tela];
    m.partida.grades(voce, rival, 0.2);
    aplicaCamera();
    if (palco.cam.parada) palco.cam.salta();
  }

  const canhao: CenaCanhao = {
    get ativo() {
      return noCanhao;
    },
    entra() {
      if (!m || tela !== 'batalha' || noCanhao) return;
      noCanhao = true;
      m.partida.semRealce();
      // O seu mar fica atrás do convés: as balas do rival passam por cima e caem lá.
      m.partida.disposicao({ ladoALado: false, mares: { voce: SEU_MAR, rival: MAR } });
      m.cenario.disposicao(true);
      m.partida.grades(0, 1, 0.2);
      m.canhao.liga(true);
    },
    sai: saiDoCanhao,
    vento: (v) => m?.canhao.vento(v),
    arma: (sim) => m?.canhao.arma(sim),
    carrega: () => {
      m?.canhao.carrega();
    },
    cancela: () => m?.canhao.cancela(),
    solta: () => m?.canhao.solta() ?? null,
    voa: (bala, ms) => m?.canhao.voa(bala, ms) ?? feito,
    luneta: (sim) => m?.canhao.luneta(sim),
    tecla: (codigo, apertada) => m?.canhao.tecla(codigo, apertada) ?? false,
    aoMedir(f) {
      medir = f;
      m?.canhao.aoMedir(f);
    },
  };

  // ── Tempestade ────────────────────────────────────────────────────

  /** O que se pediu antes de a cena estar pronta. */
  const naMontagem: ((t: MarDaTempestade) => void)[] = [];
  const quandoMontada = (f: (t: MarDaTempestade) => void): void => {
    if (m) f(m.tempestade);
    else naMontagem.push(f);
  };

  const tempestade: CenaTempestade = {
    recebe: (lance) => m?.tempestade.recebe(lance),
    nomes: (nomes) => m?.tempestade.nomes(nomes),
    sai: () => m?.tempestade.sai(),
    arrasta: (dx, dy) => m?.tempestade.arrasta(dx, dy),
    gatilho: (sim) => m?.tempestade.gatilho(sim),
    luneta: (sim) => m?.tempestade.luneta(sim),
    tecla: (codigo, apertada) => m?.tempestade.tecla(codigo, apertada) ?? false,
    direcaoDe: (i) => m?.tempestade.direcaoDe(i) ?? 0,
    aoAtirar: (f) => quandoMontada((t) => t.aoAtirar(f)),
    aoTocar: (f) => quandoMontada((t) => t.aoTocar(f)),
    aoMedir: (f) => quandoMontada((t) => t.aoMedir(f)),
  };

  // ── Telas ─────────────────────────────────────────────────────────

  function aplicaTela(antes: Tela): void {
    if (!m) return;
    const { partida, cenario } = m;
    if (tela !== 'batalha') saiDoCanhao();
    if (TEMPESTADE.includes(antes) && !TEMPESTADE.includes(tela)) {
      m.tempestade.sai();
      aplicaCamera();
      palco.cam.salta();
    }
    if (tela === 'podio') m.tempestade.podio();
    if (antes === 'posicionar') partida.larga();
    if (antes !== tela) partida.semRealce();
    if (MENUS.includes(tela) || TEMPESTADE.includes(tela) || (tela === 'posicionar' && antes === 'fim')) partida.limpa();
    const [voce, rival] = GRADES[tela];
    partida.grades(voce, rival, MENUS.includes(tela) ? 0.6 : 1.2);
    cenario.mostraVitrine(MENUS.includes(tela));
    proxFesta = 0;
    aplicaCamera();
  }

  // ── Ponteiro ──────────────────────────────────────────────────────

  const ponto = new THREE.Vector3();

  function ponteiroEm(ev: PointerEvent): Ponteiro | null {
    if (!m || (tela !== 'posicionar' && tela !== 'batalha')) return null;
    if (!palco.pontoNoMar(ev.clientX, ev.clientY, ponto)) return null;
    // Do convés só se vê o mar rival; no preparo, só o seu.
    let mares: Quem[] = ['voce', 'rival'];
    if (noCanhao) mares = ['rival'];
    else if (tela === 'posicionar') mares = ['voce'];
    for (const mar of mares) {
      const casa = m.partida.casaEm(ponto.x, ponto.z, mar);
      if (casa !== null) return { mar, casa };
    }
    return null;
  }

  function move(ev: PointerEvent): Ponteiro | null {
    const p = ponteiroEm(ev);
    apontar(p);
    return p;
  }

  canvas.style.touchAction = 'none';
  canvas.style.userSelect = 'none';
  let baixou: { id: number; x: number; y: number } | null = null;
  canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
  canvas.addEventListener('pointermove', (ev) => {
    // Arrastando a mira do canhão, o dedo não está escolhendo casa.
    if (ev.isPrimary && !m?.canhao.arrastando) move(ev);
  });
  canvas.addEventListener('pointerdown', (ev) => {
    if (!ev.isPrimary || ev.button !== 0) return;
    baixou = { id: ev.pointerId, x: ev.clientX, y: ev.clientY };
    move(ev);
  });
  canvas.addEventListener('pointerup', (ev) => {
    if (baixou?.id !== ev.pointerId) return;
    const perto = Math.hypot(ev.clientX - baixou.x, ev.clientY - baixou.y) < 10;
    baixou = null;
    if (!perto || m?.canhao.arrastando) return;
    const p = move(ev);
    if (p) tocar(p);
  });
  canvas.addEventListener('pointercancel', () => (baixou = null));
  // No toque o dedo "sai" a cada toque: a mira fica onde estava.
  canvas.addEventListener('pointerleave', (ev) => {
    if (ev.pointerType !== 'touch') apontar(null);
  });

  // Aba escondida: nada a animar, e o jogo segue no servidor.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) relogio.apressa();
  });

  // ── Montagem ──────────────────────────────────────────────────────

  async function monta(progresso: (k: number) => void): Promise<void> {
    await Promise.all([carregaModelos((k) => progresso(k * 0.95)), carregaFonte()]);
    if (m) return;
    palco.quadros.push(() => relogio.tique());
    const fx = new Efeitos(palco, relogio);
    const partida = new Partida(palco, relogio, fx);
    const cenario = new Cenario(palco, relogio, fx);
    partida.disposicao(lugares);
    cenario.disposicao(lugares.ladoALado);
    const peca = new Canhao(palco, fx);
    peca.aoMedir(medir);
    const tempestade = new MarDaTempestade(palco, fx);
    m = { partida, cenario, canhao: peca, tempestade };
    for (const f of naMontagem) f(tempestade);

    // No fim de partida o mar comemora (ou cobra) sem parar.
    palco.quadros.push((dt) => {
      if (tela !== 'fim') return;
      proxFesta -= dt;
      if (proxFesta <= 0) proxFesta = partida.comemora(vitoria);
    });

    // Chega de longe e desce até a abertura.
    palco.cam.orbitar({ centro: VITRINE, raio: 34, altura: 12, vel: 0.04, alvoY: 2.4, ang: 1.15 });
    palco.cam.salta();
    palco.comeca();
    if (tela !== 'carregando') aplicaTela('carregando');
    progresso(1);
  }

  let carregando: Promise<void> | null = null;

  return {
    carrega(progresso) {
      carregando ??= monta(progresso).catch((erro: unknown) => {
        carregando = null;
        throw erro;
      });
      return carregando;
    },
    mostra(nova, opcoes) {
      const antes = tela;
      const ganhou = opcoes?.vitoria ?? vitoria;
      if (nova === antes && ganhou === vitoria) return;
      tela = nova;
      vitoria = ganhou;
      aplicaTela(antes);
    },
    aoApontar(f) {
      apontar = f;
    },
    aoTocar(f) {
      tocar = f;
    },
    limpa() {
      m?.partida.limpa();
      m?.canhao.limpa();
    },
    naMao: (posto, cabe) => m?.partida.naMao(posto, cabe),
    poeNavio: (posto, opcoes) => m?.partida.poeNavio(posto, opcoes),
    tiraNavio: (navio) => m?.partida.tiraNavio(navio),
    recusa: () => m?.partida.recusa(),
    realca: (mar, casas, tom) => m?.partida.realca(mar, casas, tom),
    semRealce: () => m?.partida.semRealce(),
    marca: (mar, casa, marca) => m?.partida.marca(mar, casa, marca),
    naufragio: (mar, posto) => m?.partida.naufragio(mar, posto),
    voa(quem, casa, ms) {
      if (!m) return feito;
      if (!noCanhao) return m.partida.voa(quem, casa, ms);
      // Do convés: a sua bala de carta sai do canhão; a do rival vem de além do mar dele.
      return m.partida.voa(quem, casa, ms, quem === 'voce' ? { de: m.canhao.atira(casa) } : daLonge(m.canhao));
    },
    voaFora(quem, ms) {
      if (!m) return feito;
      return m.partida.voaFora(quem, ms, noCanhao && quem === 'rival' ? daLonge(m.canhao) : undefined);
    },
    agua: (mar, casa, ms) => m?.partida.agua(mar, casa, ms) ?? feito,
    acerto: (mar, casa, posto, ms) => m?.partida.acerto(mar, casa, posto, ms) ?? feito,
    afunda: (mar, posto, casa, ms) => m?.partida.afunda(mar, posto, casa, ms) ?? feito,
    defendido: (mar, casa, ms) => m?.partida.defendido(mar, casa, ms) ?? feito,
    sumiuNaNevoa: (mar, casa, ms) => m?.partida.sumiuNaNevoa(mar, casa, ms) ?? feito,
    sonar: (mar, casas, _achou, ms) => m?.partida.sonar(mar, casas, ms) ?? feito,
    farol: (mar, casa, ms) => m?.partida.farol(mar, casa, ms) ?? feito,
    gaivota: (mar, casas, ms) => m?.partida.gaivota(mar, casas, ms) ?? feito,
    carga: (mar, casa, _casas, _cascos, ms) => m?.partida.carga(mar, casa, ms) ?? feito,
    tentaculo: (alvo, ms) => m?.partida.tentaculo(alvo, ms) ?? feito,
    ressaca: (ms) => m?.partida.ressaca(ms) ?? feito,
    nevoa: (mar, ligada) => m?.partida.nevoa(mar, ligada),
    isca: (casa, mordida) => m?.partida.isca(casa, mordida),
    apressa() {
      relogio.apressa();
      m?.canhao.apressa();
      if (palco.cam.parada) palco.cam.salta();
    },
    canhao,
    tempestade,
  };
}
