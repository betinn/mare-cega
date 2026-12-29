// O mar: ondas, reflexo da lua, plâncton que acende, ondulações de tiro,
// a grade dos tabuleiros e as marcas de cada casa. Tudo num shader só,
// para que as linhas acompanhem a onda.

import * as THREE from 'three';
import { PALETA } from './paleta';

// As mesmas ondas valem para o shader e para o balanço dos navios.
const ONDAS = [
  { d: [0.92, 0.39], k: 0.42, a: 0.11, w: 0.85 },
  { d: [-0.37, 0.93], k: 0.71, a: 0.06, w: 1.25 },
  { d: [0.71, -0.71], k: 0.27, a: 0.13, w: 0.6 },
  { d: [-0.98, -0.2], k: 1.15, a: 0.028, w: 1.7 },
];

export function alturaOnda(x: number, z: number, t: number): number {
  let h = 0;
  for (const o of ONDAS) h += o.a * Math.sin((o.d[0] * x + o.d[1] * z) * o.k + t * o.w);
  return h;
}

const N_OND = 10;
export const N_CASAS = 32;
const N_BRILHOS = 24;
const DUR_OND = 3.4;

const f = (n: number) => n.toFixed(4);
const glslOndas = ONDAS.map(
  (o) => `
  fase = dot(vec2(${f(o.d[0])}, ${f(o.d[1])}), p) * ${f(o.k)} + uTempo * ${f(o.w)};
  r.x += ${f(o.a)} * sin(fase);
  r.yz += vec2(${f(o.d[0])}, ${f(o.d[1])}) * ${f(o.a * o.k)} * cos(fase);`,
).join('');

const comum = /* glsl */ `
uniform float uTempo;
// x = altura, yz = inclinação em x e em z
vec3 ondas(vec2 p) {
  vec3 r = vec3(0.0);
  float fase;
  ${glslOndas}
  return r;
}
`;

const vertexShader = /* glsl */ `
${comum}
varying vec3 vMundo;
varying float vAltura;
void main() {
  vec4 m = modelMatrix * vec4(position, 1.0);
  float h = ondas(m.xz).x;
  m.y += h;
  vMundo = m.xyz;
  vAltura = h;
  gl_Position = projectionMatrix * viewMatrix * m;
}
`;

