// O que ajuda a mirar: a prévia do arco, a mira pousada na água, o facho na casa visada,
// as marcas de onde os últimos tiros caíram e o vento à vista (pontos de luz que correm com ele).

import * as THREE from 'three';
import { alturaOnda } from '../agua';
import { PALETA } from '../paleta';
import type { Palco } from '../palco';
import { Particulas } from '../particulas';
import { sorteio } from '../util';
import type { Vento, Voo } from './balistica';
import { MAR } from './medidas';

const PONTOS_ARCO = 40;
const PONTOS_RUMO = 26;
const QUEDAS = 3;
const COR_QUEDA = new THREE.Color('#ffb692');
const FUMACA = new THREE.Color('#1a2a33');

function bolinha(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function facho(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 128;
  const x = c.getContext('2d')!;
  const g = x.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(1, 'rgba(255,255,255,0.9)');
  x.fillStyle = g;
  x.fillRect(11, 0, 10, 128);
  const lado = x.createLinearGradient(0, 0, 32, 0);
  lado.addColorStop(0, 'rgba(0,0,0,1)');
  lado.addColorStop(0.5, 'rgba(0,0,0,0)');
  lado.addColorStop(1, 'rgba(0,0,0,1)');
  x.globalCompositeOperation = 'destination-out';
  x.fillStyle = lado;
  x.fillRect(0, 0, 32, 128);
  return new THREE.CanvasTexture(c);
}

const luz = (cor: THREE.Color, opacidade = 1): THREE.MeshBasicMaterial =>
  new THREE.MeshBasicMaterial({
    color: cor, transparent: true, opacity: opacidade, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    side: THREE.DoubleSide,
  });

function pontilhado(n: number, cor: THREE.Color, tamanho: number, mapa: THREE.Texture): THREE.Points {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  g.setDrawRange(0, 0);
  const pontos = new THREE.Points(
    g,
    new THREE.PointsMaterial({
      color: cor, size: tamanho, map: mapa, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }),
  );
  pontos.frustumCulled = false;
  pontos.renderOrder = 7;
  return pontos;
}

/** Copia `n` pontos igualmente espaçados do trecho inicial do voo. */
function amostra(voo: Voo, ate: number, destino: THREE.Points, n: number): void {
  const pos = destino.geometry.getAttribute('position') as THREE.BufferAttribute;
  const ultimo = Math.max(1, Math.floor((voo.n - 1) * ate));
  for (let i = 0; i < n; i++) {
    const k = Math.round(((i + 1) / n) * ultimo) * 3;
    pos.setXYZ(i, voo.pontos[k]!, voo.pontos[k + 1]!, voo.pontos[k + 2]!);
  }
  pos.needsUpdate = true;
  destino.geometry.setDrawRange(0, n);
}

interface Queda {
  anel: THREE.Mesh;
  x: number;
  z: number;
}

export class Guias {
  /** Tudo o que é da mira. Só aparece ao canhão. */
  readonly grupo = new THREE.Group();
  private readonly palco: Palco;
  private readonly arco: THREE.Points;
  private readonly rastro: THREE.Points;
  private readonly rumo: THREE.Points;
  private readonly mira = new THREE.Group();
  private readonly facho: THREE.Sprite;
  private readonly quedas: Queda[] = [];
  private readonly brilho = new Particulas(1400, true);
  private readonly fumo = new Particulas(260, false);
  private acumVento = 0;
  private alvo: { x: number; z: number } | null = null;

  constructor(palco: Palco) {
    this.palco = palco;
    const mapa = bolinha();
    this.arco = pontilhado(PONTOS_ARCO, PALETA.plancton, 0.15, mapa);
    this.rastro = pontilhado(PONTOS_ARCO, COR_QUEDA, 0.12, mapa);
    (this.rastro.material as THREE.PointsMaterial).opacity = 0.55;
    this.rumo = pontilhado(PONTOS_RUMO, PALETA.plancton, 0.16, mapa);
    (this.rumo.material as THREE.PointsMaterial).opacity = 0.5;

    // Mira: anel deitado na água e uma agulha em pé, para se ver de longe.
    const anel = new THREE.Mesh(new THREE.RingGeometry(0.33, 0.4, 40).rotateX(-Math.PI / 2), luz(PALETA.osso, 0.95));
    const miolo = new THREE.Mesh(new THREE.CircleGeometry(0.06, 16).rotateX(-Math.PI / 2), luz(PALETA.osso, 0.95));
    const agulha = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1, 6).translate(0, 0.5, 0), luz(PALETA.osso, 0.8));
    this.mira.add(anel, miolo, agulha);
    this.mira.visible = false;

    this.facho = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: facho(), color: PALETA.lanterna, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending,
        depthWrite: false, fog: false,
      }),
    );
    this.facho.center.set(0.5, 0);
    this.facho.scale.set(0.9, 3.4, 1);
    this.facho.visible = false;

    this.grupo.add(this.arco, this.rastro, this.rumo, this.mira, this.facho, this.fumo.pontos, this.brilho.pontos);
    this.grupo.visible = false;
    palco.cena.add(this.grupo);
    this.letras();
  }

  /** Prévia do arco: só a fração `ate` do começo do voo. Nulo apaga. */
  previa(voo: Voo | null, ate = 1): void {
    if (!voo || ate <= 0) this.arco.geometry.setDrawRange(0, 0);
    else amostra(voo, ate, this.arco, Math.max(4, Math.round(PONTOS_ARCO * ate)));
  }

  /** Linha na água por onde a mira vai passar: pares x, z. Nulo apaga. */
  linha(pontos: readonly number[] | null): void {
    const n = pontos ? Math.min(PONTOS_RUMO, pontos.length >> 1) : 0;
    const pos = this.rumo.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < n; i++) pos.setXYZ(i, pontos![i * 2]!, 0, pontos![i * 2 + 1]!);
    this.rumo.geometry.setDrawRange(0, n);
    pos.needsUpdate = true;
  }

  /** Onde a bala cairia. Nulo esconde a mira. */
  cairia(p: { x: number; z: number } | null): void {
    this.mira.visible = p !== null;
    if (p) this.mira.position.set(p.x, 0, p.z);
  }

  /** Facho de luz sobre a casa visada. */
  visa(p: { x: number; z: number } | null): void {
    this.alvo = p;
    this.facho.visible = p !== null;
  }

  /** Marca onde o tiro caiu e guarda o caminho que ele fez. As marcas antigas vão apagando. */
  caiu(voo: Voo): void {
    amostra(voo, 1, this.rastro, PONTOS_ARCO);
    const anel = new THREE.Mesh(new THREE.RingGeometry(0.15, 0.2, 28).rotateX(-Math.PI / 2), luz(COR_QUEDA));
    this.grupo.add(anel);
    this.quedas.unshift({ anel, x: voo.queda.x, z: voo.queda.z });
    const velha = this.quedas.length > QUEDAS ? this.quedas.pop() : null;
    if (velha) this.tira(velha);
    this.quedas.forEach((q, i) => ((q.anel.material as THREE.MeshBasicMaterial).opacity = [1, 0.45, 0.22][i]!));
  }

  private tira(q: Queda): void {
    this.grupo.remove(q.anel);
    q.anel.geometry.dispose();
    (q.anel.material as THREE.Material).dispose();
  }

  limpa(): void {
    for (const q of this.quedas) this.tira(q);
    this.quedas.length = 0;
    this.rastro.geometry.setDrawRange(0, 0);
    this.previa(null);
    this.linha(null);
    this.cairia(null);
    this.visa(null);
  }

  /** Brasa que a bala deixa pelo caminho. */
  centelha(p: THREE.Vector3): void {
    for (let i = 0; i < 2; i++) {
      this.brilho.emite({
        x: p.x + sorteio(-0.05, 0.05), y: p.y + sorteio(-0.05, 0.05), z: p.z + sorteio(-0.05, 0.05),
        cor: i ? PALETA.lanterna : PALETA.brasa, brilho: 1.8, tam: 0.3, tamFim: 0.02, vida: sorteio(0.35, 0.7), alfa: 0.8,
      });
    }
  }

  /** Clarão e fumaça na boca do canhão. A fumaça vai com o vento. */
  disparo(boca: THREE.Vector3, dir: THREE.Vector3, vento: Vento): void {
    this.brilho.emite({ x: boca.x, y: boca.y, z: boca.z, cor: PALETA.lanterna, brilho: 2.6, tam: 2.6, tamFim: 0.4, vida: 0.16, alfa: 0.9 });
    for (let i = 0; i < 26; i++) {
      const v = sorteio(2, 9);
      this.brilho.emite({
        x: boca.x, y: boca.y, z: boca.z,
        vx: dir.x * v + sorteio(-1.2, 1.2), vy: dir.y * v + sorteio(-1.2, 1.2), vz: dir.z * v + sorteio(-1.2, 1.2),
        cor: Math.random() < 0.5 ? PALETA.lanterna : PALETA.brasa, brilho: 2, tam: sorteio(0.06, 0.14), tamFim: 0.01,
        vida: sorteio(0.2, 0.5), arrasto: 3,
      });
    }
    for (let i = 0; i < 16; i++) {
      const v = sorteio(0.6, 2.6);
      this.fumo.emite({
        x: boca.x, y: boca.y, z: boca.z,
        vx: dir.x * v + vento.x * 0.3 + sorteio(-0.3, 0.3), vy: dir.y * v * 0.5 + sorteio(0.1, 0.5),
        vz: dir.z * v + vento.z * 0.3 + sorteio(-0.3, 0.3),
        cor: FUMACA, tam: sorteio(0.25, 0.5), tamFim: sorteio(1.1, 1.9), vida: sorteio(1.1, 2.1), arrasto: 0.9, alfa: 0.42,
      });
    }
  }

  atualiza(dt: number, t: number, vento: Vento): void {
    const escala = this.palco.escalaPontos;
    this.brilho.escala.value = escala;
    this.fumo.escala.value = escala;

    // Vento à vista: pontos que atravessam o mar na direção e no passo dele.
    const forca = Math.hypot(vento.x, vento.z);
    this.acumVento += dt * forca * 9;
    while (this.acumVento > 1) {
      this.acumVento -= 1;
      this.brilho.emite({
        x: MAR.x + sorteio(-9, 9), y: sorteio(0.25, 2.6), z: MAR.z + sorteio(-8, 10),
        vx: vento.x * 0.7, vz: vento.z * 0.7, vy: sorteio(-0.05, 0.05),
        cor: PALETA.osso, brilho: 0.9, tam: 0.075, tamFim: 0.03, vida: sorteio(1.2, 2.4), alfa: 0.55,
      });
    }
    this.brilho.atualiza(dt);
    this.fumo.atualiza(dt);

    const onda = (x: number, z: number) => alturaOnda(x, z, t);
    if (this.mira.visible) {
      const p = this.mira.position;
      p.y = onda(p.x, p.z) + 0.1;
      this.mira.scale.setScalar(1 + Math.sin(t * 5) * 0.06);
    }
    if (this.alvo) {
      this.facho.position.set(this.alvo.x, onda(this.alvo.x, this.alvo.z) + 0.05, this.alvo.z);
      this.facho.material.opacity = 0.6 + Math.sin(t * 3.2) * 0.18;
    }
    for (const q of this.quedas) q.anel.position.set(q.x, onda(q.x, q.z) + 0.08, q.z);
    const rumo = this.rumo.geometry;
    if (rumo.drawRange.count) {
      const pos = rumo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < rumo.drawRange.count; i++) pos.setY(i, onda(pos.getX(i), pos.getZ(i)) + 0.08);
      pos.needsUpdate = true;
    }
  }

  /** Letras A–J também na borda de cá do mar rival: o jogo só as põe na borda do fundo. */
  private letras(): void {
    for (let i = 0; i < 10; i++) {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const x = c.getContext('2d')!;
      x.font = '600 62px "Martian Mono", monospace';
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.fillStyle = '#f4ecd9';
      x.fillText('ABCDEFGHIJ'.charAt(i), 64, 68);
      const mapa = new THREE.CanvasTexture(c);
      mapa.colorSpace = THREE.SRGBColorSpace;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: mapa, transparent: true, opacity: 0.85, depthWrite: false, color: 0xd4c2ff }));
      s.scale.setScalar(0.62);
      s.position.set(MAR.x - 4.5 + i, 0.45, MAR.z + 5.75);
      this.grupo.add(s);
    }
  }
}
