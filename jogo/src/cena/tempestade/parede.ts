// A tempestade que fecha o mar: uma parede de nuvem que gira, com clarões, e o raio que castiga
// quem fica do lado de fora.

import * as THREE from 'three';
import { PALETA } from '../paleta';
import type { Palco } from '../palco';
import { sorteio } from '../util';
import { CENTRO } from './medidas';

const ALTA = 30;
const CALMA = window.matchMedia('(prefers-reduced-motion: reduce)');

const vertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const fragment = /* glsl */ `
precision highp float;
uniform float uTempo;
uniform float uClarao;
uniform float uLado;
uniform float uForca;
uniform vec3 uFundo;
uniform vec3 uCorNuvem;
uniform vec3 uLuz;
varying vec2 vUv;

float acaso(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
// Ruído que se repete a cada volta: a emenda do cilindro não aparece.
float ruido(vec2 p, float per) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float x0 = mod(i.x, per);
  float x1 = mod(i.x + 1.0, per);
  return mix(mix(acaso(vec2(x0, i.y)), acaso(vec2(x1, i.y)), f.x),
             mix(acaso(vec2(x0, i.y + 1.0)), acaso(vec2(x1, i.y + 1.0)), f.x), f.y);
}
void main() {
  float h = vUv.y;
  float a = vUv.x + h * 0.06;
  float n = ruido(vec2(a * 14.0 + uTempo * 0.22, h * 4.0 - uTempo * 0.1), 14.0) * 0.55
          + ruido(vec2(a * 34.0 + uTempo * 0.5, h * 9.0), 34.0) * 0.3
          + ruido(vec2(a * 90.0 + uTempo * 1.1, h * 16.0 + uTempo * 0.9), 90.0) * 0.15;
  float alfa = smoothstep(1.0, 0.25, h) * (0.5 + n * 0.75);
  vec3 cor = mix(uFundo, uCorNuvem, n * n * 1.3);
  float perto = abs(fract(vUv.x - uLado + 0.5) - 0.5);
  cor += uLuz * uClarao * exp(-perto * 16.0) * (0.25 + n) * (1.0 - h * 0.6);
  gl_FragColor = vec4(cor, clamp(alfa, 0.0, 0.96) * uForca);
}
`;

interface Raio {
  malha: THREE.Mesh;
  resta: number;
}

export class Parede {
  private readonly malha: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;
  private readonly palco: Palco;
  private readonly raios: Raio[] = [];
  private proximo = 4;
  private clarao = 0;
  private baixa = 0;
  /** Vista do alto, a parede se abaixa para não tapar o mar. */
  rasa = false;

  constructor(palco: Palco) {
    this.palco = palco;
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTempo: { value: 0 },
        uClarao: { value: 0 },
        uLado: { value: 0 },
        uForca: { value: 1 },
        uFundo: { value: new THREE.Color('#050b14') },
        uCorNuvem: { value: new THREE.Color('#2b3a55') },
        uLuz: { value: PALETA.medusa.clone().lerp(PALETA.lua, 0.5) },
      },
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.malha = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1, 1, 72, 1, true).translate(0, 0.5, 0), material);
    this.malha.frustumCulled = false;
    this.malha.renderOrder = 4;
    palco.cena.add(this.malha);
  }

  atualiza(dt: number, t: number, [x, z, r]: [number, number, number]): void {
    const { uniforms } = this.malha.material;
    this.baixa += ((this.rasa ? 1 : 0) - this.baixa) * (1 - Math.exp(-dt * 3));
    const raio = Math.max(r, 0.01);
    this.malha.position.set(CENTRO.x + x, -0.6, CENTRO.z + z);
    this.malha.scale.set(raio + 0.4, ALTA * (1 - this.baixa * 0.93), raio + 0.4);
    uniforms.uTempo!.value = t;
    // No fim não há mais mar calmo: a parede vira só chuva.
    uniforms.uForca!.value = Math.min(1, r / 3);

    this.proximo -= dt;
    if (this.proximo <= 0) {
      this.proximo = sorteio(2.5, 7);
      this.clarao = CALMA.matches ? 0.25 : sorteio(0.7, 1.3);
      uniforms.uLado!.value = Math.random();
    }
    this.clarao *= Math.exp(-dt * 4.5);
    uniforms.uClarao!.value = this.clarao;
    this.palco.agua.uniformes.uOlho.value.set(CENTRO.x + x, CENTRO.z + z, r, 1);

    for (const raio of [...this.raios]) {
      raio.resta -= dt;
      (raio.malha.material as THREE.MeshBasicMaterial).opacity = Math.max(0, raio.resta / 0.45);
      if (raio.resta <= 0) this.apagaRaio(raio);
    }
  }

  private apagaRaio(raio: Raio): void {
    this.raios.splice(this.raios.indexOf(raio), 1);
    raio.malha.removeFromParent();
    raio.malha.geometry.dispose();
    (raio.malha.material as THREE.Material).dispose();
  }

  /** Um raio do céu até o ponto. */
  raio(p: THREE.Vector3): void {
    const pontos = Array.from({ length: 12 }, (_, i) => {
      const k = i / 11;
      const solto = i === 11 ? 0 : 1.1 + (1 - k) * 1.5;
      return new THREE.Vector3(p.x + sorteio(-solto, solto), 34 * (1 - k) + p.y * k, p.z + sorteio(-solto, solto));
    });
    const curva = new THREE.CatmullRomCurve3(pontos, false, 'catmullrom', 0.05);
    const malha = new THREE.Mesh(
      new THREE.TubeGeometry(curva, 60, 0.07, 4),
      new THREE.MeshBasicMaterial({
        color: PALETA.medusa.clone().lerp(PALETA.lua, 0.6).multiplyScalar(2.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
      }),
    );
    malha.renderOrder = 8;
    this.palco.cena.add(malha);
    this.raios.push({ malha, resta: 0.45 });
  }

  desmonta(): void {
    for (const r of [...this.raios]) this.apagaRaio(r);
    this.malha.removeFromParent();
    this.malha.geometry.dispose();
    this.malha.material.dispose();
    this.palco.agua.uniformes.uOlho.value.set(0, 0, 0, 0);
  }
}
