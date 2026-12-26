// Esconder a frota e escolher as três cartas. Tudo daqui até o `pronto`.

import type { Cena, Pedidos, Tela } from '../contratos';
import { CARTAS, FROTA, TIPOS, carta, type IdTipo } from '../dados';
import type { Casa, IdCarta, Modo, Navio, Posto } from '../protocolo';
import { botao, comConfirmacao, novo, pega } from './dom';
import { montaCarta } from './carta';

const MEIO: Casa = 44;

const tamanho = (navio: Navio): number => FROTA.find((n) => n.id === navio)?.n ?? 0;
const linha = (casa: Casa): number => Math.floor(casa / 10);
const coluna = (casa: Casa): number => casa % 10;

function casasDe({ navio, casa, horiz }: Posto): Casa[] {
  return Array.from({ length: tamanho(navio) }, (_, k) => casa + k * (horiz ? 1 : 10));
}

/** Cabe no mar e não encosta em outro navio, nem na diagonal. */
function cabe(posto: Posto, frota: Map<Navio, Posto>): boolean {
  const ponta = posto.horiz ? coluna(posto.casa) : linha(posto.casa);
  if (ponta + tamanho(posto.navio) > 10) return false;
  const vizinhas = [...frota.values()].filter((p) => p.navio !== posto.navio).flatMap(casasDe);
  return casasDe(posto).every((a) =>
    vizinhas.every((b) => Math.abs(linha(a) - linha(b)) > 1 || Math.abs(coluna(a) - coluna(b)) > 1),
  );
}

/** Ponta do navio quando a mira (o meio dele) está em `casa`. */
function ancora(navio: Navio, casa: Casa, horiz: boolean): Posto {
  const n = tamanho(navio);
  const volta = Math.floor((n - 1) / 2);
  const aperta = (v: number) => Math.min(10 - n, Math.max(0, v));
  const ponta = horiz
    ? linha(casa) * 10 + aperta(coluna(casa) - volta)
    : aperta(linha(casa) - volta) * 10 + coluna(casa);
  return { navio, casa: ponta, horiz };
}

const sorteio = (n: number): number => Math.floor(Math.random() * n);

function sorteiaFrota(): Map<Navio, Posto> {
  for (;;) {
    const frota = new Map<Navio, Posto>();
    for (const { id, n } of FROTA) {
      for (let k = 0; k < 200 && !frota.has(id); k++) {
        const horiz = Math.random() < 0.5;
        const casa = sorteio(horiz ? 10 : 11 - n) * 10 + sorteio(horiz ? 11 - n : 10);
        const posto = { navio: id, casa, horiz };
        if (cabe(posto, frota)) frota.set(id, posto);
      }
    }
    if (frota.size === FROTA.length) return frota;
  }
}

