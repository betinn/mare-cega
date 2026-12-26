// Efeitos: partículas (respingo, brasa, fumaça, plâncton), bala de canhão,
// fogo que fica aceso e clarão de luz.

import * as THREE from 'three';
import { PALETA } from './cena.js';
import { alturaOnda } from './agua.js';
import { instancia, normaliza } from './modelos.js';
import { anima, curva, sorteio, lerp } from './util.js';

const vertex = /* glsl */ `
attribute float aTam;
attribute float aAlfa;
attribute vec3 aCor;
uniform float uEscala;
varying vec3 vCor;
varying float vAlfa;
void main() {
  vCor = aCor;
  vAlfa = aAlfa;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aTam * uEscala / max(-mv.z, 0.1);
  gl_Position = projectionMatrix * mv;
}
`;

const fragment = /* glsl */ `
precision highp float;
varying vec3 vCor;
varying float vAlfa;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = smoothstep(1.0, 0.0, d);
  gl_FragColor = vec4(vCor, a * a * vAlfa);
}
`;

class Particulas {
  constructor(max, aditivo) {
    this.max = max;
    this.prox = 0;
    this.pos = new Float32Array(max * 3);
    this.cor = new Float32Array(max * 3);
    this.tam = new Float32Array(max);
    this.alfa = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.vida = new Float32Array(max);
    this.vidaMax = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.arrasto = new Float32Array(max);
    this.tam0 = new Float32Array(max);
    this.tam1 = new Float32Array(max);
    this.alfa0 = new Float32Array(max);

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aCor', new THREE.BufferAttribute(this.cor, 3));
    g.setAttribute('aTam', new THREE.BufferAttribute(this.tam, 1));
    g.setAttribute('aAlfa', new THREE.BufferAttribute(this.alfa, 1));
    this.geometria = g;
    this.material = new THREE.ShaderMaterial({
      uniforms: { uEscala: { value: 600 } },
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      blending: aditivo ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.pontos = new THREE.Points(g, this.material);
    this.pontos.frustumCulled = false;
    this.pontos.renderOrder = aditivo ? 6 : 5;
  }

  emite({ x, y, z, vx = 0, vy = 0, vz = 0, cor, brilho = 1, tam = 0.2, tamFim = 0, vida = 1, grav = 0, arrasto = 0, alfa = 1 }) {
    const i = this.prox;
    this.prox = (this.prox + 1) % this.max;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.cor[i * 3] = cor.r * brilho;
    this.cor[i * 3 + 1] = cor.g * brilho;
    this.cor[i * 3 + 2] = cor.b * brilho;
    this.vida[i] = vida;
    this.vidaMax[i] = vida;
    this.grav[i] = grav;
    this.arrasto[i] = arrasto;
    this.tam0[i] = tam;
    this.tam1[i] = tamFim;
    this.alfa0[i] = alfa;
  }

  atualiza(dt) {
    const { pos, vel, vida, vidaMax, grav, arrasto, tam, tam0, tam1, alfa, alfa0 } = this;
    for (let i = 0; i < this.max; i++) {
      if (vida[i] <= 0) continue;
      vida[i] -= dt;
      if (vida[i] <= 0) {
        alfa[i] = 0;
        tam[i] = 0;
        continue;
      }
      const k = 1 - vida[i] / vidaMax[i];
      const f = Math.max(0, 1 - arrasto[i] * dt);
      vel[i * 3] *= f;
      vel[i * 3 + 1] = vel[i * 3 + 1] * f + grav[i] * dt;
      vel[i * 3 + 2] *= f;
      pos[i * 3] += vel[i * 3] * dt;
      pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
      pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      tam[i] = lerp(tam0[i], tam1[i], k);
      alfa[i] = alfa0[i] * (k < 0.12 ? k / 0.12 : 1 - (k - 0.12) / 0.88);
    }
    const a = this.geometria.attributes;
    a.position.needsUpdate = true;
    a.aTam.needsUpdate = true;
    a.aAlfa.needsUpdate = true;
    a.aCor.needsUpdate = true;
  }
}

const FUMACA = new THREE.Color('#0d1820');
const CINZA = new THREE.Color('#31424c');
const BRANCO_QUENTE = new THREE.Color('#fff1c9');

export class Efeitos {
  constructor(palco) {
    this.palco = palco;
    this.agua = palco.agua;
    this.luz = new Particulas(4200, true);
    this.fumo = new Particulas(600, false);
    palco.cena.add(this.fumo.pontos, this.luz.pontos);
    palco.aoRedimensionar.add(() => this.escala());
    this.escala();

    this.fogos = new Set();
    this.clarao = new THREE.PointLight(PALETA.brasa, 0, 26, 1.6);
    palco.cena.add(this.clarao);

    const bala = normaliza(instancia('cannon-ball'), { altura: 0.42 });
    bala.children[0].position.y -= bala.userData.tamanho.y / bala.scale.y / 2;
    this.bala = new THREE.Group();
    this.bala.add(bala);
    this.bala.visible = false;
    palco.cena.add(this.bala);

    this.motes = this.criaMotes();
    palco.quadros.add((dt, t) => this.atualiza(dt, t));
  }

  escala() {
    this.luz.material.uniforms.uEscala.value = this.palco.escalaPontos;
    this.fumo.material.uniforms.uEscala.value = this.palco.escalaPontos;
  }

  // Plâncton solto no ar, sempre perto da câmera.
  criaMotes() {
    const n = 260;
    const lista = [];
    for (let i = 0; i < n; i++) {
      lista.push({ x: sorteio(-40, 40), y: sorteio(0.3, 6), z: sorteio(-40, 40), f: sorteio(0, 20), v: sorteio(0.2, 0.7) });
    }
    return lista;
  }

  atualiza(dt, t) {
    // Motes: reaproveita partículas de vida curta, renascendo no lugar.
    const alvo = this.palco.cam.alvo;
    this.acumMotes = (this.acumMotes ?? 0) + dt * 26;
    while (this.acumMotes > 1) {
      this.acumMotes -= 1;
      const m = this.motes[Math.floor(Math.random() * this.motes.length)];
      this.luz.emite({
        x: alvo.x + m.x,
        y: m.y,
        z: alvo.z + m.z,
        vx: Math.sin(m.f + t) * 0.15,
        vy: m.v * 0.12,
        vz: Math.cos(m.f * 1.3 + t) * 0.15,
        cor: PALETA.plancton,
        brilho: 1.1,
        tam: 0.07,
        tamFim: 0.03,
        vida: sorteio(2.5, 5),
        alfa: 0.6,
      });
    }

    for (const fogo of this.fogos) {
      fogo.acum += dt * fogo.taxa;
      const p = fogo.onde(fogo.tmp);
      while (fogo.acum > 1) {
        fogo.acum -= 1;
        const quente = Math.random() < 0.35;
        this.luz.emite({
          x: p.x + sorteio(-0.14, 0.14) * fogo.tam,
          y: p.y + sorteio(0, 0.1),
          z: p.z + sorteio(-0.14, 0.14) * fogo.tam,
          vx: sorteio(-0.2, 0.2),
          vy: sorteio(0.8, 1.9) * fogo.tam,
          vz: sorteio(-0.2, 0.2),
          cor: quente ? PALETA.lanterna : PALETA.brasa,
          brilho: quente ? 2.2 : 1.8,
          tam: sorteio(0.3, 0.5) * fogo.tam,
          tamFim: 0.04,
          vida: sorteio(0.45, 0.85),
          arrasto: 0.6,
          alfa: 0.85,
        });
        if (Math.random() < 0.16) {
          this.fumo.emite({
            x: p.x, y: p.y + 0.5, z: p.z,
            vx: sorteio(-0.15, 0.25), vy: sorteio(0.7, 1.2), vz: sorteio(-0.15, 0.15),
            cor: FUMACA, tam: 0.35 * fogo.tam, tamFim: 1.5 * fogo.tam, vida: sorteio(1.8, 2.8), alfa: 0.5,
          });
        }
      }
      fogo.brilho?.poe(p.x, p.z, 1.1, 1.1);
      fogo.brilho?.forca((0.5 + Math.sin(t * 9 + fogo.fase) * 0.12 + Math.random() * 0.08) * fogo.tam);
    }

    this.luz.atualiza(dt);
    this.fumo.atualiza(dt);
  }

  // Fogo que fica aceso em `onde(vetor)` até chamar .apaga().
  fogo(onde, tam = 1) {
    const f = { onde, tam, taxa: 26, acum: 0, fase: Math.random() * 9, tmp: new THREE.Vector3(), brilho: this.agua.brilho(PALETA.brasa, 0.5) };
    f.apaga = () => {
      f.brilho.apaga();
      this.fogos.delete(f);
    };
    this.fogos.add(f);
    return f;
  }

  apagaFogos() {
    for (const f of [...this.fogos]) f.apaga();
  }

  luzRapida(p, cor, forca = 60, dur = 0.5) {
    this.clarao.color.copy(cor);
    this.clarao.position.set(p.x, p.y + 1.4, p.z);
    anima({ dur, curva: curva.chega, passo: (k) => (this.clarao.intensity = forca * (1 - k)) });
  }

  // Tiro na água: coluna de respingo e anel de plâncton.
  respingo(p, forca = 1) {
    const y = alturaOnda(p.x, p.z, this.palco.tempo);
    this.agua.ondula(p.x, p.z, forca);
    for (let i = 0; i < 54 * forca; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.pow(Math.random(), 1.6) * 1.9;
      this.luz.emite({
        x: p.x + Math.cos(a) * 0.1, y: y + 0.05, z: p.z + Math.sin(a) * 0.1,
        vx: Math.cos(a) * r, vy: sorteio(3.2, 7.8) * (1 - r / 3.4), vz: Math.sin(a) * r,
        cor: Math.random() < 0.3 ? PALETA.osso : PALETA.plancton, brilho: sorteio(0.9, 1.9),
        tam: sorteio(0.1, 0.24), tamFim: 0.05, vida: sorteio(0.7, 1.25), grav: -11, alfa: 0.95,
      });
    }
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      this.luz.emite({
        x: p.x, y: y + 0.1, z: p.z,
        vx: Math.cos(a) * sorteio(1.2, 2.6), vy: sorteio(0.2, 0.9), vz: Math.sin(a) * sorteio(1.2, 2.6),
        cor: PALETA.plancton, brilho: 0.7, tam: 0.5, tamFim: 1.1, vida: sorteio(0.5, 0.9), arrasto: 2.2, alfa: 0.22,
      });
    }
    this.luz.emite({ x: p.x, y: y + 0.4, z: p.z, cor: PALETA.plancton, brilho: 1.6, tam: 2.6, tamFim: 0.4, vida: 0.3, alfa: 0.7 });
    this.luzRapida({ x: p.x, y, z: p.z }, PALETA.plancton, 22, 0.6);
  }

  // Acerto: clarão, brasas e fumaça.
  explosao(p, forca = 1) {
    this.agua.ondula(p.x, p.z, -forca);
    this.luz.emite({ x: p.x, y: p.y + 0.3, z: p.z, cor: BRANCO_QUENTE, brilho: 2.6, tam: 5.5 * forca, tamFim: 1, vida: 0.22, alfa: 0.9 });
    this.luz.emite({ x: p.x, y: p.y + 0.3, z: p.z, cor: PALETA.brasa, brilho: 1.8, tam: 3 * forca, tamFim: 6.5 * forca, vida: 0.5, alfa: 0.4 });
    for (let i = 0; i < 80 * forca; i++) {
      const a = Math.random() * Math.PI * 2;
      const e = Math.acos(Math.random());
      const v = sorteio(2.2, 8.5) * forca;
      this.luz.emite({
        x: p.x, y: p.y + 0.2, z: p.z,
        vx: Math.sin(e) * Math.cos(a) * v, vy: Math.cos(e) * v * 0.95 + 1, vz: Math.sin(e) * Math.sin(a) * v,
        cor: Math.random() < 0.4 ? PALETA.lanterna : PALETA.brasa, brilho: sorteio(1.4, 2.8),
        tam: sorteio(0.08, 0.22), tamFim: 0.02, vida: sorteio(0.6, 1.5), grav: -9, arrasto: 0.9,
      });
    }
    for (let i = 0; i < 14 * forca; i++) {
      this.fumo.emite({
        x: p.x + sorteio(-0.3, 0.3), y: p.y + sorteio(0.2, 0.7), z: p.z + sorteio(-0.3, 0.3),
        vx: sorteio(-0.7, 0.9), vy: sorteio(0.9, 2.3), vz: sorteio(-0.7, 0.7),
        cor: Math.random() < 0.5 ? FUMACA : CINZA, tam: sorteio(0.5, 0.9), tamFim: sorteio(1.8, 3) * forca,
        vida: sorteio(1.3, 2.6), arrasto: 0.8, alfa: 0.6,
      });
    }
    this.luzRapida(p, PALETA.brasa, 130 * forca, 0.7);
    this.palco.cam.treme(0.32 * forca);
  }

  // Bolhas de luz subindo: navio indo ao fundo.
  bolhas(p, raio = 1.5, dur = 2.4, cor = PALETA.plancton) {
    let acum = 0;
    let antes = 0;
    return anima({
      dur,
      curva: curva.reta,
      passo: (k) => {
        acum += (k - antes) * dur * 60 * (1 - k * 0.6);
        antes = k;
        while (acum > 1) {
          acum -= 1;
          const a = Math.random() * Math.PI * 2;
          const r = Math.sqrt(Math.random()) * raio;
          this.luz.emite({
            x: p.x + Math.cos(a) * r, y: 0.05, z: p.z + Math.sin(a) * r,
            vx: 0, vy: sorteio(0.4, 1.4), vz: 0,
            cor, brilho: sorteio(0.8, 1.8), tam: sorteio(0.08, 0.2), tamFim: 0, vida: sorteio(0.5, 1.1), alfa: 0.9,
          });
        }
      },
    });
  }

  // Festa de plâncton, para a vitória.
  festa(p, cor = PALETA.plancton) {
    this.luz.emite({ x: p.x, y: p.y, z: p.z, cor, brilho: 2, tam: 4, tamFim: 0.5, vida: 0.35, alfa: 0.8 });
    for (let i = 0; i < 110; i++) {
      const a = Math.random() * Math.PI * 2;
      const e = Math.acos(sorteio(-1, 1));
      const v = sorteio(3, 6.5);
      this.luz.emite({
        x: p.x, y: p.y, z: p.z,
        vx: Math.sin(e) * Math.cos(a) * v, vy: Math.cos(e) * v, vz: Math.sin(e) * Math.sin(a) * v,
        cor: Math.random() < 0.25 ? PALETA.osso : cor, brilho: sorteio(1.2, 2.4),
        tam: sorteio(0.1, 0.2), tamFim: 0.02, vida: sorteio(1.1, 2.2), grav: -2.2, arrasto: 1.5,
      });
    }
    this.luzRapida(p, cor, 40, 0.9);
  }

  // Bala de canhão em arco, deixando rastro.
  tiro(de, para, { dur = 1.05, altura = 6.5 } = {}) {
    this.bala.visible = true;
    const p = this.bala.position;
    this.luz.emite({ x: de.x, y: de.y + 0.3, z: de.z, cor: BRANCO_QUENTE, brilho: 2.2, tam: 2.4, tamFim: 0.3, vida: 0.2, alfa: 0.8 });
    return anima({
      dur,
      curva: curva.reta,
      passo: (k) => {
        p.lerpVectors(de, para, k);
        p.y += altura * 4 * k * (1 - k);
        this.bala.rotation.x += 0.3;
        this.bala.rotation.z += 0.17;
        for (let i = 0; i < 2; i++) {
          this.luz.emite({
            x: p.x + sorteio(-0.05, 0.05), y: p.y + sorteio(-0.05, 0.05), z: p.z + sorteio(-0.05, 0.05),
            cor: i ? PALETA.lanterna : PALETA.brasa, brilho: 1.7, tam: 0.3, tamFim: 0.02, vida: sorteio(0.3, 0.6), alfa: 0.75,
          });
        }
      },
      fim: () => {
        this.bala.visible = false;
      },
    });
  }
}
