// O mar da Tempestade: cinco barcos em tempo real, vistos do seu canhão.
// Quem decide movimento, tiro e acerto é o servidor (servidor/src/tempestade.rs). Aqui se desenha o
// que ele mandou, na hora em que aconteceu, e se diz para onde a pessoa aponta.

import * as THREE from 'three';
import type { CenaTempestade, MedidaTempestade } from '../../contratos';
import type { LanceDoMar, MsgArena, MsgBala, MsgImpacto } from '../../protocolo';
import { cargaRasa, noVoo, Regua, voa, type Voo } from '../canhao/balistica';
import type { Efeitos } from '../efeitos';
import { instancia, normaliza } from '../modelos';
import { PALETA } from '../paleta';
import type { Palco } from '../palco';
import { clamp } from '../util';
import { ALTURA, CASCOS, CENTRO, MINA_MS, OLHO, RECARGA_MS, TIQUE_MS, volta } from './medidas';
import { Mina } from './mina';
import { Mira } from './mira';
import { Nau, NAUFRAGIO } from './nau';
import { Parede } from './parede';
import { RelogioDoMar } from './tempo';
import { Torre } from './torre';

const CALMA = window.matchMedia('(prefers-reduced-motion: reduce)');
const CALMARIA = { x: 0, z: 0 };
const FOV_LUNETA = 24;
/** Sem resposta do servidor neste tempo, o disparo não valeu. */
const ESPERA_TIRO_MS = 900;
/** A primeira mina sai mais cedo: é o tempo do naufrágio. */
const PRIMEIRA_MINA_MS = 6000;
const TECLAS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0],
  ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1],
};

const ALTURA_OLHO = ALTURA + OLHO.y;
const regua = new Regua(ALTURA, cargaRasa);
const inclinaDe = (alcance: number): number => Math.atan(ALTURA_OLHO / (alcance + OLHO.z));
const alcanceDe = (inclina: number): number => ALTURA_OLHO / Math.tan(inclina) - OLHO.z;
const INCLINA_MIN = inclinaDe(regua.max);
const INCLINA_MAX = inclinaDe(regua.min);

interface Bala {
  id: number;
  de: number;
  k: number;
  voo: Voo;
  malha: THREE.Object3D;
  rastro: number;
}

type Fase = MedidaTempestade['fase'];

export class MarDaTempestade implements CenaTempestade {
  ativo = false;
  private readonly palco: Palco;
  private readonly fx: Efeitos;
  private readonly molde = new THREE.Group();

  private readonly relogio = new RelogioDoMar();
  private naus: Nau[] = [];
  private ditos: string[] = [];
  private torre: Torre | null = null;
  private parede: Parede | null = null;
  private mira: Mira | null = null;
  private balas: Bala[] = [];
  private readonly minas = new Map<number, Mina>();
  private eu = 0;
  private largada = 0;
  private olho: [number, number, number] = [0, 0, 23];
  private olhoAlvo: [number, number, number] = [0, 0, 23];

  private fase: Fase = 'conves';
  /** Segundos na fase. */
  private naFase = 0;
  private vencedor = 0;
  private proxFesta = 0;

  private giro = 0;
  private inclina = inclinaDe(11);
  private fov = 56;
  private comLuneta = false;
  private apertado = false;
  private readonly apertadas = new Set<string>();
  private atirouEm = -Infinity;
  /** O disparo que saiu daqui e ainda não voltou do servidor. */
  private esperaTiro = false;
  private minaEm = -Infinity;
  private esperaMina = MINA_MS;
  private acumChuva = 0;

  private atirar: (giro: number, alcance: number) => void = () => {};
  private tocar: (x: number, z: number) => void = () => {};
  private medir: (m: MedidaTempestade) => void = () => {};

  private readonly pos = new THREE.Vector3();
  private readonly olhar = new THREE.Vector3();
  private readonly ponto = new THREE.Vector3();
  private readonly encontro = { x: 0, z: 0, cor: PALETA.osso };

