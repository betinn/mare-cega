// Partículas num só desenho: respingo, brasa, fumaça, plâncton.

import * as THREE from 'three';
import { lerp } from './util';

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

export interface Particula {
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
  cor: THREE.Color;
  brilho?: number;
  tam?: number;
  tamFim?: number;
  vida?: number;
  grav?: number;
  arrasto?: number;
  alfa?: number;
}

export class Particulas {
  readonly pontos: THREE.Points;
  readonly escala = { value: 600 };
  private readonly max: number;
  private prox = 0;
  private readonly pos: Float32Array;
  private readonly cor: Float32Array;
  private readonly tam: Float32Array;
  private readonly alfa: Float32Array;
  private readonly vel: Float32Array;
  private readonly vida: Float32Array;
  private readonly vidaMax: Float32Array;
  private readonly grav: Float32Array;
  private readonly arrasto: Float32Array;
  private readonly tam0: Float32Array;
  private readonly tam1: Float32Array;
  private readonly alfa0: Float32Array;
  private readonly geometria = new THREE.BufferGeometry();

  constructor(max: number, aditivo: boolean) {
    this.max = max;
    const novo = (n = max) => new Float32Array(n);
    this.pos = novo(max * 3);
    this.cor = novo(max * 3);
    this.vel = novo(max * 3);
    this.tam = novo();
    this.alfa = novo();
    this.vida = novo();
    this.vidaMax = novo();
    this.grav = novo();
    this.arrasto = novo();
    this.tam0 = novo();
    this.tam1 = novo();
    this.alfa0 = novo();

    const g = this.geometria;
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aCor', new THREE.BufferAttribute(this.cor, 3));
    g.setAttribute('aTam', new THREE.BufferAttribute(this.tam, 1));
    g.setAttribute('aAlfa', new THREE.BufferAttribute(this.alfa, 1));
    const material = new THREE.ShaderMaterial({
      uniforms: { uEscala: this.escala },
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      blending: aditivo ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.pontos = new THREE.Points(g, material);
    this.pontos.frustumCulled = false;
    this.pontos.renderOrder = aditivo ? 6 : 5;
  }

  emite({ x, y, z, vx = 0, vy = 0, vz = 0, cor, brilho = 1, tam = 0.2, tamFim = 0, vida = 1, grav = 0, arrasto = 0, alfa = 1 }: Particula): void {
    const i = this.prox;
    this.prox = (this.prox + 1) % this.max;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.cor.set([cor.r * brilho, cor.g * brilho, cor.b * brilho], i * 3);
    this.vida[i] = vida;
    this.vidaMax[i] = vida;
    this.grav[i] = grav;
    this.arrasto[i] = arrasto;
    this.tam0[i] = tam;
    this.tam1[i] = tamFim;
    this.alfa0[i] = alfa;
  }

  atualiza(dt: number): void {
    const { pos, vel, vida, vidaMax, grav, arrasto, tam, tam0, tam1, alfa, alfa0 } = this;
    for (let i = 0; i < this.max; i++) {
      if (vida[i]! <= 0) continue;
      vida[i]! -= dt;
      if (vida[i]! <= 0) {
        alfa[i] = 0;
        tam[i] = 0;
        continue;
      }
      const k = 1 - vida[i]! / vidaMax[i]!;
      const f = Math.max(0, 1 - arrasto[i]! * dt);
      const x = i * 3;
      vel[x]! *= f;
      vel[x + 1] = vel[x + 1]! * f + grav[i]! * dt;
      vel[x + 2]! *= f;
      pos[x]! += vel[x]! * dt;
      pos[x + 1]! += vel[x + 1]! * dt;
      pos[x + 2]! += vel[x + 2]! * dt;
      tam[i] = lerp(tam0[i]!, tam1[i]!, k);
      alfa[i] = alfa0[i]! * (k < 0.12 ? k / 0.12 : 1 - (k - 0.12) / 0.88);
    }
    for (const a of Object.values(this.geometria.attributes)) a.needsUpdate = true;
  }
}
