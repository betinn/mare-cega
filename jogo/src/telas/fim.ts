// Fim de batalha e revanche.

import type { DadosFim, Pedidos, Telas } from '../contratos';
import { botao, pega } from './dom';

function texto({ vitoria, motivo, modo }: DadosFim): string {
  const rival = modo === 'mare' ? 'A Maré' : 'O rival';
  switch (motivo) {
    case 'frota':
      return vitoria
        ? `A frota ${modo === 'mare' ? 'da Maré' : 'adversária'} dorme no fundo. O mar é seu até a próxima lua.`
        : `${rival} levou seus cinco navios. O mar sempre volta; você também pode.`;
    case 'desistencia':
      return vitoria ? `${rival} desistiu. O mar é seu.` : 'Você desistiu. O mar sempre volta; você também pode.';
    case 'abandono':
      return vitoria ? `${rival} saiu da batalha. O mar é seu.` : 'Você ficou fora tempo demais e perdeu a batalha.';
    case 'tempo':
      return vitoria ? `${rival} deixou o tempo acabar. O mar é seu.` : 'Seu tempo acabou três vezes seguidas.';
  }
}

export function criaFim(pedidos: Pedidos, sair: () => void) {
  const revanche = botao('#revanche');
  revanche.addEventListener('click', () => pedidos.revanche());
  botao('#trocar').addEventListener('click', sair);

  const estadoRevanche: Telas['revanche'] = (estado) => {
    pega('#revanche span').textContent = {
      livre: 'Revanche',
      esperando: 'Esperando o rival…',
      chamado: 'Aceitar revanche',
      impossivel: 'Rival saiu',
    }[estado];
    revanche.disabled = estado === 'esperando' || estado === 'impossivel';
    revanche.classList.toggle('chamado', estado === 'chamado');
  };

  return {
    revanche: estadoRevanche,
    preenche(dados: DadosFim): void {
      const { vitoria, numeros } = dados;
      document.body.dataset.fim = vitoria ? 'vitoria' : 'derrota';
      const rotulo = pega('#fim-rotulo');
      rotulo.textContent = vitoria ? 'Fim da batalha · vitória' : 'Fim da batalha · derrota';
      rotulo.className = `mc-rotulo ${vitoria ? 'mc-rotulo--plancton' : 'mc-rotulo--medusa'}`;
      pega('#fim-titulo').textContent = vitoria ? 'Maré baixa' : 'Maré cheia';
      pega('#fim-texto').textContent = texto(dados);
      pega('#st-tiros').textContent = String(numeros.tiros);
      pega('#st-acertos').textContent = String(numeros.acertos);
      pega('#st-pontaria').textContent = `${numeros.tiros ? Math.round((numeros.acertos / numeros.tiros) * 100) : 0}%`;
      pega('#st-rodadas').textContent = String(numeros.rodadas);
    },
  };
}
