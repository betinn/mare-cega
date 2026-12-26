// Regras mínimas, só para o protótipo ser navegável.
// NÃO é o jogo: no jogo de verdade tudo isto roda no servidor, e o
// navegador nunca recebe a posição da frota adversária.

export const FROTA = [
  { id: 'galeao', nome: 'Galeão', n: 5, seu: 'ship-large', mare: 'ship-pirate-large' },
  { id: 'fragata', nome: 'Fragata', n: 4, seu: 'ship-medium', mare: 'ship-pirate-medium' },
  { id: 'corveta', nome: 'Corveta', n: 3, seu: 'ship-small', mare: 'ship-ghost' },
  { id: 'escuna', nome: 'Escuna', n: 3, seu: 'ship-small', mare: 'ship-pirate-small' },
  { id: 'bote', nome: 'Bote', n: 2, seu: 'boat-row-large', mare: 'boat-row-small' },
];

const chave = (i, j) => j * 10 + i;

export class Mar {
  constructor() {
    this.navios = [];
    this.tiros = new Map();
  }

  casasDe(n, i, j, horiz) {
    return Array.from({ length: n }, (_, k) => [i + (horiz ? k : 0), j + (horiz ? 0 : k)]);
  }

  navioEm(i, j) {
    return this.navios.find((nv) => nv.casas.some(([a, b]) => a === i && b === j));
  }

  // Cabe no tabuleiro e não encosta em outro navio, nem na diagonal.
  podeColocar(def, i, j, horiz) {
    for (const [a, b] of this.casasDe(def.n, i, j, horiz)) {
      if (a < 0 || b < 0 || a > 9 || b > 9) return false;
      for (const nv of this.navios) {
        if (nv.def.id === def.id) continue;
        if (nv.casas.some(([c, d]) => Math.abs(c - a) <= 1 && Math.abs(d - b) <= 1)) return false;
      }
    }
    return true;
  }

  coloca(def, i, j, horiz) {
    this.tira(def);
    const nv = { def, i, j, horiz, casas: this.casasDe(def.n, i, j, horiz), acertos: new Set() };
    this.navios.push(nv);
    return nv;
  }

  tira(def) {
    this.navios = this.navios.filter((nv) => nv.def.id !== def.id);
  }

  sorteia() {
    for (let tentativa = 0; tentativa < 200; tentativa++) {
      this.navios = [];
      let ok = true;
      for (const def of FROTA) {
        let posto = false;
        for (let k = 0; k < 200 && !posto; k++) {
          const horiz = Math.random() < 0.5;
          const i = Math.floor(Math.random() * (horiz ? 11 - def.n : 10));
          const j = Math.floor(Math.random() * (horiz ? 10 : 11 - def.n));
          if (this.podeColocar(def, i, j, horiz)) {
            this.coloca(def, i, j, horiz);
            posto = true;
          }
        }
        if (!posto) {
          ok = false;
          break;
        }
      }
      if (ok) return this;
    }
    return this;
  }

  jaAtirou(i, j) {
    return this.tiros.has(chave(i, j));
  }

  recebeTiro(i, j) {
    if (this.jaAtirou(i, j)) return { tipo: 'repetido' };
    const nv = this.navioEm(i, j);
    if (!nv) {
      this.tiros.set(chave(i, j), 'agua');
      return { tipo: 'agua' };
    }
    this.tiros.set(chave(i, j), 'acerto');
    nv.acertos.add(chave(i, j));
    const k = nv.casas.findIndex(([a, b]) => a === i && b === j);
    return { tipo: nv.acertos.size === nv.def.n ? 'fundo' : 'acerto', navio: nv, k };
  }

  aoFundo(nv) {
    return nv.acertos.size === nv.def.n;
  }

  todosAoFundo() {
    return this.navios.length > 0 && this.navios.every((nv) => this.aoFundo(nv));
  }
}

// Adversário do protótipo. Só usa o que um jogador saberia: o resultado dos próprios tiros.
export class Adversario {
  constructor(nivel = 'ressaca') {
    this.nivel = nivel;
    this.feitos = new Set();
    this.fila = []; // casas vizinhas de um acerto ainda não resolvido
    this.acertosAbertos = [];
  }

  escolhe() {
    while (this.fila.length) {
      const [i, j] = this.fila.pop();
      if (!this.feitos.has(chave(i, j))) return [i, j];
    }
    const livres = [];
    for (let j = 0; j < 10; j++) {
      for (let i = 0; i < 10; i++) {
        if (this.feitos.has(chave(i, j))) continue;
        if (this.nivel === 'tormenta' && (i + j) % 2) continue;
        livres.push([i, j]);
      }
    }
    if (!livres.length) {
      for (let j = 0; j < 10; j++) for (let i = 0; i < 10; i++) if (!this.feitos.has(chave(i, j))) livres.push([i, j]);
    }
    return livres[Math.floor(Math.random() * livres.length)];
  }

  // Casa já usada, sem saber o resultado (tiro na névoa).
  marca(i, j) {
    this.feitos.add(chave(i, j));
  }

  // Pistas de carta: casas para tentar antes das outras.
  pista(casas) {
    const novas = casas.filter(([i, j]) => !this.feitos.has(chave(i, j)));
    novas.sort(() => Math.random() - 0.5);
    this.fila.push(...novas);
  }

  // O acerto era uma isca: esquece.
  esquece(i, j) {
    this.acertosAbertos = this.acertosAbertos.filter(([a, b]) => a !== i || b !== j);
    this.fila = [];
  }

  informa(i, j, resultado) {
    this.feitos.add(chave(i, j));
    if (this.nivel === 'calmaria') return;
    if (resultado.tipo === 'fundo') {
      // Navios não se encostam: a volta de um navio afundado é água certa.
      for (const [a, b] of resultado.navio.casas) {
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          const x = a + di;
          const y = b + dj;
          if (x >= 0 && y >= 0 && x < 10 && y < 10) this.feitos.add(chave(x, y));
        }
      }
      this.fila = [];
      this.acertosAbertos = [];
    } else if (resultado.tipo === 'acerto') {
      this.acertosAbertos.push([i, j]);
      const viz = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      let cand = [];
      if (this.acertosAbertos.length >= 2) {
        // Dois acertos dão a direção: segue a linha.
        const [a0, b0] = this.acertosAbertos[0];
        const horiz = this.acertosAbertos.every(([, b]) => b === b0);
        const xs = this.acertosAbertos.map(([a]) => a);
        const ys = this.acertosAbertos.map(([, b]) => b);
        cand = horiz
          ? [[Math.min(...xs) - 1, b0], [Math.max(...xs) + 1, b0]]
          : [[a0, Math.min(...ys) - 1], [a0, Math.max(...ys) + 1]];
        this.fila = [];
      } else {
        cand = viz.map(([di, dj]) => [i + di, j + dj]);
      }
      cand = cand.filter(([a, b]) => a >= 0 && b >= 0 && a < 10 && b < 10 && !this.feitos.has(chave(a, b)));
      cand.sort(() => Math.random() - 0.5);
      this.fila.push(...cand);
    }
  }
}
