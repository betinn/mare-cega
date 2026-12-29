// O seu barco visto do canhão: convés inteiro em volta, para atirar em qualquer direção.
// O barco faz curva debaixo de você; a mira fica onde você deixou.

import * as THREE from 'three';
import { alturaOnda, type Brilho } from '../agua';
import { tabuas } from '../canhao/conves';
import { Peca, caixa, madeira } from '../canhao/peca';
import type { Efeitos, Fogo } from '../efeitos';
import { PALETA } from '../paleta';
import type { Palco } from '../palco';
import { clamp, sorteio } from '../util';
import { ALTURA, CASCOS, PENDE } from './medidas';

const PISO = 1.62;
const PROA = 3.5;
const POPA = 2.8;
const MEIA = 1.45;

/** Meia largura do convés em cada ponto, da popa (-POPA) à proa (PROA). */
function largura(ao: number): number {
  if (ao > 0) return MEIA * Math.sqrt(Math.max(0, 1 - (ao / PROA) ** 2.4));
  return MEIA * (1 - 0.22 * (ao / -POPA) ** 2);
}

/** Contorno do casco, encolhido por `k`. */
function contorno(k = 1): THREE.Shape {
  const forma = new THREE.Shape();
  const n = 22;
  for (let i = 0; i <= n; i++) {
    const ao = -POPA + ((POPA + PROA) * i) / n;
    if (i === 0) forma.moveTo(largura(ao) * k, ao * k);
    else forma.lineTo(largura(ao) * k, ao * k);
  }
  for (let i = n; i >= 0; i--) {
    const ao = -POPA + ((POPA + PROA) * i) / n;
    forma.lineTo(-largura(ao) * k, ao * k);
  }
  return forma;
}

/** Deita a forma: o y dela vira a proa (z negativo). */
const deita = (g: THREE.BufferGeometry): THREE.BufferGeometry => g.rotateX(-Math.PI / 2);

export class Torre {
  /** Acompanha o rumo do barco. */
  readonly raiz = new THREE.Group();
  private readonly casco = new THREE.Group();
  /** Só a posição: o canhão aponta no mundo, não no barco. */
  readonly base = new THREE.Group();
  readonly peca = new Peca();
  private readonly poca: THREE.Mesh;
  private readonly luz: THREE.PointLight;
  private readonly reflexo: Brilho;
  private readonly fx: Efeitos;
  private fogos: Fogo[] = [];
  private vida = 5;
  private pende = 0;
  private solavanco = 0;
  private acum = 0;
  /** De 0 a 1: o quanto já afundou. */
  private fundo = 0;
  /** Altura do olho por causa da onda e do naufrágio. */
  sobe = 0;
  /** Quanto o convés pende, com sinal, para a câmera pender junto. */
  inclinado = 0;
  private readonly ponto = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();