  constructor(palco: Palco, fx: Efeitos) {
    this.palco = palco;
    this.fx = fx;
    const { grupo, tam } = normaliza(instancia('cannon-ball').obj, { altura: 0.36 });
    grupo.children[0]!.position.y -= tam.y / grupo.scale.y / 2;
    this.molde.add(grupo);
    // Brasa em volta: a bala se vê de longe no escuro.
    const brasa = new THREE.Mesh(
      new THREE.SphereGeometry(0.19, 10, 8),
      new THREE.MeshBasicMaterial({ color: PALETA.brasa.clone().multiplyScalar(1.7), fog: false }),
    );
    this.molde.add(brasa);
    palco.quadros.push((dt, t) => this.quadro(dt, t));
    this.ouveToque(palco.canvas);
    // Para os testes no navegador lerem a mira. Não vai no pacote publicado.
    if (import.meta.env.DEV) Object.assign(window, { tempestade: this });
  }

  // ── Lances do servidor ────────────────────────────────────────────

  recebe(m: LanceDoMar): void {
    if (m.t === 'arena') return this.monta(m);
    if (!this.ativo) return;
    switch (m.t) {
      case 'mar':
        this.relogio.ouve(m.k);
        this.olhoAlvo = m.olho;
        m.n.forEach((em, i) => this.naus[i]?.trilho.recebe(em, m.k, this.relogio.agora));
        return;
      case 'bala':
        this.relogio.ouve(m.k);
        return this.dispara(m);
      case 'impacto':
        return this.impacto(m);
      case 'afundou':
        return this.afundou(m.alvo);
      case 'mina':
        this.poeMina(m.id, m.de, m.x, m.z);
        if (m.de === this.eu) {
          this.minaEm = performance.now();
          this.esperaMina = MINA_MS;
        }
        return;
      case 'mina_fim':
        return this.tiraMina(m.id, m.estouro);
      case 'podio':
        this.vencedor = m.ordem.find((c) => c.lugar === 1)?.i ?? this.eu;
        return;
    }
  }

  private monta(m: MsgArena): void {
    const { palco, fx } = this;
    // A mesma partida, de volta de uma queda: a mira fica onde estava.
    const mesma = this.ativo && this.fase !== 'podio' && m.eu === this.eu && m.largada === this.largada && m.k >= this.relogio.agora - 200;
    this.desmonta();
    this.relogio.zera();
    this.relogio.ouve(m.k);
    this.ativo = true;
    this.eu = m.eu;
    this.largada = m.largada;
    this.olho = [...m.olho];
    this.olhoAlvo = m.olho;
    palco.agua.malha.position.set(CENTRO.x, 0, CENTRO.z);

    this.naus = m.naus.map((_, i) => new Nau(i, palco, fx));
    m.n.forEach((em, i) => this.naus[i]!.trilho.recebe(em, m.k, this.relogio.agora, true));
    this.torre = new Torre(m.eu, palco, fx);
    this.parede = new Parede(palco);
    this.mira = new Mira(palco);
    for (const mina of m.minas) this.poeMina(mina.id, mina.de, mina.x, mina.z);
    this.nomes(this.ditos);

    const viva = m.naus[m.eu]!.vida > 0;
    this.passaPara(viva ? 'conves' : 'fundo');
    m.naus.forEach(({ vida }, i) => this.poeVida(i, vida, true));
    this.esperaTiro = false;
    this.apertado = false;
    if (!mesma) {
      this.atirouEm = -Infinity;
      this.minaEm = -Infinity;
      this.comLuneta = false;
      // Começa olhando para o meio do mar, que é onde estão os outros.
      const p = this.naus[m.eu]!.trilho.pose;
      this.giro = Math.atan2(m.olho[0] - p.x, p.z - m.olho[1]);
      this.inclina = inclinaDe(13);
      this.fov = this.fovBase();
    }
  }

