// A conta do tiro: gravidade, arrasto do ar e vento. Sem cena e sem sorteio:
// o mesmo disparo com o mesmo vento cai sempre no mesmo ponto.
// Quem decide onde a bala cai é o servidor (servidor/src/canhao.rs, com a mesma conta).
// Aqui ela serve para a prévia da mira e para desenhar o voo que o servidor mandou.

export interface Ponto {
  x: number;
  y: number;
  z: number;
}

/** Unidades do mar (casas) por segundo, no plano da água. */
export interface Vento {
  x: number;
  z: number;
}

export interface Disparo {
  /** Radianos. 0 aponta para o fundo do mar rival (z negativo); positivo vira à direita. */
  giro: number;
  /** Radianos acima do horizonte. */
  elev: number;
  /** Casas por segundo na boca do canhão. */
  vel: number;
}

export interface Voo {
  /** x, y, z a cada `PASSO`, da boca do canhão até a água. */
  pontos: Float32Array;
  n: number;
  /** Segundos até a água. */
  tempo: number;
  queda: { x: number; z: number };
}

export const PASSO = 1 / 120;
/** Do eixo do canhão até a boca. */
export const CANO = 1.3;
const G = 9.8;
/** Quanto o ar segura a bala e o quanto o vento a carrega. */
const ARRASTO = 0.28;
const MAX_PASSOS = 900;

const grau = Math.PI / 180;
const mistura = (a: number, b: number, k: number): number => a + (b - a) * k;

export function voa(eixo: Ponto, d: Disparo, vento: Vento): Voo {
  const ce = Math.cos(d.elev);
  const dx = Math.sin(d.giro) * ce;
  const dy = Math.sin(d.elev);
  const dz = -Math.cos(d.giro) * ce;
  let x = eixo.x + dx * CANO;
  let y = eixo.y + dy * CANO;
  let z = eixo.z + dz * CANO;
  let vx = dx * d.vel;
  let vy = dy * d.vel;
  let vz = dz * d.vel;

  const pontos = new Float32Array((MAX_PASSOS + 1) * 3);
  pontos.set([x, y, z], 0);
  let n = 1;
  let tempo = 0;
  for (; n <= MAX_PASSOS; n++) {
    vx += ARRASTO * (vento.x - vx) * PASSO;
    vy += (-G - ARRASTO * vy) * PASSO;
    vz += ARRASTO * (vento.z - vz) * PASSO;
    const [ax, ay, az] = [x, y, z];
    x += vx * PASSO;
    y += vy * PASSO;
    z += vz * PASSO;
    if (y <= 0) {
      // Ponto exato em que cruza a água.
      const k = ay / (ay - y);
      x = ax + (x - ax) * k;
      z = az + (z - az) * k;
      y = 0;
      tempo += PASSO * k;
      pontos.set([x, y, z], n * 3);
      n++;
      break;
    }
    tempo += PASSO;
    pontos.set([x, y, z], n * 3);
  }
  return { pontos: pontos.subarray(0, n * 3), n, tempo, queda: { x, z } };
}

/** Ponto do voo no instante `t`, em segundos. */
export function noVoo(voo: Voo, t: number, destino: Ponto): Ponto {
  const f = Math.min(Math.max(t / PASSO, 0), voo.n - 1);
  const i = Math.min(Math.floor(f), voo.n - 2);
  const k = f - i;
  const p = voo.pontos;
  destino.x = mistura(p[i * 3]!, p[i * 3 + 3]!, k);
  destino.y = mistura(p[i * 3 + 1]!, p[i * 3 + 4]!, k);
  destino.z = mistura(p[i * 3 + 2]!, p[i * 3 + 5]!, k);
  return destino;
}

/** Como a força (0 a 1) vira pólvora e elevação: mais força, mais pólvora, e o cano sobe junto. */
type Carga = (forca: number) => { elev: number; vel: number };

const carga: Carga = (forca) => ({ elev: mistura(22, 40, forca) * grau, vel: mistura(6.4, 15.4, forca) });

/** A da Tempestade (servidor/src/tempestade.rs): mais rasa e mais rápida, e perto o cano abaixa. */
export const cargaRasa: Carga = (forca) => ({ elev: mistura(-10, 36, forca) * grau, vel: mistura(4.5, 16.5, forca) });

/**
 * A tabela de tiro: quanto de força leva a bala a cada distância, sem vento.
 * O alcance é medido na água, a partir do eixo do canhão.
 */
export class Regua {
  readonly min: number;
  readonly max: number;
  private readonly amostras: number;
  private readonly alcances: number[] = [];
  private readonly carga: Carga;

  constructor(alturaEixo: number, daForca: Carga = carga, amostras = 96) {
    this.amostras = amostras;
    this.carga = daForca;
    const eixo = { x: 0, y: alturaEixo, z: 0 };
    const calmo = { x: 0, z: 0 };
    for (let i = 0; i <= amostras; i++) {
      const { queda } = voa(eixo, { giro: 0, ...daForca(i / amostras) }, calmo);
      const r = Math.hypot(queda.x, queda.z);
      // Só o trecho em que mais força leva mais longe.
      if (this.alcances.length && r <= this.alcances.at(-1)!) break;
      this.alcances.push(r);
    }
    this.min = this.alcances[0]!;
    this.max = this.alcances.at(-1)!;
  }

  /** Força (0 a 1 da tabela) para o alcance pedido. */
  private forca(alcance: number): number {
    const a = this.alcances;
    const ultimo = a.length - 1;
    if (alcance <= a[0]!) return 0;
    if (alcance >= a[ultimo]!) return ultimo;
    let i = 0;
    let j = ultimo;
    while (j - i > 1) {
      const m = (i + j) >> 1;
      if (a[m]! <= alcance) i = m;
      else j = m;
    }
    return i + (alcance - a[i]!) / (a[j]! - a[i]!);
  }

  /** Força de 0 a 1, como o servidor a recebe. */
  forcaDe(alcance: number): number {
    return this.forca(alcance) / this.amostras;
  }

  disparo(giro: number, alcance: number): Disparo {
    return { giro, ...this.carga(this.forcaDe(alcance)) };
  }
}
