// Tudo o que é de uma partida: navios, marcas, fogo, realces, isca, névoa e os lances animados.

import * as THREE from 'three';
import type { MarcaMar, TomMira } from '../contratos';
import type { Casa, Navio, Posto, Quem } from '../protocolo';
import { alturaOnda, N_CASAS, type Brilho } from './agua';
import { balanca, boia, type Boia } from './cenario';
import type { Disposicao } from './enquadro';
import type { Efeitos, Fogo } from './efeitos';
import { FROTA, NavioCena } from './navio';
import { PALETA } from './paleta';
import type { Palco } from './palco';
import { casaDe, Tabuleiro } from './tabuleiro';
import type { Grupo, Linha, Relogio } from './tempo';
import { sorteio } from './util';

// Cores de realce no shader do mar.
const PLANCTON = 0;
const BRASA = 1;
const LANTERNA = 2;
const MEDUSA = 3;
const TOM: Record<TomMira, number> = { bom: PLANCTON, ruim: BRASA, alvo: LANTERNA, perigo: BRASA };

interface Mar {
  quem: Quem;
  tab: Tabuleiro;
  navios: Map<Navio, NavioCena>;
  fogos: Map<Casa, Fogo>;
  nevoa: Brilho | null;
}

interface Realce {
  quem: Quem;
  casa: Casa;
  cor: number;
}

interface Isca {
  casa: Casa;
  barril: Boia;
  fogo: Fogo | null;
}

const casasDoPosto = (p: Posto): Casa[] =>
  Array.from({ length: FROTA[p.navio].n }, (_, k) => p.casa + k * (p.horiz ? 1 : 10));

const indiceNoPosto = (p: Posto, casa: Casa): number =>
  p.horiz ? (casa % 10) - (p.casa % 10) : Math.floor(casa / 10) - Math.floor(p.casa / 10);

/** Aperta a sequência quando o prazo é menor que a duração natural. */
const fator = (ms: number, segundos: number): number => Math.min(1, ms / 1000 / segundos / 1.06);

const limites = (casas: Casa[]) => {
  const is = casas.map((c) => c % 10);
  const js = casas.map((c) => Math.floor(c / 10));
  return { i0: Math.min(...is), i1: Math.max(...is), j0: Math.min(...js), j1: Math.max(...js) };
};

/** Bala vista do convés: de onde ela sai e quem a acompanha com o olhar. */
export interface DoConves {
  de: THREE.Vector3;
  olho?: (p: THREE.Vector3) => void;
}

export class Partida {
  private readonly palco: Palco;
  private readonly relogio: Relogio;
  private readonly fx: Efeitos;
  private readonly mares: Record<Quem, Mar>;
  private mao: { nv: NavioCena; posto: Posto; cabe: boolean } | null = null;
  private readonly mira = new Map<string, Realce>();
  private readonly lampejos = new Set<Realce>();
  private iscaAtual: Isca | null = null;
  private readonly tmp = new THREE.Vector3();

  constructor(palco: Palco, relogio: Relogio, fx: Efeitos) {
    this.palco = palco;
    this.relogio = relogio;
    this.fx = fx;
    const mar = (quem: Quem, indice: 0 | 1): Mar => ({
      quem,
      tab: new Tabuleiro(palco.cena, palco.agua, indice),
      navios: new Map(),
      fogos: new Map(),
      nevoa: null,
    });
    this.mares = { voce: mar('voce', 0), rival: mar('rival', 1) };
    palco.quadros.push((dt, t) => this.quadro(dt, t));
  }

  private quadro(dt: number, t: number): void {
    // Os navios são criados uma vez e reaproveitados a cada partida (no máximo 5 por mar).
    for (const mar of Object.values(this.mares)) for (const nv of mar.navios.values()) nv.atualiza(t);
    this.mares.voce.tab.atualiza(t);
    this.mares.rival.tab.atualiza(t);
    if (this.iscaAtual) balanca(this.iscaAtual.barril, t);

    // O navio na mão persegue a casa debaixo do ponteiro.
    if (this.mao) {
      const { nv, posto } = this.mao;
      const alvo = this.mares.voce.tab.centroNavio(posto.casa, nv.n, posto.horiz, this.tmp);
      const a = 1 - Math.exp(-dt * 16);
      const p = nv.raiz.position;
      p.x += (alvo.x - p.x) * a;
      p.z += (alvo.z - p.z) * a;
      nv.raiz.rotation.y += ((posto.horiz ? 0 : Math.PI / 2) - nv.raiz.rotation.y) * a;
      nv.horiz = posto.horiz;
    }
  }

