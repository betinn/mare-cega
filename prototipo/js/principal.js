// Maré Cega · protótipo visual.
// Liga as telas à cena 3D. A lógica de jogo aqui é de mentira (ver jogo.js):
// serve só para validar cores, animações e modelos.

import * as THREE from 'three';
import { Cena, PALETA } from './cena.js';
import { alturaOnda } from './agua.js';
import { carregaModelos, instancia, normaliza, clipe, Navio } from './modelos.js';
import { Tabuleiro, MARCA } from './tabuleiro.js';
import { Efeitos } from './efeitos.js';
import { FROTA, Mar, Adversario } from './jogo.js';
import { CARTAS, TIPOS, carta as dadosCarta, forma, faixa, sorteiaCartas } from './poderes.js';
import { anima, espera, curva, sorteio, escolhe, coordenada, clamp } from './util.js';

const $ = (s, raiz = document) => raiz.querySelector(s);
const $$ = (s, raiz = document) => [...raiz.querySelectorAll(s)];
const rad = THREE.MathUtils.degToRad;

// Em tela larga os dois mares ficam lado a lado (o seu à esquerda);
// em tela em pé, um atrás do outro (o seu perto). Decidido ao abrir a página.
const LADO_A_LADO = window.innerWidth / window.innerHeight > 1.2;
const SEU_X = LADO_A_LADO ? -6.7 : 0;
const MARE_X = LADO_A_LADO ? 6.7 : 0;
const SEU_Z = LADO_A_LADO ? 0 : 7;
const MARE_Z = LADO_A_LADO ? 0 : -7;
const VITRINE = new THREE.Vector3(0, 0, 40);
const ESTALEIRO = new THREE.Vector3(70, 0, 24);

const palco = new Cena($('#cena'));
let fx;
let tabSeu;
let tabMare;

const efeitosNovos = () => ({ nevoa: 0, luzNevoa: null, pendentes: [], isca: null, travado: 0, extra: 0 });

const e = {
  tela: 'carregando',
  modo: 'ia',
  nivel: 'ressaca',
  adversario: 'a Maré',
  seuMar: new Mar(),
  mareMar: null,
  ia: null,
  vez: null,
  ocupado: false,
  naMao: null,
  horiz: true,
  casaSobre: null,
  vista: 'ataque',
  tiros: 0,
  acertos: 0,
  rodadas: 0,
  partida: 0, // muda a cada partida: sequências antigas param sozinhas
  livre: false,
  // Cartas de poder
  mao: [], // as três escolhidas
  cartas: { voce: [], mare: [] },
  fx: { voce: efeitosNovos(), mare: efeitosNovos() },
  carta: null, // carta em mira
  selecao: [], // casas já escolhidas da Salva tripla
  cartaNoTurno: false,
  arpao: 0,
  defesa: null,
  forcaCartaMare: false,
};

const naviosSeus = new Map();
let naviosMare = [];
let fogosBatalha = [];
const vitrine = [];
const dinamicos = new Set();
const mixers = new Set();
const flutuantes = [];
const tubaroes = [];
const alvoNaMao = new THREE.Vector3(SEU_X, 0, SEU_Z);
const tmp = new THREE.Vector3();

// ── Montagem da cena ────────────────────────────────────────────────

function poeNaCena(nv) {
  palco.cena.add(nv.raiz);
  dinamicos.add(nv);
  return nv;
}

function tiraDaCena(nv) {
  nv.apaga();
  palco.cena.remove(nv.raiz);
  dinamicos.delete(nv);
}

// Faz um navio surgir ou sumir crescendo a partir do nada.
function aparece(nv, ligado, { escala = 1, atraso = 0, dur = 0.6 } = {}) {
  const de = nv.raiz.scale.x;
  const para = ligado ? escala : 0.0001;
  const vez = (nv.vezAparece = (nv.vezAparece ?? 0) + 1); // a última ordem vence
  if (ligado) nv.raiz.visible = true;
  return anima({
    dur,
    atraso,
    curva: ligado ? curva.salto : curva.recua,
    passo: (k) => {
      if (nv.vezAparece === vez) nv.raiz.scale.setScalar(Math.max(0.0001, de + (para - de) * k));
    },
    fim: () => {
      if (!ligado && nv.vezAparece === vez) nv.raiz.visible = false;
    },
  });
}

function montaCenario() {
  const pedra = (arquivo, x, z, comp, giro = 0, fundo = 0.25) => {
    const g = normaliza(instancia(arquivo), { comprimento: comp, eixo: 'auto' });
    g.position.set(x, -fundo, z);
    g.rotation.y = giro;
    palco.cena.add(g);
    return g;
  };
  const base = pedra('rocks-a', -16, -2, 6.5, 0.4);
  pedra('rocks-b', 18, -17, 8, 1.2);
  pedra('rocks-c', 16, 14, 5, 2.1);
  pedra('rocks-a', -24, -26, 11, 2.6, 0.4);
  pedra('rocks-b', -19, 21, 5, 0.3);
  pedra('rocks-c', 13, 47, 6, 0.9);
  pedra('rocks-a', -15, 52, 8, 1.9, 0.4);

  // Farol: torre de vigia com fogo no alto.
  const torre = normaliza(instancia('tower-watch'), { altura: 2.5 });
  const topoPedra = base.userData.tamanho.y * 0.72 - 0.25;
  torre.position.set(-16.2, topoPedra, -2.2);
  palco.cena.add(torre);
  const chama = new THREE.Vector3(-16.2, topoPedra + 2.75, -2.2);
  fx.fogo((v) => v.copy(chama), 0.9);
  const luzFarol = new THREE.PointLight(PALETA.lanterna, 46, 30, 1.7);
  luzFarol.position.copy(chama);
  palco.cena.add(luzFarol);
  const reflexo = palco.agua.brilho(PALETA.lanterna, 0.22);
  reflexo.poe(-13.5, -0.5, 5, 4);

  // Coisas à deriva perto da abertura.
  const deriva = (arquivo, x, z, altura, mergulho) => {
    const g = normaliza(instancia(arquivo), { altura });
    palco.cena.add(g);
    flutuantes.push({ g, x, z, mergulho, fase: Math.random() * 9 });
  };
  deriva('barrel', VITRINE.x + 5.5, VITRINE.z + 4.5, 0.8, 0.42);
  deriva('crate', VITRINE.x - 7, VITRINE.z + 6, 0.55, 0.3);
  deriva('bottle', VITRINE.x + 1.5, VITRINE.z + 8.5, 0.5, 0.24);
  deriva('barrel', LADO_A_LADO ? 0.4 : 9.5, LADO_A_LADO ? 9.5 : 0.2, 0.7, 0.38);
}

function montaVitrine() {
  const poe = (def, lado, x, z, giro, escala) => {
    const nv = poeNaCena(new Navio(def, lado));
    nv.poe(VITRINE.x + x, VITRINE.z + z, true);
    nv.raiz.rotation.y = giro;
    nv.escalaVitrine = escala;
    nv.raiz.scale.setScalar(0.0001);
    vitrine.push(nv);
  };
  poe(FROTA[0], 'seu', 0, 0, 0.5, 1.45);
  poe(FROTA[1], 'seu', -7.5, 4.5, 0.75, 1.4);
  poe(FROTA[2], 'seu', 6.5, 5.5, 0.2, 1.5);
  poe(FROTA[4], 'seu', 2.5, 9, -0.4, 1.3);
  poe(FROTA[0], 'mare', -17, -19, -0.5, 1.9);
}

function mostraVitrine(ligada) {
  vitrine.forEach((nv, k) => {
    aparece(nv, ligada, { escala: nv.escalaVitrine, atraso: ligada ? 0.15 + k * 0.12 : 0, dur: ligada ? 0.9 : 0.4 });
    if (ligada) nv.acende(palco.agua, nv.lado === 'seu' ? PALETA.plancton : PALETA.medusa);
    else nv.apaga();
  });
}

function montaFrota() {
  for (const def of FROTA) {
    const nv = poeNaCena(new Navio(def, 'seu'));
    nv.poe(SEU_X, SEU_Z, true);
    nv.raiz.scale.setScalar(0.0001);
    nv.raiz.visible = false;
    nv.fogos = [];
    naviosSeus.set(def.id, nv);
  }
}

function montaCriaturas() {
  const cria = (centro, raio, vel, fase) => {
    const obj = instancia('tubarao');
    const g = normaliza(obj, { comprimento: 3.2, eixo: 'auto' });
    const giro = new THREE.Group();
    giro.add(g);
    palco.cena.add(giro);
    const mixer = new THREE.AnimationMixer(obj);
    mixer.clipAction(clipe(obj, 'swim') ?? obj.userData.clipes[0]).play();
    mixer.timeScale = 0.9;
    mixers.add(mixer);
    tubaroes.push({ giro, centro, raio, vel, ang: fase, fundo: g.userData.tamanho.y * 0.62 });
  };
  cria(new THREE.Vector3(0, 0, 0), 16.5, 0.085, 0);
  cria(VITRINE.clone(), 12.5, -0.11, 2);
}

// Tentáculo que sobe, ataca e some. É a Maré buscando o navio.
function tentaculo(x, z, { altura = 3.8, fica = 1.7 } = {}) {
  const obj = instancia('tentaculo');
  const g = normaliza(obj, { altura });
  g.position.set(x, -altura - 0.4, z);
  g.rotation.y = Math.random() * Math.PI * 2;
  palco.cena.add(g);
  const mixer = new THREE.AnimationMixer(obj);
  mixer.clipAction(clipe(obj, 'attack') ?? obj.userData.clipes[0]).play();
  mixers.add(mixer);
  palco.agua.ondula(x, z, 0.8);
  return anima({ dur: 0.75, curva: curva.chega, passo: (k) => (g.position.y = -altura - 0.4 + (altura + 0.1) * k) })
    .then(() => espera(fica))
    .then(() => {
      palco.agua.ondula(x, z, 0.6);
      return anima({ dur: 0.9, curva: curva.recua, passo: (k) => (g.position.y = -0.3 - (altura + 0.4) * k) });
    })
    .then(() => {
      palco.cena.remove(g);
      mixers.delete(mixer);
    });
}

