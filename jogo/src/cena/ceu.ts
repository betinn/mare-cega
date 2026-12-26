// Céu, lua e estrelas.

import * as THREE from 'three';
import { PALETA } from './paleta';

const ceuVertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}
`;

const ceuFragment = /* glsl */ `
precision highp float;
uniform vec3 uZenite;
uniform vec3 uHorizonte;
uniform vec3 uLua;
uniform vec3 uPlancton;
uniform vec3 uLuaDir;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 cor = mix(uHorizonte, uZenite, pow(h, 0.42));
  cor += uPlancton * 0.035 * exp(-h * 10.0);
  // Lua crescente: um disco menos outro deslocado.
  vec3 u = normalize(cross(uLuaDir, vec3(0.0, 1.0, 0.0)));
  vec3 w = cross(u, uLuaDir);
  vec2 q = vec2(dot(d, u), dot(d, w)) / 0.036;
  float frente = step(0.0, dot(d, uLuaDir));
  float disco = smoothstep(1.0, 0.94, length(q));
  float corte = smoothstep(1.0, 0.94, length(q - vec2(0.46, 0.2)) * 1.06);
  cor += uLua * disco * (1.0 - corte) * 2.6 * frente;
  float halo = max(dot(d, uLuaDir), 0.0);
  cor += uLua * (pow(halo, 90.0) * 0.16 + pow(halo, 12.0) * 0.035);
  gl_FragColor = vec4(cor, 1.0);
}
`;

export function criaCeu(): THREE.Mesh {
  const ceu = new THREE.Mesh(
    new THREE.SphereGeometry(600, 32, 16),
    new THREE.ShaderMaterial({
      uniforms: {
        uZenite: { value: PALETA.zenite },
        uHorizonte: { value: PALETA.horizonte },
        uLua: { value: PALETA.lua },
        uPlancton: { value: PALETA.plancton },
        uLuaDir: { value: PALETA.luaDir },
      },
      vertexShader: ceuVertex,
      fragmentShader: ceuFragment,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    }),
  );
  ceu.renderOrder = -2;
  ceu.frustumCulled = false;
  return ceu;
}

export function criaEstrelas(): THREE.Points {
  const n = 900;
  const pos = new Float32Array(n * 3);
  const cores = new Float32Array(n * 3);
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const az = Math.random() * Math.PI * 2;
    const el = Math.asin(0.06 + Math.random() * 0.94);
    pos[i * 3] = Math.cos(el) * Math.cos(az) * 560;
    pos[i * 3 + 1] = Math.sin(el) * 560;
    pos[i * 3 + 2] = Math.cos(el) * Math.sin(az) * 560;
    const brilho = 0.25 + Math.pow(Math.random(), 3) * 1.6;
    c.copy(Math.random() < 0.2 ? PALETA.plancton : PALETA.osso).multiplyScalar(brilho);
    cores[i * 3] = c.r;
    cores[i * 3 + 1] = c.g;
    cores[i * 3 + 2] = c.b;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(cores, 3));
  const estrelas = new THREE.Points(
    g,
    new THREE.PointsMaterial({ size: 1.7, sizeAttenuation: false, vertexColors: true, fog: false, depthWrite: false, transparent: true }),
  );
  estrelas.renderOrder = -1;
  estrelas.frustumCulled = false;
  return estrelas;
}
