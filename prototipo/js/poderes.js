// Cartas de poder: cada lado escolhe três antes da batalha e cada carta vale uma vez.
// Aqui ficam só os dados e as formas; o efeito e a animação estão em principal.js.
// No jogo de verdade tudo isto é resolvido no servidor.

export const TIPOS = {
  ataque: { nome: 'Ataque', cor: 'brasa' },
  defesa: { nome: 'Defesa', cor: 'plancton' },
  informacao: { nome: 'Informação', cor: 'lanterna' },
  mare: { nome: 'Maré', cor: 'medusa' },
};

// `gasta`: a carta ocupa o lugar do tiro do turno.
// `mira`: precisa escolher casa (no mar adversário, ou no seu quando `noSeu`).
export const CARTAS = [
  { id: 'salva', nome: 'Salva tripla', tipo: 'ataque', gasta: true, mira: true,
    texto: 'Três tiros no mesmo turno.', dica: 'Escolha três casas.',
    icone: '<circle cx="6" cy="16" r="3"/><circle cx="12" cy="8" r="3"/><circle cx="18" cy="16" r="3"/>' },
  { id: 'linha', nome: 'Bombardeio em linha', tipo: 'ataque', gasta: true, mira: true, gira: true,
    texto: 'Quatro casas seguidas, em linha ou coluna.', dica: 'Escolha onde cai. R gira.',
    icone: '<path d="M3 12h18"/><circle cx="4.5" cy="12" r="1.6"/><circle cx="9.5" cy="12" r="1.6"/><circle cx="14.5" cy="12" r="1.6"/><circle cx="19.5" cy="12" r="1.6"/>' },
  { id: 'arpao', nome: 'Arpão', tipo: 'ataque', gasta: true, mira: true,
    texto: 'Acertou, atira de novo. Até dois tiros extras.', dica: 'Escolha uma casa.',
    icone: '<path d="M4 20 18 6M12 5h7v7M4 20l3-8M4 20l8-3"/>' },
  { id: 'carga', nome: 'Carga de profundidade', tipo: 'ataque', gasta: true, mira: true,
    texto: 'Um tiro no centro e a conta de cascos na cruz em volta.', dica: 'Escolha o centro da cruz.',
    icone: '<path d="M12 3v18M3 12h18"/><circle cx="12" cy="12" r="3.2"/>' },
  { id: 'casco', nome: 'Casco reforçado', tipo: 'defesa', reacao: true,
    texto: 'Aperte Defender enquanto a bala voa. Anula o tiro.', dica: 'Fica guardada até você apertar Defender.',
    icone: '<path d="M12 3 20 6v6c0 5-3.4 8-8 9-4.6-1-8-4-8-9V6z"/>' },
  { id: 'nevoa', nome: 'Névoa', tipo: 'defesa',
    texto: 'Por dois turnos, o adversário não vê o resultado dos tiros dele.',
    icone: '<path d="M3 8h13M6 12h15M3 16h11M17 16h4"/>' },
  { id: 'isca', nome: 'Isca', tipo: 'defesa', mira: true, noSeu: true,
    texto: 'Um barril no seu mar. Quem atirar nele vê um acerto falso.', dica: 'Escolha uma casa vazia do seu mar.',
    icone: '<path d="M7 4h10l2 8-2 8H7l-2-8zM5.5 9h13M5.5 15h13"/>' },
  { id: 'sonar', nome: 'Sonar', tipo: 'informacao', mira: true,
    texto: 'Área de 3 × 3: diz se há navio ou não.', dica: 'Escolha o centro da área.',
    icone: '<circle cx="12" cy="12" r="2"/><path d="M6.5 17.5a8 8 0 0 1 0-11M17.5 6.5a8 8 0 0 1 0 11M3.5 20a12 12 0 0 1 0-16M20.5 4a12 12 0 0 1 0 16"/>' },
  { id: 'farol', nome: 'Farol', tipo: 'informacao', gasta: true,
    texto: 'Revela uma casa de navio adversário. Gasta o turno.',
    icone: '<path d="M9 21 10.5 9h3L15 21zM9.5 9V6h5v3M12 6V3M3 5l4 1.5M21 5l-4 1.5M3 10l4-.5M21 10l-4-.5"/>' },
  { id: 'gaivota', nome: 'Gaivota', tipo: 'informacao',
    texto: 'Mostra a faixa de duas linhas onde está o maior navio vivo.',
    icone: '<path d="M2 13c3-5 7-5 10-1 3-4 7-4 10 1M12 12v3"/>' },
  { id: 'tentaculo', nome: 'Tentáculo', tipo: 'mare',
    texto: 'Trava as cartas do adversário por três turnos.',
    icone: '<path d="M8 21c0-8 9-7 9-13a4 4 0 0 0-7.5-2M13 21c0-5 6-5 6-10"/><circle cx="9" cy="11" r=".8"/><circle cx="12" cy="14" r=".8"/>' },
  { id: 'ressaca', nome: 'Ressaca', tipo: 'mare',
    texto: 'Você atira duas vezes neste turno.',
    icone: '<path d="M2 15c3 0 3-6 7-6s3 6 6 6 3-4 7-4M2 20c3 0 4-2 7-2s4 2 7 2 4-2 6-2"/>' },
];

export const carta = (id) => CARTAS.find((c) => c.id === id);

const dentro = ([i, j]) => i >= 0 && j >= 0 && i < 10 && j < 10;
const aperta = (v, a, b) => Math.min(b, Math.max(a, v));

// Casas que a carta cobre quando a mira está em (i, j). A primeira é sempre a principal.
export function forma(id, i, j, horiz = true) {
  if (id === 'linha') {
    const i0 = horiz ? aperta(i - 1, 0, 6) : i;
    const j0 = horiz ? j : aperta(j - 1, 0, 6);
    return Array.from({ length: 4 }, (_, k) => [i0 + (horiz ? k : 0), j0 + (horiz ? 0 : k)]);
  }
  if (id === 'carga') return [[i, j], [i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]].filter(dentro);
  if (id === 'sonar') {
    const ci = aperta(i, 1, 8);
    const cj = aperta(j, 1, 8);
    const casas = [];
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) casas.push([ci + di, cj + dj]);
    return casas;
  }
  return [[i, j]];
}

// Faixa de duas linhas (ou colunas) no sentido do comprimento do navio.
export function faixa(navio) {
  const fixo = navio.horiz ? navio.j : navio.i;
  const outro = fixo === 0 ? 1 : fixo === 9 ? 8 : fixo + (Math.random() < 0.5 ? 1 : -1);
  const casas = [];
  for (const f of [fixo, outro]) for (let k = 0; k < 10; k++) casas.push(navio.horiz ? [k, f] : [f, k]);
  return casas;
}

// Sorteia `n` cartas, no máximo uma de cada tipo.
export function sorteiaCartas(n = 3, fora = []) {
  const mistura = (lista) => lista.sort(() => Math.random() - 0.5);
  const tipos = mistura(Object.keys(TIPOS));
  const ids = [];
  for (const tipo of tipos) {
    const doTipo = mistura(CARTAS.filter((c) => c.tipo === tipo && !fora.includes(c.id)));
    if (doTipo.length && ids.length < n) ids.push(doTipo[0].id);
  }
  return ids;
}