function quadro(dt, t) {
  for (const d of dinamicos) d.atualiza(t);
  for (const m of mixers) m.update(dt);
  tabSeu.atualiza(t);
  tabMare.atualiza(t);

  for (const f of flutuantes) {
    f.g.position.set(f.x, alturaOnda(f.x, f.z, t) - f.mergulho, f.z);
    f.g.rotation.z = Math.sin(t * 0.9 + f.fase) * 0.18;
    f.g.rotation.x = Math.cos(t * 0.7 + f.fase) * 0.14;
  }
  for (const s of tubaroes) {
    s.ang += s.vel * dt;
    const x = s.centro.x + Math.cos(s.ang) * s.raio;
    const z = s.centro.z + Math.sin(s.ang) * s.raio;
    s.giro.position.set(x, alturaOnda(x, z, t) - s.fundo, z);
    s.giro.rotation.y = -s.ang + (s.vel > 0 ? 0 : Math.PI);
  }

  // O navio na mão persegue a casa debaixo do ponteiro.
  if (e.naMao && e.tela === 'posicionar') {
    const nv = naviosSeus.get(e.naMao.id);
    const a = 1 - Math.exp(-dt * 16);
    nv.raiz.position.x += (alvoNaMao.x - nv.raiz.position.x) * a;
    nv.raiz.position.z += (alvoNaMao.z - nv.raiz.position.z) * a;
    const giro = e.horiz ? 0 : Math.PI / 2;
    nv.raiz.rotation.y += (giro - nv.raiz.rotation.y) * a;
    nv.horiz = e.horiz;
  }
}

// ── Câmera ──────────────────────────────────────────────────────────

function vistaTabuleiro(cz, { elev = 57, dx = 0, dz = 0, folga = 0.6, lado = 13 } = {}) {
  const d = palco.distanciaPara(lado, elev, folga);
  const el = rad(elev);
  const alvo = new THREE.Vector3(dx, 0, cz + dz);
  const pos = new THREE.Vector3(dx, Math.sin(el) * d, cz + dz + Math.cos(el) * d);
  return { pos, alvo };
}

function aplicaCamera() {
  if (e.livre || e.tela === 'galeria') return;
  const estreita = palco.camera.aspect < 0.8;
  const larga = palco.camera.aspect > 1.25;
  const c = palco.cam;
  if (e.tela === 'abertura' || e.tela === 'modo' || e.tela === 'sala') {
    c.orbitar({ centro: VITRINE, raio: estreita ? 30 : 23, altura: estreita ? 6 : 4.4, vel: 0.04, alvoY: estreita ? 5 : 2.4, rigidez: 1.3, lado: e.tela === 'abertura' && larga ? 9 : 0 });
  } else if (e.tela === 'posicionar' || e.tela === 'cartas') {
    const v = vistaTabuleiro(SEU_Z, estreita ? { elev: 62, dz: 4.2, folga: 0.44 } : { elev: 58, dx: SEU_X + (larga ? -2.4 : 0), dz: 0.4, folga: 0.62 });
    c.fixa(v.pos, v.alvo);
  } else if (e.tela === 'batalha') {
    // Vista fixa: os dois mares na mesma tela, o adversário ao fundo e o seu perto.
    // A câmera não se mexe entre os turnos.
    const elev = LADO_A_LADO ? 60 : 66;
    const largura = LADO_A_LADO ? 27.5 : 13.5;
    const fundo = LADO_A_LADO ? 13 : 27;
    const meio = Math.tan(rad(palco.camera.fov / 2));
    const dH = (largura / 2 / (meio * palco.camera.aspect)) * 1.08;
    const dV = (fundo * Math.sin(rad(elev))) / 2 / (meio * (LADO_A_LADO ? 0.56 : 0.8));
    const d = Math.max(dH, dV);
    const dz = LADO_A_LADO ? -1.9 : 0.6;
    const v = {
      alvo: new THREE.Vector3(0, 0, dz),
      pos: new THREE.Vector3(0, Math.sin(rad(elev)) * d, dz + Math.cos(rad(elev)) * d),
    };
    c.fixa(v.pos, v.alvo, 2.2);
  } else if (e.tela === 'fim') {
    const vit = document.body.dataset.fim === 'vitoria';
    const centro = new THREE.Vector3(vit ? MARE_X : SEU_X, 0, vit ? MARE_Z : SEU_Z);
    c.orbitar({ centro, raio: estreita ? 34 : 26, altura: 7, vel: 0.07, alvoY: estreita ? 9 : 6.4, rigidez: 1.2 });
  }
}

// ── Interface ───────────────────────────────────────────────────────

function aviso(texto, { cor = '', sub = '', demora = false } = {}) {
  const el = $('#aviso');
  el.className = `mc-aviso${cor ? ` mc-aviso--${cor}` : ''}`;
  $('#aviso-texto').textContent = texto;
  $('#aviso-sub').textContent = sub;
  $('#aviso-sub').className = `mc-rotulo${cor ? ` mc-rotulo--${cor}` : ' mc-rotulo--plancton'}`;
  void el.offsetWidth;
  el.classList.add('mostra');
  if (demora) el.classList.add('demora');
}

function selo(texto, cor) {
  const el = $('#selo-turno');
  el.textContent = texto;
  el.className = `mc-selo mc-selo--${cor} mc-selo--vivo`;
}

function anota(coord, texto, classe = '') {
  const li = document.createElement('li');
  li.className = classe;
  li.innerHTML = `<span class="coord"></span><span></span>`;
  li.children[0].textContent = coord;
  li.children[1].textContent = texto;
  const ul = $('#diario');
  ul.prepend(li);
  while (ul.children.length > 3) ul.lastChild.remove();
}

function desenhaDoca() {
  $('#doca').innerHTML = FROTA.map((def) => {
    const posto = e.seuMar.navios.some((nv) => nv.def.id === def.id);
    const naMao = e.naMao?.id === def.id;
    const estado = naMao ? 'na mão' : posto ? 'no mar' : 'no cais';
    return `<li><button data-navio="${def.id}" aria-pressed="${naMao}" class="${posto ? 'posto' : ''}">
      <span class="nome">${def.nome}</span>
      <span class="casco">${'<i></i>'.repeat(def.n)}</span>
      <span class="estado mc-rotulo mc-rotulo--menor">${estado}</span></button></li>`;
  }).join('');
  $('#pronto').disabled = e.seuMar.navios.length < FROTA.length;
}

function desenhaPlacar() {
  $('#frota-sua').innerHTML = FROTA.map((def) => {
    const nv = e.seuMar.navios.find((n) => n.def.id === def.id);
    if (!nv) return '';
    const fundo = e.seuMar.aoFundo(nv);
    const casco = nv.casas.map(([i, j]) => `<i class="${nv.acertos.has(j * 10 + i) ? 'ferido' : ''}"></i>`).join('');
    return `<li class="${fundo ? 'fundo' : ''}"><span class="casco">${casco}</span><span class="nome">${def.nome}</span></li>`;
  }).join('');
  $('#frota-mare').innerHTML = FROTA.map((def) => {
    const nv = e.mareMar?.navios.find((n) => n.def.id === def.id);
    const naNevoa = e.fx.mare.pendentes.some((p) => p.r.navio === nv);
    const fundo = nv && e.mareMar.aoFundo(nv) && !naNevoa;
    return `<li class="${fundo ? 'fundo' : ''}"><span class="casco">${'<i></i>'.repeat(def.n)}</span><span class="nome">${def.nome}</span></li>`;
  }).join('');
  $('#pips-mare').innerHTML = e.cartas.mare.map((c) => `<i class="${c.usada ? 'usada' : ''}"></i>`).join('');
}

// ── Troca de tela ───────────────────────────────────────────────────

const entra = {
  abertura: () => telaDeMenu(),
  modo: () => telaDeMenu(),
  sala: () => {
    telaDeMenu();
    const ficha = ++e.partida;
    const vaga = $('#vaga-adversario');
    $('#codigo-sala').textContent = `MR·${Array.from({ length: 4 }, () => escolhe([...'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'])).join('')}`;
    vaga.classList.add('esperando');
    vaga.children[1].textContent = 'Esperando alguém abrir o link…';
    $('#sala-posicionar').disabled = true;
    $('#copiar-link span').textContent = 'Copiar link da sala';
    espera(2.8).then(() => {
      if (ficha !== e.partida || e.tela !== 'sala') return;
      e.adversario = escolhe(['Capitã Íris', 'Capitão Tomé', 'Capitã Dandara', 'Capitão Zeca']);
      vaga.classList.remove('esperando');
      vaga.children[1].textContent = `${e.adversario} subiu a bordo`;
      $('#sala-posicionar').disabled = false;
      aviso(e.adversario, { cor: 'medusa', sub: 'Entrou na sala' });
    });
  },
  posicionar: (antes) => {
    if (antes === 'cartas') {
      // Voltou da escolha das cartas: a frota fica como estava.
      tabSeu.mostra(1);
      return;
    }
    novaPartida();
    mostraVitrine(false);
    tabSeu.mostra(1);
    tabMare.mostra(0);
    pega(FROTA[0]);
  },
  cartas: () => {
    tabSeu.mostra(0.6);
    tabMare.mostra(0);
    desenhaBaralho();
  },
  batalha: () => {
    mostraVitrine(false);
    tabSeu.mostra(0.75);
    tabMare.mostra(1);
    const ficha = e.partida;
    e.mareMar = new Mar().sorteia();
    e.ia = new Adversario(e.nivel);
    e.vez = 'voce';
    e.vista = 'ataque';
    e.ocupado = true;
    limpaCartas();
    if (e.mao.length < 3) e.mao = sorteiaCartas(3);
    e.cartas = {
      voce: e.mao.map((id) => ({ id, usada: false })),
      mare: sorteiaCartas(3).map((id) => ({ id, usada: false })),
    };
    desenhaMao();
    $('#diario').innerHTML = '';
    $('#nome-adversario').textContent = e.modo === 'ia' ? 'Frota da Maré' : `Frota de ${e.adversario}`;
    $('#trocar-vista span').textContent = 'Ver minha frota';
    selo('Sua vez', 'lanterna');
    desenhaPlacar();
    anota('—', 'Frotas escondidas. O primeiro tiro é seu.');
    aviso('À batalha', { cor: 'lanterna', sub: e.modo === 'ia' ? 'Você contra a Maré' : `Você contra ${e.adversario}` });
    espera(1.4).then(() => {
      if (ficha !== e.partida) return;
      e.ocupado = false;
      desenhaMao();
    });
  },
  fim: () => {
    tabSeu.mostra(0.6);
    tabMare.mostra(0.6);
  },
  galeria: () => {
    tabSeu.mostra(0);
    tabMare.mostra(0);
    mostraVitrine(false);
    e.livre = false;
    $('[data-atalho="livre"]').setAttribute('aria-pressed', 'false');
    document.body.dataset.mira = '2';
    mostraItem(0);
  },
};

