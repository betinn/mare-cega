// Atalhos de DOM usados pelas telas. Texto sempre por textContent.

export function pega<T extends Element = HTMLElement>(seletor: string): T {
  const achado = document.querySelector<T>(seletor);
  if (!achado) throw new Error(`Falta no HTML: ${seletor}`);
  return achado;
}

export const botao = (seletor: string): HTMLButtonElement => pega<HTMLButtonElement>(seletor);

export function novo<K extends keyof HTMLElementTagNameMap>(tag: K, classe = '', texto = ''): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (classe) el.className = classe;
  if (texto) el.textContent = texto;
  return el;
}

/**
 * Botão que pede um segundo toque antes de agir.
 * Devolve a função que desarma.
 */
export function comConfirmacao(
  alvo: HTMLButtonElement,
  armado: string,
  acao: () => void,
  precisa: () => boolean = () => true,
): () => void {
  const rotulo = alvo.querySelector('span') ?? alvo;
  const original = rotulo.textContent ?? '';
  let desde = 0;
  let timer = 0;
  const desarma = () => {
    clearTimeout(timer);
    desde = 0;
    alvo.classList.remove('armado');
    rotulo.textContent = original;
  };
  alvo.addEventListener('click', () => {
    if (!precisa()) return acao();
    if (!desde) {
      desde = performance.now();
      alvo.classList.add('armado');
      rotulo.textContent = armado;
      timer = window.setTimeout(desarma, 3500);
      return;
    }
    // Toque duplo sem querer não confirma.
    if (performance.now() - desde < 400) return;
    desarma();
    acao();
  });
  return desarma;
}
