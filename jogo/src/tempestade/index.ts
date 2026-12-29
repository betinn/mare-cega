// A partida da Tempestade vista daqui: recebe o que o servidor conta, entrega à cena e às telas,
// e percebe quando a conexão morreu calada.
import type { Cena, Rede, Telas } from '../contratos';
import type { Causa, CodigoErro, Colocado, LanceDoMar, Lugar, MsgSaguao } from '../protocolo';
import { nomeGuardado } from './nome';

/** O servidor fala cinco vezes por segundo: este silêncio é conexão morta. */
const SILENCIO_MS = 4000;
/** Tempo de ver o último barco ir a pique antes do pódio. */
const ATE_PODIO_MS = 2600;

const LANCES: ReadonlySet<string> = new Set<LanceDoMar['t']>(['arena', 'mar', 'bala', 'impacto', 'afundou', 'mina', 'mina_fim', 'podio']);
export const ehDoMar = (m: { t: string }): m is LanceDoMar => LANCES.has(m.t);

const COMO: Record<Causa, string> = { bala: 'a tiro', mina: 'numa mina', raio: 'na tempestade' };

export interface PartidaTempestade {
  /** A sala respondeu. Volta de queda também passa por aqui. */
  entra(codigo: string): void;
  saguao(m: MsgSaguao): void;
  recebe(m: LanceDoMar): void;
  recusa(codigo: CodigoErro): void;
  comeca(): void;
  /** Caiu a conexão: nada de tiro preso. */
  desliga(): void;
  limpa(): void;
}

export function criaTempestade(cena: Cena, telas: () => Telas, rede: Rede): PartidaTempestade {
  let codigo = '';
  let lugares: Lugar[] = [];
  let vidas: number[] = [];
  let eu = 0;
  let fase: MsgSaguao['fase'] = 'espera';
  let prazo: number | null = null;
  let relogioPodio = 0;
  let vigia = 0;
  let ultima = 0;
  let noPodio = false;

  const nome = (i: number): string => lugares[i]?.nome ?? '';
  const hud = () => telas().tempestade;

  function vigiaLigacao(): void {
    clearInterval(vigia);
    ultima = performance.now();
    vigia = window.setInterval(() => {
      if (fase !== 'batalha' || document.hidden) ultima = performance.now();
      else if (performance.now() - ultima > SILENCIO_MS) rede.renova();
    }, 1000);
  }

  function lista(): void {
    if (vidas.length) hud().naus(lugares.map((l, i) => ({ nome: l.nome, vida: vidas[i] ?? 0, eu: i === eu })));
  }

  /** Outra partida só com ninguém de carne e osso ainda no mar. */
  function outra(): void {
    if (lugares[eu]?.pronto) return hud().outra('pedida', prazo);
    const navega = lugares.some((l, i) => !l.bot && l.presente && (vidas[i] ?? 0) > 0);
    hud().outra(fase === 'fim' || (fase === 'batalha' && !navega) ? 'livre' : 'nao', prazo);
  }

  function saguao(m: MsgSaguao): void {
    const antes = lugares;
    const mesma = fase === 'batalha' && m.fase === 'batalha';
    ({ eu, lugares, fase, prazo_ms: prazo } = m);
    cena.tempestade.nomes(lugares.map((l) => l.nome));
    if (fase === 'espera') {
      hud().saguao(codigo, `${location.origin}${location.pathname}#sala=${codigo}`, lugares, eu);
      telas().mostra('saguao');
      return;
    }
    if (mesma) {
      lugares.forEach((l, i) => {
        const a = antes[i];
        if (!a || i === eu) return;
        if (a.bot && !l.bot) hud().nota(`${l.nome} entrou`, i);
        else if (!a.bot && l.bot) hud().nota(`${a.nome} saiu`, i);
        else if (a.presente && !l.presente) hud().nota(`${l.nome} caiu`, i);
        else if (!a.presente && l.presente) hud().nota(`${l.nome} voltou`, i);
      });
    }
    lista();
    outra();
  }

  function podio(ordem: Colocado[]): void {
    clearTimeout(relogioPodio);
    fase = 'fim';
    relogioPodio = window.setTimeout(() => {
      noPodio = true;
      hud().podio(ordem, lugares.map((l) => l.nome), eu);
      telas().mostra('podio');
      outra();
    }, ATE_PODIO_MS);
  }

  function recebe(m: LanceDoMar): void {
    ultima = performance.now();
    switch (m.t) {
      case 'arena':
        clearTimeout(relogioPodio);
        noPodio = false;
        eu = m.eu;
        vidas = m.naus.map((n) => n.vida);
        fase = 'batalha';
        telas().mostra('tempestade');
        cena.tempestade.recebe(m);
        lista();
        return outra();
      case 'impacto': {
        // A direção se mede antes de a cena mexer em qualquer coisa.
        if (m.alvo === eu) hud().golpe(m.causa === 'bala' && m.de !== null ? cena.tempestade.direcaoDe(m.de) : null);
        else if (m.de === eu && m.causa !== 'raio') hud().certeiro();
        cena.tempestade.recebe(m);
        vidas[m.alvo] = m.vida;
        return lista();
      }
      case 'afundou': {
        cena.tempestade.recebe(m);
        vidas[m.alvo] = 0;
        lista();
        outra();
        if (m.alvo === eu) telas().aviso('Afundou', { cor: 'brasa', sub: m.por === null || m.por === eu ? `Perdido ${COMO[m.causa]}` : `Obra de ${nome(m.por)}` });
        else if (m.por === eu) telas().aviso(`${nome(m.alvo)} ao fundo`, { cor: 'plancton', sub: 'Você afundou' });
        else if (m.por === null) hud().nota(`${nome(m.alvo)} afundou ${COMO[m.causa]}`, m.alvo);
        else hud().nota(`${nome(m.por)} afundou ${nome(m.alvo)}`, m.por);
        return;
      }
      case 'podio':
        cena.tempestade.recebe(m);
        if (!noPodio) podio(m.ordem);
        return;
      default:
        cena.tempestade.recebe(m);
    }
  }

  cena.tempestade.aoAtirar((giro, alcance) => rede.envia({ t: 'fogo', giro: Number(giro.toFixed(4)), alcance: Number(alcance.toFixed(3)) }));
  cena.tempestade.aoTocar((x, z) => rede.envia({ t: 'mina', x: Number(x.toFixed(2)), z: Number(z.toFixed(2)) }));

  return {
    entra(cod) {
      codigo = cod;
      vigiaLigacao();
      const guardado = nomeGuardado();
      if (guardado) rede.envia({ t: 'nome', nome: guardado });
    },
    saguao,
    recebe,
    recusa(cod) {
      if (cod === 'casa_invalida') hud().nota('Só no mar calmo e longe dos barcos', eu);
    },
    comeca: () => rede.envia({ t: 'comecar' }),
    desliga: () => cena.tempestade.gatilho(false),
    limpa() {
      clearTimeout(relogioPodio);
      clearInterval(vigia);
      noPodio = false;
      codigo = '';
      lugares = [];
      vidas = [];
      fase = 'espera';
      prazo = null;
      cena.tempestade.gatilho(false);
    },
  };
}
