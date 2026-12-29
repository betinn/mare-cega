// O canhão em primeira pessoa: a vista do convés, a mira, a força e o voo da bala.
// Aqui ninguém decide nada: o navegador manda para onde apontou e com que força,
// e desenha o voo que o servidor devolveu.

import * as THREE from 'three';
import type { MedidaCanhao } from '../../contratos';
import type { Bala, Casa } from '../../protocolo';
import type { Efeitos } from '../efeitos';
import { instancia, normaliza } from '../modelos';
import { PALETA } from '../paleta';
import type { Palco } from '../palco';
import { noVoo, Regua, voa, type Vento, type Voo } from './balistica';
import { Conves } from './conves';
import { Guias } from './guias';
import { EIXO, GIRO_MAX, MAR, NOS, OLHO } from './medidas';

type Fase = 'pronto' | 'carregando' | 'voando';

const ALTURA_OLHO = EIXO.y + OLHO.y;
const FOV_LUNETA = 11;
/** Casas por segundo que a mira anda enquanto se segura o Fogo. */
const VEL_CARGA = 4.4;
/** Fração do arco que a prévia mostra: o resto é com quem atira. */
const PREVIA = 0.45;
const CALMO: Vento = { x: 0, z: 0 };
const TECLAS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0],
  ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1],
};

const aperta = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
const graus = THREE.MathUtils.radToDeg;

/** Centro da casa do mar rival, visto do convés. */
export function centro(casa: Casa): { x: number; z: number } {
  return { x: MAR.x - 4.5 + (casa % 10), z: MAR.z - 4.5 + Math.floor(casa / 10) };
}

const distancia = (p: { x: number; z: number }): number => Math.hypot(p.x - EIXO.x, p.z - EIXO.z);
const inclinaDe = (alcance: number): number => Math.atan(ALTURA_OLHO / (alcance + OLHO.z));

export class Canhao {
  ativo = false;
  /** O dedo está arrastando a mira: não é hora de realçar casa. */
  arrastando = false;

  private readonly palco: Palco;
  private readonly fx: Efeitos;
  private readonly conves: Conves;
  private readonly guias: Guias;
  private readonly regua = new Regua(EIXO.y);
  private readonly bala = new THREE.Group();
  private readonly inclinaMin = inclinaDe(this.regua.max);
  private readonly inclinaMax = inclinaDe(this.regua.min);

  private fase: Fase = 'pronto';
  private armado = false;
  private giro = 0;
  /** Quanto o olhar desce do horizonte, em radianos. */
  private inclina = inclinaDe(distancia(MAR));
  private alcance = this.regua.min;
  private sentido = 1;
  private comLuneta = false;
  private lunetaPresa = false;
  /** Para onde o canhão vira sozinho, quando o tiro é de carta. */
  private guia: { giro: number; inclina: number } | null = null;
  private ar: Vento = CALMO;
  /** A bala do rival, enquanto vem pela frente: o olhar sobe com ela. */
  private readonly vindo = new THREE.Vector3();
  private vindoAte = 0;
  private espia = 0;
  private emVoo: { voo: Voo; t: number; dur: number; fim: () => void } | null = null;
  private readonly apertadas = new Set<string>();
  private readonly dedos = new Map<number, { x: number; y: number; andou: number }>();
  private fov = 46;
  private segue = 0;
  private medir: (m: MedidaCanhao) => void = () => {};

  private readonly olho = new THREE.Vector3();
  private readonly olhar = new THREE.Vector3();
  private readonly naBala = new THREE.Vector3(MAR.x, 0, MAR.z);
  private readonly direcao = new THREE.Vector3();
  private readonly ponto = new THREE.Vector3();
  private readonly linha: number[] = [];

  constructor(palco: Palco, fx: Efeitos) {
    this.palco = palco;
    this.fx = fx;
    this.conves = new Conves(palco);
    this.guias = new Guias(palco);

    const molde = normaliza(instancia('cannon-ball').obj, { altura: 0.42 });
    molde.grupo.children[0]!.position.y -= molde.tam.y / molde.grupo.scale.y / 2;
    this.bala.add(molde.grupo);
    this.bala.visible = false;
    palco.cena.add(this.bala);

    this.ouve(palco.canvas);
    palco.quadros.push((dt, t) => this.quadro(dt, t));
  }

  // ── Entrar e sair ─────────────────────────────────────────────────

