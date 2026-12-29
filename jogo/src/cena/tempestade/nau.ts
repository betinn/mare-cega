// Um barco da Tempestade visto de fora: casco na cor de quem o leva, etiqueta com nome e casco que
// resta, fumaça e fogo conforme o dano, e o naufrágio.

import * as THREE from 'three';
import { alturaOnda, type Brilho } from '../agua';
import type { Efeitos, Fogo } from '../efeitos';
import { instancia, normaliza } from '../modelos';
import type { Palco } from '../palco';
import { clamp, sorteio } from '../util';
import { CASCOS, CENTRO, COMPRIMENTO, PENDE } from './medidas';
import { Trilho } from './tempo';

const VIDA = 5;
const CALADO = 0.105;
/** Segundos de naufrágio. */
export const NAUFRAGIO = 6;

/** Material do casco puxado para a cor do dono. */
function pinta(obj: THREE.Object3D, cor: THREE.Color, palido: boolean): void {
  const tinta = new THREE.Color('#ffffff').lerp(cor, 0.55);
  obj.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const troca = (m: THREE.MeshStandardMaterial) => {
      const c = m.clone();
      // O fantasma é verde de origem: perde a textura para ficar da cor do dono.
      if (palido) {
        c.map = c.emissiveMap = null;
        c.color.set('#8d9aa0');
      }
      c.color.multiply(tinta);
      c.emissive = cor.clone();
      c.emissiveIntensity = 0.3;
      return c;
    };
    o.material = Array.isArray(o.material) ? o.material.map((m) => troca(m as THREE.MeshStandardMaterial)) : troca(o.material as THREE.MeshStandardMaterial);
  });
}

class Etiqueta {
  readonly sprite: THREE.Sprite;
  private readonly tela = document.createElement('canvas');
  private readonly textura: THREE.CanvasTexture;
  private readonly cor: string;
  private dito = '';

  constructor(cor: THREE.Color) {
    this.tela.width = 256;
    this.tela.height = 72;
    this.cor = `#${cor.getHexString()}`;
    this.textura = new THREE.CanvasTexture(this.tela);
    this.textura.colorSpace = THREE.SRGBColorSpace;
    this.sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.textura, transparent: true, depthTest: false, depthWrite: false, fog: false, sizeAttenuation: false, toneMapped: false }),
    );
    this.sprite.renderOrder = 9;
  }

  escreve(nome: string, vida: number): void {
    const dito = `${nome}|${vida}`;
    if (dito === this.dito) return;
    this.dito = dito;
    const x = this.tela.getContext('2d')!;
    x.clearRect(0, 0, 256, 72);
    x.font = '600 30px "Bricolage Grotesque", sans-serif';
    x.textAlign = 'center';
    x.lineWidth = 6;
    x.strokeStyle = 'rgba(2, 6, 10, 0.85)';
    x.strokeText(nome, 128, 34, 250);
    x.fillStyle = this.cor;
    x.fillText(nome, 128, 34, 250);
    for (let i = 0; i < VIDA; i++) {
      x.fillStyle = 'rgba(2, 6, 10, 0.85)';
      x.fillRect(66 + i * 25, 46, 24, 16);
      x.fillStyle = i < vida ? this.cor : 'rgba(180, 205, 216, 0.22)';
      x.fillRect(69 + i * 25, 49, 18, 10);
    }
    this.textura.needsUpdate = true;
  }

  apaga(): void {
    this.textura.dispose();
    this.sprite.material.dispose();
  }
}

export class Nau {
  readonly trilho = new Trilho();
  readonly raiz = new THREE.Group();
  vida = VIDA;
  nome = '';
  private readonly balanco = new THREE.Group();
  private readonly altura: number;
  private readonly etiqueta: Etiqueta;
  private readonly brilho: Brilho;
  private readonly fase = Math.random() * 20;
  private readonly lado = Math.random() < 0.5 ? -1 : 1;
  private readonly palco: Palco;
  private readonly fx: Efeitos;
  private pende = 0;
  private solavanco = 0;
  private fogo: Fogo | null = null;
  private acumFumo = 0;
  private acumEsteira = 0;
  /** Segundos desde que começou a afundar; negativo é que navega. */
  private indo = -1;
  /** Vista de fora. No próprio barco, ao canhão, some. */
  aVista = true;
  private readonly ponto = new THREE.Vector3();

  constructor(i: number, palco: Palco, fx: Efeitos) {
    this.palco = palco;
    this.fx = fx;
    const { arquivo, cor } = CASCOS[i]!;
    const { obj } = instancia(arquivo);
    pinta(obj, cor, arquivo === 'ship-ghost');
    const { grupo, tam } = normaliza(obj, { comprimento: COMPRIMENTO });
    // Os modelos têm a proa em z positivo; o rumo 0 é z negativo.
    grupo.rotation.y = Math.PI;
    grupo.position.y = -tam.y * CALADO;
    this.altura = tam.y;
    this.balanco.add(grupo);
    this.etiqueta = new Etiqueta(cor);
    this.raiz.add(this.balanco, this.etiqueta.sprite);
    this.etiqueta.sprite.position.y = tam.y + 0.5;
    this.brilho = palco.agua.brilho(cor, 0.4);
    palco.cena.add(this.raiz);
  }

  get viva(): boolean {
    return this.vida > 0;
  }

