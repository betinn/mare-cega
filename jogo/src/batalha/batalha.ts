// Uma batalha: as mensagens do servidor viram marcas, textos e animações; os toques viram comandos.
// Em sala de canhão o tiro comum sai do convés: tocar numa casa leva ao canhão, virado para ela.
import type { Cena, CartaNaMao, LinhaFrota, Ponteiro, Telas } from '../contratos';
import { FROTA, carta, coordenada } from '../dados';
import type { Casa, CodigoErro, Comando, MarcaCasa, Modo, Posto, Quem, Retrato, Saida, Vez } from '../protocolo';
import { Fila, type Passo } from './fila';
import { Mar, casasDe, emVolta } from './mar';
import { Mira } from './mira';
import { navio, rivalDe, type Rival } from './textos';

type Msg<T extends Saida['t']> = Extract<Saida, { t: T }>;

/** O que é da batalha, fora `vez` e `fim`. */
export type Lance = Msg<
  'voo' | 'tiro' | 'isca_revelada' | 'nevoa_abriu' | 'carta' | 'carga' | 'isca' | 'sonar' | 'farol' | 'gaivota'
>;

/** Pausa antes da tela de fim, para o último tiro assentar. */
const ANTES_DO_FIM_MS = 1300;

const marDe = (atirador: Quem): Quem => (atirador === 'voce' ? 'rival' : 'voce');

/** A casa e, se a bala do canhão caiu noutra, a que se mirava. */
const junta = (coord: string, mirava: string): string => (mirava ? `${coord} · ${mirava}` : coord);

/** O que todo resultado de tiro leva para virar texto e animação. */
interface Queda {
  mar: Quem;
  meu: boolean;
  /** Quem atirou, por extenso. */
  quem: string;
  classe: '' | 'mare';
  /** "mirava X", quando a bala do canhão caiu noutra casa que não a visada. */
  mirava: string;
  avisa: Telas['aviso'];
  p: Passo;
  ms: number;
}

export class Batalha {
  private fila = new Fila(() => this.atualiza());
  private mares: Record<Quem, Mar> = { voce: new Mar(), rival: new Mar() };
  private mira: Mira;
  private frota: Posto[] = [];
  private fundos: Record<Quem, Posto[]> = { voce: [], rival: [] };
  private cartas: CartaNaMao[] = [];
  /** Cartas já gastas, anotado na chegada: a defesa não pode esperar a fila. */
  private gastas = new Set<string>();
  private cartasRival = 3;
  /** A última `vez` que chegou e a que já vale na tela. */
  private chegada: Vez | null = null;
  private vez: Vez | null = null;
  /** Comando mandado, esperando resposta. */
  private esperando = false;
  private ligada = true;
  private acabou = false;
  private atirei = false;
  private travadas = 0;
  /** Dica que fica até a próxima coisa acontecer. */
  private nota = '';
  /** Conta os lances: uma `vez` mais velha que o último não libera nada. */
  private lances = 0;
  private nevoas: Record<Quem, boolean> = { voce: false, rival: false };
  /** Cargas cuja leitura ficou presa na névoa: centro e braços. */
  private cargas = new Map<Casa, Casa[]>();
  private defesa: { tiro: number; relogio: number } | null = null;
  /** Sala de canhão: o tiro comum é mirado do convés. */
  private readonly canhao: boolean;
  /** No convés, ao canhão. */
  private noCanhao = false;
  /** Casa visada pelo canhão. */
  private alvo: Casa | null = null;
  /** Casa visada no último disparo, para dizer por quanto errou. */
  private visada: Casa | null = null;
  /** Já disparou o canhão nesta partida: as dicas de primeira vez somem. */
  private disparei = false;

  private readonly cena: Cena;
  private readonly telas: Telas;
  private readonly envia: (c: Comando) => void;
  private rival: Rival;

  constructor(cena: Cena, telas: Telas, envia: (c: Comando) => void, modo: Modo, canhao = false) {
    this.cena = cena;
    this.telas = telas;
    this.envia = envia;
    this.canhao = canhao;
    this.rival = rivalDe(modo);
    this.mira = new Mira(cena, this.mares, (casa) => this.frota.some((p) => casasDe(p).includes(casa)));
  }

  // ── Retrato ───────────────────────────────────────────────────────