  liga(sim: boolean): void {
    if (sim === this.ativo) return;
    this.ativo = sim;
    this.conves.mostra(sim);
    this.guias.grupo.visible = sim;
    this.pousa(false);
    this.fase = 'pronto';
    this.armado = false;
    this.comLuneta = false;
    this.lunetaPresa = false;
    this.arrastando = false;
    this.dedos.clear();
    this.apertadas.clear();
    this.guia = null;
    this.segue = 0;
    this.espia = 0;
    this.vindoAte = 0;
    this.giro = 0;
    this.inclina = inclinaDe(distancia(MAR));
    this.alcance = this.regua.min;
    this.fov = this.fovBase();
    this.guias.previa(null);
    this.guias.cairia(null);
    this.guias.linha(null);
    this.mede();
  }

  /** Partida nova: some o rastro dos tiros da anterior. */
  limpa(): void {
    this.guias.limpa();
  }

  aoMedir(f: (m: MedidaCanhao) => void): void {
    this.medir = f;
  }

  // ── Mira ──────────────────────────────────────────────────────────

  /** Tiro de carta, que é certeiro: o canhão vira para a casa e dá o clarão. Devolve a boca do cano. */
  atira(casa: Casa): THREE.Vector3 {
    const c = centro(casa);
    this.guia = {
      giro: aperta(Math.atan2(c.x - EIXO.x, EIXO.z - c.z), -GIRO_MAX, GIRO_MAX),
      inclina: aperta(inclinaDe(distancia(c)), this.inclinaMin, this.inclinaMax),
    };
    const boca = this.conves.boca(new THREE.Vector3());
    this.direcao.set(c.x - boca.x, 3, c.z - boca.z).normalize();
    this.conves.dispara();
    this.guias.disparo(boca, this.direcao, this.ar);
    this.fx.luzRapida(boca, PALETA.lanterna, 60, 0.35);
    this.palco.cam.treme(0.16);
    return boca;
  }

  /** A bala do rival vem vindo: enquanto ela está à frente, o olhar sobe com ela. */
  acompanha(p: THREE.Vector3): void {
    if (!this.ativo || p.z > this.olho.z - 1.5) return;
    this.vindo.copy(p);
    this.vindoAte = 0.12;
  }

  vento(v: Vento): void {
    this.ar = { x: v.x, z: v.z };
  }

  arma(sim: boolean): void {
    this.armado = sim;
    if (!sim) this.cancela();
  }

  luneta(sim: boolean): void {
    this.comLuneta = sim;
  }

  get naLuneta(): boolean {
    return this.comLuneta;
  }

  /** Tecla de mira apertada ou solta. Falso se a tecla não é de mirar. */
  tecla(codigo: string, apertada: boolean): boolean {
    if (!(codigo in TECLAS)) return false;
    if (apertada && this.ativo) this.apertadas.add(codigo);
    else this.apertadas.delete(codigo);
    return true;
  }

  private gira(dx: number, dy: number): void {
    this.guia = null;
    this.giro = aperta(this.giro + dx, -GIRO_MAX, GIRO_MAX);
    // Com a força enchendo, quem sobe e desce o olhar é ela.
    if (this.fase !== 'carregando') this.inclina = aperta(this.inclina + dy, this.inclinaMin, this.inclinaMax);
  }

  // ── Força e disparo ───────────────────────────────────────────────

  /** Começa a encher a força. */
  carrega(): boolean {
    if (!this.ativo || !this.armado || this.fase !== 'pronto') return false;
    this.fase = 'carregando';
    this.alcance = this.regua.min;
    this.sentido = 1;
    return true;
  }

  cancela(): void {
    if (this.fase !== 'carregando') return;
    this.fase = 'pronto';
    this.alcance = this.regua.min;
  }

  /** Solta o Fogo: devolve para onde o cano aponta e a força, ou nada se não estava carregando. */
  solta(): { giro: number; forca: number } | null {
    if (this.fase !== 'carregando') return null;
    // O cano fica como está até a bala sair.
    this.fase = 'pronto';
    this.armado = false;
    return { giro: this.giro, forca: aperta(this.regua.forcaDe(this.alcance), 0, 1) };
  }