const fragmentShader = /* glsl */ `
precision highp float;
${comum}
uniform vec3 uLuaDir;
uniform vec3 uCorFundo;
uniform vec3 uCorRaso;
uniform vec3 uCorHorizonte;
uniform vec3 uCorZenite;
uniform vec3 uCorLua;
uniform vec3 uCorPlancton;
uniform vec3 uCorBrasa;
uniform vec3 uCorLanterna;
uniform vec3 uCorMedusa;
uniform float uNevoa;
uniform vec4 uOndulacoes[${N_OND}];   // x, z, nascimento, força (negativa = brasa)
uniform vec4 uTabuleiros[2];          // cx, cz, intensidade, lado (0 seu, 1 adversário)
uniform sampler2D uEstado0;
uniform sampler2D uEstado1;
uniform vec4 uOlho;                   // tempestade: x, z, raio do mar calmo, intensidade
uniform vec4 uCasas[${N_CASAS}];      // x, z, cor (0 plâncton, 1 brasa, 2 lanterna, 3 medusa), intensidade
uniform vec4 uBrilhos[${N_BRILHOS}];  // x, z, raio em x, raio em z
uniform vec4 uBrilhosCor[${N_BRILHOS}]; // rgb, intensidade

varying vec3 vMundo;
varying float vAltura;

float acaso(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec3 corDe(float c) {
  if (c < 0.5) return uCorPlancton;
  if (c < 1.5) return uCorBrasa;
  if (c < 2.5) return uCorLanterna;
  return uCorMedusa;
}

// Marcas das casas: 1 água (anel), 2 acerto (xis), 3 navio ao fundo (xis e moldura).
// Das cartas: 4 tiro na névoa, 5 defendido, 6 sondado e vazio, 7 pode ter navio, 8 casa revelada.
vec3 marcas(sampler2D estado, vec2 l, float lado) {
  vec2 id = floor(l);
  if (id.x < 0.0 || id.y < 0.0 || id.x > 9.0 || id.y > 9.0) return vec3(0.0);
  float s = floor(texture2D(estado, (id + 0.5) / 10.0).r * 255.0 + 0.5);
  if (s < 0.5) return vec3(0.0);
  vec2 q = fract(l) - 0.5;
  float fase = acaso(id + lado * 17.0) * 6.283;
  if (s > 3.5) {
    float dc = length(q);
    float los = abs(q.x) + abs(q.y);
    if (s < 4.5) {
      float traco = step(0.0, sin(atan(q.y, q.x) * 6.0 + uTempo * 0.9));
      float anelN = smoothstep(0.05, 0.0, abs(dc - 0.26)) * traco;
      return uCorLua * (anelN * 1.7 + smoothstep(0.45, 0.0, dc) * 0.3);
    }
    if (s < 5.5) {
      return uCorLanterna * (smoothstep(0.05, 0.0, abs(los - 0.34)) * 1.9 + smoothstep(0.34, 0.0, los) * 0.18);
    }
    if (s < 6.5) {
      return uCorPlancton * smoothstep(0.1, 0.0, dc) * 0.5;
    }
    if (s < 7.5) {
      float mq = max(abs(q.x), abs(q.y));
      float canto = step(0.17, abs(q.x)) * step(0.17, abs(q.y)) * smoothstep(0.06, 0.0, abs(mq - 0.36));
      return uCorLanterna * (canto * 1.5 * (0.7 + 0.3 * sin(uTempo * 2.4 + fase)) + 0.04);
    }
    return uCorLanterna * (smoothstep(0.32, 0.2, los) * (1.1 + 0.5 * sin(uTempo * 5.0)) + smoothstep(0.5, 0.0, dc) * 0.5);
  }
  if (s < 1.5) {
    float pulso = 0.75 + 0.25 * sin(uTempo * 1.6 + fase);
    float d = length(q);
    float anel = smoothstep(0.055, 0.0, abs(d - 0.24 * pulso - 0.03));
    float miolo = smoothstep(0.07, 0.0, d);
    return uCorPlancton * (anel * 1.5 + miolo * 1.2 + smoothstep(0.5, 0.0, d) * 0.12);
  }
  float d1 = abs(q.x - q.y) * 0.7071;
  float d2 = abs(q.x + q.y) * 0.7071;
  float dentro = step(max(abs(q.x), abs(q.y)), 0.3);
  float xis = smoothstep(0.05, 0.0, min(d1, d2)) * dentro;
  float tremula = 0.8 + 0.2 * sin(uTempo * 7.0 + fase * 3.0);
  if (s < 2.5) {
    return uCorBrasa * (xis * 2.2 * tremula + smoothstep(0.55, 0.0, length(q)) * 0.3);
  }
  float moldura = smoothstep(0.38, 0.47, max(abs(q.x), abs(q.y)));
  vec3 corLado = lado < 0.5 ? uCorBrasa : uCorMedusa;
  return uCorBrasa * xis * 0.9 + corLado * (moldura * 0.5 + 0.1);
}

vec3 grade(vec4 tb, sampler2D estado, float lado) {
  if (tb.z < 0.002) return vec3(0.0);
  vec2 l = vMundo.xz - tb.xy + 5.0;
  if (l.x < -0.2 || l.y < -0.2 || l.x > 10.2 || l.y > 10.2) return vec3(0.0);
  vec2 dentroV = step(vec2(-0.04), l) * step(l, vec2(10.04));
  float dentro = dentroV.x * dentroV.y;
  vec2 fw = fwidth(l) * 1.3;
  vec2 perto = abs(fract(l + 0.5) - 0.5);
  float lx = 1.0 - smoothstep(0.012, 0.012 + fw.x, perto.x);
  float lz = 1.0 - smoothstep(0.012, 0.012 + fw.y, perto.y);
  float linha = max(lx, lz) * dentro;
  vec2 db = min(abs(l), abs(l - 10.0));
  float borda = (1.0 - smoothstep(0.03, 0.03 + max(fw.x, fw.y) * 1.5, min(db.x, db.y))) * dentro;
  vec3 cor = lado < 0.5 ? uCorPlancton : uCorMedusa;
  vec3 r = cor * (linha * 0.15 + borda * 0.8 + dentro * 0.014) * tb.z;
  r += marcas(estado, l, lado) * tb.z * dentro;
  return r;
}

void main() {
  vec2 p = vMundo.xz;
  float dist = distance(cameraPosition, vMundo);
  vec3 o = ondas(p);
  vec2 g = o.yz;
  float perto = exp(-dist * 0.035);
  g += vec2(cos(p.x * 3.1 + uTempo * 1.9 + p.y * 1.3), cos(p.y * 2.7 - uTempo * 1.6 + p.x * 0.9)) * 0.04 * perto;
  g += vec2(cos(p.x * 7.3 - uTempo * 2.4 + p.y * 4.1), cos(p.y * 6.1 + uTempo * 2.1 - p.x * 3.3)) * 0.022 * perto;
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 v = normalize(cameraPosition - vMundo);

  float fres = pow(1.0 - max(dot(n, v), 0.0), 4.0);
  vec3 refl = reflect(-v, n);
  vec3 ceu = mix(uCorHorizonte, uCorZenite, pow(max(refl.y, 0.0), 0.5));
  float lua = max(dot(refl, uLuaDir), 0.0);
  float brilhoLua = min(pow(lua, 520.0) * 0.9, 0.3) + pow(lua, 90.0) * 0.05;

  vec3 cor = mix(uCorFundo, uCorRaso, smoothstep(-0.3, 0.32, vAltura) * 0.55 + 0.1);
  cor = mix(cor, ceu, clamp(fres, 0.0, 1.0) * 0.8);
  cor += uCorLua * brilhoLua;

  // Ondulações de tiro: dois anéis que se abrem e somem.
  float agito = 0.0;
  for (int i = 0; i < ${N_OND}; i++) {
    vec4 on = uOndulacoes[i];
    float idade = uTempo - on.z;
    if (idade > 0.0 && idade < ${f(DUR_OND)}) {
      float d = distance(p, on.xy);
      float some = 1.0 - idade / ${f(DUR_OND)};
      float larg = 0.14 + idade * 0.1;
      float a1 = exp(-pow((d - idade * 2.4) / larg, 2.0));
      float a2 = exp(-pow((d - idade * 1.3) / larg, 2.0)) * 0.6;
      float forca = (a1 + a2) * some * some * abs(on.w);
      cor += (on.w > 0.0 ? uCorPlancton : uCorBrasa) * forca * 1.7;
      agito += forca + exp(-d * d * 0.6) * some * abs(on.w) * 0.6;
    }
  }

  // Luzes pousadas na água: navios, fogo, farol.
  for (int i = 0; i < ${N_BRILHOS}; i++) {
    vec4 c = uBrilhosCor[i];
    if (c.a > 0.001) {
      vec4 b = uBrilhos[i];
      vec2 q = (p - b.xy) / b.zw;
      float m = exp(-dot(q, q) * 1.6);
      cor += c.rgb * m * c.a;
      agito += m * c.a * 0.35;
    }
  }

  // Plâncton: pontos que piscam, mais onde a água se agita.
  vec2 gp = p * 2.7;
  vec2 idp = floor(gp);
  float hp = acaso(idp);
  vec2 desloc = (vec2(acaso(idp + 7.1), acaso(idp + 3.7)) - 0.5) * 0.7;
  float dp = length(fract(gp) - 0.5 - desloc);
  float pisca = pow(max(sin(uTempo * (0.5 + hp * 1.7) + hp * 40.0), 0.0), 8.0);
  float crista = smoothstep(0.02, 0.24, vAltura);
  float ponto = smoothstep(0.1, 0.0, dp) * pisca * step(0.5, hp) * (0.12 + crista * 0.9 + agito * 2.6);
  cor += uCorPlancton * ponto * 1.5 * (0.25 + perto);

  cor += grade(uTabuleiros[0], uEstado0, 0.0);
  cor += grade(uTabuleiros[1], uEstado1, 1.0);

  for (int i = 0; i < ${N_CASAS}; i++) {
    vec4 c = uCasas[i];
    if (c.w > 0.001) {
      vec2 q = abs(p - c.xy);
      float m = max(q.x, q.y);
      float dentro = 1.0 - smoothstep(0.44, 0.5, m);
      float aro = smoothstep(0.32, 0.46, m) * dentro;
      cor += corDe(c.z) * (dentro * 0.2 + aro * 1.2) * c.w;
    }
  }

  // Tempestade: a água de fora escurece e a borda do mar calmo acende.
  if (uOlho.w > 0.001) {
    vec2 q = p - uOlho.xy;
    float borda = length(q) - uOlho.z + sin(atan(q.y, q.x) * 26.0 + uTempo * 2.0) * 0.2;
    cor = mix(cor, cor * 0.4 + uCorHorizonte * 0.2, smoothstep(-0.5, 2.5, borda) * uOlho.w);
    cor += mix(uCorLua, uCorMedusa, 0.6) * (exp(-pow(borda / 0.26, 2.0)) * 0.9 + exp(-abs(borda) * 0.9) * 0.16) * uOlho.w;
  }

  float nev = 1.0 - exp(-pow(dist * uNevoa, 2.0));
  cor = mix(cor, uCorHorizonte, nev);
  gl_FragColor = vec4(cor, 1.0);
}
`;