  /** Muda os tabuleiros de lugar e leva junto o que está neles. */
  disposicao(d: Disposicao): void {
    for (const mar of Object.values(this.mares)) {
      const { x, z } = d.mares[mar.quem];
      mar.tab.muda(x, z);
      for (const nv of mar.navios.values()) if (nv.posto) this.assenta(mar, nv);
      mar.nevoa?.poe(x, z, 6.4, 6.4);
    }
    if (this.mao) {
      const { nv, posto } = this.mao;
      const c = this.mares.voce.tab.centroNavio(posto.casa, nv.n, posto.horiz);
      nv.raiz.position.set(c.x, 0, c.z);
    }
    if (this.iscaAtual) {
      const p = this.mares.voce.tab.mundo(this.iscaAtual.casa);
      this.iscaAtual.barril.x = p.x;
      this.iscaAtual.barril.z = p.z;
    }
    this.pintaRealces();
  }

  /** Força das grades: a sua e a do rival. */
  grades(voce: number, rival: number, dur?: number): void {
    void this.relogio.roda((l) => {
      this.mares.voce.tab.mostra(l, voce, dur);
      this.mares.rival.tab.mostra(l, rival, dur);
    }, 'cena');
  }

  casaEm(x: number, z: number, quem: Quem): Casa | null {
    return this.mares[quem].tab.casaEm(x, z);
  }

  limpa(): void {
    this.relogio.cancela('partida');
    this.mao = null;
    this.mira.clear();
    this.lampejos.clear();
    this.tiraIsca();
    this.palco.cam.sossega();
    for (const mar of Object.values(this.mares)) {
      for (const f of mar.fogos.values()) f.apaga();
      mar.fogos.clear();
      mar.nevoa?.apaga();
      mar.nevoa = null;
      mar.tab.limpa();
      for (const nv of mar.navios.values()) this.recolhe(nv, 'cena');
    }
    this.pintaRealces();
  }

  // Encolhe e volta para o cais. Quem pousar de novo antes disso cancela o sumiço.
  private recolhe(nv: NavioCena, grupo: Grupo): void {
    nv.recolhe();
    if (nv.oculto) return nv.esconde();
    void this.relogio.roda((l) => nv.aparece(l, false, { dur: 0.3 }), grupo);
  }

  // ── Navios ────────────────────────────────────────────────────────

  private navio(mar: Mar, id: Navio): NavioCena {
    let nv = mar.navios.get(id);
    if (!nv) {
      nv = new NavioCena(id, mar.quem);
      nv.esconde();
      mar.navios.set(id, nv);
      this.palco.cena.add(nv.raiz);
    }
    return nv;
  }

  private assenta(mar: Mar, nv: NavioCena): void {
    const p = nv.posto!;
    const c = mar.tab.centroNavio(p.casa, nv.n, p.horiz);
    nv.poe(c.x, c.z, p.horiz);
  }

  private navioNa(mar: Mar, casa: Casa): { nv: NavioCena; k: number } | null {
    for (const nv of mar.navios.values()) {
      if (nv.posto && casasDoPosto(nv.posto).includes(casa)) return { nv, k: indiceNoPosto(nv.posto, casa) };
    }
    return null;
  }

  naMao(posto: Posto | null, cabe = true): void {
    if (!posto) return this.larga();
    const mar = this.mares.voce;
    if (this.mao && this.mao.posto.navio !== posto.navio) this.larga();
    const nv = this.navio(mar, posto.navio);
    const nova = this.mao?.nv !== nv;
    this.mao = { nv, posto: { ...posto }, cabe };
    if (nova) {
      nv.apaga();
      nv.afunda = 0;
      if (nv.oculto) {
        const c = mar.tab.centroNavio(posto.casa, nv.n, posto.horiz);
        nv.poe(c.x, c.z, posto.horiz);
      }
      void this.relogio.roda((l) => {
        nv.ergue(l);
        return nv.aparece(l, true, { dur: 0.45 });
      });
    }
    this.pintaRealces();
  }

