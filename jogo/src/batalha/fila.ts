// Fila das animações: uma de cada vez, em ordem, cada uma dentro do seu tempo.
// Cortada (ou com a aba escondida), ainda percorre tudo, para o estado ficar certo.

export interface Passo {
  /** Tempo que este passo ainda tem, já descontado o atraso da fila. */
  readonly ms: number;
  /** Falso quando não há o que mostrar: fila cortada ou aba escondida. */
  vivo(): boolean;
  /** A batalha foi refeita ou largada: nada mais deste passo vale. */
  velho(): boolean;
  /** Toca uma animação sem passar do tempo. */
  toca(f: (ms: number) => Promise<void>, ms?: number): Promise<void>;
  espera(ms: number): Promise<void>;
}

interface Item {
  ordem: number;
  ms: number;
  devido: number;
  faz: (p: Passo) => Promise<void> | void;
}

const dorme = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class Fila {
  private itens: Item[] = [];
  private rodando = false;
  private ordem = 0;
  /** Os passos até este número não animam. */
  private cortados = 0;
  private epoca = 0;
  private fimPrevisto = 0;
  private acorda: (() => void) | null = null;
  private vazia: () => void;

  constructor(vazia: () => void) {
    this.vazia = vazia;
  }

  get ocupada(): boolean {
    return this.rodando || this.itens.length > 0;
  }

  poe(ms: number, faz: Item['faz']): void {
    const devido = Math.max(performance.now(), this.fimPrevisto);
    this.fimPrevisto = devido + ms;
    this.itens.push({ ordem: ++this.ordem, ms, devido, faz });
    if (!this.rodando) void this.roda();
  }

  /** O que está na fila passa direto. */
  apressa(): void {
    this.cortados = this.ordem;
    this.fimPrevisto = 0;
    this.acorda?.();
  }

  /** Joga tudo fora. */
  zera(): void {
    this.epoca++;
    this.itens = [];
    this.apressa();
  }

  private async roda(): Promise<void> {
    this.rodando = true;
    for (let item = this.itens.shift(); item; item = this.itens.shift()) {
      try {
        await item.faz(this.passo(item));
      } catch (erro) {
        // Uma animação que falha não pode travar a partida.
        console.error(erro);
      }
    }
    this.rodando = false;
    this.vazia();
  }

  private passo(item: Item): Passo {
    const epoca = this.epoca;
    const resta = item.devido + item.ms - performance.now();
    const ms = Math.round(Math.min(item.ms, Math.max(item.ms * 0.35, resta)));
    const vivo = () => epoca === this.epoca && item.ordem > this.cortados && !document.hidden;
    const toca: Passo['toca'] = async (f, dur = ms) => {
      if (!vivo()) return;
      const corte = new Promise<void>((r) => (this.acorda = r));
      await Promise.race([f(dur), dorme(dur + 80), corte]);
      this.acorda = null;
    };
    return { ms, vivo, velho: () => epoca !== this.epoca, toca, espera: (dur) => toca(dorme, dur) };
  }
}
