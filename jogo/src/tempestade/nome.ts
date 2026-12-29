// O nome que aparece no barco, guardado neste navegador.

const CHAVE = 'mare-cega:nome';
export const NOME_MAX = 12;

export function nomeGuardado(): string {
  try {
    return (localStorage.getItem(CHAVE) ?? '').slice(0, NOME_MAX);
  } catch {
    return '';
  }
}

export function guardaNome(nome: string): void {
  try {
    if (nome) localStorage.setItem(CHAVE, nome);
    else localStorage.removeItem(CHAVE);
  } catch {
    // Sem armazenamento o nome só não fica para a próxima visita.
  }
}
