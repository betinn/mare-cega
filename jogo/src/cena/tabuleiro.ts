// Um tabuleiro 10 × 10 pousado no mar: converte casa em posição, guarda as
// marcas numa textura que o shader do mar desenha e mostra A–J e 1–10 em volta.

import * as THREE from 'three';
import type { MarcaMar } from '../contratos';
import type { Casa } from '../protocolo';
import { alturaOnda, type Agua } from './agua';
import type { Linha } from './tempo';

const MARCA: Record<MarcaMar, number> = {
  nada: 0, agua: 1, acerto: 2, fundo: 3, nevoa: 4, defendido: 5, vazio: 6, talvez: 7, revelado: 8,
  isca: 2, // a isca mordida parece acerto
};

const FONTE = '600 62px "Martian Mono"';
const glifos = new Map<string, THREE.CanvasTexture>();

function desenha(c: HTMLCanvasElement, texto: string): void {
  const x = c.getContext('2d')!;
  x.clearRect(0, 0, c.width, c.height);
  x.font = `${FONTE}, monospace`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillStyle = '#f4ecd9';
  x.fillText(texto, 64, 68);
}

function glifo(texto: string): THREE.CanvasTexture {
  let t = glifos.get(texto);
  if (!t) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    desenha(c, texto);
    t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    glifos.set(texto, t);
  }
  return t;
}

/** Espera a fonte das coordenadas; se ela chegar depois, redesenha. */
export async function carregaFonte(): Promise<void> {
  const redesenha = () => {
    for (const [texto, t] of glifos) {
      desenha(t.image as HTMLCanvasElement, texto);
      t.needsUpdate = true;
    }
  };
  document.fonts.addEventListener('loadingdone', redesenha);
  // Sem a fonte o mar abre do mesmo jeito.
  await Promise.race([document.fonts.load(FONTE).catch(() => []), new Promise((r) => setTimeout(r, 3000))]);
}

export const casaDe = (i: number, j: number): Casa => j * 10 + i;

export class Tabuleiro {
  cx = 0;
  cz = 0;
  private forca = 0;
  private vez = 0;
  private readonly dados = new Uint8Array(400);
  private readonly textura = new THREE.DataTexture(this.dados, 10, 10, THREE.RGBAFormat);
  private readonly sprites: THREE.Sprite[] = [];
  private readonly agua: Agua;
  private readonly indice: 0 | 1;

  /** `indice`: 0 o seu mar, 1 o do rival. */
  constructor(cena: THREE.Scene, agua: Agua, indice: 0 | 1) {
    this.agua = agua;
    this.indice = indice;
    this.textura.magFilter = THREE.NearestFilter;
    this.textura.minFilter = THREE.NearestFilter;
    this.textura.needsUpdate = true;
    agua.uniformes[indice === 0 ? 'uEstado0' : 'uEstado1'].value = this.textura;

    const cor = indice === 0 ? 0xc4fff5 : 0xd4c2ff;
    const cria = (texto: string) => {
      const m = new THREE.SpriteMaterial({ map: glifo(texto), transparent: true, opacity: 0, depthWrite: false, color: cor });
      const s = new THREE.Sprite(m);
      s.scale.setScalar(0.62);
      this.sprites.push(s);
      cena.add(s);
    };
    for (let i = 0; i < 10; i++) {
      cria('ABCDEFGHIJ'.charAt(i));
      cria(String(i + 1));
    }
  }

  muda(cx: number, cz: number): void {
    this.cx = cx;
    this.cz = cz;
    this.sprites.forEach((s, k) => {
      const i = k >> 1;
      if (k % 2 === 0) s.position.set(cx - 4.5 + i, 0.3, cz - 5.75);
      else s.position.set(cx - 5.8, 0.3, cz - 4.5 + i);
    });
    this.aplica();
  }

  mundo(casa: Casa, destino = new THREE.Vector3()): THREE.Vector3 {
    return destino.set(this.cx - 4.5 + (casa % 10), 0, this.cz - 4.5 + Math.floor(casa / 10));
  }

  /** Centro de um navio de n casas que começa em `casa`. */
  centroNavio(casa: Casa, n: number, horiz: boolean, destino = new THREE.Vector3()): THREE.Vector3 {
    const d = (n - 1) / 2;
    this.mundo(casa, destino);
    if (horiz) destino.x += d;
    else destino.z += d;
    return destino;
  }

  casaEm(x: number, z: number): Casa | null {
    const i = Math.floor(x - this.cx + 5);
    const j = Math.floor(z - this.cz + 5);
    return i < 0 || j < 0 || i > 9 || j > 9 ? null : casaDe(i, j);
  }

  marca(casa: Casa, tipo: MarcaMar): void {
    if (casa < 0 || casa > 99) return;
    this.dados[casa * 4] = MARCA[tipo];
    this.textura.needsUpdate = true;
  }

  limpa(): void {
    this.dados.fill(0);
    this.textura.needsUpdate = true;
  }

  private aplica(): void {
    this.agua.uniformes.uTabuleiros.value[this.indice]!.set(this.cx, this.cz, this.forca, this.indice);
    for (const s of this.sprites) s.material.opacity = Math.min(1, this.forca) * 0.85;
  }

  // Acende ou apaga a grade.
  mostra(linha: Linha, forca: number, dur = 1.2): void {
    const de = this.forca;
    const vez = ++this.vez;
    void linha.anima({
      dur,
      passo: (v) => {
        if (this.vez !== vez) return;
        this.forca = de + (forca - de) * v;
        this.aplica();
      },
    });
  }

  atualiza(t: number): void {
    if (this.forca < 0.01) return;
    for (const s of this.sprites) s.position.y = 0.32 + alturaOnda(s.position.x, s.position.z, t);
  }
}
