// Nomes e concordância. Contra a Maré o rival é "a Maré"; no duelo, "o adversário".
import { FROTA } from '../dados';
import type { Modo, Navio } from '../protocolo';

export interface Rival {
  /** "A Maré", no começo da frase. */
  Nome: string;
  /** "a Maré", no meio. */
  nome: string;
  de: string;
  a: string;
}

export function rivalDe(modo: Modo): Rival {
  return modo === 'mare'
    ? { Nome: 'A Maré', nome: 'a Maré', de: 'da Maré', a: 'à Maré' }
    : { Nome: 'O adversário', nome: 'o adversário', de: 'do adversário', a: 'ao adversário' };
}

export interface NomeDeNavio {
  nome: string;
  /** "o" ou "a": artigo e fim de adjetivo. */
  o: 'o' | 'a';
  seu: string;
  n: number;
}

export function navio(id: Navio): NomeDeNavio {
  const dados = FROTA.find((n) => n.id === id);
  const nome = dados?.nome ?? id;
  const o = id === 'galeao' || id === 'bote' ? 'o' : 'a';
  return { nome, o, seu: `${o === 'o' ? 'seu' : 'sua'} ${nome}`, n: dados?.n ?? 0 };
}
