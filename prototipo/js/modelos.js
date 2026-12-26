// Carrega os modelos (GLB) uma vez e entrega cópias prontas para a cena.
// Origem e licença de cada arquivo: ../modelos/LICENCAS.md

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { alturaOnda } from './agua.js';

const PASTA = './modelos/';

export const ARQUIVOS = [
  'ship-large', 'ship-medium', 'ship-small', 'boat-row-large',
  'ship-pirate-large', 'ship-pirate-medium', 'ship-pirate-small', 'ship-ghost', 'boat-row-small',
  'ship-wreck', 'cannon-ball', 'rocks-a', 'rocks-b', 'rocks-c', 'tower-watch', 'barrel', 'bottle', 'crate',
  'tubarao', 'tentaculo',
];

const guardados = new Map();

function prepara(gltf) {
  gltf.scene.traverse((o) => {
    if (!o.isMesh) return;
    if (o.isSkinnedMesh) o.frustumCulled = false;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      m.metalness = 0;
      m.roughness = 0.8;
      // Um pouco de luz própria: à noite, a textura continua legível.
      if (m.map) {
        m.emissiveMap = m.map;
        m.emissive = new THREE.Color(0xffffff);
      } else {
        m.emissive = m.color.clone();
      }
      m.emissiveIntensity = 0.11;
    }
  });
}

export async function carregaModelos(aoProgresso) {
  const loader = new GLTFLoader();
  let feitos = 0;
  await Promise.all(
    ARQUIVOS.map(async (nome) => {
      const gltf = await loader.loadAsync(`${PASTA}${nome}.glb`);
      prepara(gltf);
      guardados.set(nome, gltf);
      aoProgresso?.(++feitos / ARQUIVOS.length);
    }),
  );
}

export function instancia(nome) {
  const gltf = guardados.get(nome);
  const obj = gltf.animations.length ? SkeletonUtils.clone(gltf.scene) : gltf.scene.clone(true);
  obj.userData.clipes = gltf.animations;
  return obj;
}

// Troca o material por uma cópia tingida (cada lado da batalha tem a sua luz).
export function tinge(obj, { cor, emissivo, forca = 0.11 }) {
  obj.traverse((o) => {
    if (!o.isMesh) return;
    const troca = (m) => {
      const c = m.clone();
      if (cor) c.color.multiply(cor);
      if (emissivo) {
        c.emissive = emissivo.clone();
        c.emissiveMap = null;
      }
      c.emissiveIntensity = forca;
      return c;
    };
    o.material = Array.isArray(o.material) ? o.material.map(troca) : troca(o.material);
  });
  return obj;
}

// Põe o modelo num grupo com o tamanho pedido, centrado e com a base em y = 0.
export function normaliza(obj, { comprimento, altura, eixo = 'z' } = {}) {
  const grupo = new THREE.Group();
  grupo.add(obj);
  obj.updateMatrixWorld(true);
  obj.traverse((o) => {
    if (o.isSkinnedMesh) {
      o.skeleton.update();
      o.computeBoundingBox();
    }
  });
  const caixa = new THREE.Box3().setFromObject(obj, true);
  const tam = caixa.getSize(new THREE.Vector3());
  const centro = caixa.getCenter(new THREE.Vector3());
  const medida = eixo === 'auto' ? Math.max(tam.x, tam.z) : tam[eixo];
  const s = altura ? altura / tam.y : comprimento / medida;
  obj.position.set(-centro.x, -caixa.min.y, -centro.z);
  grupo.scale.setScalar(s);
  grupo.userData.tamanho = tam.multiplyScalar(s);
  return grupo;
}

export function clipe(obj, trecho) {
  return obj.userData.clipes.find((c) => c.name.toLowerCase().includes(trecho.toLowerCase()));
}

// ── Navio: modelo no tamanho das casas, balançando na onda ──────────

const CALADO = { 'boat-row-large': 0.16, 'boat-row-small': 0.16 };
const CALADO_PADRAO = 0.105; // fração da altura do modelo que fica debaixo d'água

export class Navio {
  constructor(def, lado) {
    this.def = def;
    this.lado = lado;
    this.n = def.n;
    const arquivo = lado === 'seu' ? def.seu : def.mare;
    const modelo = instancia(arquivo);
    if (lado === 'mare') {
      tinge(modelo, { cor: new THREE.Color('#b9a8ff'), emissivo: new THREE.Color('#5a35c8'), forca: 0.5 });
    }
    this.corpo = normaliza(modelo, { comprimento: def.n * 0.93 });
    this.corpo.rotation.y = Math.PI / 2; // comprimento no eixo x
    this.corpo.position.y = -this.corpo.userData.tamanho.y * (CALADO[arquivo] ?? CALADO_PADRAO);
    this.altura = this.corpo.userData.tamanho.y;

    this.balanco = new THREE.Group();
    this.balanco.add(this.corpo);
    this.raiz = new THREE.Group();
    this.raiz.add(this.balanco);

    this.fase = Math.random() * 20;
    this.afunda = 0; // 0 flutua, 1 no fundo
    this.sobe = 0; // erguido (na mão, caindo)
    this.horiz = true;
    this.brilho = null;
    this.forcaBrilho = lado === 'seu' ? 0.32 : 0.4;
  }

  poe(x, z, horiz = true) {
    this.raiz.position.x = x;
    this.raiz.position.z = z;
    this.horiz = horiz;
    this.raiz.rotation.y = horiz ? 0 : Math.PI / 2;
  }

  acende(agua, cor) {
    this.brilho ??= agua.brilho(cor, this.forcaBrilho);
  }

  apaga() {
    this.brilho?.apaga();
    this.brilho = null;
  }

  // Ponto do convés sobre a casa de índice k (0 a n-1), em coordenadas do mundo.
  conves(k, destino = new THREE.Vector3()) {
    const d = k - (this.n - 1) / 2;
    destino.set(this.raiz.position.x + (this.horiz ? d : 0), this.balanco.position.y + this.altura * 0.2, this.raiz.position.z + (this.horiz ? 0 : d));
    return destino;
  }

  atualiza(t) {
    const p = this.raiz.position;
    const a = this.afunda;
    this.balanco.position.y = alturaOnda(p.x, p.z, t) * (1 - a * 0.7) + this.sobe - a * this.altura * 0.34;
    this.balanco.rotation.x = Math.sin(t * 1.05 + this.fase) * 0.045 * (1 - a) + a * 0.42;
    this.balanco.rotation.z = Math.sin(t * 0.8 + this.fase * 1.7) * 0.028 * (1 - a) + a * 0.2;
    if (this.brilho) {
      const comp = this.n * 0.62 + 0.3;
      this.brilho.poe(p.x, p.z, this.horiz ? comp : 0.85, this.horiz ? 0.85 : comp);
      this.brilho.forca(this.forcaBrilho * this.raiz.scale.x * (1 - a * 0.5));
    }
  }
}
