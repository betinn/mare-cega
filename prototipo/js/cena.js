// A cena: renderizador, céu, lua, estrelas, luzes, brilho (bloom) e câmera.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Agua } from './agua.js';
import { tique } from './util.js';

// As cores da cena saem dos mesmos valores do design system (tokens.css).
export const PALETA = {
  zenite: new THREE.Color('#01040a'),
  horizonte: new THREE.Color('#0a2733'),
  aguaFunda: new THREE.Color('#020c13'),
  aguaRasa: new THREE.Color('#0a3340'),
  lua: new THREE.Color('#f4ecd9'),
  plancton: new THREE.Color('#37f0cb'),
  brasa: new THREE.Color('#ff5c2e'),
  lanterna: new THREE.Color('#ffc44d'),
  medusa: new THREE.Color('#a682ff'),
  osso: new THREE.Color('#f4ecd9'),
  luaDir: new THREE.Vector3(-0.42, 0.36, -0.83).normalize(),
  nevoa: 0.0105,
};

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

// Câmera com destino: a posição real persegue o destino em duas etapas,
// o que dá partida e chegada suaves e aceita troca de destino no meio.
class Camera {
  constructor(camera) {
    this.c = camera;
    this.dPos = new THREE.Vector3(0, 8, 40);
    this.dAlvo = new THREE.Vector3(0, 1, 0);
    this.mPos = this.dPos.clone();
    this.mAlvo = this.dAlvo.clone();
    this.pos = this.dPos.clone();
    this.alvo = this.dAlvo.clone();
    this.rigidez = 2.6;
    this.tremor = 0;
    this.orbita = null;
    this.livre = false;
  }

  fixa(pos, alvo, rigidez = 2.6) {
    this.orbita = null;
    this.dPos.copy(pos);
    this.dAlvo.copy(alvo);
    this.rigidez = rigidez;
  }

  orbitar({ centro, raio, altura, vel = 0.06, alvoY = 1, rigidez = 1.6, lado = 0 }) {
    const ang = Math.atan2(this.pos.z - centro.z, this.pos.x - centro.x);
    this.orbita = { centro: centro.clone(), raio, altura, vel, alvoY, ang, lado };
    this.rigidez = rigidez;
  }

  salta() {
    this.mPos.copy(this.dPos);
    this.pos.copy(this.dPos);
    this.mAlvo.copy(this.dAlvo);
    this.alvo.copy(this.dAlvo);
  }

  treme(forca) {
    this.tremor = Math.max(this.tremor, forca);
  }

  atualiza(dt, t) {
    if (this.livre) return;
    if (this.orbita) {
      const o = this.orbita;
      o.ang += o.vel * dt;
      this.dPos.set(o.centro.x + Math.cos(o.ang) * o.raio, o.altura, o.centro.z + Math.sin(o.ang) * o.raio);
      // `lado` desloca o alvo para a esquerda da tela: a cena fica à direita do texto.
      this.dAlvo.set(o.centro.x - Math.sin(o.ang) * o.lado, o.alvoY, o.centro.z + Math.cos(o.ang) * o.lado);
    }
    const a = 1 - Math.exp(-dt * this.rigidez);
    this.mPos.lerp(this.dPos, a);
    this.mAlvo.lerp(this.dAlvo, a);
    this.pos.lerp(this.mPos, a);
    this.alvo.lerp(this.mAlvo, a);

    this.c.position.copy(this.pos);
    // Respiração: a câmera nunca fica parada de todo.
    this.c.position.x += Math.sin(t * 0.31) * 0.12;
    this.c.position.y += Math.sin(t * 0.43 + 1.3) * 0.08;
    if (this.tremor > 0.001) {
      this.c.position.x += (Math.random() - 0.5) * this.tremor;
      this.c.position.y += (Math.random() - 0.5) * this.tremor;
      this.tremor *= Math.exp(-dt * 7);
    }
    this.c.lookAt(this.alvo);
  }
}

