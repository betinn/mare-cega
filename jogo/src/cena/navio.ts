// Navio: modelo no tamanho das casas, balançando na onda.

import * as THREE from 'three';
import type { Navio, Posto, Quem } from '../protocolo';
import { alturaOnda, type Agua, type Brilho } from './agua';
import { instancia, normaliza, violeta, type Arquivo } from './modelos';
import { PALETA } from './paleta';
import type { Linha } from './tempo';
import { curva } from './util';

interface Molde {
  n: number;
  seu: Arquivo;
  mare: Arquivo;
}

export const FROTA: Record<Navio, Molde> = {
  galeao: { n: 5, seu: 'ship-large', mare: 'ship-pirate-large' },
  fragata: { n: 4, seu: 'ship-medium', mare: 'ship-pirate-medium' },
  corveta: { n: 3, seu: 'ship-small', mare: 'ship-ghost' },
  escuna: { n: 3, seu: 'ship-small', mare: 'ship-pirate-small' },
  bote: { n: 2, seu: 'boat-row-large', mare: 'boat-row-small' },
};

const CALADO: Partial<Record<Arquivo, number>> = { 'boat-row-large': 0.16, 'boat-row-small': 0.16 };
const CALADO_PADRAO = 0.105; // fração da altura do modelo que fica debaixo d'água

export class NavioCena {
  readonly n: number;
  readonly lado: Quem;
  readonly raiz = new THREE.Group();
  readonly corpo: THREE.Group;
  private readonly balanco = new THREE.Group();
  private readonly altura: number;
  private readonly fase = Math.random() * 20;
  private brilho: Brilho | null = null;
  private readonly forcaBrilho: number;
  private vezAparece = 0;
  private vezAltura = 0;
  /** Onde está pousado; nulo se ainda está no cais. */
  posto: Posto | null = null;
  afunda = 0; // 0 flutua, 1 no fundo
  sobe = 0; // erguido (na mão, caindo)
  horiz = true;

  constructor(navio: Navio, lado: Quem) {
    const def = FROTA[navio];
    this.n = def.n;
    this.lado = lado;
    const arquivo = lado === 'voce' ? def.seu : def.mare;
    const { obj } = instancia(arquivo);
    if (lado === 'rival') violeta(obj);
    const { grupo, tam } = normaliza(obj, { comprimento: def.n * 0.93 });
    this.corpo = grupo;
    this.corpo.rotation.y = Math.PI / 2; // comprimento no eixo x
    this.corpo.position.y = -tam.y * (CALADO[arquivo] ?? CALADO_PADRAO);
    this.altura = tam.y;
    this.balanco.add(this.corpo);
    this.raiz.add(this.balanco);
    this.forcaBrilho = lado === 'voce' ? 0.32 : 0.4;
  }

  poe(x: number, z: number, horiz = true): void {
    this.raiz.position.set(x, 0, z);
    this.horiz = horiz;
    this.raiz.rotation.y = horiz ? 0 : Math.PI / 2;
  }

  acende(agua: Agua): void {
    this.brilho ??= agua.brilho(this.lado === 'voce' ? PALETA.plancton : PALETA.medusa, this.forcaBrilho);
  }

  apaga(): void {
    this.brilho?.apaga();
    this.brilho = null;
  }

  /** Sai do mar: larga o posto, apaga e cancela o pouso em curso. */
  recolhe(): void {
    this.posto = null;
    this.assentaJa();
    this.apaga();
  }

  /** Para de levantar ou cair e encosta na água. */
  assentaJa(): void {
    this.vezAltura++;
    this.sobe = 0;
    this.corpo.rotation.z = 0;
  }

  /** Já aparece inteiro, sem animar. */
  mostraJa(escala = 1): void {
    this.vezAparece++;
    this.raiz.visible = true;
    this.raiz.scale.setScalar(escala);
  }

  esconde(): void {
    this.vezAparece++;
    this.raiz.visible = false;
    this.raiz.scale.setScalar(0.0001);
  }

  get oculto(): boolean {
    return !this.raiz.visible || this.raiz.scale.x < 0.01;
  }

  // Surge ou some crescendo a partir do nada. A última ordem vence.
  aparece(linha: Linha, ligado: boolean, { escala = 1, atraso = 0, dur = 0.6 } = {}): Promise<void> {
    const de = this.raiz.scale.x;
    const para = ligado ? escala : 0.0001;
    const vez = ++this.vezAparece;
    if (ligado) this.raiz.visible = true;
    return linha.anima({
      dur,
      atraso,
      curva: ligado ? curva.salto : curva.recua,
      passo: (v, k) => {
        if (this.vezAparece !== vez) return;
        this.raiz.scale.setScalar(Math.max(0.0001, de + (para - de) * v));
        if (k >= 1 && !ligado) this.raiz.visible = false;
      },
    });
  }

  /** Levanta até a altura de quem está na mão. */
  ergue(linha: Linha): void {
    const vez = ++this.vezAltura;
    void linha.anima({
      dur: 0.3,
      curva: curva.chega,
      passo: (v) => {
        if (this.vezAltura === vez) this.sobe = Math.max(this.sobe, 0.55 * v);
      },
    });
  }

  /** Cai de `de` até a água e acende o brilho. */
  pousa(linha: Linha, agua: Agua, de: number, atraso = 0): Promise<void> {
    const vez = ++this.vezAltura;
    this.sobe = de;
    return linha.anima({
      dur: 0.55 + de * 0.06,
      atraso,
      curva: curva.quica,
      passo: (v, k) => {
        if (this.vezAltura !== vez) return;
        this.sobe = de * (1 - v);
        if (k >= 1) this.acende(agua);
      },
    });
  }

  /** Sacode de lado. */
  sacode(linha: Linha, dur: number, voltas: number, forca: number): void {
    void linha.anima({
      dur,
      curva: curva.reta,
      passo: (k) => (this.corpo.rotation.z = Math.sin(k * Math.PI * voltas) * forca * (1 - k)),
    });
  }

  // Ponto do convés sobre a casa de índice k (0 a n-1), em coordenadas do mundo.
  conves(k: number, destino = new THREE.Vector3()): THREE.Vector3 {
    const d = k - (this.n - 1) / 2;
    const p = this.raiz.position;
    return destino.set(p.x + (this.horiz ? d : 0), this.balanco.position.y + this.altura * 0.2, p.z + (this.horiz ? 0 : d));
  }

  atualiza(t: number): void {
    const p = this.raiz.position;
    const a = this.afunda;
    this.balanco.position.y = alturaOnda(p.x, p.z, t) * (1 - a * 0.7) + this.sobe - a * this.altura * 0.34;
    this.balanco.rotation.x = Math.sin(t * 1.05 + this.fase) * 0.045 * (1 - a) + a * 0.42;
    this.balanco.rotation.z = Math.sin(t * 0.8 + this.fase * 1.7) * 0.028 * (1 - a) + a * 0.2;
    if (this.brilho) {
      const comp = this.n * 0.62 + 0.3;
      this.brilho.poe(p.x, p.z, this.horiz ? comp : 0.85, this.horiz ? 0.85 : comp);
      this.brilho.forca(this.forcaBrilho * this.raiz.scale.x * (1 - a * 0.5));
    }
  }
}
