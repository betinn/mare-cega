// Medidas do mar da Tempestade. As do canhão e do casco são as de servidor/src/tempestade.rs.

import * as THREE from 'three';
import { PALETA } from '../paleta';
import type { Arquivo } from '../modelos';

/** O mar da partida fica longe das pedras e dos navios das outras telas. */
export const CENTRO = { x: 0, z: -400 };

/** Eixo do canhão sobre a água. */
export const ALTURA = 2.3;
/** Olho do artilheiro em relação ao eixo: acima e atrás. Gira com o canhão. */
export const OLHO = { y: 2, z: 1.5 };
export const COMPRIMENTO = 5;

export const TIQUE_MS = 50;
export const RECARGA_MS = 2400;
export const MINA_MS = 9000;

/** Um casco para cada lugar da sala. */
export const CASCOS: { arquivo: Arquivo; cor: THREE.Color }[] = [
  { arquivo: 'ship-large', cor: PALETA.plancton },
  { arquivo: 'ship-pirate-large', cor: PALETA.brasa },
  { arquivo: 'ship-medium', cor: PALETA.lanterna },
  { arquivo: 'ship-pirate-medium', cor: PALETA.medusa },
  { arquivo: 'ship-ghost', cor: PALETA.osso },
];

/** Quanto o barco pende com cada vida que resta, em radianos. */
export const PENDE = [0.42, 0.27, 0.18, 0.11, 0.05, 0];

/** Diferença entre dois ângulos, de -π a π. */
export function volta(a: number): number {
  const t = Math.PI * 2;
  return ((((a + Math.PI) % t) + t) % t) - Math.PI;
}
