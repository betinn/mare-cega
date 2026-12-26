// Dados fixos do jogo, iguais dos dois lados da tela: cartas, tipos, formas e frota.
// Casa vai de 0 a 99: linha * 10 + coluna (docs/protocolo.md, seção 3).

import type { Casa, IdCarta, Navio } from './protocolo';

export type IdTipo = 'ataque' | 'defesa' | 'informacao' | 'mare';

export interface Tipo {
  nome: string;
  cor: 'brasa' | 'plancton' | 'lanterna' | 'medusa';
}

export interface Carta {
  id: IdCarta;
  nome: string;
  tipo: IdTipo;
  texto: string;
  /** Frase de ajuda com a carta em mira. */
  dica?: string;
  /** Desenho do ícone: miolo de um SVG 24 × 24. */
  icone: string;
  /** Ocupa o lugar do tiro do turno. */
  gasta?: boolean;
  /** Precisa escolher casa (no mar rival, ou no seu quando `noSeu`). */
  mira?: boolean;
  noSeu?: boolean;
  /** Pode deitar ou ficar em pé. */
  gira?: boolean;
  /** Jogada enquanto a bala voa. */
  reacao?: boolean;
}

export interface NavioDaFrota {
  id: Navio;
  nome: string;
  /** Casas que ocupa. */
  n: number;
}

export const TIPOS: Record<IdTipo, Tipo> = {
  ataque: { nome: 'Ataque', cor: 'brasa' },
  defesa: { nome: 'Defesa', cor: 'plancton' },
  informacao: { nome: 'Informação', cor: 'lanterna' },
  mare: { nome: 'Maré', cor: 'medusa' },
};

export const CARTAS: readonly Carta[] = [
  {
    id: 'salva', nome: 'Salva tripla', tipo: 'ataque', gasta: true, mira: true,
    texto: 'Três tiros no mesmo turno.', dica: 'Escolha três casas.',
    icone: '<circle cx="6" cy="16" r="3"/><circle cx="12" cy="8" r="3"/><circle cx="18" cy="16" r="3"/>',
  },
  {
    id: 'linha', nome: 'Bombardeio em linha', tipo: 'ataque', gasta: true, mira: true, gira: true,
    texto: 'Quatro casas seguidas, em linha ou coluna.', dica: 'Escolha onde cai. R gira.',
    icone: '<path d="M3 12h18"/><circle cx="4.5" cy="12" r="1.6"/><circle cx="9.5" cy="12" r="1.6"/><circle cx="14.5" cy="12" r="1.6"/><circle cx="19.5" cy="12" r="1.6"/>',
  },
  {
    id: 'arpao', nome: 'Arpão', tipo: 'ataque', gasta: true, mira: true,
    texto: 'Acertou, atira de novo. Até dois tiros extras.', dica: 'Escolha uma casa.',
    icone: '<path d="M4 20 18 6M12 5h7v7M4 20l3-8M4 20l8-3"/>',
  },
  {
    id: 'carga', nome: 'Carga de profundidade', tipo: 'ataque', gasta: true, mira: true,
    texto: 'Um tiro no centro e a conta de cascos na cruz em volta.', dica: 'Escolha o centro da cruz.',
    icone: '<path d="M12 3v18M3 12h18"/><circle cx="12" cy="12" r="3.2"/>',
  },
  {
    id: 'casco', nome: 'Casco reforçado', tipo: 'defesa', reacao: true,
    texto: 'Aperte Defender enquanto a bala voa. Anula o tiro.', dica: 'Fica guardada até você apertar Defender.',
    icone: '<path d="M12 3 20 6v6c0 5-3.4 8-8 9-4.6-1-8-4-8-9V6z"/>',
  },
  {
    id: 'nevoa', nome: 'Névoa', tipo: 'defesa',
    texto: 'Por dois turnos, o adversário não vê o resultado dos tiros dele.',
    icone: '<path d="M3 8h13M6 12h15M3 16h11M17 16h4"/>',
  },
  {
    id: 'isca', nome: 'Isca', tipo: 'defesa', mira: true, noSeu: true,
    texto: 'Um barril no seu mar. Quem atirar nele vê um acerto falso.', dica: 'Escolha uma casa vazia do seu mar.',
    icone: '<path d="M7 4h10l2 8-2 8H7l-2-8zM5.5 9h13M5.5 15h13"/>',
  },
  {
    id: 'sonar', nome: 'Sonar', tipo: 'informacao', mira: true,
    texto: 'Área de 3 × 3: diz se há navio ou não.', dica: 'Escolha o centro da área.',
    icone: '<circle cx="12" cy="12" r="2"/><path d="M6.5 17.5a8 8 0 0 1 0-11M17.5 6.5a8 8 0 0 1 0 11M3.5 20a12 12 0 0 1 0-16M20.5 4a12 12 0 0 1 0 16"/>',
  },
  {
    id: 'farol', nome: 'Farol', tipo: 'informacao', gasta: true,
    texto: 'Revela uma casa de navio adversário. Gasta o turno.',
    icone: '<path d="M9 21 10.5 9h3L15 21zM9.5 9V6h5v3M12 6V3M3 5l4 1.5M21 5l-4 1.5M3 10l4-.5M21 10l-4-.5"/>',
  },
  {
    id: 'gaivota', nome: 'Gaivota', tipo: 'informacao',
    texto: 'Mostra a faixa de duas linhas onde está o maior navio vivo.',
    icone: '<path d="M2 13c3-5 7-5 10-1 3-4 7-4 10 1M12 12v3"/>',
  },
  {
    id: 'tentaculo', nome: 'Tentáculo', tipo: 'mare',
    texto: 'Trava as cartas do adversário por três turnos.',
    icone: '<path d="M8 21c0-8 9-7 9-13a4 4 0 0 0-7.5-2M13 21c0-5 6-5 6-10"/><circle cx="9" cy="11" r=".8"/><circle cx="12" cy="14" r=".8"/>',
  },
  {
    id: 'ressaca', nome: 'Ressaca', tipo: 'mare',
    texto: 'Você atira duas vezes neste turno.',
    icone: '<path d="M2 15c3 0 3-6 7-6s3 6 6 6 3-4 7-4M2 20c3 0 4-2 7-2s4 2 7 2 4-2 6-2"/>',
  },
];

