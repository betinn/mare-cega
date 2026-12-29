// O relógio do servidor visto daqui, e a posição dos barcos entre um retrato e outro.

import type { NauEm } from '../../protocolo';
import { TIQUE_MS, volta } from './medidas';

/** Folga, em tiques, para o que chega um pouco atrasado ainda cair na hora certa. */
const FOLGA = 1;

export class RelogioDoMar {
  private atraso = Infinity;

  zera(): void {
    this.atraso = Infinity;
  }

  /** Chegou uma mensagem do tique `k`. A que veio mais depressa é a que mais diz a verdade. */
  ouve(k: number): void {
    const a = performance.now() - k * TIQUE_MS;
    if (a < this.atraso) this.atraso = a;
    else this.atraso += (a - this.atraso) * 0.04;
  }

  /** O tique que se mostra agora, com fração. */
  get agora(): number {
    return this.atraso === Infinity ? 0 : (performance.now() - this.atraso) / TIQUE_MS - FOLGA;
  }
}

export interface Pose {
  x: number;
  z: number;
  rumo: number;
}

/** Onde estará seguindo a mesma curva por `t` segundos. */
function projeta([x, z, rumo, vel, guina]: NauEm, t: number): Pose {
  const meio = rumo + (guina * t) / 2;
  return { x: x + Math.sin(meio) * vel * t, z: z - Math.cos(meio) * vel * t, rumo: rumo + guina * t };
}

/** Um barco que anda sozinho entre os retratos e corrige o rumo sem dar salto. */
export class Trilho {
  readonly pose: Pose = { x: 0, z: 0, rumo: 0 };
  em: NauEm = [0, 0, 0, 0, 0];
  private k = 0;
  private readonly erro: Pose = { x: 0, z: 0, rumo: 0 };

  recebe(em: NauEm, k: number, agora: number, salta = false): void {
    const antes = { ...this.pose };
    this.em = em;
    this.k = k;
    const novo = projeta(em, this.passou(agora));
    const e = this.erro;
    e.x = antes.x - novo.x;
    e.z = antes.z - novo.z;
    e.rumo = volta(antes.rumo - novo.rumo);
    if (salta || Math.hypot(e.x, e.z) > 4) e.x = e.z = e.rumo = 0;
    this.anda(0, agora);
  }

  private passou(agora: number): number {
    // Sem notícia por muito tempo o barco para onde está.
    return (Math.min(Math.max(agora - this.k, -10), 40) * TIQUE_MS) / 1000;
  }

  anda(dt: number, agora: number): void {
    const f = Math.exp(-dt * 5);
    const e = this.erro;
    e.x *= f;
    e.z *= f;
    e.rumo *= f;
    const p = projeta(this.em, this.passou(agora));
    this.pose.x = p.x + e.x;
    this.pose.z = p.z + e.z;
    this.pose.rumo = p.rumo + e.rumo;
  }
}
