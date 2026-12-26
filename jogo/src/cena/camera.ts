// Câmera com destino: a posição real persegue o destino em duas etapas,
// o que dá partida e chegada suaves e aceita troca de destino no meio.

import * as THREE from 'three';

interface Orbita {
  centro: THREE.Vector3;
  raio: number;
  altura: number;
  vel: number;
  alvoY: number;
  lado: number;
  ang: number;
}

const CALMA = window.matchMedia('(prefers-reduced-motion: reduce)');

export class Camera {
  private readonly c: THREE.PerspectiveCamera;
  private readonly dPos = new THREE.Vector3(0, 8, 40);
  private readonly dAlvo = new THREE.Vector3(0, 1, 0);
  private readonly mPos = this.dPos.clone();
  private readonly mAlvo = this.dAlvo.clone();
  private readonly pos = this.dPos.clone();
  readonly alvo = this.dAlvo.clone();
  private rigidez = 2.6;
  private tremor = 0;
  private orbita: Orbita | null = null;

  constructor(camera: THREE.PerspectiveCamera) {
    this.c = camera;
  }

  fixa(pos: THREE.Vector3, alvo: THREE.Vector3, rigidez = 2.6): void {
    this.orbita = null;
    this.dPos.copy(pos);
    this.dAlvo.copy(alvo);
    this.rigidez = rigidez;
  }

  orbitar({ centro, raio, altura, vel = 0.06, alvoY = 1, rigidez = 1.6, lado = 0, ang }: Partial<Orbita> & { centro: THREE.Vector3; raio: number; altura: number; rigidez?: number }): void {
    ang ??= Math.atan2(this.pos.z - centro.z, this.pos.x - centro.x);
    this.orbita = { centro: centro.clone(), raio, altura, vel, alvoY, lado, ang };
    this.rigidez = rigidez;
  }

  /** Chega ao destino sem viagem. */
  salta(): void {
    this.mira(0);
    this.mPos.copy(this.dPos);
    this.pos.copy(this.dPos);
    this.mAlvo.copy(this.dAlvo);
    this.alvo.copy(this.dAlvo);
  }

  get parada(): boolean {
    return !this.orbita;
  }

  treme(forca: number): void {
    if (!CALMA.matches) this.tremor = Math.max(this.tremor, forca);
  }

  sossega(): void {
    this.tremor = 0;
  }

  private mira(dt: number): void {
    const o = this.orbita;
    if (!o) return;
    o.ang += o.vel * dt;
    this.dPos.set(o.centro.x + Math.cos(o.ang) * o.raio, o.altura, o.centro.z + Math.sin(o.ang) * o.raio);
    // `lado` desloca o alvo para a esquerda da tela: a cena fica à direita do texto.
    this.dAlvo.set(o.centro.x - Math.sin(o.ang) * o.lado, o.alvoY, o.centro.z + Math.cos(o.ang) * o.lado);
  }

  atualiza(dt: number, t: number): void {
    this.mira(dt);
    const a = 1 - Math.exp(-dt * this.rigidez);
    this.mPos.lerp(this.dPos, a);
    this.mAlvo.lerp(this.dAlvo, a);
    this.pos.lerp(this.mPos, a);
    this.alvo.lerp(this.mAlvo, a);

    this.c.position.copy(this.pos);
    // Respiração: a câmera nunca fica parada de todo.
    if (!CALMA.matches) {
      this.c.position.x += Math.sin(t * 0.31) * 0.12;
      this.c.position.y += Math.sin(t * 0.43 + 1.3) * 0.08;
    }
    if (this.tremor > 0.001) {
      this.c.position.x += (Math.random() - 0.5) * this.tremor;
      this.c.position.y += (Math.random() - 0.5) * this.tremor;
      this.tremor *= Math.exp(-dt * 7);
    }
    this.c.lookAt(this.alvo);
  }
}
