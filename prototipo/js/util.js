// Utilidades do protótipo: curvas de movimento, animações por tempo e sorteio.

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const sorteio = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
export const escolhe = (lista) => lista[Math.floor(Math.random() * lista.length)];

// As mesmas curvas do design system (tokens.css), em função.
export const curva = {
  reta: (t) => t,
  chega: (t) => 1 - Math.pow(1 - t, 4),
  vaivem: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  recua: (t) => t * t * t,
  salto: (t) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  quica: (t) => {
    const n = 7.5625;
    const d = 2.75;
    if (t < 1 / d) return n * t * t;
    if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
    if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
    return n * (t -= 2.625 / d) * t + 0.984375;
  },
};

const ativas = new Set();

// Anima de 0 a 1 em `dur` segundos. Devolve uma promessa que termina junto.
export function anima({ dur = 1, atraso = 0, curva: c = curva.vaivem, passo, fim } = {}) {
  return new Promise((resolve) => {
    ativas.add({ t: -atraso, dur: Math.max(dur, 0.0001), c, passo, fim, resolve });
  });
}

export const espera = (segundos) => anima({ dur: segundos });

export function tique(dt) {
  for (const a of ativas) {
    a.t += dt;
    if (a.t < 0) continue;
    const k = clamp(a.t / a.dur);
    a.passo?.(a.c(k), k);
    if (k >= 1) {
      ativas.delete(a);
      a.fim?.();
      a.resolve();
    }
  }
}

export const COLUNAS = 'ABCDEFGHIJ';
export const coordenada = (i, j) => `${COLUNAS[i]}${j + 1}`;