const sai = {
  posicionar: () => {
    palco.agua.limpaCasas();
    if (e.naMao) {
      aparece(naviosSeus.get(e.naMao.id), false, { dur: 0.3 });
      e.naMao = null;
    }
  },
  batalha: () => {
    limpaMira();
    $('#defender').hidden = true;
  },
  galeria: () => {
    limpaItem();
    palco.controles.autoRotate = false;
    palco.camera.clearViewOffset();
    palco.cameraLivre(false);
    document.body.dataset.mira = '0';
  },
};

function telaDeMenu() {
  e.partida++;
  tabSeu.mostra(0, 0.6);
  tabMare.mostra(0, 0.6);
  recolheBatalha();
  mostraVitrine(true);
}

function vai(tela) {
  if (tela === e.tela) return;
  const antes = e.tela;
  sai[antes]?.();
  e.tela = tela;
  document.body.dataset.tela = tela;
  for (const s of $$('.tela')) s.classList.toggle('ativa', s.dataset.tela === tela);
  entra[tela]?.(antes);
  aplicaCamera();
}

// Tira da cena tudo o que é de uma partida.
function recolheBatalha() {
  for (const f of fogosBatalha) f.apaga();
  fogosBatalha = [];
  for (const nv of naviosMare) tiraDaCena(nv);
  naviosMare = [];
  for (const nv of naviosSeus.values()) {
    nv.apaga();
    nv.afunda = 0;
    nv.sobe = 0;
    nv.fogos = [];
    if (nv.raiz.visible) aparece(nv, false, { dur: 0.3 });
  }
  tabSeu?.limpa();
  tabMare?.limpa();
  limpaCartas();
}

function novaPartida() {
  e.partida++;
  recolheBatalha();
  e.seuMar = new Mar();
  e.mareMar = null;
  e.naMao = null;
  e.horiz = true;
  e.tiros = 0;
  e.acertos = 0;
  e.rodadas = 0;
  e.ocupado = false;
}

// ── Posicionar ──────────────────────────────────────────────────────

function ancora(def, i, j) {
  const meio = Math.floor((def.n - 1) / 2);
  return e.horiz ? [clamp(i - meio, 0, 10 - def.n), j] : [i, clamp(j - meio, 0, 10 - def.n)];
}

function previa() {
  palco.agua.limpaCasas();
  if (!e.naMao) return null;
  const def = e.naMao;
  const [i, j] = e.casaSobre ?? [4, 4];
  const [i0, j0] = ancora(def, i, j);
  const ok = e.seuMar.podeColocar(def, i0, j0, e.horiz);
  tabSeu.centroNavio(i0, j0, def.n, e.horiz, alvoNaMao);
  if (e.casaSobre) {
    e.seuMar.casasDe(def.n, i0, j0, e.horiz).forEach(([a, b], k) => {
      tabSeu.mundo(a, b, tmp);
      palco.agua.casa(k, tmp.x, tmp.z, ok ? 0 : 1, 1);
    });
  }
  return { i0, j0, ok };
}

function pega(def) {
  if (e.naMao && e.naMao.id !== def.id) {
    const outro = naviosSeus.get(e.naMao.id);
    aparece(outro, false, { dur: 0.25 });
  }
  e.naMao = def;
  e.seuMar.tira(def);
  const nv = naviosSeus.get(def.id);
  nv.apaga();
  if (!nv.raiz.visible) {
    previa();
    nv.raiz.position.set(alvoNaMao.x, 0, alvoNaMao.z);
  }
  anima({ dur: 0.3, curva: curva.chega, passo: (k) => (nv.sobe = Math.max(nv.sobe, 0.55 * k)) });
  aparece(nv, true, { dur: 0.45 });
  previa();
  desenhaDoca();
}

function pousa(nv, { atraso = 0, de = 0.55 } = {}) {
  nv.sobe = de;
  return anima({
    dur: 0.55 + de * 0.06,
    atraso,
    curva: curva.quica,
    passo: (k) => (nv.sobe = de * (1 - k)),
    fim: () => {
      nv.acende(palco.agua, PALETA.plancton);
    },
  });
}

function solta() {
  const p = previa();
  if (!p || !e.casaSobre) return;
  const def = e.naMao;
  const nv = naviosSeus.get(def.id);
  if (!p.ok) {
    // Não cabe: o navio sacode e fica na mão.
    anima({ dur: 0.35, curva: curva.reta, passo: (k) => (nv.corpo.rotation.z = Math.sin(k * Math.PI * 5) * 0.12 * (1 - k)) });
    return;
  }
  e.seuMar.coloca(def, p.i0, p.j0, e.horiz);
  nv.poe(alvoNaMao.x, alvoNaMao.z, e.horiz);
  const { x, z } = alvoNaMao;
  pousa(nv);
  espera(0.2).then(() => palco.agua.ondula(x, z, 0.9));
  e.naMao = null;
  palco.agua.limpaCasas();
  const proximo = FROTA.find((d) => !e.seuMar.navios.some((n) => n.def.id === d.id));
  if (proximo) pega(proximo);
  else desenhaDoca();
}

function sorteiaFrota({ animado = true } = {}) {
  if (e.naMao) aparece(naviosSeus.get(e.naMao.id), false, { dur: 0.01 });
  e.naMao = null;
  palco.agua.limpaCasas();
  e.seuMar = new Mar().sorteia();
  e.seuMar.navios.forEach((m, k) => {
    const nv = naviosSeus.get(m.def.id);
    const c = tabSeu.centroNavio(m.i, m.j, m.def.n, m.horiz);
    nv.apaga();
    nv.poe(c.x, c.z, m.horiz);
    nv.vezAparece = (nv.vezAparece ?? 0) + 1;
    nv.raiz.visible = true;
    nv.raiz.scale.setScalar(1);
    if (animado) {
      nv.sobe = 7;
      pousa(nv, { atraso: k * 0.13, de: 7 });
      espera(k * 0.13 + 0.42).then(() => fx.respingo(c, 0.45));
    } else {
      nv.sobe = 0;
      nv.acende(palco.agua, PALETA.plancton);
    }
  });
  desenhaDoca();
}

// ── Batalha ─────────────────────────────────────────────────────────

// A vista da batalha é fixa; trocar de turno só limpa a mira.
function mudaVista() {
  palco.agua.limpaCasas();
}

function nomeDoLado(quem) {
  return quem === 'voce' ? 'Você' : e.modo === 'ia' ? 'A Maré' : e.adversario;
}

async function afundaNavio(nv, centro, n) {
  fx.bolhas(centro, n * 0.5 + 0.4, 2.8, nv.lado === 'seu' ? PALETA.plancton : PALETA.medusa);
  palco.agua.ondula(centro.x, centro.z, 1.3);
  tentaculo(centro.x + sorteio(-0.5, 0.5), centro.z + (nv.horiz ? 0.95 : 0) + sorteio(-0.2, 0.2) + (nv.horiz ? 0 : 0.2), { altura: 3.4 + n * 0.25 });
  await espera(0.5);
  await anima({ dur: 2.3, curva: curva.vaivem, passo: (k) => (nv.afunda = k) });
}

// Mostra o resultado de um tiro. `quem` é quem atirou.
async function resolve(quem, tab, i, j, r) {
  const p = tab.mundo(i, j);
  const coord = coordenada(i, j);
  const classeMare = quem === 'mare' ? ' mare' : '';

  if (r.tipo === 'agua') {
    tab.marca(i, j, MARCA.agua);
    fx.respingo(p);
    anota(coord, `${nomeDoLado(quem)} atirou na água.`, classeMare.trim());
    await espera(0.75);
    return;
  }

  const def = r.navio.def;
  if (quem === 'voce') e.acertos++;

  if (r.tipo === 'acerto') {
    tab.marca(i, j, MARCA.acerto);
    if (quem === 'voce') {
      p.y = 0.25;
      fx.explosao(p);
      const { x, z } = p;
      const fogo = fx.fogo((v) => v.set(x, alturaOnda(x, z, palco.tempo) + 0.12, z), 0.7);
      fogo.casa = j * 10 + i;
      fogosBatalha.push(fogo);
      anota(coord, 'Você acertou alguma coisa.', 'acerto');
      aviso('Acertou', { cor: 'lanterna', sub: coord });
    } else {
      const nv = naviosSeus.get(def.id);
      fx.explosao(nv.conves(r.k));
      const fogo = fx.fogo((v) => nv.conves(r.k, v), 0.75);
      nv.fogos.push(fogo);
      fogosBatalha.push(fogo);
      anima({ dur: 0.5, curva: curva.reta, passo: (k) => (nv.corpo.rotation.z = Math.sin(k * Math.PI * 4) * 0.1 * (1 - k)) });
      anota(coord, `${nomeDoLado(quem)} acertou sua ${def.nome}.`, `acerto${classeMare}`);
      aviso(`${def.nome} atingida`, { cor: 'brasa', sub: coord });
    }
    desenhaPlacar();
    await espera(1.05);
    return;
  }

  // Navio ao fundo.
  for (const [a, b] of r.navio.casas) tab.marca(a, b, MARCA.fundo);
  const centro = tab.centroNavio(r.navio.i, r.navio.j, def.n, r.navio.horiz);
  if (quem === 'voce') {
    p.y = 0.3;
    fx.explosao(p, 1.4);
    const casas = new Set(r.navio.casas.map(([a, b]) => b * 10 + a));
    fogosBatalha = fogosBatalha.filter((f) => {
      if (!casas.has(f.casa)) return true;
      f.apaga();
      return false;
    });
    const nv = poeNaCena(new Navio(def, 'mare'));
    nv.poe(centro.x, centro.z, r.navio.horiz);
    nv.raiz.scale.setScalar(0.0001);
    nv.acende(palco.agua, PALETA.medusa);
    naviosMare.push(nv);
    aparece(nv, true, { dur: 0.6 });
    const fogo = fx.fogo((v) => nv.conves(r.k, v), 0.9);
    fogosBatalha.push(fogo);
    anota(coord, `${def.nome} adversária ao fundo.`, 'acerto');
    aviso(`${def.nome} ao fundo`, { cor: 'plancton', sub: 'Você afundou', demora: true });
    desenhaPlacar();
    await espera(0.7);
    await afundaNavio(nv, centro, def.n);
    espera(1.5).then(() => fogo.apaga());
  } else {
    const nv = naviosSeus.get(def.id);
    fx.explosao(nv.conves(r.k), 1.4);
    anota(coord, `${nomeDoLado(quem)} afundou sua ${def.nome}.`, `acerto${classeMare}`);
    aviso(`Perdemos a ${def.nome}`, { cor: 'brasa', sub: `${nomeDoLado(quem)} afundou`, demora: true });
    desenhaPlacar();
    await espera(0.5);
    await afundaNavio(nv, centro, def.n);
    for (const f of nv.fogos.splice(1)) f.apaga();
  }
  await espera(0.5);
}