export const FROTA: readonly NavioDaFrota[] = [
  { id: 'galeao', nome: 'Galeão', n: 5 },
  { id: 'fragata', nome: 'Fragata', n: 4 },
  { id: 'corveta', nome: 'Corveta', n: 3 },
  { id: 'escuna', nome: 'Escuna', n: 3 },
  { id: 'bote', nome: 'Bote', n: 2 },
];

export function carta(id: IdCarta): Carta {
  const achada = CARTAS.find((c) => c.id === id);
  if (!achada) throw new Error(`Carta desconhecida: ${id}`);
  return achada;
}

const aperta = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

/**
 * Casas que a carta cobre com a mira em `casa`.
 * `linha`: 4 casas em ordem crescente (a primeira é a que o servidor pede).
 * `sonar`: 9 casas, com o centro na posição 4.
 * `carga`: o centro primeiro, depois os braços que cabem no mar.
 */
export function forma(id: IdCarta, casa: Casa, horiz = true): Casa[] {
  const lin = Math.floor(casa / 10);
  const col = casa % 10;
  if (id === 'linha') {
    const inicio = horiz ? lin * 10 + aperta(col - 1, 0, 6) : aperta(lin - 1, 0, 6) * 10 + col;
    return Array.from({ length: 4 }, (_, k) => inicio + k * (horiz ? 1 : 10));
  }
  if (id === 'carga') {
    const casas = [casa];
    if (col > 0) casas.push(casa - 1);
    if (col < 9) casas.push(casa + 1);
    if (lin > 0) casas.push(casa - 10);
    if (lin < 9) casas.push(casa + 10);
    return casas;
  }
  if (id === 'sonar') {
    const centro = aperta(lin, 1, 8) * 10 + aperta(col, 1, 8);
    return [-11, -10, -9, -1, 0, 1, 9, 10, 11].map((d) => centro + d);
  }
  return [casa];
}

/** "A1" para a casa 0, "J1" para a 9, "A10" para a 90. */
export function coordenada(casa: Casa): string {
  return `${'ABCDEFGHIJ'[casa % 10]}${Math.floor(casa / 10) + 1}`;
}
