// Miolo de uma carta de poder, usado no baralho e na mão.

import { TIPOS, type Carta } from '../dados';
import { novo } from './dom';

const SVG = 'http://www.w3.org/2000/svg';

export function montaCarta(alvo: HTMLElement, dados: Carta): void {
  const desenho = document.createElementNS(SVG, 'svg');
  desenho.setAttribute('viewBox', '0 0 24 24');
  desenho.setAttribute('aria-hidden', 'true');
  desenho.innerHTML = dados.icone; // dado fixo do cliente, nunca do servidor
  const custo = dados.reacao ? 'reação' : dados.gasta ? 'gasta o turno' : 'não gasta o turno';
  alvo.title = dados.texto;
  alvo.append(
    desenho,
    novo('span', 'tipo', TIPOS[dados.tipo].nome),
    novo('span', 'nome', dados.nome),
    novo('span', 'texto', dados.texto),
    novo('span', 'custo', custo),
  );
}
