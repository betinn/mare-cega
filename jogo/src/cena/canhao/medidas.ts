// Onde fica cada coisa. O mar rival está no centro do mundo; o canhão, na borda de cá, olhando para ele.

import type { Ponto } from './balistica';

/** Centro do mar rival. Cada casa mede 1. */
export const MAR = { x: 0, z: 0 };

/** Eixo do canhão: em torno dele o cano sobe e gira. */
export const EIXO: Ponto = { x: 0, y: 1.55, z: 12.1 };

/** Olho do artilheiro em relação ao eixo: acima e atrás. Gira junto com o canhão. */
export const OLHO = { y: 1.87, z: 1.27 };

/** Até onde o canhão vira para cada lado, em radianos. */
export const GIRO_MAX = 0.74;

/** Nós mostrados na tela por unidade de vento. */
export const NOS = 2.5;