// ── Cartas de poder ─────────────────────────────────────────────────
// Protótipo: tudo resolvido aqui no navegador. No jogo de verdade o servidor
// resolve cada carta e só manda a cada lado o que ele pode saber.

const outro = (quem) => (quem === 'voce' ? 'mare' : 'voce');
const marDe = (lado) => (lado === 'voce' ? e.seuMar : e.mareMar);
const tabDe = (lado) => (lado === 'voce' ? tabSeu : tabMare);
const bocaDe = (lado) =>
  lado === 'voce' ? new THREE.Vector3(SEU_X * 0.6, 1.2, SEU_Z * 0.6) : new THREE.Vector3(MARE_X * 0.6, 1.2, MARE_Z * 0.6);
const temCarta = (lado, id) => !e.fx[lado].travado && e.cartas[lado].some((c) => c.id === id && !c.usada);
const acertou = (r) => r.tipo === 'acerto' || r.tipo === 'fundo';

function gastaCarta(lado, id) {
  const c = e.cartas[lado].find((x) => x.id === id && !x.usada);
  if (c) c.usada = true;
  desenhaMao();
  desenhaPlacar();
}

function htmlCarta(c) {
  return `<svg viewBox="0 0 24 24">${c.icone}</svg><span class="tipo">${TIPOS[c.tipo].nome}</span><span class="nome">${c.nome}</span><span class="texto">${c.texto}</span><span class="custo">${c.reacao ? 'reação' : c.gasta ? 'gasta o turno' : 'não gasta o turno'}</span>`;
}

function desenhaMao() {
  const minhaVez = e.vez === 'voce' && !e.ocupado;
  const mao = $('#mao');
  mao.classList.toggle('mao--cheia', e.cartas.voce.length > 3);
  mao.innerHTML = e.cartas.voce
    .map(({ id, usada }) => {
      const c = dadosCarta(id);
      const classes = ['poder', `poder--${TIPOS[c.tipo].cor}`];
      if (usada) classes.push('usada');
      else if (e.fx.voce.travado > 0) classes.push('travada');
      if (!minhaVez || (e.cartaNoTurno && !c.reacao)) classes.push('espera');
      return `<button class="${classes.join(' ')}" data-carta="${id}" aria-pressed="${e.carta === id}" ${usada ? 'disabled' : ''}>${htmlCarta(c)}</button>`;
    })
    .join('');
  dica();
}

function dica(texto) {
  const el = $('#dica-carta');
  const c = e.carta && dadosCarta(e.carta);
  if (texto) el.textContent = texto;
  else if (!c) el.textContent = '';
  else if (c.id === 'salva') el.textContent = `Escolha três casas · ${e.selecao.length} de 3`;
  else if (c.gira) el.innerHTML = `${c.dica} <button class="mc-botao mc-botao--fantasma mc-botao--pequeno" id="gira-carta">Girar</button>`;
  else el.textContent = c.dica;
}

function desenhaBaralho() {
  $('#baralho').innerHTML = CARTAS.map(
    (c) => `<button class="poder poder--${TIPOS[c.tipo].cor}" data-escolhe="${c.id}" aria-pressed="${e.mao.includes(c.id)}">${htmlCarta(c)}</button>`,
  ).join('');
  const falta = 3 - e.mao.length;
  $('#cartas-pronto').disabled = falta > 0;
  $('#cartas-pronto span').textContent = falta > 0 ? `Falta${falta > 1 ? 'm' : ''} ${falta}` : 'À batalha';
}

function escolheNoBaralho(id) {
  if (e.mao.includes(id)) e.mao = e.mao.filter((x) => x !== id);
  else {
    // Uma carta por tipo: a nova troca a do mesmo tipo.
    const tipo = dadosCarta(id).tipo;
    e.mao = e.mao.filter((x) => dadosCarta(x).tipo !== tipo);
    if (e.mao.length === 3) e.mao.shift();
    e.mao.push(id);
  }
  desenhaBaralho();
}

// Desfaz tudo o que as cartas puseram na cena e zera os efeitos.
function limpaCartas() {
  for (const lado of ['voce', 'mare']) {
    e.fx[lado].luzNevoa?.apaga();
    tiraIsca(e.fx[lado].isca);
    e.fx[lado] = efeitosNovos();
  }
  e.carta = null;
  e.selecao = [];
  e.defesa = null;
  e.arpao = 0;
  e.cartaNoTurno = false;
  $('#defender').hidden = true;
}

// Mira da batalha: acende as casas que o tiro (ou a carta) vai cobrir.
function miraBatalha(p) {
  if (e.vez !== 'voce' || e.ocupado) return;
  palco.agua.limpaCasas();
  let k = 0;
  for (const [a, b] of e.selecao) {
    tabMare.mundo(a, b, tmp);
    palco.agua.casa(k++, tmp.x, tmp.z, 1, 1);
  }
  e.casaSobre = null;
  const c = e.carta && dadosCarta(e.carta);
  const tab = c?.noSeu ? tabSeu : tabMare;
  const casa = p ? tab.casa(p.x, p.z) : null;
  if (!casa) return;
  const [i, j] = casa;
  const casas = forma(e.carta, i, j, e.horiz);
  let vale = !e.mareMar.jaAtirou(i, j);
  if (c?.noSeu) vale = !e.seuMar.navioEm(i, j) && !e.seuMar.jaAtirou(i, j);
  else if (e.carta === 'sonar') vale = true;
  else if (e.carta === 'linha') vale = casas.some(([a, b]) => !e.mareMar.jaAtirou(a, b));
  else if (e.carta === 'salva') vale = vale && !e.selecao.some(([a, b]) => a === i && b === j);
  if (!vale) return;
  e.casaSobre = casa;
  const cor = !c ? 2 : c.tipo === 'ataque' ? 1 : c.tipo === 'defesa' ? 0 : 2;
  for (const [a, b] of casas) {
    tab.mundo(a, b, tmp);
    palco.agua.casa(k++, tmp.x, tmp.z, cor, 1);
  }
}

function limpaMira() {
  palco.agua.limpaCasas();
  e.casaSobre = null;
  document.body.dataset.mira = '0';
}

// Pista de carta numa casa ainda sem tiro: "vazio" ou "pode ter navio".
function pista(tab, mar, casas, marca) {
  for (const [a, b] of casas) {
    if (mar.jaAtirou(a, b)) continue;
    const atual = tab.marcaEm(a, b);
    if (atual === MARCA.nada || atual === MARCA.vazio || atual === MARCA.talvez) tab.marca(a, b, marca);
  }
}

// ── Defesa (Casco reforçado) ────────────────────────────────────────

function abreDefesa() {
  e.defesa = { apertou: false };
  $('#defender').hidden = false;
}

function fechaDefesa() {
  const apertou = !!e.defesa?.apertou;
  e.defesa = null;
  $('#defender').hidden = true;
  return apertou;
}

function defende() {
  if (!e.defesa || e.defesa.apertou) return;
  e.defesa.apertou = true;
  $('#defender').hidden = true;
}

// ── Isca e névoa ────────────────────────────────────────────────────

function plantaIsca(lado, i, j) {
  const isca = { i, j, atingida: false, revelada: false, resta: 0, modelo: null, fogo: null };
  if (lado === 'voce') {
    const p = tabSeu.mundo(i, j);
    const g = normaliza(instancia('barrel'), { altura: 0.8 });
    palco.cena.add(g);
    isca.modelo = { g, x: p.x, z: p.z, mergulho: 0.3, fase: Math.random() * 9 };
    flutuantes.push(isca.modelo);
    fx.respingo(p, 0.5);
  }
  e.fx[lado].isca = isca;
}

function tiraIsca(isca) {
  isca?.fogo?.apaga();
  if (!isca?.modelo) return;
  palco.cena.remove(isca.modelo.g);
  const k = flutuantes.indexOf(isca.modelo);
  if (k >= 0) flutuantes.splice(k, 1);
  isca.modelo = null;
}

// Depois de dois tiros de quem mordeu, a isca se revela.
async function contaIsca(quem, lado) {
  const isca = e.fx[lado].isca;
  if (!isca?.atingida || isca.revelada) return;
  if (--isca.resta > 0) return;
  isca.revelada = true;
  tiraIsca(isca);
  tabDe(lado).marca(isca.i, isca.j, MARCA.agua);
  const coord = coordenada(isca.i, isca.j);
  if (quem === 'mare') {
    e.ia.esquece(isca.i, isca.j);
    anota(coord, `${nomeDoLado('mare')} descobriu a isca.`, 'mare');
  } else {
    anota(coord, 'Era uma isca.');
    aviso('Era isca', { cor: 'medusa', sub: coord });
  }
  await espera(0.8);
}

