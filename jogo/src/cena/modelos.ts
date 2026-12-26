// Carrega os modelos (GLB) uma vez e entrega cópias prontas para a cena.
// Origem e licença de cada arquivo: public/modelos/LICENCAS.md

import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const ARQUIVOS = [
  'ship-large', 'ship-medium', 'ship-small', 'boat-row-large',
  'ship-pirate-large', 'ship-pirate-medium', 'ship-pirate-small', 'ship-ghost', 'boat-row-small',
  'cannon-ball', 'rocks-a', 'rocks-b', 'rocks-c', 'tower-watch', 'barrel', 'bottle', 'crate',
  'tubarao', 'tentaculo',
] as const;

export type Arquivo = (typeof ARQUIVOS)[number];

const guardados = new Map<Arquivo, GLTF>();

const malhas = (raiz: THREE.Object3D, f: (m: THREE.Mesh) => void) =>
  raiz.traverse((o) => {
    if (o instanceof THREE.Mesh) f(o);
  });

const materiais = (m: THREE.Mesh) => (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[];

function prepara(gltf: GLTF): void {
  malhas(gltf.scene, (o) => {
    if (o instanceof THREE.SkinnedMesh) o.frustumCulled = false;
    for (const m of materiais(o)) {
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

export async function carregaModelos(aoProgresso: (k: number) => void): Promise<void> {
  const loader = new GLTFLoader();
  const pasta = `${import.meta.env.BASE_URL}modelos/`;
  let feitos = 0;
  await Promise.all(
    ARQUIVOS.map(async (nome) => {
      if (!guardados.has(nome)) {
        const gltf = await loader.loadAsync(`${pasta}${nome}.glb`);
        prepara(gltf);
        guardados.set(nome, gltf);
      }
      aoProgresso(++feitos / ARQUIVOS.length);
    }),
  );
}

export interface Instancia {
  obj: THREE.Object3D;
  clipes: THREE.AnimationClip[];
}

export function instancia(nome: Arquivo): Instancia {
  const gltf = guardados.get(nome)!;
  const obj = gltf.animations.length ? SkeletonUtils.clone(gltf.scene) : gltf.scene.clone(true);
  return { obj, clipes: gltf.animations };
}

/** Animação pelo trecho do nome, já tocando. */
export function toca({ obj, clipes }: Instancia, trecho: string): THREE.AnimationMixer {
  const mixer = new THREE.AnimationMixer(obj);
  const clipe = clipes.find((c) => c.name.toLowerCase().includes(trecho)) ?? clipes[0]!;
  mixer.clipAction(clipe).play();
  return mixer;
}

/** Solta o que uma cópia animada criou na GPU (geometria e material são do molde). */
export function solta(obj: THREE.Object3D, mixer: THREE.AnimationMixer): void {
  mixer.stopAllAction();
  mixer.uncacheRoot(obj);
  obj.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose();
  });
}

// Material violeta da frota da Maré. Um por material de origem, reaproveitado em toda partida.
const violetas = new Map<THREE.Material, THREE.Material>();

export function violeta(obj: THREE.Object3D): void {
  const cor = new THREE.Color('#b9a8ff');
  const emissivo = new THREE.Color('#5a35c8');
  const troca = (m: THREE.MeshStandardMaterial) => {
    let c = violetas.get(m) as THREE.MeshStandardMaterial | undefined;
    if (!c) {
      c = m.clone();
      c.color.multiply(cor);
      c.emissive = emissivo.clone();
      c.emissiveMap = null;
      c.emissiveIntensity = 0.5;
      violetas.set(m, c);
    }
    return c;
  };
  malhas(obj, (o) => {
    o.material = Array.isArray(o.material) ? materiais(o).map(troca) : troca(o.material as THREE.MeshStandardMaterial);
  });
}

export interface Normalizado {
  grupo: THREE.Group;
  /** Medidas já na escala final. */
  tam: THREE.Vector3;
}

// Põe o modelo num grupo com o tamanho pedido, centrado e com a base em y = 0.
export function normaliza(
  obj: THREE.Object3D,
  medida: { comprimento: number; eixo?: 'z' | 'auto' } | { altura: number },
): Normalizado {
  const grupo = new THREE.Group();
  grupo.add(obj);
  obj.updateMatrixWorld(true);
  obj.traverse((o) => {
    if (o instanceof THREE.SkinnedMesh) {
      o.skeleton.update();
      o.computeBoundingBox();
    }
  });
  const caixa = new THREE.Box3().setFromObject(obj, true);
  const tam = caixa.getSize(new THREE.Vector3());
  const centro = caixa.getCenter(new THREE.Vector3());
  const s =
    'altura' in medida ? medida.altura / tam.y : medida.comprimento / (medida.eixo === 'auto' ? Math.max(tam.x, tam.z) : tam.z);
  obj.position.set(-centro.x, -caixa.min.y, -centro.z);
  grupo.scale.setScalar(s);
  return { grupo, tam: tam.multiplyScalar(s) };
}
