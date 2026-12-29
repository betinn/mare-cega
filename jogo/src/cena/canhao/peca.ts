// O canhão em si: cano, carreta e o coice do disparo. Serve ao convés do duelo e ao da Tempestade.

import * as THREE from 'three';
import { CANO } from './balistica';

export function madeira(cor: string, luz = 0.1): THREE.MeshStandardMaterial {
  const c = new THREE.Color(cor);
  return new THREE.MeshStandardMaterial({ color: c, roughness: 0.86, metalness: 0, emissive: c, emissiveIntensity: luz });
}

export const caixa = (l: number, a: number, p: number, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
  const malha = new THREE.Mesh(new THREE.BoxGeometry(l, a, p), m);
  malha.position.set(x, y, z);
  return malha;
};

export class Peca {
  /** Gira com a mira. Quem monta diz onde fica. */
  readonly reparo = new THREE.Group();
  private readonly recuo = new THREE.Group();
  private readonly cano = new THREE.Group();
  private coice = 0;
  private velCoice = 0;

  constructor() {
    const ferro = new THREE.MeshStandardMaterial({
      color: '#4a5560', roughness: 0.38, metalness: 0.35, emissive: new THREE.Color('#27313a'), emissiveIntensity: 0.6,
    });
    const bronze = new THREE.MeshStandardMaterial({
      color: '#b98a3c', roughness: 0.35, metalness: 0.5, emissive: new THREE.Color('#6a4a12'), emissiveIntensity: 0.7,
    });
    const carreta = madeira('#5a3a22', 0.12);

    // Perfil do cano, da culatra à boca, girado em torno do próprio eixo.
    const perfil: [number, number][] = [
      [0, -0.52], [0.07, -0.5], [0.09, -0.45], [0.05, -0.41], [0.2, -0.38], [0.215, -0.32], [0.2, -0.06],
      [0.215, -0.04], [0.215, 0.04], [0.19, 0.06], [0.155, 0.92], [0.16, 1.12], [0.19, 1.16], [0.19, 1.27],
      [0.17, CANO], [0.1, CANO], [0.1, 1],
    ];
    const tubo = new THREE.Mesh(
      new THREE.LatheGeometry(perfil.map(([r, y]) => new THREE.Vector2(r, y)), 20).rotateX(-Math.PI / 2),
      ferro,
    );
    const munhao = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.66, 10).rotateZ(Math.PI / 2), ferro);
    this.cano.add(tubo, munhao);
    // Aros de bronze: marcam o comprimento do cano para quem olha por trás.
    for (const [z, r] of [[-0.34, 0.2], [0.08, 0.2], [0.62, 0.172], [1.2, 0.195]] as const) {
      const aro = new THREE.Mesh(new THREE.TorusGeometry(r, 0.022, 8, 24), bronze);
      aro.position.z = -z;
      this.cano.add(aro);
    }

    for (const lado of [-1, 1]) {
      this.recuo.add(caixa(0.09, 0.3, 1.15, carreta, lado * 0.27, -0.2, 0.16));
      this.recuo.add(caixa(0.09, 0.16, 0.5, carreta, lado * 0.27, -0.03, -0.1));
      for (const z of [-0.26, 0.56]) {
        const roda = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.1, 14).rotateZ(Math.PI / 2), carreta);
        roda.position.set(lado * 0.38, -0.43, z);
        this.recuo.add(roda);
      }
    }
    this.recuo.add(caixa(0.64, 0.1, 1.2, carreta, 0, -0.38, 0.16));
    this.recuo.add(this.cano);
    this.reparo.add(this.recuo);
  }

  aponta(giro: number, elev: number): void {
    this.reparo.rotation.y = -giro;
    this.cano.rotation.x = elev;
  }

  dispara(): void {
    this.velCoice = 5.2;
  }

  sossega(): void {
    this.coice = this.velCoice = 0;
  }

  /** Ponta do cano no mundo. As matrizes de cima precisam estar em dia. */
  boca(destino: THREE.Vector3): THREE.Vector3 {
    return this.cano.localToWorld(destino.set(0, 0, -CANO));
  }

  atualiza(dt: number): void {
    // Mola amortecida.
    this.velCoice += (-this.coice * 60 - this.velCoice * 9) * dt;
    this.coice = Math.max(0, this.coice + this.velCoice * dt);
    this.recuo.position.z = this.coice;
  }
}
