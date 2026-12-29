// Efeitos: partículas, bala de canhão, fogo que fica aceso, clarão e tentáculo.

import * as THREE from 'three';
import { alturaOnda, type Brilho } from './agua';
import { instancia, normaliza, solta, toca } from './modelos';
import { PALETA } from './paleta';
import type { Palco } from './palco';
import { Particulas } from './particulas';
import type { Linha, Relogio } from './tempo';
import { curva, sorteio } from './util';

const FUMACA = new THREE.Color('#0d1820');
const CINZA = new THREE.Color('#31424c');
const BRANCO_QUENTE = new THREE.Color('#fff1c9');
// Luzes na água guardadas para navios, névoa e farol quando há muito fogo.
const RESERVA = 6;

/** Escreve em `v` o ponto e o devolve. */
export type Onde = (v: THREE.Vector3) => THREE.Vector3;

export interface Fogo {
  apaga(): void;
}

interface Chama extends Fogo {
  onde: Onde;
  tam: number;
  acum: number;
  fase: number;
  brilho: Brilho;
}

export class Efeitos {
  private readonly palco: Palco;
  private readonly relogio: Relogio;
  private readonly luz = new Particulas(4200, true);
  private readonly fumo = new Particulas(600, false);
  private readonly chamas = new Set<Chama>();
  private readonly clarao = new THREE.PointLight(PALETA.brasa, 0, 26, 1.6);
  private readonly balaMolde: THREE.Group;
  private vezClarao = 0;
  private acumMotes = 0;
  private readonly motes = Array.from({ length: 260 }, () => ({
    x: sorteio(-40, 40), y: sorteio(0.3, 6), z: sorteio(-40, 40), f: sorteio(0, 20), v: sorteio(0.2, 0.7),
  }));
  private readonly tmp = new THREE.Vector3();

  constructor(palco: Palco, relogio: Relogio) {
    this.palco = palco;
    this.relogio = relogio;
    palco.cena.add(this.fumo.pontos, this.luz.pontos, this.clarao);

    const { grupo, tam } = normaliza(instancia('cannon-ball').obj, { altura: 0.42 });
    grupo.children[0]!.position.y -= tam.y / grupo.scale.y / 2;
    this.balaMolde = new THREE.Group().add(grupo);
    palco.quadros.push((dt, t) => this.atualiza(dt, t));
  }

  private atualiza(dt: number, t: number): void {
    // A cada quadro: a luneta do canhão muda o campo de visão sem mudar o tamanho da tela.
    this.luz.escala.value = this.palco.escalaPontos;
    this.fumo.escala.value = this.palco.escalaPontos;
    // Plâncton solto no ar, sempre perto da câmera.
    const alvo = this.palco.cam.alvo;
    this.acumMotes += dt * 26;
    while (this.acumMotes > 1) {
      this.acumMotes -= 1;
      const m = this.motes[Math.floor(Math.random() * this.motes.length)]!;
      this.luz.emite({
        x: alvo.x + m.x, y: m.y, z: alvo.z + m.z,
        vx: Math.sin(m.f + t) * 0.15, vy: m.v * 0.12, vz: Math.cos(m.f * 1.3 + t) * 0.15,
        cor: PALETA.plancton, brilho: 1.1, tam: 0.07, tamFim: 0.03, vida: sorteio(2.5, 5), alfa: 0.6,
      });
    }

    for (const fogo of this.chamas) {
      fogo.acum += dt * 26;
      const p = fogo.onde(this.tmp);
      while (fogo.acum > 1) {
        fogo.acum -= 1;
        const quente = Math.random() < 0.35;
        this.luz.emite({
          x: p.x + sorteio(-0.14, 0.14) * fogo.tam, y: p.y + sorteio(0, 0.1), z: p.z + sorteio(-0.14, 0.14) * fogo.tam,
          vx: sorteio(-0.2, 0.2), vy: sorteio(0.8, 1.9) * fogo.tam, vz: sorteio(-0.2, 0.2),
          cor: quente ? PALETA.lanterna : PALETA.brasa, brilho: quente ? 2.2 : 1.8,
          tam: sorteio(0.3, 0.5) * fogo.tam, tamFim: 0.04, vida: sorteio(0.45, 0.85), arrasto: 0.6, alfa: 0.85,
        });
        if (Math.random() < 0.16) {
          this.fumo.emite({
            x: p.x, y: p.y + 0.5, z: p.z,
            vx: sorteio(-0.15, 0.25), vy: sorteio(0.7, 1.2), vz: sorteio(-0.15, 0.15),
            cor: FUMACA, tam: 0.35 * fogo.tam, tamFim: 1.5 * fogo.tam, vida: sorteio(1.8, 2.8), alfa: 0.5,
          });
        }
      }
      fogo.brilho.poe(p.x, p.z, 1.1, 1.1);
      fogo.brilho.forca((0.5 + Math.sin(t * 9 + fogo.fase) * 0.12 + Math.random() * 0.08) * fogo.tam);
    }

    this.luz.atualiza(dt);
    this.fumo.atualiza(dt);
  }