  private poeVida(i: number, vida: number, ja = false): void {
    const nau = this.naus[i];
    if (!nau) return;
    if (i === this.eu) this.torre?.poeVida(vida, ja);
    // O próprio casco, enquanto se está nele, não se vê de fora: só guarda a vida.
    if (i === this.eu && this.noBarco) nau.vida = vida;
    else nau.poeVida(vida, ja);
  }

  private get noBarco(): boolean {
    return this.fase === 'conves' || this.fase === 'afundando';
  }

  private passaPara(fase: Fase): void {
    this.fase = fase;
    this.naFase = 0;
    this.apertadas.clear();
    if (fase !== 'conves') {
      this.apertado = false;
      this.comLuneta = false;
      this.mira?.some();
    }
    this.torre?.mostra(this.noBarco);
    this.torre?.afunda(0);
    const minha = this.naus[this.eu];
    if (minha) minha.aVista = !this.noBarco;
    if (minha && !this.noBarco) minha.poeVida(minha.vida, true);
    if (this.parede) this.parede.rasa = fase === 'fundo' || fase === 'podio';
    if (!this.noBarco) this.palco.camera.up.set(0, 1, 0);
  }

  private dispara(m: MsgBala): void {
    const voo = voa({ x: CENTRO.x + m.x, y: ALTURA, z: CENTRO.z + m.z }, m, CALMARIA);
    const malha = this.molde.clone();
    this.palco.cena.add(malha);
    this.balas.push({ id: m.id, de: m.de, k: m.k, voo, malha, rastro: 0 });
    if (m.de === this.eu) {
      // O clarão já saiu quando a pessoa apertou; aqui só se acerta a recarga.
      if (!this.esperaTiro) this.coice(m.giro, m.elev);
      this.esperaTiro = false;
      return;
    }
    const nau = this.naus[m.de];
    if (!nau) return;
    const boca = this.ponto.set(voo.pontos[0]!, voo.pontos[1]!, voo.pontos[2]!);
    this.fx.boca(boca, this.olhar.set(Math.sin(m.giro) * Math.cos(m.elev), Math.sin(m.elev), -Math.cos(m.giro) * Math.cos(m.elev)));
    this.fx.luzRapida(boca, PALETA.lanterna, 40, 0.3);
  }

  private coice(giro: number, elev: number): void {
    this.torre?.dispara(giro, elev);
    this.palco.cam.treme(0.2);
  }

  private tiraBala(id: number): void {
    const i = this.balas.findIndex((b) => b.id === id);
    if (i < 0) return;
    this.balas[i]!.malha.removeFromParent();
    this.balas.splice(i, 1);
  }

  private impacto(m: MsgImpacto): void {
    if (m.causa === 'bala') this.tiraBala(m.id);
    const p = this.ponto.set(CENTRO.x + m.x, m.y, CENTRO.z + m.z);
    if (m.causa === 'raio') {
      this.parede?.raio(p.setY(1.6));
      this.fx.luzRapida(p, PALETA.lua, 160, 0.4);
    }
    const meu = m.alvo === this.eu && this.noBarco;
    // No próprio convés o clarão inteiro cegaria a mira.
    this.fx.explosao(p, meu ? 0.45 : 0.9);
    this.palco.agua.ondula(p.x, p.z, -0.8);
    if (meu) this.palco.cam.treme(0.75);
    this.poeVida(m.alvo, m.vida);
  }

  private afundou(i: number): void {
    this.poeVida(i, 0);
    const nau = this.naus[i];
    if (nau) this.fx.explosao(nau.noConves(this.ponto, 0), i === this.eu && this.noBarco ? 0.6 : 1.3);
    if (i !== this.eu || this.fase !== 'conves') return;
    this.passaPara('afundando');
    this.minaEm = performance.now();
    this.esperaMina = PRIMEIRA_MINA_MS;
  }

  private poeMina(id: number, de: number, x: number, z: number): void {
    this.tiraMina(id, false);
    this.minas.set(id, new Mina(de, x, z, this.palco));
    this.palco.agua.ondula(CENTRO.x + x, CENTRO.z + z, 0.5);
  }