  constructor(i: number, palco: Palco, fx: Efeitos) {
    this.fx = fx;
    const { cor } = CASCOS[i]!;
    const escura = madeira('#4a3220');
    const clara = madeira('#6b4a2e');
    const textura = tabuas();
    textura.repeat.set(0.34, 0.3);
    const assoalho = new THREE.MeshStandardMaterial({ map: textura, roughness: 0.9, metalness: 0 });
    const faixa = new THREE.MeshStandardMaterial({ color: cor, emissive: cor, emissiveIntensity: 0.32, roughness: 0.7 });

    const piso = new THREE.Mesh(deita(new THREE.ShapeGeometry(contorno())), assoalho);
    piso.position.y = PISO;
    const costado = new THREE.Mesh(deita(new THREE.ExtrudeGeometry(contorno(), { depth: PISO + 0.9, bevelEnabled: false })), escura);
    costado.position.y = -0.92;
    this.casco.add(piso, costado);

    // Amurada em volta, com a cor do dono no alto.
    const n = 15;
    for (const lado of [-1, 1]) {
      for (let k = 0; k < n; k++) {
        const a = -POPA + ((POPA + PROA) * k) / n;
        const b = -POPA + ((POPA + PROA) * (k + 1)) / n;
        const [xa, xb] = [lado * largura(a), lado * largura(b)];
        const l = Math.hypot(xb - xa, b - a);
        const giro = Math.atan2(xb - xa, -(b - a));
        const trecho = (altura: number, y: number, grosso: number, m: THREE.Material) => {
          const t = caixa(grosso, altura, l + 0.05, m, (xa + xb) / 2, PISO + y, -(a + b) / 2);
          t.rotation.y = giro;
          this.casco.add(t);
        };
        trecho(0.3, 0.15, 0.09, escura);
        trecho(0.07, 0.33, 0.17, faixa);
        if (k % 3 === 1) this.casco.add(caixa(0.12, 0.42, 0.12, clara, xa, PISO + 0.2, -a));
      }
    }
    this.casco.add(caixa(largura(-POPA) * 2, 0.55, 0.12, clara, 0, PISO + 0.27, POPA));
    // Gurupés: diz para onde o barco vai.
    const gurupes = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.09, 2.1, 8), clara);
    gurupes.position.set(0, PISO + 0.42, -PROA - 0.6);
    gurupes.rotation.x = -Math.PI / 2 + 0.28;
    this.casco.add(gurupes);

    // Tablado redondo do canhão.
    const tablado = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.12, 0.1, 28), clara);
    tablado.position.y = PISO + 0.04;
    this.casco.add(tablado);

    // Lanterna de popa e bandeira do dono.
    const haste = caixa(0.05, 1.1, 0.05, clara, 0, PISO + 0.95, POPA);
    const vidro = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 10, 8),
      new THREE.MeshBasicMaterial({ color: PALETA.lanterna.clone().multiplyScalar(1.4), fog: false }),
    );
    vidro.position.set(0, PISO + 1.5, POPA);
    this.luz = new THREE.PointLight(PALETA.lanterna, 9, 9, 1.6);
    this.luz.position.set(0, PISO + 1.5, POPA - 0.6);
    this.casco.add(haste, vidro, this.luz);

    // A água que vai entrando.
    this.poca = new THREE.Mesh(
      deita(new THREE.ShapeGeometry(contorno(0.98))),
      new THREE.MeshStandardMaterial({
        color: '#0b3d4a', emissive: PALETA.plancton, emissiveIntensity: 0.12, roughness: 0.15, transparent: true, opacity: 0.8, depthWrite: false,
      }),
    );
    this.poca.visible = false;
    this.casco.add(this.poca);

    this.peca.reparo.position.y = ALTURA;
    this.base.add(this.peca.reparo);
    this.raiz.add(this.casco);
    palco.cena.add(this.raiz, this.base);
    this.reflexo = palco.agua.brilho(cor, 0.2);
  }

  mostra(sim: boolean): void {
    this.raiz.visible = this.base.visible = sim;
    this.reflexo.forca(sim ? 0.2 : 0);
    if (!sim) this.apagaFogos();
  }

  poeVida(vida: number, ja = false): void {
    if (vida < this.vida && !ja) this.solavanco = 1;
    this.vida = vida;
    if (ja) this.pende = PENDE[vida]!;
    // Um foco de fogo a cada tiro a partir do segundo, longe da mira.
    const focos = [[0.9, 2.2], [-0.85, 1.7], [0.7, -2.2]] as const;
    while (vida > 0 && this.fogos.length < Math.min(focos.length, 4 - vida)) {
      const [x, z] = focos[this.fogos.length]!;
      this.fogos.push(this.fx.fogo((v) => this.casco.localToWorld(v.set(x, PISO + 0.05, z)), 0.42));
    }
  }

  /** De 0 a 1: o barco vai a pique. */
  afunda(k: number): void {
    this.fundo = k;
    if (k > 0.45) this.apagaFogos();
  }

  private apagaFogos(): void {
    for (const f of this.fogos) f.apaga();
    this.fogos = [];
  }

  /** Coice, clarão e fumaça do seu disparo. */
  dispara(giro: number, elev: number): void {
    this.peca.dispara();
    this.base.updateMatrixWorld(true);
    const boca = this.peca.boca(this.ponto);
    this.fx.boca(boca, this.dir.set(Math.sin(giro) * Math.cos(elev), Math.sin(elev), -Math.cos(giro) * Math.cos(elev)));
    this.fx.luzRapida(boca, PALETA.lanterna, 50, 0.3);
  }

  atualiza(dt: number, t: number, x: number, z: number, rumo: number): void {
    const f = this.fundo;
    const desce = clamp((f - 0.3) / 0.7) ** 1.7;
    this.sobe = alturaOnda(x, z, t) * 0.5 * (1 - f) - (5 - this.vida) * 0.03 - desce * 5.2;
    this.solavanco = Math.max(0, this.solavanco - dt * 1.3);
    this.pende += (PENDE[this.vida]! - this.pende) * (1 - Math.exp(-dt * 1.5));
    this.inclinado = this.pende * 0.75 + Math.sin(t * 0.7) * 0.018 + Math.sin(t * 19) * this.solavanco * 0.05;

    this.raiz.position.set(x, this.sobe, z);
    this.raiz.rotation.y = -rumo;
    this.casco.rotation.z = -this.inclinado;
    this.casco.rotation.x = Math.sin(t * 0.9) * 0.014 + f * 0.16;
    this.base.position.set(x, this.sobe, z);
    this.peca.atualiza(dt);
    this.reflexo.poe(x, z, 4.4, 4.4);

    // Com uma vida só já há água no convés; no fim ela sobe.
    const agua = this.vida === 0 ? 0.08 + Math.min(1, f * 2.4) * 0.4 : this.vida === 1 ? 0.05 : 0;
    this.poca.visible = agua > 0;
    this.poca.position.y = PISO + agua + Math.sin(t * 2.1) * 0.012;
    this.molha(dt);
  }

  /** Água jorrando por cima da amurada. */
  private molha(dt: number): void {
    const vazao = this.vida === 0 ? 150 * (1 - this.fundo * 0.6) : this.vida === 1 ? 16 : 0;
    this.acum += dt * vazao;
    while (this.acum > 1) {
      this.acum -= 1;
      const ao = sorteio(-POPA * 0.8, PROA * 0.75);
      const lado = Math.random() < 0.72 ? 1 : -1;
      const p = this.casco.localToWorld(this.ponto.set(lado * largura(ao), PISO + 0.34, -ao));
      const d = this.dir.set(-lado, 0, 0).transformDirection(this.casco.matrixWorld);
      const v = sorteio(0.8, 2.2);
      this.fx.jato(p, d.x * v, sorteio(1.2, 2.8), d.z * v);
    }
  }

  desmonta(): void {
    this.apagaFogos();
    this.reflexo.apaga();
    for (const g of [this.raiz, this.base]) {
      g.removeFromParent();
      g.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.geometry.dispose();
        const m = o.material as THREE.MeshStandardMaterial;
        m.map?.dispose();
        m.dispose();
      });
    }
    this.luz.dispose();
  }
}
