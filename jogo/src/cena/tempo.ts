// Animações por tempo de relógio, com garantia por setTimeout (o quadro para em aba escondida).
// Cada sequência é uma `Linha`: pode ser apressada (vai ao fim) ou cancelada (para onde está).

import { clamp, curva, type Curva } from './util';

/** 'partida' morre em `limpa()`; 'cena' não. */
export type Grupo = 'partida' | 'cena';

export interface Movimento {
  /** Segundos. */
  dur: number;
  atraso?: number;
  curva?: Curva;
  passo?: (v: number, k: number) => void;
}

class Cancelada extends Error {}

interface Ativa {
  linha: Linha;
  inicio: number;
  dur: number;
  curva: Curva;
  passo: Movimento['passo'];
  timer: number;
  resolve: () => void;
}

export class Linha {
  apressada = false;
  cancelada = false;
  readonly grupo: Grupo;
  private readonly relogio: Relogio;

  constructor(relogio: Relogio, grupo: Grupo) {
    this.relogio = relogio;
    this.grupo = grupo;
  }

  anima(m: Movimento): Promise<void> {
    const fim = async () => {
      if (!this.cancelada) await this.relogio.agenda(this, m);
      if (this.cancelada) throw new Cancelada();
    };
    const p = fim();
    // Quem não espera a animação não pode deixar rejeição solta.
    p.catch(() => {});
    return p;
  }

  espera(segundos: number): Promise<void> {
    return this.anima({ dur: segundos });
  }
}

export class Relogio {
  private readonly ativas = new Set<Ativa>();
  private readonly linhas = new Set<Linha>();

  agenda(linha: Linha, m: Movimento): Promise<void> {
    const c = m.curva ?? curva.vaivem;
    if (linha.apressada || document.hidden) {
      m.passo?.(c(1), 1);
      return Promise.resolve();
    }
    const atraso = (m.atraso ?? 0) * 1000;
    const dur = Math.max(m.dur * 1000, 1);
    return new Promise((resolve) => {
      const a: Ativa = { linha, inicio: performance.now() + atraso, dur, curva: c, passo: m.passo, timer: 0, resolve };
      a.timer = window.setTimeout(() => this.conclui(a), atraso + dur + 60);
      this.ativas.add(a);
    });
  }

  tique(): void {
    const agora = performance.now();
    for (const a of this.ativas) {
      if (agora < a.inicio) continue;
      const k = clamp((agora - a.inicio) / a.dur);
      if (k >= 1) this.conclui(a);
      else a.passo?.(a.curva(k), k);
    }
  }

  private conclui(a: Ativa): void {
    if (!this.ativas.delete(a)) return;
    window.clearTimeout(a.timer);
    a.passo?.(a.curva(1), 1);
    a.resolve();
  }

  /**
   * Roda uma sequência. A promessa nunca rejeita e, com `ms`, termina dentro dele:
   * no prazo o que falta é levado ao fim.
   */
  async roda(f: (linha: Linha) => Promise<void> | void, grupo: Grupo = 'partida', ms?: number): Promise<void> {
    const linha = new Linha(this, grupo);
    this.linhas.add(linha);
    const prazo = ms === undefined ? 0 : window.setTimeout(() => this.apressaLinha(linha), Math.max(0, ms - 20));
    try {
      await f(linha);
    } catch (erro) {
      if (!(erro instanceof Cancelada)) console.error(erro);
    } finally {
      window.clearTimeout(prazo);
      this.linhas.delete(linha);
    }
  }

  private apressaLinha(linha: Linha): void {
    linha.apressada = true;
    for (const a of [...this.ativas]) if (a.linha === linha) this.conclui(a);
  }

  apressa(): void {
    for (const l of this.linhas) l.apressada = true;
    for (const a of [...this.ativas]) this.conclui(a);
  }

  cancela(grupo: Grupo): void {
    for (const l of this.linhas) if (l.grupo === grupo) l.cancelada = true;
    for (const a of [...this.ativas]) {
      if (a.linha.grupo !== grupo) continue;
      a.linha.cancelada = true;
      this.ativas.delete(a);
      window.clearTimeout(a.timer);
      a.resolve();
    }
  }
}
