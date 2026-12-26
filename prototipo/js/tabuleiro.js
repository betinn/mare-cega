// Um tabuleiro 10 × 10 pousado no mar: converte casa em posição, guarda as
// marcas (água, acerto, fundo) numa textura que o shader do mar desenha e
// mostra as coordenadas A–J e 1–10 em volta.

import * as THREE from 'three';
import { alturaOnda } from './agua.js';
import { COLUNAS, anima, curva } from './util.js';

export const MARCA = { nada: 0, agua: 1, acerto: 2, fundo: 3, nevoa: 4, defendido: 5, vazio: 6, talvez: 7, revelado: 8 };

const glifos = new Map();
function glifo(texto) {
  if (glifos.has(texto)) return glifos.get(texto);
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const x = c.getContext('2d');
  x.font = '600 62px "Martian Mono", monospace';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillStyle = '#f4ecd9';
  x.fillText(texto, 64, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  glifos.set(texto, t);
  return t;
}

export class Tabuleiro {
  constructor({ cena, agua, indice, cx, cz, lado }) {
    this.agua = agua;
    this.indice = indice;
    this.cx = cx;
    this.cz = cz;
    this.lado = lado; // 0 seu, 1 adversário
    this.forca = 0;
    this.navios = [];

    this.dados = new Uint8Array(400);
    this.textura = new THREE.DataTexture(this.dados, 10, 10, THREE.RGBAFormat);
    this.textura.magFilter = THREE.NearestFilter;
    this.textura.minFilter = THREE.NearestFilter;
    this.textura.needsUpdate = true;
    agua.uniformes[`uEstado${indice}`].value = this.textura;

    this.rotulos = new THREE.Group();
    this.sprites = [];
    const cria = (texto, x, z) => {
      const m = new THREE.SpriteMaterial({ map: glifo(texto), transparent: true, opacity: 0, depthWrite: false, color: lado === 0 ? 0xc4fff5 : 0xd4c2ff });
      const s = new THREE.Sprite(m);
      s.scale.setScalar(0.62);
      s.position.set(x, 0.3, z);
      this.rotulos.add(s);
      this.sprites.push(s);
    };
    for (let i = 0; i < 10; i++) {
      cria(COLUNAS[i], cx - 4.5 + i, cz - 5.75);
      cria(String(i + 1), cx - 5.8, cz - 4.5 + i);
    }
    cena.add(this.rotulos);
    this.aplica();
  }

  mundo(i, j, destino = new THREE.Vector3()) {
    return destino.set(this.cx - 4.5 + i, 0, this.cz - 4.5 + j);
  }

  // Centro de um navio de n casas que começa em (i, j).
  centroNavio(i, j, n, horiz, destino = new THREE.Vector3()) {
    const d = (n - 1) / 2;
    return destino.set(this.cx - 4.5 + i + (horiz ? d : 0), 0, this.cz - 4.5 + j + (horiz ? 0 : d));
  }

  casa(x, z) {
    const i = Math.floor(x - this.cx + 5);
    const j = Math.floor(z - this.cz + 5);
    return i < 0 || j < 0 || i > 9 || j > 9 ? null : [i, j];
  }

  marca(i, j, tipo) {
    this.dados[(j * 10 + i) * 4] = tipo;
    this.textura.needsUpdate = true;
  }

  marcaEm(i, j) {
    return this.dados[(j * 10 + i) * 4];
  }

  limpa() {
    this.dados.fill(0);
    this.textura.needsUpdate = true;
  }

  aplica() {
    this.agua.uniformes.uTabuleiros.value[this.indice].set(this.cx, this.cz, this.forca, this.lado);
    for (const s of this.sprites) s.material.opacity = Math.min(1, this.forca) * 0.85;
  }

  // Acende ou apaga a grade.
  mostra(forca, dur = 1.2) {
    const de = this.forca;
    return anima({
      dur,
      curva: curva.vaivem,
      passo: (k) => {
        this.forca = de + (forca - de) * k;
        this.aplica();
      },
    });
  }

  atualiza(t) {
    if (this.forca < 0.01) return;
    for (const s of this.sprites) s.position.y = 0.32 + alturaOnda(s.position.x, s.position.z, t);
  }
}