  larga(): void {
    const mao = this.mao;
    if (!mao) return;
    this.mao = null;
    const { nv } = mao;
    void this.relogio.roda((l) => {
      // Estava pousado: volta ao lugar. Senão, some.
      if (!nv.posto) return nv.aparece(l, false, { dur: 0.3 });
      this.assenta(this.mares.voce, nv);
      return nv.pousa(l, this.palco.agua, nv.sobe);
    });
    this.pintaRealces();
  }

  /** `atraso` em segundos. */
  poeNavio(posto: Posto, { queda = false, atraso = 0 } = {}): void {
    const mar = this.mares.voce;
    const nv = this.navio(mar, posto.navio);
    if (this.mao?.nv === nv) {
      this.mao = null;
      this.pintaRealces();
    }
    const c = mar.tab.centroNavio(posto.casa, nv.n, posto.horiz);
    // Já está ali, pousado: nada a animar.
    const parado =
      !queda && !nv.oculto && nv.sobe === 0 && nv.afunda === 0 && nv.horiz === posto.horiz && nv.raiz.position.distanceTo(c.setY(0)) < 0.01;
    nv.posto = { ...posto };
    nv.afunda = 0;
    this.assenta(mar, nv);
    nv.mostraJa();
    if (parado) return nv.acende(this.palco.agua);
    if (queda) nv.apaga();
    const de = queda ? 7 : Math.max(nv.sobe, 0.55);
    void this.relogio.roda(async (l) => {
      const pouso = nv.pousa(l, this.palco.agua, de, atraso);
      await l.espera(atraso + (queda ? 0.42 : 0.2));
      const p = nv.raiz.position;
      if (queda) this.fx.respingo(p, 0.45);
      else this.palco.agua.ondula(p.x, p.z, 0.9);
      await pouso;
    });
  }

  tiraNavio(id: Navio): void {
    const nv = this.mares.voce.navios.get(id);
    if (!nv) return;
    if (this.mao?.nv === nv) {
      this.mao = null;
      this.pintaRealces();
    }
    this.recolhe(nv, 'partida');
  }

  recusa(): void {
    const nv = this.mao?.nv;
    if (nv) void this.relogio.roda((l) => nv.sacode(l, 0.35, 5, 0.12));
  }

  // ── Realces ───────────────────────────────────────────────────────

  realca(quem: Quem, casas: Casa[], tom: TomMira): void {
    for (const casa of casas) this.mira.set(`${quem}${casa}`, { quem, casa, cor: TOM[tom] });
    this.pintaRealces();
  }

  semRealce(): void {
    this.mira.clear();
    this.pintaRealces();
  }

  // Junta por casa (uma casa não soma duas luzes): navio na mão, mira e lampejos dos lances.
  private pintaRealces(): void {
    const casas = new Map<string, Realce>();
    if (this.mao && !this.mao.cabe) {
      for (const casa of casasDoPosto(this.mao.posto)) casas.set(`voce${casa}`, { quem: 'voce', casa, cor: BRASA });
    }
    for (const [chave, r] of this.mira) casas.set(chave, r);
    for (const r of this.lampejos) casas.set(`${r.quem}${r.casa}`, r);
    const vagas = this.palco.agua.uniformes.uCasas.value;
    let i = 0;
    for (const { quem, casa, cor } of casas.values()) {
      if (i >= N_CASAS || casa < 0 || casa > 99) continue;
      const p = this.mares[quem].tab.mundo(casa, this.tmp);
      vagas[i++]!.set(p.x, p.z, cor, 1);
    }
    for (; i < N_CASAS; i++) vagas[i]!.w = 0;
  }

  // Acende casas enquanto `f` roda.
  private async lampeja(quem: Quem, casas: Casa[], cor: number, f: () => Promise<void>): Promise<void> {
    const novos = casas.map((casa) => ({ quem, casa, cor }));
    for (const r of novos) this.lampejos.add(r);
    this.pintaRealces();
    try {
      await f();
    } finally {
      for (const r of novos) this.lampejos.delete(r);
      this.pintaRealces();
    }
  }

