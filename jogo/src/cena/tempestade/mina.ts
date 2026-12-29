// A mina que quem afundou solta: boia de ferro com pinos e uma luz que pisca na cor do dono.

import * as THREE from 'three';
import { alturaOnda, type Brilho } from '../agua';
import type { Palco } from '../palco';
import { CASCOS, CENTRO } from './medidas';

const corpo = new THREE.SphereGeometry(0.42, 16, 12);
const pino = new THREE.CylinderGeometry(0.05, 0.07, 0.2, 6);
const luz = new THREE.SphereGeometry(0.1, 10, 8);
const ferro = new THREE.MeshStandardMaterial({ color: '#39434c', roughness: 0.5, metalness: 0.3, emissive: '#1b242b', emissiveIntensity: 0.8 });

export class Mina {
  private readonly grupo = new THREE.Group();
  private readonly lampada: THREE.MeshBasicMaterial;
  private readonly brilho: Brilho;
  private readonly cor: THREE.Color;
  private idade = 0;
  readonly x: number;
  readonly z: number;

  constructor(de: number, x: number, z: number, palco: Palco) {
    this.x = x;
    this.z = z;
    this.cor = CASCOS[de]!.cor;
    this.grupo.add(new THREE.Mesh(corpo, ferro));
    for (let i = 0; i < 9; i++) {
      const a = i < 6 ? (i / 6) * Math.PI * 2 : ((i - 6) / 3) * Math.PI * 2 + 0.5;
      const alto = i < 6 ? 0.05 : 0.75;
      const v = new THREE.Vector3(Math.cos(a) * Math.cos(alto), Math.sin(alto), Math.sin(a) * Math.cos(alto));
      const p = new THREE.Mesh(pino, ferro);
      p.position.copy(v).multiplyScalar(0.48);
      p.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v);
      this.grupo.add(p);
    }
    this.lampada = new THREE.MeshBasicMaterial({ color: this.cor, fog: false });
    const l = new THREE.Mesh(luz, this.lampada);
    l.position.y = 0.52;
    this.grupo.add(l);
    this.grupo.position.set(CENTRO.x + x, 0, CENTRO.z + z);
    palco.cena.add(this.grupo);
    this.brilho = palco.agua.brilho(this.cor, 0.3, 4);
    this.brilho.poe(CENTRO.x + x, CENTRO.z + z, 1.1, 1.1);
  }

  /** `doAlto`: maior, para se achar na vista de cima. */
  atualiza(dt: number, t: number, doAlto: boolean): void {
    this.grupo.scale.setScalar(doAlto ? 1.9 : 1);
    this.idade += dt;
    const { x, z } = this.grupo.position;
    // Cai na água e boia.
    const cai = Math.max(0, 1 - this.idade * 2.5);
    this.grupo.position.y = alturaOnda(x, z, t) + 0.1 + cai * cai * 3;
    this.grupo.rotation.set(Math.sin(t * 1.3 + x) * 0.16, t * 0.2, Math.cos(t * 1.1 + z) * 0.16);
    // Pisca depressa enquanto arma, e devagar depois.
    const aceso = Math.sin(t * (this.idade < 1.5 ? 22 : 5)) > 0;
    this.lampada.color.copy(this.cor).multiplyScalar(aceso ? 2 : 0.35);
    this.brilho.forca(aceso ? 0.5 : 0.18);
  }

  desmonta(): void {
    this.brilho.apaga();
    this.lampada.dispose();
    this.grupo.removeFromParent();
  }
}