  /** Vida que o servidor disse. `ja`: sem animar, para quem chega no meio. */
  poeVida(vida: number, ja = false): void {
    if (vida < this.vida && !ja) this.solavanco = 1;
    this.vida = vida;
    if (vida > 0) {
      this.indo = -1;
      if (ja) this.pende = PENDE[vida]!;
    } else if (this.indo < 0) {
      this.indo = ja ? NAUFRAGIO : 0;
    }
    if (vida > 0 && vida <= 2) this.fogo ??= this.fx.fogo((v) => this.noConves(v, -0.3), 0.55 + (2 - vida) * 0.35);
    else if (vida === 0) this.apagaFogo();
  }

  private apagaFogo(): void {
    this.fogo?.apaga();
    this.fogo = null;
  }

  /** Um ponto do convés, no mundo. `ao` vai de -1 (popa) a 1 (proa). */
  noConves(v: THREE.Vector3, ao: number, altura = 0.24): THREE.Vector3 {
    const { x, z, rumo } = this.trilho.pose;
    const d = (ao * COMPRIMENTO) / 2;
    return v.set(CENTRO.x + x + Math.sin(rumo) * d, this.balanco.position.y + this.altura * altura, CENTRO.z + z - Math.cos(rumo) * d);
  }

  atualiza(dt: number, t: number, k: number): void {
    this.trilho.anda(dt, k);
    const { x, z, rumo } = this.trilho.pose;
    const wx = CENTRO.x + x;
    const wz = CENTRO.z + z;
    const { balanco } = this;
    this.raiz.position.set(wx, 0, wz);
    this.raiz.rotation.y = -rumo;

    if (this.indo >= 0) this.indo += dt;
    const a = clamp(this.indo / NAUFRAGIO);
    this.raiz.visible = this.aVista && a < 1;
    this.solavanco = Math.max(0, this.solavanco - dt * 1.4);
    this.pende += (PENDE[this.vida]! - this.pende) * (1 - Math.exp(-dt * 1.6));

    // Primeiro deita, depois a popa enche e o casco escorrega para o fundo.
    const deita = Math.min(1, a * 2.2);
    const desce = clamp((a - 0.22) / 0.78) ** 1.6;
    balanco.position.y = alturaOnda(wx, wz, t) * (1 - a) - (5 - this.vida) * 0.035 - desce * (this.altura + 1.2);
    balanco.rotation.z =
      this.lado * (this.pende + deita * 0.5) + Math.sin(t * 0.8 + this.fase) * 0.035 + Math.sin(t * 17) * this.solavanco * 0.12 - this.trilho.em[4] * 0.12;
    balanco.rotation.x = Math.sin(t * 1.05 + this.fase) * 0.04 + desce * 0.75;

    this.brilho.poe(wx, wz, 2.3, 2.3);
    this.brilho.forca(this.viva ? 0.34 : 0.34 * (1 - a));
    this.etiqueta.sprite.visible = this.viva;
    if (this.viva) {
      this.etiqueta.escreve(this.nome, this.vida);
      // Tamanho fixo na tela, com ou sem luneta, e legível em tela pequena.
      const alta = this.palco.alturaTela;
      const s = (2 * Math.tan(THREE.MathUtils.degToRad(this.palco.camera.fov / 2)) * Math.max(88, Math.min(alta * 0.135, 130))) / alta;
      this.etiqueta.sprite.scale.set(s, s * (72 / 256), 1);
      if (this.raiz.visible) this.fumega(dt);
      this.esteira(dt);
    } else if (a < 1) {
      this.naufraga(dt, a);
    }
  }

  private fumega(dt: number): void {
    const dano = VIDA - this.vida;
    if (!dano) return;
    this.acumFumo += dt * dano * 3.2;
    while (this.acumFumo > 1) {
      this.acumFumo -= 1;
      this.fx.fumaca(this.noConves(this.ponto, sorteio(-0.5, 0.3), 0.3), 0.5 + dano * 0.17);
    }
  }

  private esteira(dt: number): void {
    this.acumEsteira += dt * this.trilho.em[3] * 6;
    while (this.acumEsteira > 1) {
      this.acumEsteira -= 1;
      const p = this.noConves(this.ponto, -1.05);
      this.fx.espuma(p.x, p.z, 0.35);
    }
  }

  private naufraga(dt: number, a: number): void {
    const { x, z } = this.raiz.position;
    this.acumFumo += dt * 34 * (1 - a * 0.5);
    while (this.acumFumo > 1) {
      this.acumFumo -= 1;
      this.fx.espuma(x, z, 1.9, 1.4);
      const g = Math.random() * Math.PI * 2;
      // A água entra pelas bordas.
      this.fx.jato(this.ponto.set(x + Math.cos(g) * 1.3, 0.3, z + Math.sin(g) * 1.3), -Math.cos(g) * 1.4, 2.6, -Math.sin(g) * 1.4);
      if (a < 0.5 && Math.random() < 0.4) this.fx.fumaca(this.noConves(this.ponto, 0, 0.3), 1.2);
    }
  }

  desmonta(): void {
    this.apagaFogo();
    this.brilho.apaga();
    this.etiqueta.apaga();
    this.raiz.removeFromParent();
    this.raiz.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) (m as THREE.Material).dispose();
    });
  }
}