  // ── Miudezas da Tempestade ────────────────────────────────────────

  /** Um ponto do rastro aceso de uma bala. */
  rastro(p: THREE.Vector3): void {
    for (let i = 0; i < 2; i++) {
      this.luz.emite({
        x: p.x + sorteio(-0.05, 0.05), y: p.y + sorteio(-0.05, 0.05), z: p.z + sorteio(-0.05, 0.05),
        cor: i ? PALETA.lanterna : PALETA.brasa, brilho: 1.7, tam: 0.3, tamFim: 0.02, vida: sorteio(0.3, 0.6), alfa: 0.75,
      });
    }
  }

  /** O clarão e a fumaça na boca de um canhão. */
  boca(p: THREE.Vector3, dir: THREE.Vector3): void {
    this.luz.emite({ x: p.x, y: p.y, z: p.z, cor: BRANCO_QUENTE, brilho: 2.4, tam: 2.2, tamFim: 0.3, vida: 0.16, alfa: 0.85 });
    for (let i = 0; i < 12; i++) {
      const v = sorteio(1, 5);
      this.fumo.emite({
        x: p.x, y: p.y, z: p.z,
        vx: dir.x * v + sorteio(-0.5, 0.5), vy: dir.y * v + sorteio(0, 0.8), vz: dir.z * v + sorteio(-0.5, 0.5),
        cor: CINZA, tam: 0.3, tamFim: sorteio(0.9, 1.6), vida: sorteio(0.5, 1.1), arrasto: 2.6, alfa: 0.4,
      });
    }
  }

  /** Um novelo de fumaça de casco ferido. */
  fumaca(p: THREE.Vector3, tam: number): void {
    this.fumo.emite({
      x: p.x + sorteio(-0.2, 0.2), y: p.y, z: p.z + sorteio(-0.2, 0.2),
      vx: sorteio(-0.1, 0.35), vy: sorteio(0.9, 1.5), vz: sorteio(-0.2, 0.2),
      cor: Math.random() < 0.6 ? FUMACA : CINZA, tam: 0.4 * tam, tamFim: 2 * tam, vida: sorteio(1.8, 3), alfa: 0.62,
    });
  }

  /** Espuma na esteira ou em volta de um casco que afunda. */
  espuma(x: number, z: number, espalha: number, forca = 1): void {
    this.luz.emite({
      x: x + sorteio(-espalha, espalha), y: 0.12, z: z + sorteio(-espalha, espalha), vy: 0.05,
      cor: Math.random() < 0.4 ? PALETA.osso : PALETA.plancton, brilho: 0.8 * forca,
      tam: sorteio(0.16, 0.34) * forca, tamFim: 0.5 * forca, vida: sorteio(0.7, 1.5), alfa: 0.35,
    });
  }

  /** Água que entra: gotas em arco. */
  jato(p: THREE.Vector3, vx: number, vy: number, vz: number): void {
    this.luz.emite({
      x: p.x + sorteio(-0.08, 0.08), y: p.y, z: p.z + sorteio(-0.08, 0.08),
      vx: vx + sorteio(-0.3, 0.3), vy: vy + sorteio(-0.4, 0.6), vz: vz + sorteio(-0.3, 0.3),
      cor: Math.random() < 0.35 ? PALETA.osso : PALETA.plancton, brilho: sorteio(0.6, 1.2),
      tam: sorteio(0.06, 0.16), tamFim: 0.04, vida: sorteio(0.45, 0.8), grav: -9.8, alfa: 0.85,
    });
  }

  /** Uma gota de chuva perto de quem olha. */
  chuva(olho: THREE.Vector3): void {
    this.luz.emite({
      x: olho.x + sorteio(-9, 9), y: olho.y + sorteio(2, 6), z: olho.z + sorteio(-9, 9), vx: 3, vy: -17,
      cor: PALETA.lua, brilho: 0.5, tam: 0.06, tamFim: 0.05, vida: 0.5, alfa: 0.5,
    });
  }

  /** Fogo que fica aceso em `onde` até `apaga()`. */
  fogo(onde: Onde, tam = 1): Fogo {
    const chama: Chama = {
      onde, tam, acum: 0, fase: Math.random() * 9,
      brilho: this.palco.agua.brilho(PALETA.brasa, 0.5, RESERVA),
      apaga: () => {
        chama.brilho.apaga();
        this.chamas.delete(chama);
      },
    };
    this.chamas.add(chama);
    return chama;
  }

