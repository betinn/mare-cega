// O que se sabe de um mar. Uma marca nunca apaga outra que diga mais.
import { FROTA } from '../dados';
import type { MarcaMar } from '../contratos';
import type { Casa, Posto } from '../protocolo';

const FORCA: Record<MarcaMar, number> = {
  nada: 0,
  talvez: 1,
  defendido: 2,
  vazio: 3,
  revelado: 4,
  nevoa: 5,
  agua: 6,
  acerto: 6,
  isca: 6,
  fundo: 7,
};

export class Mar {
  private marcas = new Map<Casa, MarcaMar>();

  em(casa: Casa): MarcaMar {
    return this.marcas.get(casa) ?? 'nada';
  }

  /** Falso se a casa já dizia mais. `troca` vale mesmo assim (a isca que vira água). */
  poe(casa: Casa, marca: MarcaMar, troca = false): boolean {
    if (!troca && FORCA[marca] < FORCA[this.em(casa)]) return false;
    this.marcas.set(casa, marca);
    return true;
  }

  atirada(casa: Casa): boolean {
    return FORCA[this.em(casa)] >= FORCA.nevoa;
  }

  livres(): Casa[] {
    return Array.from({ length: 100 }, (_, c) => c).filter((c) => !this.atirada(c));
  }

  limpa(): void {
    this.marcas.clear();
  }
}

export function casasDe(posto: Posto): Casa[] {
  const n = FROTA.find((d) => d.id === posto.navio)?.n ?? 0;
  return Array.from({ length: n }, (_, k) => posto.casa + k * (posto.horiz ? 1 : 10));
}

/** As casas encostadas no navio, na diagonal também: como os navios não se tocam, são água. */
export function emVolta(posto: Posto): Casa[] {
  const dele = casasDe(posto);
  const volta = new Set<Casa>();
  for (const casa of dele) {
    for (let dl = -1; dl <= 1; dl++) {
      for (let dc = -1; dc <= 1; dc++) {
        const lin = Math.floor(casa / 10) + dl;
        const col = (casa % 10) + dc;
        if (lin >= 0 && lin < 10 && col >= 0 && col < 10) volta.add(lin * 10 + col);
      }
    }
  }
  for (const casa of dele) volta.delete(casa);
  return [...volta];
}