  // ── Marcas e fogo ─────────────────────────────────────────────────

  private acendeFogo(mar: Mar, casa: Casa, tam?: number): void {
    if (mar.fogos.has(casa)) return;
    const noNavio = this.navioNa(mar, casa);
    const fogo = this.fx.fogo((v) => {
      const achado = this.navioNa(mar, casa);
      if (achado) return achado.nv.conves(achado.k, v);
      mar.tab.mundo(casa, v);
      v.y = alturaOnda(v.x, v.z, this.palco.agua.tempo) + 0.12;
      return v;
    }, tam ?? (noNavio ? 0.75 : 0.7));
    mar.fogos.set(casa, fogo);
  }

  private apagaFogo(mar: Mar, casa: Casa): void {
    mar.fogos.get(casa)?.apaga();
    mar.fogos.delete(casa);
  }

  marca(quem: Quem, casa: Casa, marca: MarcaMar): void {
    const mar = this.mares[quem];
    mar.tab.marca(casa, marca);
    if (marca === 'acerto') this.acendeFogo(mar, casa);
    else if (marca !== 'fundo') this.apagaFogo(mar, casa);
  }

  // No seu mar sobra um fogo no navio; no do rival, nenhum.
  private rescaldo(mar: Mar, posto: Posto): void {
    let resta = mar.quem === 'voce';
    const casas = casasDoPosto(posto);
    for (const casa of [...mar.fogos.keys()]) {
      if (!casas.includes(casa)) continue;
      if (resta) resta = false;
      else this.apagaFogo(mar, casa);
    }
  }

  naufragio(quem: Quem, posto: Posto): void {
    const mar = this.mares[quem];
    const nv = this.navio(mar, posto.navio);
    nv.posto = { ...posto };
    this.assenta(mar, nv);
    nv.mostraJa();
    nv.assentaJa();
    nv.afunda = 1;
    nv.acende(this.palco.agua);
    for (const casa of casasDoPosto(posto)) mar.tab.marca(casa, 'fundo');
    if (quem === 'voce' && !casasDoPosto(posto).some((c) => mar.fogos.has(c))) this.acendeFogo(mar, posto.casa);
    this.rescaldo(mar, posto);
  }

  // ── Lances ────────────────────────────────────────────────────────

  /** De onde sai a bala de quem atira, na vista de cima. */
  private boca(quem: Quem): THREE.Vector3 {
    const tab = this.mares[quem].tab;
    return new THREE.Vector3(tab.cx * 0.6, 1.2, tab.cz * 0.6);
  }

  private lance(ms: number, f: (l: Linha) => Promise<void>): Promise<void> {
    return this.relogio.roda(f, 'partida', ms);
  }

  /** `saida` troca de onde a bala sai e deixa acompanhá-la: é a vista do convés. */
  voa(quem: Quem, casa: Casa, ms: number, saida?: DoConves): Promise<void> {
    return this.lance(ms, async (l) => {
      const alvo: Quem = quem === 'voce' ? 'rival' : 'voce';
      const tab = this.mares[alvo].tab;
      const de = saida?.de ?? this.boca(quem);
      const altura = quem === 'rival' && ms >= 1500 ? 8 : 6;
      const bala = () => this.fx.tiro(l, de, (v) => tab.mundo(casa, v).setY(0.1), (ms / 1000) * 0.96, altura, saida?.olho);
      // A casa visada acende enquanto a bala voa: é a janela para defender.
      if (quem === 'rival') await this.lampeja(alvo, [casa], MEDUSA, bala);
      else await bala();
    });
  }

  /** A bala do canhão que erra o mar: cai logo depois da borda. */
  voaFora(quem: Quem, ms: number, saida?: DoConves): Promise<void> {
    return this.lance(ms, async (l) => {
      const tab = this.mares[quem === 'voce' ? 'rival' : 'voce'].tab;
      const de = saida?.de ?? this.boca(quem);
      const lado = Math.random() < 0.5 ? -1 : 1;
      const para = new THREE.Vector3(tab.cx + lado * 6.3, 0.1, tab.cz + (Math.random() - 0.5) * 8);
      await this.fx.tiro(l, de, (v) => v.copy(para), (ms / 1000) * 0.96, 6, saida?.olho);
      this.fx.respingo(para, 0.6);
    });
  }

