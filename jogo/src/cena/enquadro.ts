// Onde ficam os dois mares e de onde a câmera os vê, conforme o formato da tela.

import * as THREE from 'three';
import type { Quem } from '../protocolo';

export interface Vista {
  pos: THREE.Vector3;
  alvo: THREE.Vector3;
}

export interface Disposicao {
  ladoALado: boolean;
  mares: Record<Quem, { x: number; z: number }>;
}

/** Lado a lado em tela larga (o seu à esquerda); em pé, um atrás do outro (o seu perto). */
export function disposicao(aspecto: number): Disposicao {
  const ladoALado = aspecto > 1.2;
  return {
    ladoALado,
    mares: ladoALado
      ? { voce: { x: -6.7, z: 0 }, rival: { x: 6.7, z: 0 } }
      : { voce: { x: 0, z: 6.5 }, rival: { x: 0, z: -6.5 } },
  };
}

const rad = THREE.MathUtils.degToRad;

function vista(x: number, z: number, elev: number, d: number): Vista {
  const el = rad(elev);
  return { alvo: new THREE.Vector3(x, 0, z), pos: new THREE.Vector3(x, Math.sin(el) * d, z + Math.cos(el) * d) };
}

// Um só tabuleiro em destaque, para posicionar a frota.
export function vistaPreparo(camera: THREE.PerspectiveCamera, mar: { x: number; z: number }): Vista {
  const estreita = camera.aspect < 0.8;
  const elev = estreita ? 62 : 58;
  const folga = estreita ? 0.44 : 0.62;
  const meio = Math.tan(rad(camera.fov / 2));
  const lado = 13;
  const dH = (lado / 2 / (meio * camera.aspect)) * 1.12;
  const dV = (lado * Math.sin(rad(elev))) / 2 / (meio * folga);
  const dx = estreita ? 0 : mar.x + (camera.aspect > 1.25 ? -2.4 : 0);
  return vista(dx, mar.z + (estreita ? 4.2 : 0.4), elev, Math.max(dH, dV));
}

// Faixas da tela em pé tomadas pelo placar (em cima) e pela mão de cartas (embaixo).
const TOPO = 0.14;
const BASE = 0.2;

/** Os dois mares à vista, parados. */
export function vistaBatalha(camera: THREE.PerspectiveCamera, ladoALado: boolean): Vista {
  const meio = Math.tan(rad(camera.fov / 2));
  if (ladoALado) {
    const elev = 60;
    const dH = (27.5 / 2 / (meio * camera.aspect)) * 1.08;
    const dV = (13 * Math.sin(rad(elev))) / 2 / (meio * 0.56);
    return vista(0, -1.9, elev, Math.max(dH, dV));
  }

  // Em pé: a menor distância em que os dois mares, com as coordenadas, cabem na faixa livre.
  const elev = 66;
  const s = Math.sin(rad(elev));
  const c = Math.cos(rad(elev));
  const [zLonge, zPerto, meiaLargura] = [-12.6, 11.6, 6.2];
  const alto = 1 - 2 * TOPO;
  const baixo = -1 + 2 * BASE;
  const naTela = (z: number, dz: number, d: number) => (-(z - dz) * s) / ((d - (z - dz) * c) * meio);

  // Para uma distância, o alvo que centra os mares na faixa.
  const centra = (d: number) => {
    let [a, b] = [-20, 20];
    for (let i = 0; i < 30; i++) {
      const dz = (a + b) / 2;
      if (naTela(zLonge, dz, d) + naTela(zPerto, dz, d) > alto + baixo) b = dz;
      else a = dz;
    }
    return (a + b) / 2;
  };
  const cabe = (d: number) => {
    const dz = centra(d);
    const largura = meiaLargura / ((d - (zPerto - dz) * c) * meio * camera.aspect);
    return naTela(zLonge, dz, d) <= alto && naTela(zPerto, dz, d) >= baixo && largura <= 0.98;
  };

  let [perto, longe] = [15, 200];
  for (let i = 0; i < 30; i++) {
    const d = (perto + longe) / 2;
    if (cabe(d)) longe = d;
    else perto = d;
  }
  return vista(0, centra(longe), elev, longe);
}
