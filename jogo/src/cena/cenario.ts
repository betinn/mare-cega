// O que não é de partida: pedras, farol, coisas à deriva, tubarões e a vitrine de navios da abertura.

import * as THREE from 'three';
import type { Navio, Quem } from '../protocolo';
import { alturaOnda } from './agua';
import type { Efeitos } from './efeitos';
import { instancia, normaliza, toca, type Arquivo } from './modelos';
import { NavioCena } from './navio';
import { PALETA } from './paleta';
import type { Palco } from './palco';
import type { Relogio } from './tempo';

export const VITRINE = new THREE.Vector3(0, 0, 40);

/** Um objeto boiando. */
export interface Boia {
  g: THREE.Group;
  x: number;
  z: number;
  mergulho: number;
  fase: number;
}

export function boia(arquivo: Arquivo, x: number, z: number, altura: number, mergulho: number): Boia {
  const { grupo } = normaliza(instancia(arquivo).obj, { altura });
  grupo.position.set(x, -mergulho, z);
  return { g: grupo, x, z, mergulho, fase: Math.random() * 9 };
}

export function balanca({ g, x, z, mergulho, fase }: Boia, t: number): void {
  g.position.set(x, alturaOnda(x, z, t) - mergulho, z);
  g.rotation.z = Math.sin(t * 0.9 + fase) * 0.18;
  g.rotation.x = Math.cos(t * 0.7 + fase) * 0.14;
}

export class Cenario {
  private readonly vitrine: { nv: NavioCena; escala: number }[] = [];
  private readonly boias: Boia[] = [];
  private readonly meio: Boia;
  private readonly palco: Palco;
  private readonly relogio: Relogio;
  private aberta = false;

  constructor(palco: Palco, relogio: Relogio, fx: Efeitos) {
    this.palco = palco;
    this.relogio = relogio;
    this.montaPedras(fx);

    const deriva = (b: Boia) => {
      palco.cena.add(b.g);
      this.boias.push(b);
      return b;
    };
    deriva(boia('barrel', VITRINE.x + 5.5, VITRINE.z + 4.5, 0.8, 0.42));
    deriva(boia('crate', VITRINE.x - 7, VITRINE.z + 6, 0.55, 0.3));
    deriva(boia('bottle', VITRINE.x + 1.5, VITRINE.z + 8.5, 0.5, 0.24));
    this.meio = deriva(boia('barrel', 0.4, 9.5, 0.7, 0.38));

    this.montaVitrine();
    this.montaTubaroes();
    palco.quadros.push((_, t) => {
      for (const b of this.boias) balanca(b, t);
      for (const { nv } of this.vitrine) nv.atualiza(t);
    });
  }

  /** O barril do meio sai do caminho dos tabuleiros. */
  disposicao(ladoALado: boolean): void {
    this.meio.x = ladoALado ? 0.4 : 9.5;
    this.meio.z = ladoALado ? 9.5 : 0.2;
  }

  private montaPedras(fx: Efeitos): void {
    const { cena, agua } = this.palco;
    const pedra = (arquivo: Arquivo, x: number, z: number, comprimento: number, giro: number, fundo = 0.25) => {
      const n = normaliza(instancia(arquivo).obj, { comprimento, eixo: 'auto' });
      n.grupo.position.set(x, -fundo, z);
      n.grupo.rotation.y = giro;
      cena.add(n.grupo);
      return n;
    };
    const base = pedra('rocks-a', -16, -2, 6.5, 0.4);
    pedra('rocks-b', 18, -17, 8, 1.2);
    pedra('rocks-c', 16, 14, 5, 2.1);
    pedra('rocks-a', -24, -26, 11, 2.6, 0.4);
    pedra('rocks-b', -19, 21, 5, 0.3);
    pedra('rocks-c', 13, 47, 6, 0.9);
    pedra('rocks-a', -15, 52, 8, 1.9, 0.4);

    // Farol: torre de vigia com fogo no alto.
    const torre = normaliza(instancia('tower-watch').obj, { altura: 2.5 }).grupo;
    const topo = base.tam.y * 0.72 - 0.25;
    torre.position.set(-16.2, topo, -2.2);
    cena.add(torre);
    const chama = new THREE.Vector3(-16.2, topo + 2.75, -2.2);
    fx.fogo((v) => v.copy(chama), 0.9);
    const luz = new THREE.PointLight(PALETA.lanterna, 46, 30, 1.7);
    luz.position.copy(chama);
    cena.add(luz);
    agua.brilho(PALETA.lanterna, 0.22).poe(-13.5, -0.5, 5, 4);
  }

  private montaVitrine(): void {
    const poe = (navio: Navio, lado: Quem, x: number, z: number, giro: number, escala: number) => {
      const nv = new NavioCena(navio, lado);
      nv.poe(VITRINE.x + x, VITRINE.z + z);
      nv.raiz.rotation.y = giro;
      nv.esconde();
      this.palco.cena.add(nv.raiz);
      this.vitrine.push({ nv, escala });
    };
    poe('galeao', 'voce', 0, 0, 0.5, 1.45);
    poe('fragata', 'voce', -7.5, 4.5, 0.75, 1.4);
    poe('corveta', 'voce', 6.5, 5.5, 0.2, 1.5);
    poe('bote', 'voce', 2.5, 9, -0.4, 1.3);
    poe('galeao', 'rival', -17, -19, -0.5, 1.9);
  }

  mostraVitrine(ligada: boolean): void {
    if (ligada === this.aberta) return;
    this.aberta = ligada;
    this.vitrine.forEach(({ nv, escala }, k) => {
      void this.relogio.roda((l) => nv.aparece(l, ligada, { escala, atraso: ligada ? 0.15 + k * 0.12 : 0, dur: ligada ? 0.9 : 0.4 }), 'cena');
      if (ligada) nv.acende(this.palco.agua);
      else nv.apaga();
    });
  }

  private montaTubaroes(): void {
    const cria = (centro: THREE.Vector3, raio: number, vel: number, ang: number) => {
      const copia = instancia('tubarao');
      const { grupo, tam } = normaliza(copia.obj, { comprimento: 3.2, eixo: 'auto' });
      const giro = new THREE.Group().add(grupo);
      this.palco.cena.add(giro);
      const mixer = toca(copia, 'swim');
      mixer.timeScale = 0.9;
      const fundo = tam.y * 0.62;
      this.palco.quadros.push((dt, t) => {
        mixer.update(dt);
        ang += vel * dt;
        const x = centro.x + Math.cos(ang) * raio;
        const z = centro.z + Math.sin(ang) * raio;
        giro.position.set(x, alturaOnda(x, z, t) - fundo, z);
        giro.rotation.y = -ang + (vel > 0 ? 0 : Math.PI);
      });
    };
    cria(new THREE.Vector3(), 16.5, 0.085, 0);
    cria(VITRINE, 12.5, -0.11, 2);
  }
}