function poeNevoa(lado) {
  const ef = e.fx[lado];
  const tab = tabDe(lado);
  ef.nevoa = 2;
  ef.luzNevoa?.apaga();
  const luz = (ef.luzNevoa = palco.agua.brilho(PALETA.lua, 0));
  luz.poe(tab.cx, tab.cz, 6.4, 6.4);
  anima({ dur: 1.2, passo: (k) => luz.forca(0.34 * k) });
  fx.bolhas(new THREE.Vector3(tab.cx, 0, tab.cz), 5, 1.6, PALETA.lua);
}

async function levantaNevoa(lado) {
  const ficha = e.partida;
  const ef = e.fx[lado];
  const luz = ef.luzNevoa;
  ef.luzNevoa = null;
  if (luz) anima({ dur: 0.8, passo: (k) => luz.forca(0.34 * (1 - k)), fim: () => luz.apaga() });
  const pendentes = ef.pendentes.splice(0);
  aviso('A névoa abriu', { cor: lado === 'voce' ? 'plancton' : 'medusa' });
  await espera(0.8);
  for (const { i, j, r } of pendentes) {
    if (ficha !== e.partida) return;
    if (lado === 'mare') await resolve('voce', tabMare, i, j, r);
    else e.ia.informa(i, j, r);
  }
  desenhaPlacar();
}

// ── Efeitos visuais das cartas ──────────────────────────────────────

async function efeitoSonar(tab, casas) {
  const [ci, cj] = casas[Math.floor(casas.length / 2)];
  const p = tab.mundo(ci, cj);
  palco.agua.limpaCasas();
  casas.forEach(([a, b], k) => {
    tab.mundo(a, b, tmp);
    palco.agua.casa(k, tmp.x, tmp.z, 0, 1);
  });
  for (let k = 0; k < 3; k++) {
    palco.agua.ondula(p.x, p.z, 0.75);
    await espera(0.3);
  }
  palco.agua.limpaCasas();
}

// Uma luz que varre a faixa de ponta a ponta.
async function efeitoFaixa(tab, casas) {
  const a = tab.mundo(casas[0][0], casas[0][1]);
  const b = tab.mundo(casas[casas.length - 1][0], casas[casas.length - 1][1]);
  const luz = palco.agua.brilho(PALETA.lanterna, 0.7);
  await anima({ dur: 1.1, curva: curva.vaivem, passo: (k) => luz.poe(a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k, 1.8, 1.8) });
  luz.apaga();
}

function ondaGrande() {
  for (let k = 0; k < 6; k++) {
    espera(k * 0.12).then(() => {
      const t = k / 5;
      palco.agua.ondula(SEU_X + (MARE_X - SEU_X) * t + sorteio(-2, 2), SEU_Z + (MARE_Z - SEU_Z) * t + sorteio(-2, 2), 1.1);
    });
  }
}

function travar(lado) {
  e.fx[lado].travado = 3;
  const tab = tabDe(lado);
  for (const dx of [-5.7, 5.7]) tentaculo(tab.cx + dx, tab.cz + sorteio(-3, 3), { altura: 3.6, fica: 1.4 });
  aviso(lado === 'voce' ? 'Suas cartas travadas' : 'Cartas travadas', { cor: 'medusa', sub: 'Por três turnos' });
  desenhaMao();
}

const maiorVivo = (mar) => mar.navios.filter((nv) => !mar.aoFundo(nv)).sort((a, b) => b.def.n - a.def.n)[0];

function casaDeNavio(mar) {
  const casas = [];
  for (const nv of mar.navios) {
    if (mar.aoFundo(nv)) continue;
    for (const [a, b] of nv.casas) if (!mar.jaAtirou(a, b)) casas.push([a, b]);
  }
  return casas.length ? escolhe(casas) : null;
}

// ── Tiro ────────────────────────────────────────────────────────────

// Um tiro de `quem`, passando pelas cartas de defesa do outro lado.
// Devolve o que o atirador fica sabendo.
async function tiro(quem, i, j, { dur = 0.8 } = {}) {
  const ficha = e.partida;
  const lado = outro(quem);
  const mar = marDe(lado);
  const tab = tabDe(lado);
  const ef = e.fx[lado];
  if (mar.jaAtirou(i, j)) return { tipo: 'repetido' };
  if (quem === 'voce') e.tiros++;
  const coord = coordenada(i, j);
  const p = tab.mundo(i, j);
  p.y = 0.1;

  let defendeu = false;
  if (quem === 'mare') {
    // A casa visada acende enquanto a bala voa: é a janela para defender.
    const janela = temCarta('voce', 'casco');
    palco.agua.casa(13, p.x, p.z, 3, 1);
    if (janela) abreDefesa();
    await fx.tiro(bocaDe(quem), p, { dur: janela ? 1.7 : dur, altura: janela ? 8 : 6 });
    palco.agua.casa(13, 0, 0, 0, 0);
    if (janela) defendeu = fechaDefesa();
  } else {
    await fx.tiro(bocaDe(quem), p, { dur, altura: 6 });
    defendeu = !!mar.navioEm(i, j) && temCarta('mare', 'casco') && Math.random() < 0.6;
  }
  if (ficha !== e.partida) return { tipo: 'fim' };

  if (defendeu) {
    gastaCarta(lado, 'casco');
    tab.marca(i, j, MARCA.defendido);
    fx.luzRapida(p, PALETA.lanterna, 90, 0.7);
    palco.agua.ondula(p.x, p.z, 1.1);
    fx.festa(new THREE.Vector3(p.x, 0.9, p.z), PALETA.lanterna);
    anota(coord, quem === 'voce' ? `${nomeDoLado('mare')} defendeu o tiro.` : 'Você defendeu o tiro.', quem === 'mare' ? 'mare' : '');
    aviso('Defendido', { cor: 'lanterna', sub: quem === 'voce' ? `Casco reforçado · ${coord}` : 'Casco reforçado' });
    await espera(0.9);
    return { tipo: 'defendido' };
  }

  const isca = ef.isca;
  if (isca && !isca.atingida && isca.i === i && isca.j === j) {
    mar.tiros.set(j * 10 + i, 'isca');
    isca.atingida = true;
    isca.resta = 2;
    p.y = 0.25;
    fx.explosao(p);
    tab.marca(i, j, MARCA.acerto);
    const { x, z } = p;
    isca.fogo = fx.fogo((v) => v.set(x, alturaOnda(x, z, palco.tempo) + 0.3, z), 0.7);
    if (quem === 'voce') {
      anota(coord, 'Você acertou alguma coisa.', 'acerto');
      aviso('Acertou', { cor: 'lanterna', sub: coord });
    } else {
      anota(coord, `${nomeDoLado('mare')} mordeu a isca.`, 'mare');
      aviso('Mordeu a isca', { cor: 'plancton', sub: coord });
    }
    await espera(1);
    return { tipo: 'acerto', falso: true };
  }

  const r = mar.recebeTiro(i, j);
  if (ef.nevoa > 0 && !mar.todosAoFundo()) {
    ef.pendentes.push({ i, j, r });
    if (quem === 'voce') {
      tab.marca(i, j, MARCA.nevoa);
      fx.respingo(p, 0.6);
      anota(coord, 'Tiro na névoa. Resultado escondido.');
      await espera(0.6);
    } else {
      await resolve(quem, tab, i, j, r);
    }
    await contaIsca(quem, lado);
    return { tipo: 'nevoa' };
  }
  await resolve(quem, tab, i, j, r);
  await contaIsca(quem, lado);
  return r;
}

async function tiroVoce(i, j, opcoes) {
  const r = await tiro('voce', i, j, opcoes);
  if (e.arpao > 0) {
    if (acertou(r)) {
      e.arpao--;
      e.fx.voce.extra++;
    } else {
      e.arpao = 0;
    }
  }
  return r;
}

async function tiroMare(i, j, opcoes) {
  const r = await tiro('mare', i, j, opcoes);
  if (r.tipo === 'defendido') {
    if (Math.random() < 0.6) e.ia.pista([[i, j]]);
  } else if (r.tipo === 'nevoa') e.ia.marca(i, j);
  else if (r.tipo === 'agua' || acertou(r)) e.ia.informa(i, j, r);
  return r;
}

async function fimDoTurno(quem) {
  const rival = outro(quem);
  if (e.fx[rival].nevoa > 0 && --e.fx[rival].nevoa === 0) await levantaNevoa(rival);
  const eu = e.fx[quem];
  if (eu.travado > 0 && --eu.travado === 0 && quem === 'voce') dica('Cartas livres de novo.');
}

// ── Sua vez ─────────────────────────────────────────────────────────

// Roda uma ação sua. Se ela gasta o turno, passa a vez no fim.
async function jogada(acao, { gasta = true } = {}) {
  const ficha = e.partida;
  e.ocupado = true;
  e.carta = null;
  e.selecao = [];
  limpaMira();
  desenhaMao();
  await acao();
  if (ficha !== e.partida) return;
  if (e.mareMar.todosAoFundo()) return termina('vitoria');
  if (gasta) {
    await fimDoTurno('voce');
    if (ficha !== e.partida) return;
    if (e.fx.voce.extra <= 0) return turnoMare();
    e.fx.voce.extra--;
    selo('Sua vez · de novo', 'lanterna');
  }
  e.ocupado = false;
  desenhaMao();
}