  agua(quem: Quem, casa: Casa, ms: number): Promise<void> {
    return this.lance(ms, async (l) => {
      this.marca(quem, casa, 'agua');
      this.fx.respingo(this.mares[quem].tab.mundo(casa));
      await l.espera(0.75 * fator(ms, 0.75));
    });
  }

  acerto(quem: Quem, casa: Casa, posto: Posto | null, ms: number): Promise<void> {
    return this.lance(ms, async (l) => {
      const mar = this.mares[quem];
      // A isca mordida já explodiu e pegou fogo em `isca()`.
      if (quem === 'voce' && this.iscaAtual?.casa === casa) return l.espera(1.05 * fator(ms, 1.05));
      if (quem === 'voce' && posto) {
        const nv = this.navio(mar, posto.navio);
        if (!nv.posto || nv.oculto) {
          nv.posto = { ...posto };
          this.assenta(mar, nv);
          nv.mostraJa();
          nv.acende(this.palco.agua);
        }
        nv.atualiza(this.palco.agua.tempo);
        this.fx.explosao(nv.conves(indiceNoPosto(posto, casa)));
        nv.sacode(l, 0.5, 4, 0.1);
      } else {
        this.fx.explosao(mar.tab.mundo(casa).setY(0.25));
      }
      this.marca(quem, casa, 'acerto');
      await l.espera(1.05 * fator(ms, 1.05));
    });
  }

  afunda(quem: Quem, posto: Posto, casa: Casa, ms: number): Promise<void> {
    return this.lance(ms, async (l) => {
      const mar = this.mares[quem];
      const meu = quem === 'voce';
      const f = fator(ms, meu ? 3.3 : 3.5);
      const n = FROTA[posto.navio].n;
      const k = indiceNoPosto(posto, casa);
      for (const c of casasDoPosto(posto)) mar.tab.marca(c, 'fundo');
      const nv = this.navio(mar, posto.navio);
      nv.posto = { ...posto };
      this.assenta(mar, nv);
      nv.afunda = 0;
      nv.sobe = 0;

      if (meu) {
        nv.mostraJa();
        nv.acende(this.palco.agua);
        nv.atualiza(this.palco.agua.tempo);
        this.fx.explosao(nv.conves(k), 1.4);
        await l.espera(0.5 * f);
      } else {
        this.fx.explosao(mar.tab.mundo(casa).setY(0.3), 1.4);
        for (const c of casasDoPosto(posto)) this.apagaFogo(mar, c);
        nv.acende(this.palco.agua);
        void nv.aparece(l, true, { dur: 0.6 * f });
        this.acendeFogo(mar, casa, 0.9);
        const fogo = mar.fogos.get(casa)!;
        void this.relogio.roda(async (depois) => {
          await depois.espera(0.7 * f + 2.8 * f + 1.5);
          if (mar.fogos.get(casa) === fogo) this.apagaFogo(mar, casa);
        });
        await l.espera(0.7 * f);
      }

      // Apressado, não começa enfeite novo.
      if (!l.apressada) {
        const centro = mar.tab.centroNavio(posto.casa, n, posto.horiz);
        this.fx.bolhas(centro, n * 0.5 + 0.4, 2.8, meu ? PALETA.plancton : PALETA.medusa);
        this.palco.agua.ondula(centro.x, centro.z, 1.3);
        const dx = sorteio(-0.5, 0.5);
        const dz = sorteio(-0.2, 0.2) + (posto.horiz ? 0.95 : 0.2);
        this.fx.tentaculo((v) => mar.tab.centroNavio(posto.casa, n, posto.horiz, v).add({ x: dx, y: 0, z: dz }), { altura: 3.4 + n * 0.25 });
      }
      await l.espera(0.5 * f);
      await l.anima({ dur: 2.3 * f, passo: (v) => (nv.afunda = v) });
      if (meu) this.rescaldo(mar, posto);
      else if (l.apressada) this.apagaFogo(mar, casa);
    });
  }

