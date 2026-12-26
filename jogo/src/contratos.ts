// O que cada parte do jogo oferece às outras. Quatro partes, cada uma na sua pasta:
//   cena/     o mar em 3D. Não sabe de regra, rede nem HTML.
//   telas/    HTML e estilo de cada tela. Não sabe de rede nem de 3D.
//   rede/     a conexão com o servidor.
//   batalha/  o maestro: recebe mensagens, manda a cena e as telas mostrarem.
// `mar` é de quem são as águas: 'voce' é o seu mar, 'rival' é o mar onde você atira.

import type { Casa, IdCarta, MarcaCasa, Modo, Navio, Nivel, Numeros, Posto, Quem, Saida, Entrada } from './protocolo';

export type Tela = 'carregando' | 'abertura' | 'modo' | 'sala' | 'posicionar' | 'cartas' | 'batalha' | 'fim';

/** Marcas desenhadas na água. Além das do servidor, as que são só visuais. */
export type MarcaMar = MarcaCasa | 'nada' | 'defendido' | 'vazio' | 'talvez';

/** Realce passageiro de casas, para mira e posicionamento. */
export type TomMira = 'bom' | 'ruim' | 'alvo' | 'perigo';

export interface Ponteiro {
  mar: Quem;
  casa: Casa;
}

// ── cena/ ───────────────────────────────────────────────────────────

/** Exportada por `cena/index.ts` como `criaCena(canvas): Cena`. */
export interface Cena {
  /** Baixa os modelos e monta o mar. `progresso` vai de 0 a 1. */
  carrega(progresso: (k: number) => void): Promise<void>;
  /** Muda a câmera e o que está à mostra. Na batalha a câmera fica parada, com os dois mares à vista. */
  mostra(tela: Tela, opcoes?: { vitoria?: boolean }): void;
  /** Casa sob o ponteiro (nulo fora dos mares) e casa clicada ou tocada. */
  aoApontar(f: (p: Ponteiro | null) => void): void;
  aoTocar(f: (p: Ponteiro) => void): void;

  /** Tira tudo o que é de uma partida: navios, marcas, fogo, isca, névoa. */
  limpa(): void;

  // Posicionar
  /** Navio na mão, flutuando sobre a casa. `null` larga. */
  naMao(posto: Posto | null, cabe?: boolean): void;
  /** Pousa o navio no seu mar; `queda` faz cair do alto (sorteio); `atraso` em segundos. */
  poeNavio(posto: Posto, opcoes?: { queda?: boolean; atraso?: number }): void;
  /** Navio que já saiu do mar não é erro. */
  tiraNavio(navio: Navio): void;
  /** O navio na mão sacode: ali não cabe. */
  recusa(): void;

  // Mira. `realca` acumula até `semRealce`.
  realca(mar: Quem, casas: Casa[], tom: TomMira): void;
  semRealce(): void;

  // Marcas sem animação (retrato ao voltar) e consulta
  marca(mar: Quem, casa: Casa, marca: MarcaMar): void;
  /** Navio seu já afundado, ou navio do rival já anunciado, sem animação. */
  naufragio(mar: Quem, posto: Posto): void;

  // Batalha: cada promessa termina quando a animação acaba, em até `ms`.
  // As cartas só animam. Quem pinta a pista na água é o maestro, com `marca`.
  /** A bala voa. `quem` é o atirador; a casa visada acende quando o tiro é contra você. */
  voa(quem: Quem, casa: Casa, ms: number): Promise<void>;
  agua(mar: Quem, casa: Casa, ms: number): Promise<void>;
  /** `posto` só existe no seu mar: o fogo pega no navio certo. */
  acerto(mar: Quem, casa: Casa, posto: Posto | null, ms: number): Promise<void>;
  afunda(mar: Quem, posto: Posto, casa: Casa, ms: number): Promise<void>;
  defendido(mar: Quem, casa: Casa, ms: number): Promise<void>;
  sumiuNaNevoa(mar: Quem, casa: Casa, ms: number): Promise<void>;
  sonar(mar: Quem, casas: Casa[], achou: boolean | null, ms: number): Promise<void>;
  farol(mar: Quem, casa: Casa, ms: number): Promise<void>;
  gaivota(mar: Quem, casas: Casa[], ms: number): Promise<void>;
  carga(mar: Quem, casa: Casa, casas: Casa[], cascos: number | null, ms: number): Promise<void>;
  tentaculo(alvo: Quem, ms: number): Promise<void>;
  ressaca(ms: number): Promise<void>;
  nevoa(mar: Quem, ligada: boolean): void;
  /** Barril no seu mar. `mordida` acende o fogo falso. Nulo recolhe. */
  isca(casa: Casa | null, mordida?: boolean): void;
  /** Leva todas as animações em curso ao fim, já. */
  apressa(): void;
}