export function criaPreparo(cena: Cena, pedidos: Pedidos, mostra: (tela: Tela) => void, atual: () => Tela) {
  let frota = new Map<Navio, Posto>();
  let naMao: Navio | null = null;
  let horiz = true;
  let sobre: Casa | null = null;
  let cartas: IdCarta[] = [];
  let esperando = false;
  let modo: Modo = 'mare';
  let enviado = 0;

  const prontoBotao = botao('#pronto');
  const cartasBotao = botao('#cartas-pronto');
  const sorteCartas = botao('#cartas-sorte');

  // ── Doca ────────────────────────────────────────────────

  const doca = FROTA.map(({ id, nome, n }) => {
    const item = novo('li');
    const b = novo('button');
    b.type = 'button';
    const casco = novo('span', 'casco');
    casco.setAttribute('aria-hidden', 'true');
    for (let k = 0; k < n; k++) casco.append(novo('i'));
    const estado = novo('span', 'estado mc-rotulo mc-rotulo--menor');
    b.append(novo('span', 'nome', nome), casco, estado);
    b.addEventListener('click', () => pegaNavio(id, null));
    item.append(b);
    pega('#doca').append(item);
    return { id, b, estado };
  });

  function desenhaDoca(): void {
    for (const { id, b, estado } of doca) {
      const posto = frota.has(id);
      b.setAttribute('aria-pressed', String(naMao === id));
      b.classList.toggle('posto', posto);
      b.disabled = esperando;
      estado.textContent = naMao === id ? 'na mão' : posto ? 'no mar' : 'no cais';
    }
    for (const s of ['#girar', '#sortear', '#limpar']) botao(s).disabled = esperando;
    prontoBotao.disabled = esperando || frota.size < FROTA.length;
    pega('#pronto span').textContent = esperando ? 'Esperando o rival…' : 'Pronto para a batalha';
  }

  // ── Navio na mão ────────────────────────────────────────

  function previa(): void {
    cena.semRealce();
    if (!naMao) return;
    const posto = ancora(naMao, sobre ?? MEIO, horiz);
    if (sobre === null) {
      cena.naMao(posto, true);
      return;
    }
    const ok = cabe(posto, frota);
    cena.naMao(posto, ok);
    cena.realca('voce', casasDe(posto), ok ? 'bom' : 'ruim');
  }

  function pegaNavio(navio: Navio, casa: Casa | null): void {
    if (esperando) return;
    const posto = frota.get(navio);
    if (posto) {
      horiz = posto.horiz;
      frota.delete(navio);
      cena.tiraNavio(navio);
    }
    naMao = navio;
    sobre = casa;
    previa();
    desenhaDoca();
  }

  function pegaProximo(): void {
    const proximo = FROTA.find((n) => !frota.has(n.id));
    if (proximo) pegaNavio(proximo.id, null);
    else desenhaDoca();
  }

  function larga(): void {
    naMao = null;
    sobre = null;
    cena.naMao(null);
    cena.semRealce();
  }

  function tiraTodos(): void {
    larga();
    for (const navio of frota.keys()) cena.tiraNavio(navio);
    frota.clear();
  }

  function aponta(casa: Casa | null): void {
    if (atual() !== 'posicionar' || esperando) return;
    sobre = casa;
    document.body.dataset.mira = casa === null ? '0' : '1';
    previa();
  }

  function toca(casa: Casa): void {
    if (atual() !== 'posicionar' || esperando) return;
    // Tocar num navio já posto o pega de novo.
    const ali = [...frota.values()].find((p) => casasDe(p).includes(casa));
    if (ali) return pegaNavio(ali.navio, casa);
    if (!naMao) return;
    const posto = ancora(naMao, casa, horiz);
    if (!cabe(posto, frota)) {
      sobre = casa;
      previa();
      cena.recusa();
      return;
    }
    frota.set(posto.navio, posto);
    larga();
    cena.poeNavio(posto);
    pegaProximo();
  }

  function gira(): void {
    if (atual() !== 'posicionar' || esperando) return;
    horiz = !horiz;
    previa();
  }

  botao('#girar').addEventListener('click', gira);
  botao('#sortear').addEventListener('click', () => {
    tiraTodos();
    frota = sorteiaFrota();
    // `atraso` em segundos: um navio cai depois do outro.
    FROTA.forEach(({ id }, k) => {
      const posto = frota.get(id);
      if (posto) cena.poeNavio(posto, { queda: true, atraso: k * 0.13 });
    });
    desenhaDoca();
  });
  botao('#limpar').addEventListener('click', () => {
    tiraTodos();
    pegaProximo();
  });
  prontoBotao.addEventListener('click', () => mostra('cartas'));
  comConfirmacao(
    botao('#posicionar-voltar'),
    'Sair da sala',
    () => {
      mostra('modo');
      pedidos.sair();
    },
    () => modo === 'duelo',
  );

  // ── Cartas ──────────────────────────────────────────────

  const baralho = CARTAS.map((dados) => {
    const b = novo('button', `poder poder--${TIPOS[dados.tipo].cor}`);
    b.type = 'button';
    montaCarta(b, dados);
    b.addEventListener('click', () => escolhe(dados.id));
    pega('#baralho').append(b);
    return { id: dados.id, b };
  });

  function desenhaBaralho(): void {
    for (const { id, b } of baralho) {
      b.setAttribute('aria-pressed', String(cartas.includes(id)));
      b.disabled = esperando;
    }
    const falta = 3 - cartas.length;
    sorteCartas.hidden = esperando; // abre espaço para o texto de espera
    cartasBotao.disabled = esperando || falta > 0;
    pega('#cartas-pronto span').textContent = esperando
      ? 'Esperando o rival…'
      : falta > 0
        ? `Falta${falta > 1 ? 'm' : ''} ${falta}`
        : 'À batalha';
  }

  /** Uma carta por tipo: a nova troca a do mesmo tipo. */
  function escolhe(id: IdCarta): void {
    if (esperando) return;
    if (cartas.includes(id)) cartas = cartas.filter((c) => c !== id);
    else {
      const tipo = carta(id).tipo;
      cartas = cartas.filter((c) => carta(c).tipo !== tipo);
      if (cartas.length === 3) cartas.shift();
      cartas.push(id);
    }
    desenhaBaralho();
  }

  sorteCartas.addEventListener('click', () => {
    const tipos = (Object.keys(TIPOS) as IdTipo[]).sort(() => Math.random() - 0.5).slice(0, 3);
    cartas = tipos.map((tipo) => {
      const doTipo = CARTAS.filter((c) => c.tipo === tipo);
      return doTipo[sorteio(doTipo.length)]!.id;
    });
    desenhaBaralho();
  });
  botao('#cartas-voltar').addEventListener('click', () => mostra('posicionar'));
  cartasBotao.addEventListener('click', () => {
    const postos = FROTA.flatMap((n) => frota.get(n.id) ?? []);
    if (postos.length < FROTA.length) return mostra('posicionar');
    // Segura o toque repetido até o maestro responder.
    if (performance.now() - enviado < 1500) return;
    enviado = performance.now();
    pedidos.pronto(postos, [...cartas]);
  });

  return {
    aponta,
    toca,
    gira,
    /** Começa uma partida nova: doca e baralho zerados. */
    zera(novoModo: Modo): void {
      tiraTodos();
      modo = novoModo;
      horiz = true;
      cartas = [];
      esperando = false;
      enviado = 0;
      desenhaBaralho();
      if (atual() === 'posicionar') pegaProximo();
      else desenhaDoca();
    },
    esperandoRival(sim: boolean): void {
      esperando = sim;
      enviado = 0;
      if (sim && naMao) larga();
      desenhaBaralho();
      if (!sim && !naMao && atual() === 'posicionar') pegaProximo();
      else desenhaDoca();
    },
    /** A tela mudou para `tela`. */
    entra(tela: Tela): void {
      if (tela === 'posicionar') {
        if (!esperando && !naMao) pegaProximo();
        else desenhaDoca();
      }
      if (tela === 'cartas') desenhaBaralho();
    },
    /** Saindo do posicionar: larga o que estiver na mão. */
    larga,
    /** De volta aos menus: a frota sai do mar. */
    descarta: tiraTodos,
  };
}
