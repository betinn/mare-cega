// A mira: o tiro comum e as cartas que precisam de casa.
import type { Cena, Ponteiro, TomMira } from '../contratos';
import { carta, forma } from '../dados';
import type { Casa, IdCarta, Jogada, Quem } from '../protocolo';
import type { Mar } from './mar';

export type Escolha =
  | { t: 'atirar'; casa: Casa }
  | { t: 'carta'; jogada: Jogada }
  /** Algo mudou na mira (casa marcada na salva, área à espera do segundo toque). */
  | { t: 'mira' }
  | null;

/** Cartas que cobrem mais de uma casa: no toque, o primeiro só mostra. */
const DE_AREA: readonly IdCarta[] = ['linha', 'carga', 'sonar'];

export class Mira {
  escolhida: IdCarta | null = null;
  private selecao: Casa[] = [];
  private horiz = true;
  private sobre: Ponteiro | null = null;
  /** Área mostrada no toque, esperando a confirmação. */
  private armada: { casa: Casa; casas: Casa[] } | null = null;

  private cena: Cena;
  private mares: Record<Quem, Mar>;
  private temNavio: (casa: Casa) => boolean;

  constructor(cena: Cena, mares: Record<Quem, Mar>, temNavio: (casa: Casa) => boolean) {
    this.cena = cena;
    this.mares = mares;
    this.temNavio = temNavio;
  }

  escolhe(id: IdCarta | null): void {
    this.escolhida = id;
    this.selecao = [];
    this.armada = null;
  }

  gira(): void {
    this.horiz = !this.horiz;
    if (this.armada) this.armada = { casa: this.armada.casa, casas: this.casas(this.armada.casa) };
  }

  aponta(p: Ponteiro | null): void {
    this.sobre = p;
  }

  dica(): string {
    if (!this.escolhida) return '';
    if (this.armada) return 'Toque de novo para confirmar.';
    if (this.escolhida === 'salva') {
      const n = this.quantas();
      return n === 3 ? `Escolha três casas · ${this.selecao.length} de 3` : `Escolha as casas · ${this.selecao.length} de ${n}`;
    }
    return carta(this.escolhida).dica ?? '';
  }

  toca(p: Ponteiro, toque: boolean): Escolha {
    const id = this.escolhida;
    if (p.mar !== this.marDaMira()) return null;
    this.sobre = p;
    const casas = this.casas(p.casa);
    // Segundo toque dentro da área mostrada: confirma a que está à vista.
    if (this.armada && this.armada.casas.includes(p.casa)) {
      const { casa, casas: antes } = this.armada;
      this.armada = null;
      return this.manda(id!, casa, antes);
    }
    if (id === 'salva') {
      const k = this.selecao.indexOf(p.casa);
      if (k >= 0) this.selecao.splice(k, 1);
      else if (this.vale(p.casa, casas)) this.selecao.push(p.casa);
      else return null;
      if (this.selecao.length < this.quantas()) return { t: 'mira' };
      return { t: 'carta', jogada: { carta: 'salva', casas: [...this.selecao] } };
    }
    if (!this.vale(p.casa, casas)) return null;
    if (!id) return { t: 'atirar', casa: p.casa };
    if (toque && DE_AREA.includes(id)) {
      this.armada = { casa: p.casa, casas };
      return { t: 'mira' };
    }
    return this.manda(id, p.casa, casas);
  }

  desenha(livre: boolean): void {
    this.cena.semRealce();
    if (!livre) return;
    const mar = this.marDaMira();
    let casas = [...this.selecao];
    if (this.armada) casas = this.armada.casas;
    else if (this.sobre?.mar === mar) {
      const sob = this.casas(this.sobre.casa);
      if (this.vale(this.sobre.casa, sob)) casas.push(...sob);
    }
    if (casas.length) this.cena.realca(mar, casas, this.tom());
  }

  private tom(): TomMira {
    if (!this.escolhida) return 'alvo';
    const { tipo } = carta(this.escolhida);
    return tipo === 'ataque' ? 'perigo' : tipo === 'defesa' ? 'bom' : 'alvo';
  }

  private marDaMira(): Quem {
    return this.escolhida && carta(this.escolhida).noSeu ? 'voce' : 'rival';
  }

  private quantas(): number {
    return Math.min(3, this.mares.rival.livres().length);
  }

  private casas(casa: Casa): Casa[] {
    return this.escolhida ? forma(this.escolhida, casa, this.horiz) : [casa];
  }

  private vale(casa: Casa, casas: Casa[]): boolean {
    const rival = this.mares.rival;
    switch (this.escolhida) {
      case 'isca':
        return !this.mares.voce.atirada(casa) && !this.temNavio(casa);
      case 'sonar':
        return true;
      case 'linha':
        return casas.some((c) => !rival.atirada(c));
      default:
        return !rival.atirada(casa);
    }
  }

  private manda(id: IdCarta, casa: Casa, casas: Casa[]): Escolha {
    switch (id) {
      case 'linha':
        // O servidor pede a ponta de menor índice, na orientação mostrada.
        return { t: 'carta', jogada: { carta: id, casa: casas[0]!, horiz: casas[1]! - casas[0]! === 1 } };
      case 'sonar':
        return { t: 'carta', jogada: { carta: id, casa: casas[4]! } };
      case 'arpao':
      case 'carga':
      case 'isca':
        return { t: 'carta', jogada: { carta: id, casa } };
      default:
        return null;
    }
  }
}