  /** Reconstrói tudo sem animação: na abertura da batalha e ao voltar. */
  retrato(r: Retrato, abertura: boolean): void {
    this.fila.zera();
    this.deixaCanhao();
    // Na abertura os navios do preparo já estão no mar; na volta, tudo é refeito.
    if (!abertura) {
      this.cena.limpa();
      this.cena.apressa();
    }
    this.cena.naMao(null);
    this.cena.semRealce();
    this.escondeDefesa();
    this.mares.voce.limpa();
    this.mares.rival.limpa();
    this.mira.escolhe(null);
    this.cargas.clear();
    this.nevoas = { voce: false, rival: false };
    this.ligada = true;
    this.esperando = false;
    this.acabou = false;
    this.atirei = false;

    this.frota = r.frota.map(({ navio, casa, horiz }) => ({ navio, casa, horiz }));
    this.fundos = { voce: [], rival: [...r.afundados_rival] };
    for (const p of r.frota) {
      const posto = { navio: p.navio, casa: p.casa, horiz: p.horiz };
      this.cena.poeNavio(posto);
      if (p.afundado) {
        this.fundos.voce.push(posto);
        this.cena.naufragio('voce', posto);
      }
    }
    for (const { casa, marca } of r.seu_mar) this.marca('voce', casa, marca);
    for (const posto of r.afundados_rival) this.cena.naufragio('rival', posto);
    for (const { casa, marca } of r.mar_rival) this.marca('rival', casa, marca);
    for (const posto of r.afundados_rival) this.aguaEmVolta(posto);
    for (const p of r.pistas) {
      if (p.t === 'sonar') this.pista(p.casas, p.achou ? 'talvez' : 'vazio');
      else if (p.t === 'gaivota') this.pista(p.casas, 'talvez');
      else if (p.cascos === null) this.cargas.set(p.casa, p.casas);
      else this.pista(p.casas, p.cascos ? 'talvez' : 'vazio');
    }
    this.cena.isca(r.isca?.casa ?? null, r.isca?.mordida);

    this.cartas = r.cartas.map((c) => ({ id: c.carta, usada: c.usada }));
    this.gastas = new Set(r.cartas.filter((c) => c.usada).map((c) => c.carta));
    this.cartasRival = r.cartas_rival;
    this.placar();

    this.chegada = r.vez;
    this.vez = null;
    this.travadas = r.vez?.suas_travadas ?? 0;
    this.nota = '';

    if (abertura && !r.seu_mar.length && !r.mar_rival.length) {
      const meu = r.vez?.quem !== 'rival';
      this.telas.anota('—', `Frotas escondidas. O primeiro tiro é ${meu ? 'seu' : this.rival.de}.`);
      this.telas.aviso('À batalha', { cor: 'lanterna', sub: `Você contra ${this.rival.nome}` });
    }
    if (r.vez) this.aplicaVez(r.vez, performance.now());
    else this.atualiza();
  }

  // ── Mensagens ─────────────────────────────────────────────────────

  recebeVez(v: Vez): void {
    const chegou = performance.now();
    const lance = this.lances;
    this.chegada = v;
    this.fila.poe(0, () => this.aplicaVez(v, chegou, lance === this.lances));
  }

  recebe(m: Lance): void {
    // Algo está acontecendo: os controles só voltam com a próxima `vez`.
    this.lances++;
    this.vez = null;
    this.esperando = false;
    this.nota = '';
    this.telas.prazo(null);
    this.mira.escolhe(null);
    this.atualiza();

    switch (m.t) {
      case 'voo': {
        if (m.quem === 'rival') this.vemBala(m);
        const { quem, casa, bala } = m;
        this.fila.poe(m.ms, (p) =>
          p.toca((ms) => {
            // A sua bala de canhão, vista do convés. O resto se vê de cima.
            if (bala && this.noCanhao) return this.cena.canhao.voa(bala, ms);
            return casa === null ? this.cena.voaFora(quem, ms) : this.cena.voa(quem, casa, ms);
          }),
        );
        break;
      }
      case 'tiro':
        this.escondeDefesa();
        if (m.quem === 'rival' && m.resultado === 'defendido') this.gastas.add('casco');
        this.fila.poe(m.ms, (p) => this.tiro(m, p));
        break;
      case 'isca':
        // Sem tempo próprio: o barril cai junto com a carta.
        this.cena.isca(m.casa);
        this.telas.aviso('Isca na água', { cor: 'plancton', sub: coordenada(m.casa) });
        break;
      case 'carta':
        if (m.quem === 'voce' && m.carta !== 'virada') this.gastas.add(m.carta);
        this.fila.poe(m.ms, (p) => this.jogada(m, p));
        break;
      case 'isca_revelada':
        this.fila.poe(m.ms, (p) => this.iscaRevelada(m, p));
        break;
      case 'nevoa_abriu':
        this.fila.poe(m.ms, (p) => this.nevoaAbriu(m, p));
        break;
      case 'carga':
        this.fila.poe(m.ms, (p) => this.carga(m, p));
        break;
      case 'sonar':
        this.fila.poe(m.ms, (p) => this.sonar(m, p));
        break;
      case 'farol':
        this.fila.poe(m.ms, (p) => this.farol(m, p));
        break;
      case 'gaivota':
        this.fila.poe(m.ms, (p) => this.gaivota(m, p));
        break;
    }
  }

