// O que se vê na água para mirar: o anel onde a bala cai, a marca de onde o alvo vai estar quando
// ela chegar, e o respingo de quem errou.

import * as THREE from 'three';
import { alturaOnda } from '../agua';
import { PALETA } from '../paleta';
import type { Palco } from '../palco';

const tinta = (cor: THREE.Color, alfa: number): THREE.MeshBasicMaterial =>
  new THREE.MeshBasicMaterial({
    color: cor, transparent: true, opacity: alfa, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, fog: false, side: THREE.DoubleSide,
  });

export class Mira {
  private readonly grupo = new THREE.Group();
  private readonly anel: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly miolo: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  private readonly encontro: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;

  constructor(palco: Palco) {
    const deita = <G extends THREE.BufferGeometry>(g: G): G => g.rotateX(-Math.PI / 2);
    this.anel = new THREE.Mesh(deita(new THREE.RingGeometry(0.72, 0.86, 40)), tinta(PALETA.lanterna, 0.9));
    this.miolo = new THREE.Mesh(deita(new THREE.CircleGeometry(0.13, 16)), tinta(PALETA.lanterna, 0.95));
    // Losango: não se confunde com o anel nem para quem não separa as cores.
    this.encontro = new THREE.Mesh(deita(new THREE.RingGeometry(0.42, 0.56, 4)), tinta(PALETA.osso, 0.8));
    for (const m of [this.anel, this.miolo, this.encontro]) {
      m.renderOrder = 7;
      m.frustumCulled = false;
      this.grupo.add(m);
    }
    palco.cena.add(this.grupo);
    this.some();
  }

  some(): void {
    this.grupo.visible = false;
  }

  /** `pronto`: canhão carregado. `alvo` é onde o barco mais perto da mira vai estar. */
  poe(x: number, z: number, t: number, pronto: boolean, alvo: { x: number; z: number; cor: THREE.Color } | null): void {
    this.grupo.visible = true;
    const y = alturaOnda(x, z, t) + 0.12;
    this.anel.position.set(x, y, z);
    this.miolo.position.set(x, y, z);
    this.anel.material.color.copy(pronto ? PALETA.lanterna : PALETA.lua);
    this.anel.material.opacity = pronto ? 0.95 : 0.35;
    this.miolo.material.opacity = pronto ? 0.95 : 0.4;
    this.anel.scale.setScalar(pronto ? 1 + Math.sin(t * 5) * 0.04 : 0.85);
    this.encontro.visible = alvo !== null;
    if (!alvo) return;
    this.encontro.position.set(alvo.x, alturaOnda(alvo.x, alvo.z, t) + 0.14, alvo.z);
    this.encontro.material.color.copy(alvo.cor);
  }

  desmonta(): void {
    this.grupo.removeFromParent();
    for (const m of [this.anel, this.miolo, this.encontro]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