export class Cena {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.cena = new THREE.Scene();
    this.cena.fog = new THREE.FogExp2(PALETA.horizonte, PALETA.nevoa);
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.3, 1200);
    this.cam = new Camera(this.camera);

    this.agua = new Agua(PALETA);
    this.cena.add(this.agua.malha);

    this.montaCeu();
    this.montaLuzes();

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.cena, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.78, 0.72, 0.86);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.controles = new OrbitControls(this.camera, canvas);
    this.controles.enabled = false;
    this.controles.enableDamping = true;
    this.controles.maxPolarAngle = Math.PI * 0.492;
    this.controles.minDistance = 2.5;
    this.controles.maxDistance = 70;

    this.tempo = 0;
    this.quadros = new Set();
    this.aoRedimensionar = new Set();
    this.relogio = new THREE.Clock();
    this.raio = new THREE.Raycaster();
    this.planoMar = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    window.addEventListener('resize', () => this.redimensiona());
    this.redimensiona();
  }

  montaCeu() {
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
    this.ceu = ceu;
    this.cena.add(ceu);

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
    this.estrelas = estrelas;
    this.cena.add(estrelas);
  }

  montaLuzes() {
    this.cena.add(new THREE.HemisphereLight(0x9fd3ee, 0x0a2630, 1.15));
    const luar = new THREE.DirectionalLight(0xd6e6ff, 2.1);
    luar.position.copy(PALETA.luaDir).multiplyScalar(80);
    this.cena.add(luar);
    // Contraluz morna, como lanterna de convés, para os cascos não virarem silhueta.
    const morna = new THREE.DirectionalLight(0xffc98a, 0.75);
    morna.position.set(0.5, 0.5, 1).multiplyScalar(60);
    this.cena.add(morna);
  }

  redimensiona() {
    const l = window.innerWidth;
    const a = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(l, a, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(l, a);
    this.camera.aspect = l / a;
    this.camera.fov = l / a < 0.8 ? 50 : 38;
    this.camera.updateProjectionMatrix();
    this.escalaPontos = (a * dpr) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    for (const f of this.aoRedimensionar) f(l, a);
  }

  // Distância para um quadrado de `lado` unidades caber na tela, visto com `elev` graus.
  distanciaPara(lado, elevGraus, folgaV = 0.6) {
    const meio = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const dH = (lado / 2 / (meio * this.camera.aspect)) * 1.12;
    const dV = (lado * Math.sin(THREE.MathUtils.degToRad(elevGraus))) / 2 / (meio * folgaV);
    return Math.max(dH, dV);
  }

  // Ponto do mar debaixo do ponteiro.
  pontoNoMar(clientX, clientY, destino) {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raio.setFromCamera(ndc, this.camera);
    return this.raio.ray.intersectPlane(this.planoMar, destino);
  }

  cameraLivre(ligada, alvo) {
    this.cam.livre = ligada;
    this.controles.enabled = ligada;
    if (ligada) {
      this.controles.target.copy(alvo ?? this.cam.alvo);
      this.controles.update();
    } else {
      this.cam.pos.copy(this.camera.position);
      this.cam.mPos.copy(this.camera.position);
      this.cam.alvo.copy(this.controles.target);
      this.cam.mAlvo.copy(this.controles.target);
    }
  }

  // Um passo da cena: avança o tempo, atualiza tudo e desenha.
  passo(dt) {
    this.tempo += dt;
    tique(dt);
    this.agua.atualiza(this.tempo);
    for (const f of this.quadros) f(dt, this.tempo);
    if (this.cam.livre) this.controles.update();
    else this.cam.atualiza(dt, this.tempo);
    this.ceu.position.copy(this.camera.position);
    this.estrelas.position.copy(this.camera.position);
    this.estrelas.rotation.y = this.tempo * 0.004;
    this.composer.render(dt);
  }

  comeca() {
    const quadro = () => {
      this.passo(Math.min(this.relogio.getDelta(), 0.05));
      requestAnimationFrame(quadro);
    };
    requestAnimationFrame(quadro);
  }
}