  /** Espera o que falta animar e chama `depois`. */
  termina(motivo: Msg<'fim'>['motivo'], depois: () => void): void {
    this.acabou = true;
    this.vez = null;
    this.chegada = null;
    this.escondeDefesa();
    this.telas.prazo(null);
    // Desistência e abandono cortam o que estiver passando.
    if (motivo !== 'frota') this.apressa();
    this.atualiza();
    this.fila.poe(0, async (p) => {
      if (motivo === 'frota') await p.espera(ANTES_DO_FIM_MS);
      if (p.velho()) return;
      this.deixaCanhao();
      depois();
    });
  }

  apressa(): void {
    this.cena.apressa();
    this.fila.apressa();
  }

  /** A conexão caiu: nada de comando até o retrato chegar. */
  desliga(): void {
    this.ligada = false;
    this.escondeDefesa();
    this.telas.prazo(null);
    this.atualiza();
  }

  larga(): void {
    this.acabou = true;
    this.fila.zera();
    this.deixaCanhao();
    this.cena.apressa();
    this.cena.semRealce();
    this.escondeDefesa();
    this.telas.prazo(null);
  }

  /** O servidor recusou o comando: volta à última `vez`. */
  recusa(codigo: CodigoErro): void {
    this.esperando = false;
    this.atualiza();
    const textos: Partial<Record<CodigoErro, string>> = {
      tarde: 'Tarde demais para defender.',
      fora_de_hora: 'Ainda não é a hora.',
      casa_invalida: 'Essa casa não vale.',
      mira_invalida: 'O canhão não aponta para aí.',
      carta_indisponivel: 'Essa carta não dá agora.',
    };
    this.diz(textos[codigo] ?? 'Não deu. Tente de novo.');
  }

  // ── O que a pessoa pede ───────────────────────────────────────────

  private get livre(): boolean {
    return this.ligada && !this.acabou && !this.esperando && !this.fila.ocupada && this.vez?.quem === 'voce';
  }

  pedeCarta(id: CartaNaMao['id']): void {
    if (!this.livre || this.noCanhao) return;
    if (!this.cartas.some((c) => c.id === id && !c.usada)) return;
    if (this.vez!.suas_travadas > 0) return this.diz('Cartas travadas pelo tentáculo.');
    const dados = carta(id);
    if (dados.reacao) return this.diz(dados.dica ?? '');
    if (this.mira.escolhida === id) {
      this.mira.escolhe(null);
      return this.atualiza();
    }
    if (this.vez!.carta_jogada) return this.diz('Só uma carta por turno.');
    if (dados.mira) {
      this.mira.escolhe(id);
      return this.atualiza();
    }
    this.manda({ t: 'carta', carta: id as 'farol' | 'gaivota' | 'nevoa' | 'tentaculo' | 'ressaca' });
  }

  aponta(p: Ponteiro | null): void {
    this.mira.aponta(p);
    this.realces(this.livre);
  }