  /** A bala que o servidor mandou voar. Termina quando ela toca a água. */
  voa(bala: Bala, ms: number): Promise<void> {
    if (!this.ativo) return Promise.resolve();
    this.pousa(false);
    const voo = voa(EIXO, bala, bala.vento);
    this.fase = 'voando';
    this.giro = aperta(bala.giro, -GIRO_MAX, GIRO_MAX);
    this.guia = null;
    this.conves.aponta(bala.giro, bala.elev);
    this.bala.visible = true;

    const boca = this.conves.boca(new THREE.Vector3());
    const ce = Math.cos(bala.elev);
    this.direcao.set(Math.sin(bala.giro) * ce, Math.sin(bala.elev), -Math.cos(bala.giro) * ce);
    this.conves.dispara();
    this.guias.disparo(boca, this.direcao, bala.vento);
    this.fx.luzRapida(boca, PALETA.lanterna, 60, 0.35);
    this.palco.cam.treme(0.22);
    return new Promise((fim) => {
      this.emVoo = { voo, t: 0, dur: Math.max(0.2, (ms / 1000) * 0.97), fim };
    });
  }

  /** Leva a bala ao fim, já. */
  apressa(): void {
    this.pousa(true);
  }

  private pousa(marca: boolean): void {
    const v = this.emVoo;
    if (!v) return;
    this.emVoo = null;
    this.bala.visible = false;
    this.fase = 'pronto';
    this.alcance = this.regua.min;
    if (marca && this.ativo) {
      this.guias.caiu(v.voo);
      // Onde a bala tocou a água de verdade. O que ela achou ali, o servidor conta em seguida.
      this.fx.respingo(this.ponto.set(v.voo.queda.x, 0, v.voo.queda.z), 0.45);
    }
    v.fim();
  }

  // ── Ponteiro ──────────────────────────────────────────────────────

  private ouve(canvas: HTMLCanvasElement): void {
    canvas.addEventListener('pointerdown', (ev) => {
      if (!this.ativo) return;
      if (ev.button === 2) {
        this.lunetaPresa = true;
        this.comLuneta = true;
        return;
      }
      if (ev.button !== 0) return;
      this.dedos.set(ev.pointerId, { x: ev.clientX, y: ev.clientY, andou: 0 });
      try {
        canvas.setPointerCapture(ev.pointerId);
      } catch {
        // Ponteiro que já se foi: segue sem prender.
      }
    });
    canvas.addEventListener('pointermove', (ev) => {
      const d = this.dedos.get(ev.pointerId);
      if (!d || !this.ativo) return;
      const dx = ev.clientX - d.x;
      const dy = ev.clientY - d.y;
      d.x = ev.clientX;
      d.y = ev.clientY;
      d.andou += Math.hypot(dx, dy);
      if (d.andou < 10) return;
      this.arrastando = true;
      // A mira acompanha o dedo, na mesma medida em que a imagem se move.
      const porPixel = THREE.MathUtils.degToRad(this.fov) / this.palco.alturaTela;
      this.gira(dx * porPixel, dy * porPixel);
    });
    const solta = (ev: PointerEvent) => {
      if (ev.button === 2 && this.lunetaPresa) {
        this.lunetaPresa = false;
        this.comLuneta = false;
      }
      this.dedos.delete(ev.pointerId);
      if (!this.dedos.size) this.arrastando = false;
    };
    canvas.addEventListener('pointerup', solta);
    canvas.addEventListener('pointercancel', solta);
    canvas.addEventListener(
      'wheel',
      (ev) => {
        if (this.ativo) this.comLuneta = ev.deltaY < 0;
      },
      { passive: true },
    );
    window.addEventListener('blur', () => this.apertadas.clear());
  }

  // ── Cada quadro ───────────────────────────────────────────────────

  private fovBase(): number {
    return this.palco.camera.aspect < 0.8 ? 66 : 46;
  }

