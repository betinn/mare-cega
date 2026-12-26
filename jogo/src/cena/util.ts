// Curvas de movimento e sorteio.

export const clamp = (v: number, a = 0, b = 1): number => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const sorteio = (a: number, b: number): number => a + Math.random() * (b - a);

export type Curva = (t: number) => number;

// As mesmas curvas do design system (tokens.css), em função.
export const curva = {
  reta: (t: number) => t,
  chega: (t: number) => 1 - Math.pow(1 - t, 4),
  vaivem: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  recua: (t: number) => t * t * t,
  salto: (t: number) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  quica: (t: number) => {
    const n = 7.5625;
    const d = 2.75;
    if (t < 1 / d) return n * t * t;
    if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
    if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
    return n * (t -= 2.625 / d) * t + 0.984375;
  },
} satisfies Record<string, Curva>;