  defendido(quem: Quem, casa: Casa, ms: number): Promise<void> {
    return this.lance(ms, async (l) => {
      this.marca(quem, casa, 'defendido');
      const p = this.mares[quem].tab.mundo(casa).setY(0.1);
      this.fx.luzRapida(p, PALETA.lanterna, 90, 0.7);
      this.palco.agua.ondula(p.x, p.z, 1.1);
      this.fx.festa(p.setY(0.9), PALETA.lanterna);
      await l.espera(0.9 * fator(ms, 0.9));
    });
  }

  sumiuNaNevoa(quem: Quem, casa: Casa, ms: number): Promise<void> {
    return this.lance(ms, async (l) => {
      this.marca(quem, casa, 'nevoa');
      this.fx.respingo(this.mares[quem].tab.mundo(casa), 0.6);
      await l.espera(0.6 * fator(ms, 0.6));
    });
  }

  // As pistas na água (`talvez`, `vazio`) quem grava é o maestro, por `marca`.

  sonar(quem: Quem, casas: Casa[], ms: number): Promise<void> {
    return this.lance(ms, async (l) => {
      if (!casas.length) return;
      const f = fator(ms, 1.6);
      const { i0, i1, j0, j1 } = limites(casas);
      const meio = casaDe(Math.round((i0 + i1) / 2), Math.round((j0 + j1) / 2));
      await this.lampeja(quem, casas, PLANCTON, async () => {
        for (let k = 0; k < 3; k++) {
          const p = this.mares[quem].tab.mundo(meio);
          this.palco.agua.ondula(p.x, p.z, 0.75);
          await l.espera(0.3 * f);
        }
      });
      await l.espera(0.7 * f);
    });
  }

  farol(quem: Quem, casa: Casa, ms: number): Promise<void> {
    return this.lance(ms, async (l) => {
      const p = this.mares[quem].tab.mundo(casa);
      this.fx.luzRapida(p, PALETA.lanterna, 110, 0.9);
      this.palco.agua.ondula(p.x, p.z, 0.9);
      if (quem === 'rival') {
        this.marca(quem, casa, 'revelado');
        await l.espera(1 * fator(ms, 1));
      } else {
        await this.lampeja(quem, [casa], LANTERNA, () => l.espera(1.1 * fator(ms, 1.1)));
      }
    });
  }

  gaivota(quem: Quem, casas: Casa[], ms: number): Promise<void> {
    return this.lance(ms, async (l) => {
      if (!casas.length) return;
      const f = fator(ms, 1.7);
      const tab = this.mares[quem].tab;
      const { i0, i1, j0, j1 } = limites(casas);
      const luz = this.palco.agua.brilho(PALETA.lanterna, 0.7);
      const a = new THREE.Vector3();
      const b = new THREE.Vector3();
      try {
        // Uma luz que varre a faixa de ponta a ponta.
        await l.anima({
          dur: 1.1 * f,
          passo: (v) => {
            tab.mundo(casaDe(i0, j0), a).lerp(tab.mundo(casaDe(i1, j1), b), v);
            luz.poe(a.x, a.z, 1.8, 1.8);
          },
        });
      } finally {
        luz.apaga();
      }
      await l.espera(0.6 * f);
    });
  }

  carga(quem: Quem, casa: Casa, ms: number): Promise<void> {
    return this.lance(ms, async (l) => {
      const p = this.mares[quem].tab.mundo(casa);
      this.fx.bolhas(p, 1.6, 1.2, quem === 'rival' ? PALETA.lanterna : PALETA.medusa);
      this.palco.agua.ondula(p.x, p.z, 1.3);
      await l.espera(0.9 * fator(ms, 0.9));
    });
  }

  tentaculo(alvo: Quem, ms: number): Promise<void> {
    return this.lance(ms, async (l) => {
      const tab = this.mares[alvo].tab;
      for (const dx of [-5.7, 5.7]) {
        const dz = sorteio(-3, 3);
        this.fx.tentaculo((v) => v.set(tab.cx + dx, 0, tab.cz + dz), { altura: 3.6, fica: 1.4 });
      }
      await l.espera(1 * fator(ms, 1));
    });
  }