// ── telas/ ──────────────────────────────────────────────────────────

export interface DadosFim {
  vitoria: boolean;
  motivo: 'frota' | 'desistencia' | 'abandono' | 'tempo';
  modo: Modo;
  numeros: Numeros;
}

export interface CartaNaMao {
  id: IdCarta;
  usada: boolean;
}

export interface EstadoMao {
  cartas: CartaNaMao[];
  /** Turnos que faltam para destravar; 0 é livre. */
  travadas: number;
  /** Dá para jogar carta agora. */
  liberada: boolean;
  /** Carta em mira. */
  escolhida: IdCarta | null;
}

export interface LinhaFrota {
  navio: Navio;
  /** Casas atingidas conhecidas. No rival, só vale para navio afundado. */
  atingidas: number;
  afundado: boolean;
}

/** O que a pessoa pede. O maestro responde a cada um. */
export interface Pedidos {
  contraMare(nivel: Nivel): void;
  abrirSala(): void;
  entrarSala(codigo: string): void;
  sair(): void;
  /** Frota e cartas escolhidas. */
  pronto(frota: Posto[], cartas: IdCarta[]): void;
  carta(id: IdCarta): void;
  girar(): void;
  defender(): void;
  desistir(): void;
  revanche(): void;
}

/**
 * Exportada por `telas/index.ts` como `criaTelas(cena, pedidos): Telas`.
 * `mostra` e `fim` trocam a tela e a cena junto; `novoPreparo` só zera, não troca.
 * O teclado (R gira, espaço defende) é das telas.
 */
export interface Telas {
  mostra(tela: Tela): void;
  readonly atual: Tela;
  carregando(k: number): void;

  sala(codigo: string, link: string, rival: 'esperando' | 'presente'): void;
  /** Zera a doca e o baralho para uma partida nova. Posicionar e escolher cartas é todo daqui. */
  novoPreparo(modo: Modo): void;
  /** Depois de `pronto`: trava as escolhas e mostra que falta o rival. */
  esperandoRival(sim: boolean): void;
  /** Aviso pequeno e fixo sobre o rival ou a conexão. Nulo tira. */
  recado(texto: string | null): void;

  // Batalha
  frotas(suas: LinhaFrota[], rival: LinhaFrota[], nomeRival: string, cartasRival: number): void;
  selo(texto: string, cor: 'lanterna' | 'medusa'): void;
  /** Contagem do turno no duelo. Nulo esconde. */
  prazo(ms: number | null): void;
  mao(estado: EstadoMao): void;
  dica(texto: string): void;
  /** Botão Defender à vista por `ms`. Zero esconde. */
  defesa(ms: number): void;
  anota(coord: string, texto: string, classe?: '' | 'acerto' | 'mare'): void;
  aviso(texto: string, opcoes?: { cor?: '' | 'lanterna' | 'plancton' | 'medusa' | 'brasa'; sub?: string }): void;
  limpaDiario(): void;

  fim(dados: DadosFim): void;
  /** Estado do botão de revanche: livre, esperando o rival, rival chamou ou impossível. */
  revanche(estado: 'livre' | 'esperando' | 'chamado' | 'impossivel'): void;
}

// ── rede/ ───────────────────────────────────────────────────────────

/** Exportada por `rede/index.ts` como `criaRede(): Rede`. */
export interface Rede {
  /** Abre a conexão e manda a abertura. Se cair, volta sozinha com a ficha guardada. */
  abre(abertura: Extract<Entrada, { t: 'criar' | 'entrar' }>): void;
  /** Tenta retomar a sala guardada nesta aba. Falso se não há nenhuma. */
  retoma(): boolean;
  envia(comando: Exclude<Entrada, { t: 'criar' | 'entrar' | 'voltar' }>): void;
  /** Larga a sala e esquece a ficha. */
  larga(): void;
  aoReceber(f: (m: Saida) => void): void;
  /** `caiu`: tentando voltar. `perdida`: desistiu. */
  aoMudar(f: (estado: 'ligada' | 'caiu' | 'perdida') => void): void;
}