function usaCarta(id) {
  if (e.tela !== 'batalha' || e.vez !== 'voce' || e.ocupado) return;
  if (!e.cartas.voce.some((c) => c.id === id && !c.usada)) return;
  if (e.fx.voce.travado > 0) return dica('Cartas travadas pelo tentáculo.');
  const c = dadosCarta(id);
  if (c.reacao) return dica(c.dica);
  if (e.carta === id) {
    e.carta = null;
    e.selecao = [];
    limpaMira();
    return desenhaMao();
  }
  if (e.cartaNoTurno) return dica('Só uma carta por turno.');
  if (c.mira) {
    e.carta = id;
    e.selecao = [];
    limpaMira();
    return desenhaMao();
  }
  joga(id);
  if (id === 'farol') {
    return jogada(async () => {
      const casa = casaDeNavio(e.mareMar);
      if (!casa) return;
      const p = tabMare.mundo(casa[0], casa[1]);
      tabMare.marca(casa[0], casa[1], MARCA.revelado);
      fx.luzRapida(p, PALETA.lanterna, 110, 0.9);
      palco.agua.ondula(p.x, p.z, 0.9);
      anota(coordenada(casa[0], casa[1]), 'O farol mostrou um casco.');
      aviso('Casco à vista', { cor: 'lanterna', sub: `Farol · ${coordenada(casa[0], casa[1])}` });
      await espera(1);
    });
  }
  return jogada(
    async () => {
      if (id === 'nevoa') {
        poeNevoa('voce');
        aviso('Névoa', { cor: 'plancton', sub: 'Dois turnos às cegas para o adversário' });
        await espera(0.9);
      } else if (id === 'gaivota') {
        const nv = maiorVivo(e.mareMar);
        if (!nv) return;
        const casas = faixa(nv);
        await efeitoFaixa(tabMare, casas);
        pista(tabMare, e.mareMar, casas, MARCA.talvez);
        aviso(`${nv.def.nome} na faixa`, { cor: 'lanterna', sub: 'Gaivota' });
        await espera(0.6);
      } else if (id === 'tentaculo') {
        travar('mare');
        await espera(1);
      } else if (id === 'ressaca') {
        e.fx.voce.extra++;
        ondaGrande();
        aviso('Ressaca', { cor: 'medusa', sub: 'Dois tiros neste turno' });
        await espera(0.8);
      }
    },
    { gasta: false },
  );
}

// Marca a carta como usada neste turno.
function joga(id) {
  e.cartaNoTurno = true;
  gastaCarta('voce', id);
  anota('✦', `Você jogou ${dadosCarta(id).nome}.`);
}

function cliqueBatalha() {
  if (!e.casaSobre || e.vez !== 'voce' || e.ocupado) return;
  const [i, j] = e.casaSobre;
  const id = e.carta;
  if (!id) return jogada(() => tiroVoce(i, j));

  if (id === 'salva') {
    e.selecao.push([i, j]);
    if (e.selecao.length < 3) {
      miraBatalha(null);
      return dica();
    }
    const casas = e.selecao.slice();
    joga(id);
    return jogada(async () => {
      for (const [a, b] of casas) {
        if (e.mareMar.todosAoFundo()) break;
        await tiroVoce(a, b, { dur: 0.55 });
      }
    });
  }

  const casas = forma(id, i, j, e.horiz);
  joga(id);
  if (id === 'linha') {
    return jogada(async () => {
      for (const [a, b] of casas) {
        if (e.mareMar.todosAoFundo()) break;
        await tiroVoce(a, b, { dur: 0.55 });
      }
    });
  }
  if (id === 'arpao') {
    e.arpao = 2;
    return jogada(() => tiroVoce(i, j));
  }
  if (id === 'carga') {
    return jogada(async () => {
      await tiroVoce(i, j);
      if (e.mareMar.todosAoFundo()) return;
      const bracos = casas.slice(1).filter(([a, b]) => !e.mareMar.jaAtirou(a, b));
      const n = bracos.filter(([a, b]) => e.mareMar.navioEm(a, b)).length;
      const p = tabMare.mundo(i, j);
      fx.bolhas(p, 1.6, 1.2, PALETA.lanterna);
      palco.agua.ondula(p.x, p.z, 1.3);
      pista(tabMare, e.mareMar, bracos, n ? MARCA.talvez : MARCA.vazio);
      anota(coordenada(i, j), n ? `Carga: ${n} casco${n > 1 ? 's' : ''} na cruz.` : 'Carga: nada na cruz.');
      aviso(n ? `${n} na cruz` : 'Nada na cruz', { cor: n ? 'lanterna' : 'plancton', sub: 'Carga de profundidade' });
      await espera(0.9);
    });
  }
  if (id === 'sonar') {
    return jogada(
      async () => {
        const tem = casas.some(([a, b]) => e.mareMar.navioEm(a, b) && !e.mareMar.jaAtirou(a, b));
        await efeitoSonar(tabMare, casas);
        pista(tabMare, e.mareMar, casas, tem ? MARCA.talvez : MARCA.vazio);
        const coord = coordenada(casas[4][0], casas[4][1]);
        anota(coord, tem ? 'Sonar: há navio na área.' : 'Sonar: só água na área.');
        aviso(tem ? 'Tem navio' : 'Só água', { cor: tem ? 'lanterna' : 'plancton', sub: `Sonar · ${coord}` });
        await espera(0.7);
      },
      { gasta: false },
    );
  }
  if (id === 'isca') {
    return jogada(
      async () => {
        plantaIsca('voce', i, j);
        aviso('Isca na água', { cor: 'plancton', sub: coordenada(i, j) });
        await espera(0.6);
      },
      { gasta: false },
    );
  }
}

// ── Vez do adversário ───────────────────────────────────────────────

function escolheCartaMare() {
  if (e.fx.mare.travado > 0) return null;
  const livres = e.cartas.mare.filter((c) => !c.usada && c.id !== 'casco');
  if (!livres.length) return null;
  if (e.forcaCartaMare) {
    e.forcaCartaMare = false;
    return escolhe(livres).id;
  }
  return e.rodadas >= 1 && Math.random() < 0.3 ? escolhe(livres).id : null;
}

async function jogadaMare() {
  const ficha = e.partida;
  const acabou = () => ficha !== e.partida || e.seuMar.todosAoFundo();
  const nome = nomeDoLado('mare');
  const id = escolheCartaMare();
  let arpao = 0;

  if (id) {
    const c = dadosCarta(id);
    gastaCarta('mare', id);
    // A isca é jogada virada: você só sabe que uma carta saiu.
    aviso(id === 'isca' ? 'Carta virada' : c.nome, { cor: 'medusa', sub: `${nome} jogou` });
    anota('✦', id === 'isca' ? `${nome} jogou uma carta virada.` : `${nome} jogou ${c.nome}.`, 'mare');
    await espera(1);
    if (acabou()) return;

    if (id === 'salva') {
      for (let k = 0; k < 3 && !acabou(); k++) {
        const [a, b] = e.ia.escolhe();
        await tiroMare(a, b, { dur: 0.6 });
      }
      return;
    }
    if (id === 'linha') {
      const [a, b] = e.ia.escolhe();
      for (const [x, y] of forma('linha', a, b, Math.random() < 0.5)) {
        if (acabou()) return;
        if (!e.seuMar.jaAtirou(x, y)) await tiroMare(x, y, { dur: 0.55 });
      }
      return;
    }
    if (id === 'carga') {
      const [a, b] = e.ia.escolhe();
      await tiroMare(a, b);
      if (acabou()) return;
      const bracos = forma('carga', a, b).slice(1).filter(([x, y]) => !e.seuMar.jaAtirou(x, y));
      const n = bracos.filter(([x, y]) => e.seuMar.navioEm(x, y)).length;
      const p = tabSeu.mundo(a, b);
      fx.bolhas(p, 1.6, 1.2, PALETA.medusa);
      palco.agua.ondula(p.x, p.z, 1.3);
      if (n) e.ia.pista(bracos);
      else for (const [x, y] of bracos) e.ia.marca(x, y);
      await espera(0.8);
      return;
    }
    if (id === 'farol') {
      const casa = casaDeNavio(e.seuMar);
      if (casa) {
        const p = tabSeu.mundo(casa[0], casa[1]);
        e.ia.pista([casa]);
        palco.agua.casa(12, p.x, p.z, 2, 1);
        fx.luzRapida(p, PALETA.lanterna, 110, 0.9);
        palco.agua.ondula(p.x, p.z, 0.9);
        anota(coordenada(casa[0], casa[1]), `O farol mostrou seu casco a ${nome}.`, 'mare');
        await espera(1.1);
        palco.agua.casa(12, 0, 0, 0, 0);
      }
      return; // o farol gasta o turno
    }
    if (id === 'arpao') arpao = 2;
    if (id === 'sonar') {
      const [a, b] = e.ia.escolhe();
      const casas = forma('sonar', a, b);
      await efeitoSonar(tabSeu, casas);
      if (casas.some(([x, y]) => e.seuMar.navioEm(x, y) && !e.seuMar.jaAtirou(x, y))) e.ia.pista(casas);
      else for (const [x, y] of casas) e.ia.marca(x, y);
    }
    if (id === 'gaivota') {
      const nv = maiorVivo(e.seuMar);
      if (nv) {
        const casas = faixa(nv);
        await efeitoFaixa(tabSeu, casas);
        e.ia.pista(casas.sort(() => Math.random() - 0.5).slice(0, 7));
      }
    }
    if (id === 'nevoa') {
      poeNevoa('mare');
      await espera(0.8);
    }
    if (id === 'isca') {
      const livres = [];
      for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) if (!e.mareMar.navioEm(i, j) && !e.mareMar.jaAtirou(i, j)) livres.push([i, j]);
      if (livres.length) plantaIsca('mare', ...escolhe(livres));
    }
    if (id === 'tentaculo') {
      travar('voce');
      await espera(1);
    }
    if (id === 'ressaca') {
      e.fx.mare.extra++;
      ondaGrande();
      await espera(0.6);
    }
    if (acabou()) return;
  }

  let r = await tiroMare(...e.ia.escolhe());
  while (arpao-- > 0 && acertou(r) && !acabou()) r = await tiroMare(...e.ia.escolhe());
}

async function turnoMare() {
  const ficha = e.partida;
  e.vez = 'mare';
  e.arpao = 0;
  selo(e.modo === 'ia' ? 'Vez da Maré' : `Vez de ${e.adversario}`, 'medusa');
  desenhaMao();
  await espera(0.6);
  for (;;) {
    if (ficha !== e.partida) return;
    await jogadaMare();
    if (ficha !== e.partida) return;
    if (e.seuMar.todosAoFundo()) return termina('derrota');
    await fimDoTurno('mare');
    if (ficha !== e.partida) return;
    if (e.fx.mare.extra <= 0) break;
    e.fx.mare.extra--;
    await espera(0.4);
  }
  e.rodadas++;
  e.vez = 'voce';
  e.cartaNoTurno = false;
  selo('Sua vez', 'lanterna');
  await espera(0.15);
  if (ficha !== e.partida) return;
  e.ocupado = false;
  desenhaMao();
}

