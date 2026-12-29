// As telas do jogo. Não sabem de rede nem de 3D: pedem ao maestro e mostram o que ele manda.
// O teclado é daqui: R gira, espaço defende e, no convés, dispara o canhão.

import type { Cena, Pedidos, Tela, Telas } from '../contratos';
import type { Casa } from '../protocolo';
import { criaAvisos } from './avisos';
import { criaBatalha } from './batalha';
import { criaCanhao } from './canhao';
import { criaFim } from './fim';
import { criaMenus } from './menus';
import { criaPreparo } from './preparo';
import { criaTelasTempestade } from './tempestade';

/** O ponteiro chega ao maestro; no posicionamento ele repassa por aqui. */
export interface Preparo {
  aponta(casa: Casa | null): void;
  toca(casa: Casa): void;
  gira(): void;
}

export function criaTelas(cena: Cena, pedidos: Pedidos): Telas & { preparo: Preparo } {
  let atual: Tela = 'carregando';
  let vitoria = false;
  const secoes = [...document.querySelectorAll<HTMLElement>('.tela')];

  const mostra = (tela: Tela): void => {
    if (tela === atual) return;
    const antes = atual;
    if (antes === 'posicionar') preparo.larga();
    if (antes === 'batalha') {
      batalha.sai();
      canhao.sai();
    }
    if (antes === 'tempestade') tempestade.sai();
    if (tela === 'tempestade') tempestade.entra();
    if (tela === 'abertura' || tela === 'modo' || tela === 'sala') preparo.descarta();
    atual = tela;
    document.body.dataset.tela = tela;
    document.body.dataset.mira = '0';
    for (const s of secoes) s.classList.toggle('ativa', s.dataset.tela === tela);
    // O foco não fica preso numa tela escondida.
    const foco = document.activeElement;
    if (foco instanceof HTMLElement && foco.closest('.tela:not(.ativa)')) foco.blur();
    // Aqui e não no maestro: abertura, modo e cartas trocam sem passar por ele.
    cena.mostra(tela, tela === 'fim' ? { vitoria } : undefined);
    preparo.entra(tela);
  };
  const agora = (): Tela => atual;

  const avisos = criaAvisos();
  const menus = criaMenus(pedidos, mostra, agora);
  const preparo = criaPreparo(cena, pedidos, mostra, agora);
  const batalha = criaBatalha(pedidos);
  const canhao = criaCanhao(cena, pedidos);
  const tempestade = criaTelasTempestade(cena, pedidos, agora);
  const fim = criaFim(pedidos, () => {
    mostra('modo');
    pedidos.sair();
  });

  let engoleEspaco = false;
  window.addEventListener('keydown', (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.target instanceof HTMLInputElement) return;
    if (document.querySelector('dialog[open]')) return;
    if (ev.key === ' ' && batalha.defendendo()) {
      ev.preventDefault();
      engoleEspaco = true;
      batalha.defende();
    } else if (atual === 'batalha' && canhao.tecla(ev, true)) {
      ev.preventDefault();
    } else if (tempestade.tecla(ev, true)) {
      ev.preventDefault();
    } else if (ev.key.toLowerCase() === 'r' && !ev.repeat) {
      if (atual === 'posicionar') preparo.gira();
      else if (atual === 'batalha') batalha.teclaGirar();
    }
  });
  // Sem isto o espaço também clicaria o botão que está com o foco.
  window.addEventListener('keyup', (ev) => {
    if (ev.key === ' ' && engoleEspaco) {
      ev.preventDefault();
      engoleEspaco = false;
    } else if (canhao.tecla(ev, false) || tempestade.tecla(ev, false)) {
      ev.preventDefault();
    }
  });

  return {
    ...avisos,
    ...menus,
    ...batalha.telas,
    // O convés só existe na tela da batalha.
    canhao: (estado) => canhao.telas.canhao(atual === 'batalha' ? estado : null),
    tempestade: tempestade.telas,
    mostra,
    get atual() {
      return atual;
    },
    novoPreparo(modo) {
      fim.revanche('livre');
      preparo.zera(modo);
    },
    esperandoRival: (sim) => preparo.esperandoRival(sim),
    fim(dados) {
      vitoria = dados.vitoria;
      fim.preenche(dados);
      if (atual === 'fim') cena.mostra('fim', { vitoria });
      else mostra('fim');
    },
    revanche: fim.revanche,
    preparo: { aponta: preparo.aponta, toca: preparo.toca, gira: preparo.gira },
  };
}