  luzRapida(p: THREE.Vector3, cor: THREE.Color, forca = 60, dur = 0.5): void {
    const vez = ++this.vezClarao;
    this.clarao.color.copy(cor);
    this.clarao.position.set(p.x, p.y + 1.4, p.z);
    void this.relogio.roda(
      (l) =>
        l.anima({
          dur,
          curva: curva.chega,
          passo: (v) => {
            if (this.vezClarao === vez) this.clarao.intensity = forca * (1 - v);
          },
        }),
      'cena',
    );
  }

  // Tiro na água: coluna de respingo e anel de plâncton.
  respingo(p: THREE.Vector3, forca = 1): void {
    const y = alturaOnda(p.x, p.z, this.palco.agua.tempo);
    this.palco.agua.ondula(p.x, p.z, forca);
    for (let i = 0; i < 54 * forca; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.pow(Math.random(), 1.6) * 1.9;
      this.luz.emite({
        x: p.x + Math.cos(a) * 0.1, y: y + 0.05, z: p.z + Math.sin(a) * 0.1,
        vx: Math.cos(a) * r, vy: sorteio(3.2, 7.8) * (1 - r / 3.4), vz: Math.sin(a) * r,
        cor: Math.random() < 0.3 ? PALETA.osso : PALETA.plancton, brilho: sorteio(0.9, 1.9),
        tam: sorteio(0.1, 0.24), tamFim: 0.05, vida: sorteio(0.7, 1.25), grav: -11, alfa: 0.95,
      });
    }
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      this.luz.emite({
        x: p.x, y: y + 0.1, z: p.z,
        vx: Math.cos(a) * sorteio(1.2, 2.6), vy: sorteio(0.2, 0.9), vz: Math.sin(a) * sorteio(1.2, 2.6),
        cor: PALETA.plancton, brilho: 0.7, tam: 0.5, tamFim: 1.1, vida: sorteio(0.5, 0.9), arrasto: 2.2, alfa: 0.22,
      });
    }
    this.luz.emite({ x: p.x, y: y + 0.4, z: p.z, cor: PALETA.plancton, brilho: 1.6, tam: 2.6, tamFim: 0.4, vida: 0.3, alfa: 0.7 });
    this.luzRapida(new THREE.Vector3(p.x, y, p.z), PALETA.plancton, 22, 0.6);
  }

  // Acerto: clarão, brasas e fumaça.
  explosao(p: THREE.Vector3, forca = 1): void {
    this.palco.agua.ondula(p.x, p.z, -forca);
    this.luz.emite({ x: p.x, y: p.y + 0.3, z: p.z, cor: BRANCO_QUENTE, brilho: 2.6, tam: 5.5 * forca, tamFim: 1, vida: 0.22, alfa: 0.9 });
    this.luz.emite({ x: p.x, y: p.y + 0.3, z: p.z, cor: PALETA.brasa, brilho: 1.8, tam: 3 * forca, tamFim: 6.5 * forca, vida: 0.5, alfa: 0.4 });
    for (let i = 0; i < 80 * forca; i++) {
      const a = Math.random() * Math.PI * 2;
      const e = Math.acos(Math.random());
      const v = sorteio(2.2, 8.5) * forca;
      this.luz.emite({
        x: p.x, y: p.y + 0.2, z: p.z,
        vx: Math.sin(e) * Math.cos(a) * v, vy: Math.cos(e) * v * 0.95 + 1, vz: Math.sin(e) * Math.sin(a) * v,
        cor: Math.random() < 0.4 ? PALETA.lanterna : PALETA.brasa, brilho: sorteio(1.4, 2.8),
        tam: sorteio(0.08, 0.22), tamFim: 0.02, vida: sorteio(0.6, 1.5), grav: -9, arrasto: 0.9,
      });
    }
    for (let i = 0; i < 14 * forca; i++) {
      this.fumo.emite({
        x: p.x + sorteio(-0.3, 0.3), y: p.y + sorteio(0.2, 0.7), z: p.z + sorteio(-0.3, 0.3),
        vx: sorteio(-0.7, 0.9), vy: sorteio(0.9, 2.3), vz: sorteio(-0.7, 0.7),
        cor: Math.random() < 0.5 ? FUMACA : CINZA, tam: sorteio(0.5, 0.9), tamFim: sorteio(1.8, 3) * forca,
        vida: sorteio(1.3, 2.6), arrasto: 0.8, alfa: 0.6,
      });
    }
    this.luzRapida(p, PALETA.brasa, 130 * forca, 0.7);
    this.palco.cam.treme(0.32 * forca);
  }

  // Bolhas de luz subindo.
  bolhas(p: THREE.Vector3, raio = 1.5, dur = 2.4, cor = PALETA.plancton): void {
    let acum = 0;
    let antes = 0;
    const { x, z } = p;
    void this.relogio.roda((l) =>
      l.anima({
        dur,
        curva: curva.reta,
        passo: (k) => {
          acum += (k - antes) * dur * 60 * (1 - k * 0.6);
          antes = k;
          while (acum > 1) {
            acum -= 1;
            const a = Math.random() * Math.PI * 2;
            const r = Math.sqrt(Math.random()) * raio;
            this.luz.emite({
              x: x + Math.cos(a) * r, y: 0.05, z: z + Math.sin(a) * r,
              vy: sorteio(0.4, 1.4),
              cor, brilho: sorteio(0.8, 1.8), tam: sorteio(0.08, 0.2), tamFim: 0, vida: sorteio(0.5, 1.1), alfa: 0.9,
            });
          }
        },
      }),
    );
  }

  // Festa de plâncton.
  festa(p: THREE.Vector3, cor = PALETA.plancton): void {
    this.luz.emite({ x: p.x, y: p.y, z: p.z, cor, brilho: 2, tam: 4, tamFim: 0.5, vida: 0.35, alfa: 0.8 });
    for (let i = 0; i < 110; i++) {
      const a = Math.random() * Math.PI * 2;
      const e = Math.acos(sorteio(-1, 1));
      const v = sorteio(3, 6.5);
      this.luz.emite({
        x: p.x, y: p.y, z: p.z,
        vx: Math.sin(e) * Math.cos(a) * v, vy: Math.cos(e) * v, vz: Math.sin(e) * Math.sin(a) * v,
        cor: Math.random() < 0.25 ? PALETA.osso : cor, brilho: sorteio(1.2, 2.4),
        tam: sorteio(0.1, 0.2), tamFim: 0.02, vida: sorteio(1.1, 2.2), grav: -2.2, arrasto: 1.5,
      });
    }
    this.luzRapida(p, cor, 40, 0.9);
  }

  // Bala de canhão em arco, deixando rastro. `para` é consultado a cada passo.
  /** `olho` recebe a posição da bala a cada quadro, para quem quiser acompanhá-la. */
  async tiro(
    linha: Linha,
    de: THREE.Vector3,
    para: Onde,
    dur: number,
    altura: number,
    olho?: (p: THREE.Vector3) => void,
  ): Promise<void> {
    const bala = this.balaMolde.clone();
    bala.position.copy(de);
    this.palco.cena.add(bala);
    this.luz.emite({ x: de.x, y: de.y + 0.3, z: de.z, cor: BRANCO_QUENTE, brilho: 2.2, tam: 2.4, tamFim: 0.3, vida: 0.2, alfa: 0.8 });
    const destino = new THREE.Vector3();
    const p = bala.position;
    try {
      await linha.anima({
        dur,
        curva: curva.reta,
        passo: (k) => {
          p.lerpVectors(de, para(destino), k);
          p.y += altura * 4 * k * (1 - k);
          bala.rotation.x += 0.3;
          bala.rotation.z += 0.17;
          olho?.(p);
          for (let i = 0; i < 2; i++) {
            this.luz.emite({
              x: p.x + sorteio(-0.05, 0.05), y: p.y + sorteio(-0.05, 0.05), z: p.z + sorteio(-0.05, 0.05),
              cor: i ? PALETA.lanterna : PALETA.brasa, brilho: 1.7, tam: 0.3, tamFim: 0.02, vida: sorteio(0.3, 0.6), alfa: 0.75,
            });
          }
        },
      });
    } finally {
      this.palco.cena.remove(bala);
    }
  }

  // Tentáculo que sobe, ataca e some. É a Maré buscando o navio.
  tentaculo(onde: Onde, { altura = 3.8, fica = 1.7 } = {}): void {
    void this.relogio.roda(async (l) => {
      const copia = instancia('tentaculo');
      const { grupo } = normaliza(copia.obj, { altura });
      const fundo = -altura - 0.4;
      const p = new THREE.Vector3();
      const poe = (y: number) => {
        onde(p);
        grupo.position.set(p.x, y, p.z);
      };
      poe(fundo);
      grupo.rotation.y = Math.random() * Math.PI * 2;
      const mixer = toca(copia, 'attack');
      const anda = (dt: number) => mixer.update(dt);
      this.palco.cena.add(grupo);
      this.palco.quadros.push(anda);
      try {
        this.palco.agua.ondula(p.x, p.z, 0.8);
        await l.anima({ dur: 0.75, curva: curva.chega, passo: (v) => poe(fundo + (altura + 0.1) * v) });
        await l.espera(fica);
        this.palco.agua.ondula(p.x, p.z, 0.6);
        await l.anima({ dur: 0.9, curva: curva.recua, passo: (v) => poe(-0.3 - (altura + 0.4) * v) });
      } finally {
        this.palco.cena.remove(grupo);
        this.palco.quadros.splice(this.palco.quadros.indexOf(anda), 1);
        solta(copia.obj, mixer);
      }
    });
  }
}