async function termina(resultado, { jaJa = false } = {}) {
  const ficha = e.partida;
  e.ocupado = true;
  if (!jaJa) await espera(1.3);
  if (ficha !== e.partida) return;
  const vitoria = resultado === 'vitoria';
  const quem = e.modo === 'ia' ? 'da Maré' : `de ${e.adversario}`;
  document.body.dataset.fim = resultado;
  $('#fim-rotulo').textContent = vitoria ? 'Fim da batalha · vitória' : 'Fim da batalha · derrota';
  $('#fim-rotulo').className = `mc-rotulo ${vitoria ? 'mc-rotulo--plancton' : 'mc-rotulo--medusa'}`;
  $('#fim-titulo').textContent = vitoria ? 'Maré baixa' : 'Maré cheia';
  $('#fim-texto').textContent = vitoria
    ? `A frota ${quem} dorme no fundo. O mar é seu até a próxima lua.`
    : `${nomeDoLado('mare')} levou seus cinco navios. O mar sempre volta; você também pode.`;
  $('#st-tiros').textContent = e.tiros;
  $('#st-acertos').textContent = e.acertos;
  $('#st-pontaria').textContent = `${e.tiros ? Math.round((e.acertos / e.tiros) * 100) : 0}%`;
  $('#st-rodadas').textContent = Math.max(e.rodadas, e.tiros ? 1 : 0);
  vai('fim');
  while (ficha === e.partida && e.tela === 'fim') {
    if (vitoria) {
      fx.festa(new THREE.Vector3(MARE_X + sorteio(-6, 6), sorteio(4, 8), MARE_Z + sorteio(-5, 5)), Math.random() < 0.3 ? PALETA.lanterna : PALETA.plancton);
    } else {
      tentaculo(SEU_X + sorteio(-5, 5), SEU_Z + sorteio(-5, 5), { altura: sorteio(3, 5), fica: 1.2 });
    }
    await espera(vitoria ? 0.65 : 1.4);
  }
}

// Garante uma partida em andamento, para os atalhos do protótipo.
function garanteBatalha() {
  if (e.tela === 'batalha' && e.mareMar) return;
  if (e.tela !== 'posicionar' && e.tela !== 'cartas') {
    novaPartida();
    mostraVitrine(false);
    tabSeu.mostra(1);
  }
  if (e.seuMar.navios.length < FROTA.length) sorteiaFrota({ animado: false });
  vai('batalha');
}

// ── Estaleiro ───────────────────────────────────────────────────────

const KENNEY = 'Pirate Kit · Kenney · CC0';
const QUATERNIUS = 'Quaternius · CC0 · via Poly Pizza';

function itemNavio(def, lado) {
  return () => {
    const nv = poeNaCena(new Navio(def, lado));
    nv.poe(ESTALEIRO.x, ESTALEIRO.z, true);
    nv.raiz.scale.setScalar(1.6);
    nv.acende(palco.agua, lado === 'seu' ? PALETA.plancton : PALETA.medusa);
    return { raio: def.n * 1.25 + 2.4, alvoY: def.n >= 3 ? def.n * 0.5 + 0.2 : 0.7, libera: () => tiraDaCena(nv) };
  };
}

// Os clipes vêm com o nome da armação repetido; fica só o gesto, em português.
const GESTOS = { attack2: 'Ataque 2', attack: 'Ataque', idle: 'Parado', poke: 'Cutucada', swim: 'Nado' };
function nomeClipe(c) {
  const achado = c.name.match(/(Attack2|Attack|Idle|Poke|Swim)/i)?.[1];
  return achado ? GESTOS[achado.toLowerCase()] : c.name.split('|').pop();
}

function itemCriatura(arquivo, { altura, comprimento, y = 0, raio = 4, alvoY = 1 }) {
  return () => {
    const obj = instancia(arquivo);
    const g = normaliza(obj, altura ? { altura } : { comprimento, eixo: 'auto' });
    g.position.set(ESTALEIRO.x, y, ESTALEIRO.z);
    palco.cena.add(g);
    const mixer = new THREE.AnimationMixer(obj);
    mixers.add(mixer);
    let atual = null;
    const toca = (c) => {
      atual?.fadeOut(0.25);
      atual = mixer.clipAction(c).reset().fadeIn(0.25).play();
    };
    toca(obj.userData.clipes[0]);
    const clipes = obj.userData.clipes.map((c) => ({ nome: nomeClipe(c), toca: () => toca(c) }));
    return {
      raio,
      alvoY,
      clipes,
      libera: () => {
        palco.cena.remove(g);
        mixers.delete(mixer);
      },
    };
  };
}

function itemCenario(arquivos, raio, alvoY = 1.4) {
  return () => {
    const grupo = new THREE.Group();
    let y = 0;
    for (const [arquivo, medida] of arquivos) {
      const g = normaliza(instancia(arquivo), medida);
      g.position.y = y;
      y += g.userData.tamanho.y * 0.72;
      grupo.add(g);
    }
    grupo.position.set(ESTALEIRO.x, -0.25, ESTALEIRO.z);
    palco.cena.add(grupo);
    return { raio, alvoY, libera: () => palco.cena.remove(grupo) };
  };
}

const GALERIA = [
  ...FROTA.map((def) => ({ nome: def.nome, papel: `Sua frota · ocupa ${def.n} casas.`, origem: `${def.seu}.glb · ${KENNEY}`, cria: itemNavio(def, 'seu') })),
  ...FROTA.map((def) => ({
    nome: `${def.nome} da Maré`,
    papel: `Frota adversária · ${def.n} casas. Só aparece quando vai ao fundo.`,
    origem: `${def.mare}.glb · ${KENNEY}`,
    cria: itemNavio(def, 'mare'),
  })),
  { nome: 'Tentáculo', papel: 'A Maré buscando o navio afundado. Animado.', origem: `Tentacle · ${QUATERNIUS}`, cria: itemCriatura('tentaculo', { altura: 4, y: -0.3, raio: 4.5, alvoY: 1.8 }) },
  { nome: 'Tubarão', papel: 'Ronda o mar durante a batalha; só a barbatana aparece. Animado.', origem: `Shark · ${QUATERNIUS}`, cria: itemCriatura('tubarao', { comprimento: 3.4, y: 0.5, raio: 3.4, alvoY: 1 }) },
  { nome: 'Farol', papel: 'Cenário: pedras e torre de vigia com fogo.', origem: `rocks-a.glb + tower-watch.glb · ${KENNEY}`, cria: itemCenario([['rocks-a', { comprimento: 6.5, eixo: 'auto' }], ['tower-watch', { altura: 2.5 }]], 9.5, 2.6) },
  { nome: 'Destroço', papel: 'Cenário de reserva: navio naufragado.', origem: `ship-wreck.glb · ${KENNEY}`, cria: itemCenario([['ship-wreck', { comprimento: 6 }]], 8.5, 2.6) },
];

let item = null;
let indiceItem = 0;

function limpaItem() {
  item?.libera();
  item = null;
}

function mostraItem(indice) {
  limpaItem();
  indiceItem = (indice + GALERIA.length) % GALERIA.length;
  const g = GALERIA[indiceItem];
  item = g.cria();
  $('#gal-indice').textContent = `${indiceItem + 1} / ${GALERIA.length}`;
  $('#gal-nome').textContent = g.nome;
  $('#gal-papel').textContent = g.papel;
  $('#gal-origem').textContent = g.origem;
  const caixa = $('#gal-clipes');
  caixa.innerHTML = '';
  for (const c of item.clipes ?? []) {
    const b = document.createElement('button');
    b.className = 'mc-botao mc-botao--fantasma mc-botao--pequeno';
    b.textContent = c.nome;
    b.addEventListener('click', c.toca);
    caixa.append(b);
  }
  const alvo = new THREE.Vector3(ESTALEIRO.x, item.alvoY, ESTALEIRO.z);
  const estreita = palco.camera.aspect < 0.8;
  const d = item.raio * (estreita ? 2.6 : 1.7);
  palco.camera.position.set(alvo.x + d * 0.55, alvo.y + d * 0.42, alvo.z + d);
  // Em tela larga o painel cobre a esquerda: a imagem desliza para a direita.
  const { clientWidth: w, clientHeight: h } = palco.canvas;
  if (palco.camera.aspect > 1.25) palco.camera.setViewOffset(w, h, -w * 0.13, 0, w, h);
  else palco.camera.clearViewOffset();
  palco.cameraLivre(true, alvo);
  palco.controles.autoRotate = true;
  palco.controles.autoRotateSpeed = 0.9;
}

// ── Ponteiro ────────────────────────────────────────────────────────

let ultimoPonteiro = null;

function aoMover(ev) {
  if (e.livre || e.tela === 'galeria') return;
  const p = palco.pontoNoMar(ev.clientX, ev.clientY, tmp);
  if (e.tela === 'posicionar') {
    e.casaSobre = p ? tabSeu.casa(p.x, p.z) : null;
    previa();
    document.body.dataset.mira = e.casaSobre ? '1' : '0';
    return;
  }
  if (e.tela === 'batalha') {
    ultimoPonteiro = { clientX: ev.clientX, clientY: ev.clientY };
    miraBatalha(p);
    document.body.dataset.mira = e.casaSobre ? '1' : '0';
  }
}

function aoClicar(ev) {
  if (e.livre || e.tela === 'galeria') return;
  aoMover(ev);
  if (e.tela === 'posicionar') {
    if (e.naMao) return solta();
    if (!e.casaSobre) return;
    const nv = e.seuMar.navioEm(e.casaSobre[0], e.casaSobre[1]);
    if (nv) {
      e.horiz = nv.horiz;
      pega(nv.def);
    }
    return;
  }
  if (e.tela === 'batalha') cliqueBatalha();
}