  toca(p: Ponteiro, toque: boolean): void {
    if (!this.livre) return;
    if (this.noCanhao) {
      // No convés, tocar numa casa vira o canhão para ela; tocar de novo solta.
      if (p.mar !== 'rival' || this.mares.rival.atirada(p.casa)) return;
      this.alvo = p.casa === this.alvo ? null : p.casa;
      this.cena.canhao.visa(this.alvo);
      return this.atualiza();
    }
    const escolha = this.mira.toca(p, toque);
    if (escolha?.t === 'atirar') {
      if (this.canhao) this.vaiAoCanhao(escolha.casa);
      else this.manda({ t: 'atirar', casa: escolha.casa });
    } else if (escolha?.t === 'carta') this.manda({ t: 'carta', ...escolha.jogada });
    else if (escolha) this.atualiza();
  }

  // ── Canhão ────────────────────────────────────────────────────────

  private vaiAoCanhao(casa: Casa): void {
    this.noCanhao = true;
    this.alvo = casa;
    this.mira.aponta(null);
    this.cena.canhao.entra(casa);
    if (this.vez?.vento) this.cena.canhao.vento(this.vez.vento);
    this.atualiza();
  }

  /** Volta do convés para a vista dos dois mares. */
  deixaCanhao(): void {
    if (!this.noCanhao) return;
    this.noCanhao = false;
    this.alvo = null;
    this.cena.canhao.sai();
    this.telas.canhao(null);
    this.atualiza();
  }

  carregaCanhao(): void {
    if (this.noCanhao && this.livre) this.cena.canhao.carrega();
  }

  cancelaCanhao(): void {
    this.cena.canhao.cancela();
  }

  disparaCanhao(): void {
    if (!this.noCanhao) return;
    if (!this.livre) return this.cena.canhao.cancela();
    const disparo = this.cena.canhao.solta();
    if (!disparo) return;
    this.visada = this.alvo;
    this.disparei = true;
    this.manda({ t: 'disparar', ...disparo });
  }

  gira(): void {
    if (!this.livre || this.mira.escolhida !== 'linha') return;
    this.mira.gira();
    this.atualiza();
  }

  defende(): void {
    if (!this.defesa) return;
    this.envia({ t: 'defender', tiro: this.defesa.tiro });
    this.escondeDefesa();
  }

  desiste(): void {
    if (!this.acabou) this.envia({ t: 'desistir' });
  }

  private diz(texto: string): void {
    this.nota = texto;
    this.telas.dica(texto);
    // No convés a dica é outra, a do canhão.
    if (this.noCanhao) this.atualiza();
  }

  private manda(c: Comando): void {
    this.esperando = true;
    this.nota = '';
    this.mira.escolhe(null);
    this.envia(c);
    this.atualiza();
  }

  /** Mão, dica e realce de acordo com o momento. */
  private atualiza(): void {
    const livre = this.livre;
    this.telas.mao({
      cartas: this.cartas,
      travadas: this.travadas,
      liberada: livre && !this.vez!.carta_jogada,
      escolhida: this.mira.escolhida,
    });
    const primeira = this.canhao && livre && !this.disparei;
    this.telas.dica(this.mira.dica() || this.nota || (primeira ? 'Toque numa casa para ir ao canhão.' : ''));
    this.realces(livre);
    if (!this.noCanhao) return;
    this.cena.canhao.arma(livre);
    let dica = this.nota;
    if (primeira) dica = this.alvo === null ? 'Toque numa casa ou arraste para mirar.' : 'Segure Fogo e solte quando a mira chegar na casa.';
    this.telas.canhao({ alvo: this.alvo === null ? '' : coordenada(this.alvo), armado: livre, dica });
  }

  /** Realce da mira e, no convés, da casa visada. */
  private realces(livre: boolean): void {
    this.mira.desenha(livre);
    if (this.noCanhao && this.alvo !== null) this.cena.realca('rival', [this.alvo], 'alvo');
  }

  private aplicaVez(v: Vez, chegou: number, atual = true): void {
    const antes = this.travadas;
    this.vez = atual ? v : null;
    this.travadas = v.suas_travadas;
    this.esperando = false;
    this.nevoa('voce', v.sua_nevoa > 0);
    this.nevoa('rival', v.rival_nevoa > 0);
    if (v.quem === 'voce') this.telas.selo(this.atirei ? 'Sua vez · de novo' : 'Sua vez', 'lanterna');
    else this.telas.selo(`Vez ${this.rival.de}`, 'medusa');
    this.atirei = false;
    this.telas.prazo(v.prazo_ms === null ? null : Math.max(0, v.prazo_ms - (performance.now() - chegou)));
    if (v.motivo === 'tempo') this.telas.aviso('Tempo esgotado', { cor: 'medusa' });
    // O convés é só para a sua vez. Entre um tiro e outro o vento muda.
    if (v.quem !== 'voce') this.deixaCanhao();
    else if (this.noCanhao && v.vento) this.cena.canhao.vento(v.vento);
    if (v.quem !== 'voce' || v.suas_travadas > 0 || v.carta_jogada) this.mira.escolhe(null);
    if (antes > 0 && v.suas_travadas === 0) this.nota = 'Cartas livres de novo.';
    // Chamado de dentro da fila, ela ainda conta como ocupada: libera quando esvaziar.
    this.atualiza();
  }