/** Uma luz pousada na água. Depois de `apaga` não faz mais nada. */
export interface Brilho {
  poe(x: number, z: number, rx: number, rz: number): void;
  forca(v: number): void;
  apaga(): void;
}

const SEM_BRILHO: Brilho = { poe() {}, forca() {}, apaga() {} };

function texturaVazia(): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array(400), 10, 10, THREE.RGBAFormat);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

const vetores = (n: number, cria: () => THREE.Vector4) => ({ value: Array.from({ length: n }, cria) });

function criaUniformes() {
  return {
    uTempo: { value: 0 },
    uLuaDir: { value: PALETA.luaDir.clone() },
    uCorFundo: { value: PALETA.aguaFunda },
    uCorRaso: { value: PALETA.aguaRasa },
    uCorHorizonte: { value: PALETA.horizonte },
    uCorZenite: { value: PALETA.zenite },
    uCorLua: { value: PALETA.lua },
    uCorPlancton: { value: PALETA.plancton },
    uCorBrasa: { value: PALETA.brasa },
    uCorLanterna: { value: PALETA.lanterna },
    uCorMedusa: { value: PALETA.medusa },
    uNevoa: { value: PALETA.nevoa },
    uOndulacoes: vetores(N_OND, () => new THREE.Vector4(0, 0, -100, 0)),
    uTabuleiros: vetores(2, () => new THREE.Vector4()),
    uEstado0: { value: texturaVazia() },
    uEstado1: { value: texturaVazia() },
    uOlho: { value: new THREE.Vector4() },
    uCasas: vetores(N_CASAS, () => new THREE.Vector4()),
    uBrilhos: vetores(N_BRILHOS, () => new THREE.Vector4(0, 0, 1, 1)),
    uBrilhosCor: vetores(N_BRILHOS, () => new THREE.Vector4()),
  };
}