function ligaInterface() {
  const canvas = $('#cena');
  let baixou = null;
  canvas.addEventListener('pointermove', aoMover);
  canvas.addEventListener('pointerdown', (ev) => {
    baixou = { x: ev.clientX, y: ev.clientY };
    aoMover(ev);
  });
  canvas.addEventListener('pointerup', (ev) => {
    if (baixou && Math.hypot(ev.clientX - baixou.x, ev.clientY - baixou.y) < 10) aoClicar(ev);
    baixou = null;
  });
  canvas.addEventListener('pointerleave', () => {
    if (e.tela === 'batalha') miraBatalha(null);
  });

  document.addEventListener('click', (ev) => {
    const ir = ev.target.closest('[data-ir]');
    if (ir) {
      ev.preventDefault();
      vai(ir.dataset.ir);
      return;
    }
    const escolhida = ev.target.closest('[data-escolhe]');
    if (escolhida) return escolheNoBaralho(escolhida.dataset.escolhe);
    const daMao = ev.target.closest('[data-carta]');
    if (daMao) return usaCarta(daMao.dataset.carta);
    if (ev.target.closest('#gira-carta')) return giraCarta();
    const navio = ev.target.closest('[data-navio]');
    if (navio) {
      const def = FROTA.find((d) => d.id === navio.dataset.navio);
      const posto = e.seuMar.navios.find((n) => n.def.id === def.id);
      if (posto) e.horiz = posto.horiz;
      e.casaSobre = null;
      pega(def);
      return;
    }
    const atalho = ev.target.closest('[data-atalho]');
    if (atalho) fazAtalho(atalho.dataset.atalho, atalho);
  });

  $('#zarpar').addEventListener('click', () => vai('modo'));
  $('#como-joga').addEventListener('click', () => $('#regras').showModal());
  $('#nivel').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-nivel]');
    if (!b) return;
    e.nivel = b.dataset.nivel;
    for (const o of $$('#nivel button')) o.setAttribute('aria-pressed', String(o === b));
  });
  $('#enfrentar').addEventListener('click', () => {
    e.modo = 'ia';
    e.adversario = 'a Maré';
    vai('posicionar');
  });
  const abreSala = () => {
    e.modo = 'duelo';
    vai('sala');
  };
  $('#abrir-sala').addEventListener('click', abreSala);
  $('#entrar-sala').addEventListener('click', abreSala);
  $('#copiar-link').addEventListener('click', () => {
    $('#copiar-link span').textContent = 'Link copiado';
  });
  $('#sala-posicionar').addEventListener('click', () => vai('posicionar'));

  const gira = () => {
    e.horiz = !e.horiz;
    previa();
  };
  $('#girar').addEventListener('click', gira);
  $('#sortear').addEventListener('click', () => sorteiaFrota());
  $('#limpar').addEventListener('click', () => {
    for (const nv of naviosSeus.values()) {
      nv.apaga();
      if (nv.raiz.visible) aparece(nv, false, { dur: 0.25 });
    }
    e.seuMar = new Mar();
    e.naMao = null;
    espera(0.3).then(() => e.tela === 'posicionar' && pega(FROTA[0]));
  });
  $('#pronto').addEventListener('click', () => vai('cartas'));
  $('#cartas-pronto').addEventListener('click', () => vai('batalha'));
  $('#cartas-sorte').addEventListener('click', () => {
    e.mao = sorteiaCartas(3);
    desenhaBaralho();
  });
  $('#defender').addEventListener('click', defende);
  const giraCarta = () => {
    e.horiz = !e.horiz;
    if (ultimoPonteiro) aoMover(ultimoPonteiro);
  };

  $('#trocar-vista').addEventListener('click', () => {
    if (e.vez === 'voce' && !e.ocupado) mudaVista(e.vista === 'ataque' ? 'defesa' : 'ataque');
  });
  $('#desistir').addEventListener('click', () => termina('derrota', { jaJa: true }));
  $('#revanche').addEventListener('click', () => vai('posicionar'));

  $('#gal-proximo').addEventListener('click', () => mostraItem(indiceItem + 1));
  $('#gal-anterior').addEventListener('click', () => mostraItem(indiceItem - 1));

  const atalhos = $('#atalhos');
  const alternaAtalhos = () => {
    atalhos.hidden = !atalhos.hidden;
    $('#botao-atalhos').setAttribute('aria-expanded', String(!atalhos.hidden));
  };
  $('#botao-atalhos').addEventListener('click', alternaAtalhos);

  window.addEventListener('keydown', (ev) => {
    if (ev.target.matches('input')) return;
    const tecla = ev.key.toLowerCase();
    if (tecla === 'r' && e.tela === 'posicionar') gira();
    if (tecla === 'r' && e.tela === 'batalha' && e.carta === 'linha') giraCarta();
    if (ev.key === ' ' && e.defesa) {
      ev.preventDefault();
      defende();
    }
    if (tecla === 'p') alternaAtalhos();
    if (tecla === 'escape') atalhos.hidden = true;
  });

  palco.aoRedimensionar.add(aplicaCamera);
}

function fazAtalho(nome, botao) {
  const meio = () => {
    const a = palco.cam.livre ? palco.controles.target : palco.cam.alvo;
    return new THREE.Vector3(a.x + sorteio(-1.5, 1.5), 0, a.z + sorteio(-1.5, 1.5));
  };
  switch (nome) {
    case 'sala':
      e.modo = 'duelo';
      vai('sala');
      break;
    case 'posicionar':
      vai('posicionar');
      break;
    case 'batalha':
      garanteBatalha();
      break;
    case 'cartas':
      if (e.tela !== 'posicionar') vai('posicionar');
      if (e.seuMar.navios.length < FROTA.length) sorteiaFrota({ animado: false });
      vai('cartas');
      break;
    case 'todas-cartas':
      garanteBatalha();
      e.cartas.voce = CARTAS.map((c) => ({ id: c.id, usada: false }));
      e.fx.voce.travado = 0;
      e.cartaNoTurno = false;
      desenhaMao();
      break;
    case 'carta-mare': {
      garanteBatalha();
      e.fx.mare.travado = 0;
      if (!e.cartas.mare.some((c) => !c.usada && c.id !== 'casco')) {
        e.cartas.mare.push({ id: sorteiaCartas(1, ['casco'])[0], usada: false });
      }
      e.forcaCartaMare = true;
      desenhaPlacar();
      dica('A Maré joga uma carta na próxima vez dela.');
      break;
    }
    case 'vitoria':
    case 'derrota':
      garanteBatalha();
      termina(nome, { jaJa: true });
      break;
    case 'fx-agua':
      fx.respingo(meio());
      break;
    case 'fx-acerto': {
      const p = meio();
      p.y = 0.3;
      fx.explosao(p);
      break;
    }
    case 'fx-festa': {
      const p = meio();
      p.y = 5;
      fx.festa(p);
      break;
    }
    case 'fx-fundo': {
      const p = meio();
      const def = escolhe(FROTA);
      const nv = poeNaCena(new Navio(def, 'mare'));
      nv.poe(p.x, p.z, true);
      nv.raiz.scale.setScalar(0.0001);
      nv.acende(palco.agua, PALETA.medusa);
      aparece(nv, true);
      p.y = 0.4;
      fx.explosao(p, 1.4);
      aviso(`${def.nome} ao fundo`, { cor: 'plancton', sub: 'Você afundou', demora: true });
      espera(0.7)
        .then(() => afundaNavio(nv, p, def.n))
        .then(() => espera(2))
        .then(() => aparece(nv, false))
        .then(() => tiraDaCena(nv));
      break;
    }
    case 'brilho':
      palco.bloom.enabled = !palco.bloom.enabled;
      botao.setAttribute('aria-pressed', String(palco.bloom.enabled));
      botao.textContent = palco.bloom.enabled ? 'Brilho ligado' : 'Brilho desligado';
      break;
    case 'livre':
      if (e.tela === 'galeria') break;
      e.livre = !e.livre;
      palco.cameraLivre(e.livre);
      botao.setAttribute('aria-pressed', String(e.livre));
      document.body.dataset.mira = e.livre ? '2' : '0';
      if (!e.livre) aplicaCamera();
      break;
  }
}

// ── Partida ─────────────────────────────────────────────────────────

async function inicia() {
  const progresso = (p) => {
    $('#carregando-pct').textContent = Math.round(p * 100);
    $('#carregando-barra').style.width = `${p * 100}%`;
  };
  await Promise.all([
    carregaModelos(progresso),
    document.fonts.load('600 62px "Martian Mono"'),
    document.fonts.load('italic 400 40px "Fraunces"'),
    document.fonts.load('400 16px "Bricolage Grotesque"'),
  ]);

  fx = new Efeitos(palco);
  tabSeu = new Tabuleiro({ cena: palco.cena, agua: palco.agua, indice: 0, cx: SEU_X, cz: SEU_Z, lado: 0 });
  tabMare = new Tabuleiro({ cena: palco.cena, agua: palco.agua, indice: 1, cx: MARE_X, cz: MARE_Z, lado: 1 });
  montaCenario();
  montaVitrine();
  montaFrota();
  montaCriaturas();
  desenhaDoca();
  palco.quadros.add(quadro);
  ligaInterface();

  palco.cam.orbitar({ centro: VITRINE, raio: 34, altura: 12, vel: 0.04, alvoY: 2.4 });
  palco.cam.orbita.ang = 1.15;
  palco.cam.atualiza(0, 0);
  palco.cam.salta();
  palco.comeca();
  await espera(0.25);
  vai('abertura');
}

inicia().catch((erro) => {
  console.error(erro);
  $('#carregando .mc-rotulo').textContent = 'Não deu para içar as velas. Veja o console.';
});

// Para inspeção pelo console durante a validação do protótipo.
// avanca(s) adianta a cena s segundos de uma vez (útil com a aba em segundo plano).
window.mareCega = {
  palco,
  estado: e,
  vai,
  fazAtalho,
  usaCarta,
  clica: (i, j) => {
    e.casaSobre = [i, j];
    cliqueBatalha();
  },
  avanca: async (segundos) => {
    for (let i = 0; i < segundos * 30; i++) {
      palco.passo(1 / 30);
      await Promise.resolve();
    }
  },
};