  private tiraMina(id: number, estouro: boolean): void {
    const mina = this.minas.get(id);
    if (!mina) return;
    this.minas.delete(id);
    mina.desmonta();
    const p = this.ponto.set(CENTRO.x + mina.x, 0.3, CENTRO.z + mina.z);
    if (estouro) {
      this.fx.explosao(p, 0.9);
      this.fx.respingo(p.setY(0), 1.2);
    }
  }

  // ── Mostrar o pódio e sair ────────────────────────────────────────

  /** A câmera larga o canhão e roda em volta de quem ganhou. */
  podio(): void {
    if (!this.ativo || this.fase === 'podio') return;
    this.passaPara('podio');
    this.proxFesta = 0.4;
    const { x, z } = this.naus[this.vencedor]!.trilho.pose;
    const estreita = this.palco.camera.aspect < 0.8;
    this.palco.campo(null);
    this.palco.cam.orbitar({
      centro: this.pos.set(CENTRO.x + x, 0, CENTRO.z + z), raio: estreita ? 21 : 14, altura: estreita ? 7 : 5, vel: 0.12, alvoY: estreita ? -5 : 2, lado: estreita ? 0 : 3.4, rigidez: 1.8,
    });
  }

  sai(): void {
    if (!this.ativo) return;
    this.desmonta();
    this.ativo = false;
    this.palco.agua.malha.position.set(0, 0, 0);
    this.palco.camera.up.set(0, 1, 0);
    this.palco.campo(null);
  }

  private desmonta(): void {
    for (const n of this.naus) n.desmonta();
    for (const m of this.minas.values()) m.desmonta();
    for (const b of this.balas) b.malha.removeFromParent();
    this.torre?.desmonta();
    this.parede?.desmonta();
    this.mira?.desmonta();
    this.naus = [];
    this.minas.clear();
    this.balas = [];
    this.torre = null;
    this.parede = null;
    this.mira = null;
  }

  // ── A mão da pessoa ───────────────────────────────────────────────

  nomes(nomes: string[]): void {
    this.ditos = nomes;
    this.naus.forEach((n, i) => (n.nome = nomes[i] ?? ''));
  }

  arrasta(dx: number, dy: number): void {
    if (this.fase !== 'conves') return;
    const porPixel = THREE.MathUtils.degToRad(this.fov) / this.palco.alturaTela;
    this.vira(dx * porPixel, dy * porPixel);
  }

  private vira(dg: number, di: number): void {
    this.giro = volta(this.giro + dg);
    this.inclina = clamp(this.inclina + di, INCLINA_MIN, INCLINA_MAX);
  }

  gatilho(sim: boolean): void {
    this.apertado = sim && this.fase === 'conves';
    if (this.apertado) this.tenta();
  }

  luneta(sim: boolean): void {
    this.comLuneta = sim && this.fase === 'conves';
  }

  tecla(codigo: string, apertada: boolean): boolean {
    if (!(codigo in TECLAS)) return false;
    if (apertada && this.ativo) this.apertadas.add(codigo);
    else this.apertadas.delete(codigo);
    return true;
  }

  direcaoDe(i: number): number {
    const a = this.naus[i]?.trilho.pose;
    const b = this.naus[this.eu]?.trilho.pose;
    if (!a || !b) return 0;
    return volta(Math.atan2(a.x - b.x, b.z - a.z) - this.giro);
  }

  aoAtirar(f: (giro: number, alcance: number) => void): void {
    this.atirar = f;
  }

  aoTocar(f: (x: number, z: number) => void): void {
    this.tocar = f;
  }

  aoMedir(f: (m: MedidaTempestade) => void): void {
    this.medir = f;
  }