export class Agua {
  readonly uniformes = criaUniformes();
  readonly malha: THREE.Mesh;
  tempo = 0;
  private proxOnd = 0;
  private readonly livres = Array.from({ length: N_BRILHOS }, (_, i) => i).reverse();

  constructor() {
    const geometria = new THREE.PlaneGeometry(460, 460, 300, 300).rotateX(-Math.PI / 2);
    const material = new THREE.ShaderMaterial({ uniforms: this.uniformes, vertexShader, fragmentShader });
    this.malha = new THREE.Mesh(geometria, material);
    this.malha.frustumCulled = false;
  }

  atualiza(t: number): void {
    this.tempo = t;
    this.uniformes.uTempo.value = t;
  }

  // força > 0 acende plâncton; força < 0 acende brasa.
  ondula(x: number, z: number, forca = 1): void {
    this.uniformes.uOndulacoes.value[this.proxOnd]!.set(x, z, this.tempo, forca);
    this.proxOnd = (this.proxOnd + 1) % N_OND;
  }

  /** `reserva`: quantas luzes precisam sobrar para esta acender. */
  brilho(cor: THREE.Color, intensidade = 1, reserva = 0): Brilho {
    if (this.livres.length <= reserva) return SEM_BRILHO;
    const i = this.livres.pop()!;
    const pos = this.uniformes.uBrilhos.value[i]!;
    const c = this.uniformes.uBrilhosCor.value[i]!;
    c.set(cor.r, cor.g, cor.b, intensidade);
    let aceso = true;
    return {
      poe: (x, z, rx, rz) => {
        if (aceso) pos.set(x, z, rx, rz);
      },
      forca: (v) => {
        if (aceso) c.w = v;
      },
      apaga: () => {
        if (!aceso) return;
        aceso = false;
        c.w = 0;
        this.livres.push(i);
      },
    };
  }
}