  // ── Defesa ────────────────────────────────────────────────────────

  private vemBala(m: Msg<'voo'>): void {
    // A janela de defesa vem primeiro: o que estiver atrasado passa direto.
    if (this.fila.ocupada) this.apressa();
    this.deixaCanhao();
    this.escondeDefesa();
    // Bala que vai se perder (fora do mar ou em casa já batida) não se defende.
    if (m.casa === null || this.mares.voce.atirada(m.casa)) return;
    const tem = this.cartas.some((c) => c.id === 'casco') && !this.gastas.has('casco');
    if (!tem || (this.chegada?.suas_travadas ?? 0) > 0) return;
    this.defesa = { tiro: m.tiro, relogio: window.setTimeout(() => this.escondeDefesa(), m.ms) };
    this.telas.defesa(m.ms);
  }

  private escondeDefesa(): void {
    if (this.defesa) clearTimeout(this.defesa.relogio);
    this.defesa = null;
    this.telas.defesa(0);
  }

  // ── Lances ────────────────────────────────────────────────────────

  private async tiro(m: Msg<'tiro'>, p: Passo): Promise<void> {
    if (m.quem === 'voce') {
      this.atirei = true;
      if (m.resultado === 'defendido') this.cartasRival = Math.max(0, this.cartasRival - 1);
    } else if (m.resultado === 'defendido') {
      this.usa('casco');
    }
    await this.resolve(m.quem, m, p, p.ms);
    // A casa visada foi resolvida: o canhão fica sem alvo. Se a bala caiu noutra, ele segue nela.
    if (this.alvo !== null && this.mares.rival.atirada(this.alvo)) {
      this.alvo = null;
      this.cena.canhao.visa(null);
    }
  }

  /** O resultado de um tiro: marca, texto e animação. `atirador` é quem atirou. */
  private resolve(
    atirador: Quem,
    r: Pick<Msg<'tiro'>, 'casa' | 'resultado' | 'navio' | 'posto'>,
    p: Passo,
    ms: number,
  ): Promise<void> {
    const meu = atirador === 'voce';
    const l: Queda = {
      mar: marDe(atirador),
      meu,
      quem: meu ? 'Você' : this.rival.Nome,
      classe: meu ? '' : 'mare',
      mirava: meu ? this.mirava(r.casa) : '',
      avisa: (texto, opcoes) => {
        if (p.vivo()) this.telas.aviso(texto, opcoes);
      },
      p,
      ms,
    };
    if (r.casa === null || r.resultado === 'fora') return this.perdida(l, null);
    if (r.resultado === 'repetida') return this.perdida(l, r.casa);
    return this.caiu(l, r, r.casa);
  }

  /** Do convés, a bala pode cair noutra casa que não a visada. */
  private mirava(casa: Casa | null): string {
    if (!this.noCanhao || this.visada === null || this.visada === casa) return '';
    return `mirava ${coordenada(this.visada)}`;
  }

  /** Bala de canhão que se perdeu: fora do mar (sem casa) ou em casa já batida. */
  private perdida(l: Queda, casa: Casa | null): Promise<void> {
    if (casa === null) {
      this.telas.anota('·', `${l.quem} atirou fora do mar.`, l.classe);
      if (l.meu) l.avisa('Fora do mar', { cor: 'lanterna', sub: l.mirava });
    } else {
      const coord = coordenada(casa);
      this.telas.anota(coord, `${l.quem} atirou em casa já batida.`, l.classe);
      if (l.meu) l.avisa('Casa já batida', { cor: 'lanterna', sub: junta(coord, l.mirava) });
    }
    return l.p.espera(l.ms);
  }