  private ouveToque(canvas: HTMLCanvasElement): void {
    let desce: { id: number; x: number; y: number } | null = null;
    canvas.addEventListener('pointerdown', (ev) => {
      desce = this.ativo && this.fase === 'fundo' && ev.isPrimary ? { id: ev.pointerId, x: ev.clientX, y: ev.clientY } : null;
    });
    canvas.addEventListener('pointerup', (ev) => {
      if (desce?.id !== ev.pointerId || !this.ativo || this.fase !== 'fundo') return;
      const perto = Math.hypot(ev.clientX - desce.x, ev.clientY - desce.y) < 14;
      desce = null;
      if (perto && this.palco.pontoNoMar(ev.clientX, ev.clientY, this.ponto)) this.tocar(this.ponto.x - CENTRO.x, this.ponto.z - CENTRO.z);
    });
    window.addEventListener('blur', () => {
      this.apertadas.clear();
      this.apertado = false;
    });
  }

  // ── Tiro ──────────────────────────────────────────────────────────

  private get contagem(): number {
    return Math.max(0, ((this.largada - this.relogio.agora) * TIQUE_MS) / 1000);
  }

  private get recarga(): number {
    return clamp((performance.now() - this.atirouEm) / RECARGA_MS);
  }

  private get alcance(): number {
    return clamp(alcanceDe(this.inclina), regua.min, regua.max);
  }

  private tenta(): void {
    if (this.fase !== 'conves' || this.contagem > 0 || this.recarga < 1) return;
    this.atirouEm = performance.now();
    this.esperaTiro = true;
    this.coice(this.giro, regua.disparo(this.giro, this.alcance).elev);
    this.atirar(this.giro, this.alcance);
  }

  // ── Cada quadro ───────────────────────────────────────────────────

  private fovBase(): number {
    return this.palco.camera.aspect < 0.8 ? 70 : 56;
  }

  private quadro(dt: number, t: number): void {
    if (!this.ativo) return;
    this.naFase += dt;
    const k = this.relogio.agora;
    const a = 1 - Math.exp(-dt * 6);
    for (let i = 0; i < 3; i++) this.olho[i]! += (this.olhoAlvo[i]! - this.olho[i]!) * a;

    this.naus.forEach((n, i) => {
      if (i === this.eu && this.noBarco) {
        n.trilho.anda(dt, k);
        n.raiz.visible = false;
      } else {
        n.atualiza(dt, t, k);
      }
    });
    for (const m of this.minas.values()) m.atualiza(dt, t, this.fase === 'fundo');
    this.parede?.atualiza(dt, t, this.olho);
    this.voam(dt, k);

    if (this.esperaTiro && performance.now() - this.atirouEm > ESPERA_TIRO_MS) {
      // O servidor não aceitou: a recarga não conta.
      this.esperaTiro = false;
      this.atirouEm = -Infinity;
    }
    if (this.fase === 'conves') this.aoCanhao(dt, t);
    if (this.fase === 'afundando') {
      const f = clamp(this.naFase / NAUFRAGIO);
      this.torre?.afunda(f);
      if (f >= 1) this.passaPara('fundo');
    }
    if (this.noBarco) this.doConves(dt, t);
    else if (this.fase === 'fundo') this.doAlto(dt);
    else this.festeja(dt);
    this.chove(dt);
    this.mede();
  }

  private voam(dt: number, k: number): void {
    for (const b of [...this.balas]) {
      const s = ((k - b.k) * TIQUE_MS) / 1000;
      if (s >= b.voo.tempo) {
        const { x, z } = b.voo.queda;
        this.tiraBala(b.id);
        this.fx.respingo(this.ponto.set(x, 0, z), 0.8);
        continue;
      }
      noVoo(b.voo, Math.max(0, s), b.malha.position);
      b.malha.rotation.x += dt * 12;
      b.rastro += dt * 46;
      while (b.rastro > 1) {
        b.rastro -= 1;
        this.fx.rastro(b.malha.position);
      }
    }
  }