  private quadro(dt: number, t: number): void {
    if (!this.ativo) return;

    // Teclas: ajuste fino, mais fino ainda na luneta.
    if (this.apertadas.size && this.fase !== 'voando') {
      const passo = dt * 0.55 * (this.fov / this.fovBase());
      for (const tecla of this.apertadas) this.gira(TECLAS[tecla]![0] * passo, TECLAS[tecla]![1] * passo * 0.5);
    }
    if (this.guia) {
      const a = 1 - Math.exp(-dt * 7);
      this.giro += (this.guia.giro - this.giro) * a;
      this.inclina += (this.guia.inclina - this.inclina) * a;
      if (Math.abs(this.guia.giro - this.giro) + Math.abs(this.guia.inclina - this.inclina) < 0.0005) this.guia = null;
    }
    if (this.fase === 'carregando') {
      const { min, max } = this.regua;
      this.alcance += this.sentido * VEL_CARGA * dt;
      if (this.alcance >= max || this.alcance <= min) this.sentido = -this.sentido;
      this.alcance = aperta(this.alcance, min, max);
      // A força mexe o ângulo: o cano sobe e o olhar vai junto, atrás de onde a bala cairia.
      const la = aperta(inclinaDe(this.alcance), this.inclinaMin, this.inclinaMax);
      this.inclina += (la - this.inclina) * (1 - Math.exp(-dt * 12));
    }

    this.conves.atualiza(dt, t, this.ar);
    this.previas();

    const v = this.emVoo;
    if (v) {
      v.t += dt;
      const p = this.bala.position;
      noVoo(v.voo, (v.t / v.dur) * v.voo.tempo, p);
      this.bala.rotation.x += dt * 14;
      this.bala.rotation.z += dt * 9;
      this.naBala.set(p.x, p.y * 0.5, p.z);
      this.guias.centelha(p);
      if (v.t >= v.dur) this.pousa(true);
    }

    this.camera(dt);
    this.guias.atualiza(dt, t, this.ar);
    this.mede();
  }

  private previas(): void {
    const { guias, regua, giro } = this;
    if (this.fase !== 'voando') this.conves.aponta(giro, regua.disparo(giro, this.alcance).elev);

    if (this.fase === 'carregando') {
      // O começo do arco e onde a bala cairia sem vento.
      const semVento = voa(EIXO, regua.disparo(giro, this.alcance), CALMO);
      guias.previa(semVento, PREVIA);
      guias.cairia(semVento.queda);
    } else {
      guias.previa(null);
      guias.cairia(null);
    }

    // Parado e com o canhão livre: a linha por onde a mira vai correr.
    if (this.fase !== 'pronto' || !this.armado) return guias.linha(null);
    this.linha.length = 0;
    const passos = 24;
    for (let i = 0; i <= passos; i++) {
      const alcance = regua.min + ((regua.max - regua.min) * i) / passos;
      this.linha.push(EIXO.x + Math.sin(giro) * alcance, EIXO.z - Math.cos(giro) * alcance);
    }
    guias.linha(this.linha);
  }

  private camera(dt: number): void {
    const s = Math.sin(this.giro);
    const c = Math.cos(this.giro);
    this.olho.set(EIXO.x - s * OLHO.z, ALTURA_OLHO + this.conves.sobe, EIXO.z + c * OLHO.z);
    const longe = ALTURA_OLHO / Math.tan(this.inclina);
    this.olhar.set(this.olho.x + s * longe, 0, this.olho.z - c * longe);

    // Enquanto a bala voa, o olhar vai com ela; depois volta para a mira.
    const voando = this.fase === 'voando';
    this.segue += ((voando ? 1 : 0) - this.segue) * (1 - Math.exp(-dt * 5));
    this.olhar.lerp(this.naBala, this.segue * 0.85);
    this.vindoAte = Math.max(0, this.vindoAte - dt);
    this.espia += ((this.vindoAte > 0 ? 1 : 0) - this.espia) * (1 - Math.exp(-dt * 6));
    if (this.espia > 0.002) this.olhar.lerp(this.vindo, this.espia * 0.8);
    this.palco.cam.fixa(this.olho, this.olhar);
    this.palco.cam.salta();

    let alvo = this.comLuneta ? FOV_LUNETA : this.fovBase();
    if (voando) alvo = Math.min(alvo * 1.6, this.fovBase() * 0.72);
    this.fov += (alvo - this.fov) * (1 - Math.exp(-dt * 9));
    this.palco.campo(this.fov);
  }

  private mede(): void {
    const { regua, giro, ar } = this;
    const faixa = regua.max - regua.min;
    // Seta do vento em relação a para onde o canhão aponta: para cima é vento de popa.
    const frente = ar.x * Math.sin(giro) - ar.z * Math.cos(giro);
    const lado = ar.x * Math.cos(giro) + ar.z * Math.sin(giro);
    this.medir({
      nivel: this.fase === 'carregando' ? (this.alcance - regua.min) / faixa : 0,
      rumo: Math.round(graus(Math.atan2(lado, frente))),
      nos: Math.round(Math.hypot(ar.x, ar.z) * NOS),
      fase: this.fase,
      luneta: this.comLuneta,
    });
  }
}
