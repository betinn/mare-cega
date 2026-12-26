// Ponto de entrada: monta a cena, as telas, a rede e o maestro. O estilo vem do index.html.
import { criaMaestro } from './batalha';
import { criaCena } from './cena';
import { criaRede } from './rede';
import { criaTelas } from './telas';

const canvas = document.querySelector<HTMLCanvasElement>('#cena')!;
const cena = criaCena(canvas);
const maestro = criaMaestro(cena, criaRede());
const telas = criaTelas(cena, maestro.pedidos);
maestro.liga(telas);

cena
  .carrega((k) => telas.carregando(k))
  .then(() => maestro.comeca())
  .catch((erro: unknown) => {
    console.error(erro);
    const rotulo = document.querySelector('#carregando .mc-rotulo');
    if (rotulo) rotulo.textContent = 'Não deu para içar as velas. Recarregue a página.';
  });