  ressaca(ms: number): Promise<void> {
    return this.lance(ms, async (l) => {
      const f = fator(ms, 0.8);
      const a = this.mares.voce.tab;
      const b = this.mares.rival.tab;
      for (let k = 0; k < 6; k++) {
        const t = k / 5;
        this.palco.agua.ondula(a.cx + (b.cx - a.cx) * t + sorteio(-2, 2), a.cz + (b.cz - a.cz) * t + sorteio(-2, 2), 1.1);
        await l.espera(0.12 * f);
      }
      await l.espera(0.08 * f);
    });
  }

  nevoa(quem: Quem, ligada: boolean): void {
    const mar = this.mares[quem];
    if (ligada === (mar.nevoa !== null)) return;
    if (!ligada) {
      const luz = mar.nevoa!;
      mar.nevoa = null;
      void this.relogio.roda(async (l) => {
        await l.anima({ dur: 0.8, passo: (v) => luz.forca(0.34 * (1 - v)) });
        luz.apaga();
      }, 'cena');
      return;
    }
    const luz = this.palco.agua.brilho(PALETA.lua, 0);
    mar.nevoa = luz;
    luz.poe(mar.tab.cx, mar.tab.cz, 6.4, 6.4);
    void this.relogio.roda((l) =>
      l.anima({
        dur: 1.2,
        passo: (v) => {
          if (mar.nevoa === luz) luz.forca(0.34 * v);
        },
      }),
    );
    this.fx.bolhas(new THREE.Vector3(mar.tab.cx, 0, mar.tab.cz), 5, 1.6, PALETA.lua);
  }

  // ── Isca ──────────────────────────────────────────────────────────

  private tiraIsca(): Isca | null {
    const isca = this.iscaAtual;
    if (!isca) return null;
    isca.fogo?.apaga();
    this.palco.cena.remove(isca.barril.g);
    this.iscaAtual = null;
    return isca;
  }

  isca(casa: Casa | null, mordida = false): void {
    const mar = this.mares.voce;
    if (casa === null) {
      const velha = this.tiraIsca();
      if (velha?.fogo) mar.tab.marca(velha.casa, 'agua');
      return;
    }
    if (this.iscaAtual && this.iscaAtual.casa !== casa) this.tiraIsca();
    const nova = !this.iscaAtual;
    const p = mar.tab.mundo(casa);
    if (!this.iscaAtual) {
      const barril = boia('barrel', p.x, p.z, 0.8, 0.3);
      this.palco.cena.add(barril.g);
      this.iscaAtual = { casa, barril, fogo: null };
      if (!mordida) this.fx.respingo(p, 0.5);
    }
    const isca = this.iscaAtual;
    if (!mordida || isca.fogo) return;
    if (!nova) this.fx.explosao(p.setY(0.25));
    this.apagaFogo(mar, casa);
    mar.tab.marca(casa, 'acerto');
    isca.fogo = this.fx.fogo((v) => {
      mar.tab.mundo(casa, v);
      v.y = alturaOnda(v.x, v.z, this.palco.agua.tempo) + 0.3;
      return v;
    }, 0.7);
  }

  // ── Fim ───────────────────────────────────────────────────────────

  /** Um fogo de artifício da vitória ou um tentáculo da derrota. Devolve a espera até o próximo. */
  comemora(vitoria: boolean): number {
    if (vitoria) {
      const tab = this.mares.rival.tab;
      const cor = Math.random() < 0.3 ? PALETA.lanterna : PALETA.plancton;
      this.fx.festa(new THREE.Vector3(tab.cx + sorteio(-6, 6), sorteio(4, 8), tab.cz + sorteio(-5, 5)), cor);
      return 0.65;
    }
    const tab = this.mares.voce.tab;
    const dx = sorteio(-5, 5);
    const dz = sorteio(-5, 5);
    this.fx.tentaculo((v) => v.set(tab.cx + dx, 0, tab.cz + dz), { altura: sorteio(3, 5), fica: 1.2 });
    return 1.4;
  }
}