  private aoCanhao(dt: number, t: number): void {
    if (this.apertadas.size) {
      const passo = dt * 1.5 * (this.fov / this.fovBase());
      for (const tecla of this.apertadas) this.vira(TECLAS[tecla]![0] * passo, TECLAS[tecla]![1] * passo * 0.28);
    }
    const alvo = this.miraAlvo(dt);
    if (this.apertado) this.tenta();
    const { x, z } = this.naus[this.eu]!.trilho.pose;
    const alcance = this.alcance;
    this.torre!.peca.aponta(this.giro, regua.disparo(this.giro, alcance).elev);
    this.mira!.poe(
      CENTRO.x + x + Math.sin(this.giro) * alcance,
      CENTRO.z + z - Math.cos(this.giro) * alcance,
      t,
      this.recarga >= 1 && this.contagem === 0,
      alvo,
    );
  }

  /**
   * Acha o barco mais perto da mira e onde ele vai estar quando a bala chegar lá.
   * Com a mira já em cima, ela acompanha o alvo quase inteira: o dedo só corrige.
   */
  private miraAlvo(dt: number): { x: number; z: number; cor: THREE.Color } | null {
    const eu = this.naus[this.eu]!.trilho;
    const alcance = this.alcance;
    const mx = eu.pose.x + Math.sin(this.giro) * alcance;
    const mz = eu.pose.z - Math.cos(this.giro) * alcance;
    let melhor = -1;
    let menor = 6;
    let onde = { x: 0, z: 0, vx: 0, vz: 0 };
    this.naus.forEach((n, i) => {
      if (i === this.eu || !n.viva) return;
      const { pose, em } = n.trilho;
      const longe = Math.hypot(pose.x - eu.pose.x, pose.z - eu.pose.z);
      const [, , , vel, guina] = em;
      // Tempo de voo medido na própria tabela de tiro.
      const { elev, vel: saida } = regua.disparo(0, longe);
      const voo = clamp(longe / Math.max(1, saida * Math.cos(elev) * 0.86), 0.2, 3);
      const rumo = pose.rumo + (guina * voo) / 2;
      const x = pose.x + Math.sin(rumo) * vel * voo;
      const z = pose.z - Math.cos(rumo) * vel * voo;
      const d = Math.min(Math.hypot(x - mx, z - mz), Math.hypot(pose.x - mx, pose.z - mz) + 0.6);
      if (d >= menor) return;
      menor = d;
      melhor = i;
      onde = { x, z, vx: Math.sin(pose.rumo) * vel, vz: -Math.cos(pose.rumo) * vel };
    });
    if (melhor < 0) return null;

    const peso = clamp((3.4 - menor) / 2) * 0.8;
    if (peso > 0) {
      const minha = eu.em[3];
      const rx = (onde.vx - Math.sin(eu.pose.rumo) * minha) * dt * peso;
      const rz = (onde.vz + Math.cos(eu.pose.rumo) * minha) * dt * peso;
      const dx = mx - eu.pose.x;
      const dz = mz - eu.pose.z;
      this.giro = volta(this.giro + volta(Math.atan2(dx + rx, -(dz + rz)) - Math.atan2(dx, -dz)));
      this.inclina = clamp(inclinaDe(Math.hypot(dx + rx, dz + rz)), INCLINA_MIN, INCLINA_MAX);
    }
    this.encontro.x = CENTRO.x + onde.x;
    this.encontro.z = CENTRO.z + onde.z;
    this.encontro.cor = CASCOS[melhor]!.cor;
    return this.encontro;
  }