  /** A bala caiu numa casa que valia. */
  private caiu(l: Queda, r: Pick<Msg<'tiro'>, 'resultado' | 'navio' | 'posto'>, casa: Casa): Promise<void> {
    const { mar, meu, avisa, p, ms } = l;
    const { Nome } = this.rival;
    const coord = coordenada(casa);
    const sub = junta(coord, l.mirava);

    switch (r.resultado) {
      case 'defendido':
        this.marca(mar, casa, 'defendido');
        this.telas.anota(coord, meu ? `${Nome} defendeu o tiro.` : 'Você defendeu o tiro.', l.classe);
        avisa('Defendido', { cor: 'lanterna', sub: meu ? `Casco reforçado · ${coord}` : 'Casco reforçado' });
        this.placar();
        return p.toca((t) => this.cena.defendido(mar, casa, t), ms);
      case 'agua':
        this.marca(mar, casa, 'agua');
        this.telas.anota(coord, `${l.quem} atirou na água.`, l.classe);
        if (meu && this.noCanhao) avisa('Água', { cor: 'plancton', sub });
        return p.toca((t) => this.cena.agua(mar, casa, t), ms);
      case 'nevoa':
        this.marca(mar, casa, 'nevoa');
        this.telas.anota(coord, 'Tiro na névoa. Resultado escondido.');
        return p.toca((t) => this.cena.sumiuNaNevoa(mar, casa, t), ms);
      case 'isca':
        // O fogo falso é do barril: a cena cuida dele.
        this.mares.voce.poe(casa, 'isca');
        this.cena.isca(casa, true);
        this.telas.anota(coord, `${Nome} mordeu a isca.`, 'mare');
        avisa('Mordeu a isca', { cor: 'plancton', sub: coord });
        return p.espera(ms);
      case 'acerto':
        return this.acertou(l, r.navio, casa, sub);
      case 'fundo':
        return this.afundou(l, r.posto!, casa);
      default:
        return p.espera(ms);
    }
  }

  private acertou(l: Queda, atingido: Msg<'tiro'>['navio'], casa: Casa, sub: string): Promise<void> {
    const { mar, meu, avisa, p, ms } = l;
    const { Nome } = this.rival;
    const coord = coordenada(casa);
    this.marca(mar, casa, 'acerto');
    const posto = meu ? null : (this.frota.find((f) => f.navio === atingido) ?? null);
    if (meu) {
      this.telas.anota(coord, 'Você acertou alguma coisa.', 'acerto');
      avisa('Acertou', { cor: 'lanterna', sub });
    } else if (atingido) {
      const n = navio(atingido);
      this.telas.anota(coord, `${Nome} acertou ${n.seu}.`, 'mare');
      avisa(`${n.nome} atingid${n.o}`, { cor: 'brasa', sub: coord });
    }
    this.placar();
    return p.toca((t) => this.cena.acerto(mar, casa, posto, t), ms);
  }

  private afundou(l: Queda, posto: NonNullable<Msg<'tiro'>['posto']>, casa: Casa): Promise<void> {
    const { mar, meu, avisa, p, ms } = l;
    const { Nome } = this.rival;
    const coord = coordenada(casa);
    const n = navio(posto.navio);
    if (!this.fundos[mar].some((f) => f.navio === posto.navio)) this.fundos[mar].push(posto);
    for (const c of casasDe(posto)) this.marca(mar, c, 'fundo');
    if (meu) {
      this.aguaEmVolta(posto);
      this.telas.anota(coord, `${n.nome} adversári${n.o} ao fundo.`, 'acerto');
      avisa(`${n.nome} ao fundo`, { cor: 'plancton', sub: 'Você afundou' });
    } else {
      this.telas.anota(coord, `${Nome} afundou ${n.seu}.`, 'mare');
      avisa(`Perdemos ${n.o} ${n.nome}`, { cor: 'brasa', sub: `${Nome} afundou` });
    }
    this.placar();
    if (p.vivo()) return p.toca((t) => this.cena.afunda(mar, posto, casa, t), ms);
    this.cena.naufragio(mar, posto);
    return Promise.resolve();
  }

