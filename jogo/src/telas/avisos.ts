// A frase grande no meio da tela e o recado fixo sobre o rival ou a conexão.

import type { Telas } from '../contratos';
import { pega } from './dom';

export function criaAvisos(): Pick<Telas, 'aviso' | 'recado'> {
  const caixa = pega('#aviso');
  const titulo = pega('#aviso-texto');
  const sub = pega('#aviso-sub');
  const fixo = pega('#recado');
  let timer = 0;

  return {
    aviso(texto, { cor = '', sub: acima = '' } = {}) {
      // Perder ou afundar um navio fica mais tempo na tela.
      const demora = texto.includes('ao fundo') || texto.startsWith('Perdemos');
      caixa.className = `mc-aviso${cor ? ` mc-aviso--${cor}` : ''}`;
      titulo.textContent = texto;
      sub.textContent = acima;
      sub.className = `mc-rotulo mc-rotulo--${cor || 'plancton'}`;
      void caixa.offsetWidth; // reinicia a animação
      caixa.classList.add('mostra');
      caixa.classList.toggle('demora', demora);
      clearTimeout(timer);
      timer = window.setTimeout(() => caixa.classList.remove('mostra', 'demora'), demora ? 2800 : 1900);
    },
    recado(texto) {
      fixo.textContent = texto ?? '';
    },
  };
}
