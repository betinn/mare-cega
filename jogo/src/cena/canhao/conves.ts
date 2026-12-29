// O convés de onde se atira: assoalho, amurada com portinhola, o canhão e a flâmula que mostra o vento.
// Tudo de formas simples. Os enfeites (barril, caixote, balas) são os modelos do jogo.

import * as THREE from 'three';
import { alturaOnda } from '../agua';
import { instancia, normaliza, type Arquivo } from '../modelos';
import { PALETA } from '../paleta';
import type { Brilho } from '../agua';
import type { Palco } from '../palco';
import type { Vento } from './balistica';
import { EIXO } from './medidas';
import { Peca, caixa, madeira } from './peca';

const PISO = 0.95;
const AMURADA_Z = 10.5;
const PORTINHOLA = 0.38;
/** Mastro da flâmula: perto do centro, para caber também na tela em pé. */
const MASTRO_X = -0.46;

export function tabuas(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const x = c.getContext('2d')!;
  for (let i = 0; i < 8; i++) {
    const tom = 58 + Math.round(Math.random() * 22);
    x.fillStyle = `rgb(${tom + 26}, ${tom}, ${tom - 22})`;
    x.fillRect(i * 32, 0, 32, 256);
    x.fillStyle = 'rgba(8, 5, 3, 0.75)';
    x.fillRect(i * 32, 0, 2, 256);
    x.fillRect(i * 32, Math.round(Math.random() * 230), 32, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 2);
  return t;
}

export class Conves {
  /** Sobe e desce com a onda. A câmera vai junto. */
  readonly grupo = new THREE.Group();
  sobe = 0;
  private readonly peca = new Peca();
  private readonly flamula: THREE.Mesh;
  private readonly pano: THREE.BufferAttribute;
  /** Reflexo da lanterna na água em frente. */
  private readonly reflexo: Brilho;

  constructor(palco: Palco) {
    const escura = madeira('#4a3220');
    const clara = madeira('#6b4a2e');

    const assoalho = new THREE.MeshStandardMaterial({ map: tabuas(), roughness: 0.9, metalness: 0 });
    this.grupo.add(caixa(10, 0.2, 6.2, assoalho, 0, PISO - 0.1, 13.5));

    // Amurada em duas metades, com a portinhola do canhão no meio.
    const meia = (10 - PORTINHOLA * 2) / 2;
    for (const lado of [-1, 1]) {
      const cx = lado * (PORTINHOLA + meia / 2);
      this.grupo.add(caixa(meia, 0.62, 0.16, escura, cx, PISO + 0.31, AMURADA_Z));
      this.grupo.add(caixa(meia + 0.1, 0.08, 0.32, clara, cx, PISO + 0.66, AMURADA_Z));
      for (let k = 0; k < 4; k++) {
        this.grupo.add(caixa(0.14, 0.74, 0.22, clara, lado * (PORTINHOLA + 0.07 + k * 1.5), PISO + 0.37, AMURADA_Z + 0.04));
      }
    }
    this.grupo.add(caixa(PORTINHOLA * 2, 0.16, 0.2, escura, 0, PISO + 0.08, AMURADA_Z));

    this.peca.reparo.position.set(EIXO.x, EIXO.y, EIXO.z);
    this.grupo.add(this.peca.reparo);
    this.montaEnfeites();

    // Flâmula num mastro curto da amurada: fica à vista sem cobrir o mar rival.
    const mastro = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.026, 0.42, 6), clara);
    mastro.position.set(MASTRO_X, PISO + 0.7 + 0.21, AMURADA_Z);
    const geometria = new THREE.PlaneGeometry(0.9, 0.26, 12, 1).translate(0.45, 0, 0);
    this.pano = geometria.getAttribute('position') as THREE.BufferAttribute;
    this.flamula = new THREE.Mesh(
      geometria,
      new THREE.MeshBasicMaterial({ color: PALETA.brasa.clone().multiplyScalar(1.5), side: THREE.DoubleSide, fog: false }),
    );
    this.flamula.position.set(MASTRO_X, PISO + 0.7 + 0.3, AMURADA_Z);
    this.grupo.add(mastro, this.flamula);

    // Lanterna de convés: aquece o canhão e deixa um reflexo na água em frente.
    const luz = new THREE.PointLight(PALETA.lanterna, 7, 8, 1.7);
    luz.position.set(1.35, PISO + 1.25, AMURADA_Z + 0.5);
    const vidro = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 10, 8),
      new THREE.MeshBasicMaterial({ color: PALETA.lanterna.clone().multiplyScalar(1.5), fog: false }),
    );
    vidro.position.copy(luz.position);
    const gancho = caixa(0.03, 0.56, 0.03, escura, 1.35, PISO + 0.95, AMURADA_Z);
    this.grupo.add(luz, vidro, gancho);
    this.reflexo = palco.agua.brilho(PALETA.lanterna, 0);
    this.reflexo.poe(0.6, AMURADA_Z - 1.4, 3.4, 1.3);

    this.grupo.visible = false;
    palco.cena.add(this.grupo);
  }

  /** O convés só existe enquanto se está ao canhão. */
  mostra(sim: boolean): void {
    this.grupo.visible = sim;
    this.reflexo.forca(sim ? 0.16 : 0);
    if (!sim) this.peca.sossega();
  }

  private montaEnfeites(): void {
    const poe = (arquivo: Arquivo, altura: number, x: number, z: number, giro = 0) => {
      const { grupo } = normaliza(instancia(arquivo).obj, { altura });
      grupo.position.set(x, PISO, z);
      grupo.rotation.y = giro;
      this.grupo.add(grupo);
    };
    poe('barrel', 0.72, -1.75, 11.35, 0.4);
    poe('crate', 0.55, 1.95, 11.5, 0.3);
    for (const [x, z] of [[0.95, 11.72], [1.2, 11.72], [1.08, 11.5]] as const) poe('cannon-ball', 0.24, x, z);
  }

  aponta(giro: number, elev: number): void {
    this.peca.aponta(giro, elev);
  }

  /** O coice do disparo: a carreta corre para trás e volta. */
  dispara(): void {
    this.peca.dispara();
  }

  /** Ponta do cano, em coordenadas do mundo. */
  boca(destino: THREE.Vector3): THREE.Vector3 {
    this.grupo.updateMatrixWorld(true);
    return this.peca.boca(destino);
  }

  atualiza(dt: number, t: number, vento: Vento): void {
    this.sobe = alturaOnda(EIXO.x, EIXO.z, t) * 0.45;
    this.grupo.position.y = this.sobe;
    this.grupo.rotation.z = Math.sin(t * 0.62) * 0.008;

    this.peca.atualiza(dt);

    // A flâmula aponta para onde o vento vai; sem vento, cai.
    const forca = Math.hypot(vento.x, vento.z);
    const k = Math.min(1, forca / 5);
    if (forca > 0.05) this.flamula.rotation.y = Math.atan2(-vento.z, vento.x);
    const p = this.pano;
    for (let i = 0; i < p.count; i++) {
      const u = (i % 13) / 12;
      const cima = i < 13 ? 1 : -1;
      const queda = (1 - k) * u * u * 0.75;
      p.setY(i, cima * 0.13 * (1 - u * 0.8) - queda);
      p.setZ(i, Math.sin(u * 8 - t * (3 + k * 9)) * u * (0.03 + k * 0.1));
      p.setX(i, u * 0.9 * (1 - (1 - k) * u * 0.35));
    }
    p.needsUpdate = true;
  }
}
