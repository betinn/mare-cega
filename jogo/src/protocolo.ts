// Tipos de docs/protocolo.md. Mudou lá, muda aqui e em servidor/src/protocolo.rs.

export type Navio = 'galeao' | 'fragata' | 'corveta' | 'escuna' | 'bote';
export type IdCarta =
  | 'salva' | 'linha' | 'arpao' | 'carga'
  | 'casco' | 'nevoa' | 'isca'
  | 'sonar' | 'farol' | 'gaivota'
  | 'tentaculo' | 'ressaca';
export type Modo = 'mare' | 'duelo' | 'tempestade';
export type Nivel = 'calmaria' | 'ressaca' | 'tormenta';
export type Quem = 'voce' | 'rival';
/** 0 a 99: linha * 10 + coluna. */
export type Casa = number;

export interface Posto {
  navio: Navio;
  casa: Casa;
  horiz: boolean;
}

// ── Do cliente ──────────────────────────────────────────────────────

export type Jogada =
  | { carta: 'salva'; casas: Casa[] }
  | { carta: 'linha'; casa: Casa; horiz: boolean }
  | { carta: 'arpao' | 'carga' | 'sonar' | 'isca'; casa: Casa }
  | { carta: 'farol' | 'gaivota' | 'nevoa' | 'tentaculo' | 'ressaca' };

/** `canhao` abre sala de tiro de canhão: o tiro comum é mirado, com `disparar`. */
export type Abertura =
  | { t: 'criar'; modo: 'mare'; nivel: Nivel; canhao?: boolean }
  | { t: 'criar'; modo: 'duelo'; canhao?: boolean }
  /** Tempo real, até 5. Com nível, uma pessoa contra bots; sem ele, sala para chamar gente. */
  | { t: 'criar'; modo: 'tempestade'; nivel?: Nivel }
  | { t: 'entrar'; codigo: string }
  | { t: 'voltar'; codigo: string; ficha: string };

export type Comando =
  | { t: 'pronto'; frota: Posto[]; cartas: IdCarta[] }
  | { t: 'atirar'; casa: Casa }
  /** Só em sala de canhão: para onde o cano aponta (radianos) e a força, de 0 a 1. */
  | { t: 'disparar'; giro: number; forca: number }
  | ({ t: 'carta' } & Jogada)
  | { t: 'defender'; tiro: number }
  | { t: 'desistir' }
  | { t: 'revanche' }
  | { t: 'sair' }
  // Só na Tempestade
  | { t: 'comecar' }
  | { t: 'nome'; nome: string }
  /** Giro no mundo, em radianos, e a distância em que a bala deve cair. */
  | { t: 'fogo'; giro: number; alcance: number }
  /** Quem já afundou solta uma mina. */
  | { t: 'mina'; x: number; z: number };

export type Entrada = Abertura | Comando;

// ── Do servidor ─────────────────────────────────────────────────────

/** `repetida` e `fora` só existem no canhão: a bala caiu em casa já atirada ou fora do mar. */
export type Resultado = 'agua' | 'acerto' | 'fundo' | 'defendido' | 'nevoa' | 'isca' | 'repetida' | 'fora';
export type MarcaCasa = 'agua' | 'acerto' | 'fundo' | 'nevoa' | 'isca' | 'revelado';

export interface Numeros {
  tiros: number;
  acertos: number;
  rodadas: number;
}

/** Casas por segundo, no mundo de quem atira: `x` cresce para a coluna J e `z` para a linha 10. */
export interface Vento {
  x: number;
  z: number;
}

/** O disparo de canhão como saiu de verdade, com o vento que a bala pegou. */
export interface Bala {
  giro: number;
  elev: number;
  vel: number;
  vento: Vento;
}

export interface Vez {
  quem: Quem;
  tiros: number;
  arpao: number;
  carta_jogada: boolean;
  suas_travadas: number;
  rival_travadas: number;
  sua_nevoa: number;
  rival_nevoa: number;
  rodada: number;
  prazo_ms: number | null;
  motivo: 'tempo' | null;
  /** Só em sala de canhão. */
  vento?: Vento;
}

export interface TiroNaNevoa {
  casa: Casa;
  resultado: 'agua' | 'acerto' | 'fundo';
  navio: Navio | null;
  posto: Posto | null;
}

export type MsgCarga = { t: 'carga'; quem: Quem; casa: Casa; casas: Casa[]; cascos: number | null; ms: number };
export type MsgSonar = { t: 'sonar'; quem: Quem; casa: Casa; casas: Casa[]; achou: boolean | null; ms: number };
export type MsgGaivota = { t: 'gaivota'; quem: Quem; casas: Casa[]; navio: Navio; ms: number };