  private async jogada(m: Msg<'carta'>, p: Passo): Promise<void> {
    const meu = m.quem === 'voce';
    const { Nome, nome } = this.rival;
    const titulo = m.carta === 'virada' ? 'Carta virada' : carta(m.carta).nome;
    if (meu) {
      if (m.carta !== 'virada') this.usa(m.carta);
      this.telas.anota('✦', `Você jogou ${titulo}.`);
    } else {
      this.cartasRival = Math.max(0, this.cartasRival - 1);
      this.telas.anota('✦', m.carta === 'virada' ? `${Nome} jogou uma carta virada.` : `${Nome} jogou ${titulo}.`, 'mare');
      if (p.vivo()) this.telas.aviso(titulo, { cor: 'medusa', sub: `${Nome} jogou` });
    }
    this.placar();
    const avisa: Telas['aviso'] = (texto, opcoes) => {
      if (p.vivo()) this.telas.aviso(texto, opcoes);
    };

    switch (m.carta) {
      case 'nevoa':
        this.nevoa(m.quem, true);
        if (meu) avisa('Névoa', { cor: 'plancton', sub: `Dois turnos às cegas para ${nome}` });
        break;
      case 'tentaculo': {
        const alvo = marDe(m.quem);
        // Contra você, o nome da carta aparece antes do estrago.
        if (!meu) await p.espera(p.ms * 0.4);
        if (p.velho()) return;
        avisa(alvo === 'voce' ? 'Suas cartas travadas' : 'Cartas travadas', { cor: 'medusa', sub: 'Por três turnos' });
        await p.toca((t) => this.cena.tentaculo(alvo, t), meu ? p.ms : p.ms * 0.6);
        return;
      }
      case 'ressaca':
        if (meu) avisa('Ressaca', { cor: 'medusa', sub: 'Dois tiros neste turno' });
        await p.toca((t) => this.cena.ressaca(t));
        return;
    }
    await p.espera(p.ms);
  }

  private async iscaRevelada(m: Msg<'isca_revelada'>, p: Passo): Promise<void> {
    const dono = m.quem;
    const coord = coordenada(m.casa);
    this.marca(dono, m.casa, 'agua', true);
    if (dono === 'voce') {
      this.cena.isca(null);
      this.telas.anota(coord, `${this.rival.Nome} descobriu a isca.`, 'mare');
    } else {
      this.telas.anota(coord, 'Era uma isca.');
      if (p.vivo()) this.telas.aviso('Era isca', { cor: 'medusa', sub: coord });
    }
    this.placar();
    await p.espera(p.ms);
  }

  private async nevoaAbriu(m: Msg<'nevoa_abriu'>, p: Passo): Promise<void> {
    const dono = m.quem;
    this.nevoa(dono, false);
    if (p.vivo()) this.telas.aviso('A névoa abriu', { cor: dono === 'voce' ? 'plancton' : 'medusa' });
    // Fila atrasada: tudo encolhe na mesma proporção.
    const escala = p.ms / m.ms;
    await p.espera(900 * escala);
    for (const t of m.tiros) {
      if (p.velho()) return;
      const dur = (t.resultado === 'fundo' ? 2000 : 500) * escala;
      const fim = performance.now() + dur;
      await this.resolve('voce', t, p, dur);
      await p.espera(Math.max(0, fim - performance.now()));
    }
    if (p.velho()) return;
    for (const { casa, cascos } of m.cargas) {
      const casas = this.cargas.get(casa);
      this.cargas.delete(casa);
      if (casas) this.leitura(casa, casas, cascos, p.vivo());
    }
  }

  private async carga(m: Msg<'carga'>, p: Passo): Promise<void> {
    const mar = marDe(m.quem);
    await p.toca((t) => this.cena.carga(mar, m.casa, m.casas, m.cascos, t));
    if (p.velho() || m.quem !== 'voce') return;
    if (m.cascos !== null) return this.leitura(m.casa, m.casas, m.cascos, p.vivo());
    this.cargas.set(m.casa, m.casas);
    this.telas.anota(coordenada(m.casa), 'Carga: leitura presa na névoa.');
  }

  private leitura(casa: Casa, casas: Casa[], cascos: number, avisar: boolean): void {
    this.pista(casas, cascos ? 'talvez' : 'vazio');
    const s = cascos > 1 ? 's' : '';
    this.telas.anota(coordenada(casa), cascos ? `Carga: ${cascos} casco${s} na cruz.` : 'Carga: nada na cruz.');
    if (!avisar) return;
    this.telas.aviso(cascos ? `${cascos} na cruz` : 'Nada na cruz', {
      cor: cascos ? 'lanterna' : 'plancton',
      sub: 'Carga de profundidade',
    });
  }