  private doConves(dt: number, t: number): void {
    const { x, z, rumo } = this.naus[this.eu]!.trilho.pose;
    const wx = CENTRO.x + x;
    const wz = CENTRO.z + z;
    const torre = this.torre!;
    torre.atualiza(dt, t, wx, wz, rumo);

    const s = Math.sin(this.giro);
    const c = Math.cos(this.giro);
    this.pos.set(wx - s * OLHO.z, ALTURA_OLHO + torre.sobe, wz + c * OLHO.z);
    const longe = ALTURA_OLHO / Math.tan(this.inclina);
    // Afundando, o olhar sobe para o horizonte enquanto o convés desce.
    const some = this.fase === 'afundando' ? clamp(this.naFase / 2) : 0;
    this.olhar.set(this.pos.x + s * longe, some * this.pos.y * 0.9, this.pos.z - c * longe);
    // O convés pende para um lado do barco: o horizonte pende com ele, conforme para onde se olha.
    const pende = -torre.inclinado * Math.cos(this.giro - rumo) * (CALMA.matches ? 0.25 : 0.55) * (this.comLuneta ? 0.4 : 1);
    this.palco.camera.up.set(c * Math.sin(pende), Math.cos(pende), s * Math.sin(pende));
    this.palco.cam.fixa(this.pos, this.olhar);
    this.palco.cam.salta();

    const fov = this.comLuneta ? FOV_LUNETA : this.fovBase();
    this.fov += (fov - this.fov) * (1 - Math.exp(-dt * 10));
    this.palco.campo(this.fov);
  }

  /** Do alto, com o mar calmo inteiro na tela, para escolher onde soltar a mina. */
  private doAlto(dt: number): void {
    const [x, z, r] = this.olho;
    const { aspect } = this.palco.camera;
    const raio = Math.max(r, 9) + 2.5;
    const meia = Math.tan(THREE.MathUtils.degToRad(25));
    const alto = raio / (meia * Math.min(1, aspect * 0.92));
    this.olhar.set(CENTRO.x + x, 0, CENTRO.z + z + (aspect < 0.8 ? 1 : 0.5));
    this.pos.set(this.olhar.x, alto * 0.93, this.olhar.z + alto * 0.38);
    this.palco.campo(50);
    this.palco.cam.fixa(this.pos, this.olhar, 3);
    if (this.naFase <= dt * 1.5) this.palco.cam.salta();
  }

  private festeja(dt: number): void {
    this.proxFesta -= dt;
    if (this.proxFesta > 0) return;
    this.proxFesta = 1.1 + Math.random();
    const nau = this.naus[this.vencedor]!;
    this.fx.festa(nau.noConves(this.ponto, Math.random() * 1.4 - 0.7, 0.6), CASCOS[this.vencedor]!.cor);
  }

  private get fora(): boolean {
    const p = this.naus[this.eu]?.trilho.pose;
    return !!p && Math.hypot(p.x - this.olho[0], p.z - this.olho[1]) > this.olho[2];
  }

  private chove(dt: number): void {
    if (this.fase === 'podio' || this.fase === 'fundo') return;
    // Chove mais perto da parede, e forte do lado de fora.
    const p = this.naus[this.eu]!.trilho.pose;
    const borda = Math.hypot(p.x - this.olho[0], p.z - this.olho[1]) - this.olho[2];
    this.acumChuva += dt * (30 + 260 * clamp((borda + 4) / 6)) * (CALMA.matches ? 0.3 : 1);
    while (this.acumChuva > 1) {
      this.acumChuva -= 1;
      this.fx.chuva(this.palco.camera.position);
    }
  }

  private mede(): void {
    const carrega = this.fase === 'conves' ? this.recarga : clamp((performance.now() - this.minaEm) / this.esperaMina);
    this.medir({
      fase: this.fase,
      contagem: this.contagem,
      recarga: carrega,
      fora: this.fase === 'conves' && this.fora,
      luneta: this.comLuneta,
      submerso: this.fase === 'afundando' ? clamp((0.9 - this.pos.y) / 1.2) : 0,
      giro: this.fase === 'conves' || this.fase === 'afundando' ? this.giro : 0,
      eu: this.eu,
      olho: this.olho,
      naus: this.naus.map((n) => ({ x: n.trilho.pose.x, z: n.trilho.pose.z, rumo: n.trilho.pose.rumo, vivo: n.viva })),
      minas: [...this.minas.values()].map(({ x, z }) => ({ x, z })),
    });
  }
}