export interface Retrato {
  frota: (Posto & { afundado: boolean })[];
  seu_mar: { casa: Casa; marca: MarcaCasa }[];
  mar_rival: { casa: Casa; marca: MarcaCasa }[];
  afundados_rival: Posto[];
  cartas: { carta: IdCarta; usada: boolean }[];
  cartas_rival: number;
  isca: { casa: Casa; mordida: boolean } | null;
  pistas: (MsgCarga | MsgSonar | MsgGaivota)[];
  vez: Vez | null;
}

export type CodigoErro =
  | 'sala_nao_existe' | 'lotado' | 'muitas_tentativas' | 'fora_de_hora'
  | 'frota_invalida' | 'cartas_invalidas' | 'casa_invalida' | 'mira_invalida' | 'carta_indisponivel' | 'tarde';

// ── Tempestade ──────────────────────────────────────────────────────

export interface Lugar {
  nome: string;
  bot: boolean;
  presente: boolean;
  /** Pediu outra partida. */
  pronto: boolean;
}

export type Causa = 'bala' | 'mina' | 'raio';

/** Um barco num instante: x, z, rumo, velocidade e guinada. */
export type NauEm = [number, number, number, number, number];

export interface Instante {
  /** Relógio da partida, em tiques de 50 ms. */
  k: number;
  /** x, z e raio do mar calmo. */
  olho: [number, number, number];
  n: NauEm[];
}

export interface Colocado {
  i: number;
  lugar: number;
  tiros: number;
  acertos: number;
  afundou: number;
}

export type MsgArena = {
  t: 'arena';
  eu: number;
  /** Tique em que os canhões liberam. */
  largada: number;
  naus: { vida: number; lugar: number }[];
  minas: { id: number; de: number; x: number; z: number }[];
} & Instante;
export type MsgSaguao = {
  t: 'saguao';
  fase: 'espera' | 'batalha' | 'fim';
  eu: number;
  lugares: Lugar[];
  prazo_ms: number | null;
};
export type MsgBala = { t: 'bala'; id: number; de: number; k: number; x: number; z: number; giro: number; elev: number; vel: number };
export type MsgImpacto = {
  t: 'impacto'; causa: Causa; id: number; de: number | null; alvo: number; vida: number; x: number; y: number; z: number;
};
/** O que acontece no mar da Tempestade, igual para todos. */
export type LanceDoMar =
  | MsgArena
  | ({ t: 'mar' } & Instante)
  | MsgBala
  | MsgImpacto
  | { t: 'afundou'; alvo: number; por: number | null; causa: Causa; lugar: number }
  | { t: 'mina'; id: number; de: number; x: number; z: number }
  | { t: 'mina_fim'; id: number; estouro: boolean }
  | { t: 'podio'; ordem: Colocado[] };

export type Saida =
  | LanceDoMar
  | MsgSaguao
  | { t: 'sala'; codigo: string; ficha: string; modo: Modo; nivel: Nivel | null; canhao?: boolean }
  | { t: 'rival'; estado: 'esperando' | 'presente' | 'ausente' | 'saiu'; pronto: boolean; prazo_ms: number | null }
  | { t: 'preparo'; prazo_ms: number | null }
  | { t: 'pronto' }
  | {
      t: 'estado';
      fase: 'espera' | 'preparo' | 'batalha' | 'fim';
      pronto: boolean;
      rival_presente: boolean;
      rival_pronto: boolean;
      batalha: Retrato | null;
    }
  | ({ t: 'vez' } & Vez)
  /** `casa` nula: a bala do canhão vai cair fora do mar. `bala` só vem para quem disparou o canhão. */
  | { t: 'voo'; tiro: number; quem: Quem; casa: Casa | null; ms: number; bala?: Bala }
  | {
      t: 'tiro';
      tiro: number;
      quem: Quem;
      casa: Casa | null;
      resultado: Resultado;
      navio: Navio | null;
      posto: Posto | null;
      ms: number;
    }
  | { t: 'isca_revelada'; quem: Quem; casa: Casa; ms: number }
  | { t: 'nevoa_abriu'; quem: Quem; tiros: TiroNaNevoa[]; cargas: { casa: Casa; cascos: number }[]; ms: number }
  | { t: 'carta'; quem: Quem; carta: IdCarta | 'virada'; ms: number }
  | MsgCarga
  | { t: 'isca'; casa: Casa }
  | MsgSonar
  | { t: 'farol'; quem: Quem; casa: Casa; ms: number }
  | MsgGaivota
  | { t: 'fim'; resultado: 'vitoria' | 'derrota'; motivo: 'frota' | 'desistencia' | 'abandono' | 'tempo'; numeros: Numeros }
  | { t: 'revanche'; quem: Quem }
  | { t: 'encerrada'; motivo: 'saiu' | 'tempo' | 'outra_conexao' }
  | { t: 'erro'; codigo: CodigoErro; texto: string };