  private async sonar(m: Msg<'sonar'>, p: Passo): Promise<void> {
    const mar = marDe(m.quem);
    await p.toca((t) => this.cena.sonar(mar, m.casas, m.achou, t));
    if (p.velho() || m.quem !== 'voce') return;
    this.pista(m.casas, m.achou ? 'talvez' : 'vazio');
    const coord = coordenada(m.casa);
    this.telas.anota(coord, m.achou ? 'Sonar: há navio na área.' : 'Sonar: só água na área.');
    if (p.vivo()) {
      this.telas.aviso(m.achou ? 'Tem navio' : 'Só água', { cor: m.achou ? 'lanterna' : 'plancton', sub: `Sonar · ${coord}` });
    }
  }

  private async farol(m: Msg<'farol'>, p: Passo): Promise<void> {
    const mar = marDe(m.quem);
    const meu = m.quem === 'voce';
    const coord = coordenada(m.casa);
    await p.toca((t) => this.cena.farol(mar, m.casa, t));
    if (p.velho()) return;
    if (!meu) {
      this.telas.anota(coord, `O farol mostrou seu casco ${this.rival.a}.`, 'mare');
      return;
    }
    this.atirei = true;
    this.marca('rival', m.casa, 'revelado');
    this.telas.anota(coord, 'O farol mostrou um casco.');
    if (p.vivo()) this.telas.aviso('Casco à vista', { cor: 'lanterna', sub: `Farol · ${coord}` });
  }

  private async gaivota(m: Msg<'gaivota'>, p: Passo): Promise<void> {
    const mar = marDe(m.quem);
    await p.toca((t) => this.cena.gaivota(mar, m.casas, t));
    if (p.velho() || m.quem !== 'voce') return;
    this.pista(m.casas, 'talvez');
    const n = navio(m.navio);
    this.telas.anota(coordenada(m.casas[0]!), `A gaivota viu ${n.o} ${n.nome} na faixa.`);
    if (p.vivo()) this.telas.aviso(`${n.nome} na faixa`, { cor: 'lanterna', sub: 'Gaivota' });
  }

  // ── Estado ────────────────────────────────────────────────────────

  private marca(mar: Quem, casa: Casa, marca: MarcaCasa | 'defendido' | 'vazio' | 'talvez', troca = false): void {
    if (this.mares[mar].poe(casa, marca, troca)) this.cena.marca(mar, casa, marca);
  }

  /** Pista de carta, só no mar rival. Reafirma o que já dizia mais, que a animação pode ter coberto. */
  private pista(casas: Casa[], marca: 'vazio' | 'talvez'): void {
    for (const casa of casas) {
      this.mares.rival.poe(casa, marca);
      this.cena.marca('rival', casa, this.mares.rival.em(casa));
    }
  }

  private aguaEmVolta(posto: Posto): void {
    for (const casa of emVolta(posto)) {
      if (this.mares.rival.em(casa) === 'nada') this.marca('rival', casa, 'vazio');
    }
  }

  private nevoa(mar: Quem, ligada: boolean): void {
    if (this.nevoas[mar] === ligada) return;
    this.nevoas[mar] = ligada;
    this.cena.nevoa(mar, ligada);
  }

  private usa(id: string): void {
    this.gastas.add(id);
    this.cartas = this.cartas.map((c) => (c.id === id ? { ...c, usada: true } : c));
  }

  private placar(): void {
    const afundou = (mar: Quem, id: Posto['navio']) => this.fundos[mar].some((f) => f.navio === id);
    const suas: LinhaFrota[] = FROTA.map((n) => {
      const posto = this.frota.find((f) => f.navio === n.id);
      const atingidas = posto
        ? casasDe(posto).filter((c) => ['acerto', 'fundo'].includes(this.mares.voce.em(c))).length
        : 0;
      return { navio: n.id, atingidas, afundado: afundou('voce', n.id) };
    });
    const dele: LinhaFrota[] = FROTA.map((n) => {
      const afundado = afundou('rival', n.id);
      return { navio: n.id, atingidas: afundado ? n.n : 0, afundado };
    });
    this.telas.frotas(suas, dele, `Frota ${this.rival.de}`, this.cartasRival);
  }
}
