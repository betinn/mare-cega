// O que fica sobre os dois mares: placares, selo, diário, mão de cartas e defesa.

import type { LinhaFrota, Pedidos, Telas } from '../contratos';
import { FROTA, TIPOS, carta } from '../dados';
import type { IdCarta } from '../protocolo';
import { botao, comConfirmacao, novo, pega } from './dom';
import { montaCarta } from './carta';

type DaBatalha = Pick<Telas, 'frotas' | 'selo' | 'prazo' | 'mao' | 'dica' | 'defesa' | 'anota' | 'limpaDiario'>;

export function criaBatalha(pedidos: Pedidos) {
  const selo = pega('#selo-turno');
  const relogio = pega('#prazo');
  const diario = pega('#diario');
  const mao = pega('#mao');
  const dica = pega('#dica-carta');
  const gira = botao('#gira-carta');
  const defender = botao('#defender');

  let escolhida: IdCarta | null = null;
  let tique = 0;
  let janela = 0;
  let naMao = '';
  let botoes = new Map<IdCarta, HTMLButtonElement>();

  // ── Placares ────────────────────────────────────────────

  function linhaDaFrota(l: LinhaFrota, sua: boolean): HTMLLIElement {
    const { nome, n } = FROTA.find((f) => f.id === l.navio)!;
    const li = novo('li', l.afundado ? 'fundo' : '');
    const casco = novo('span', 'casco');
    const feridas = sua ? l.atingidas : 0;
    for (let k = 0; k < n; k++) casco.append(novo('i', k < feridas ? 'ferido' : ''));
    casco.setAttribute('role', 'img');
    casco.setAttribute(
      'aria-label',
      l.afundado ? `${nome} ao fundo` : sua ? `${nome}: ${feridas} de ${n} casas atingidas` : `${nome} à tona`,
    );
    li.append(casco, novo('span', 'nome', nome));
    return li;
  }

  // ── Defesa ──────────────────────────────────────────────

  function fechaDefesa(): void {
    clearTimeout(janela);
    defender.hidden = true;
    delete document.body.dataset.defesa;
  }

  function defende(): void {
    if (defender.hidden) return;
    fechaDefesa();
    pedidos.defender();
  }

  // ── Desistir e girar ────────────────────────────────────

  const desarma = comConfirmacao(botao('#desistir'), 'Confirmar', () => pedidos.desistir());
  gira.addEventListener('click', () => pedidos.girar());
  defender.addEventListener('click', defende);

  const telas: DaBatalha = {
    frotas(suas, rival, nomeRival, cartasRival) {
      pega('#frota-sua').replaceChildren(...suas.map((l) => linhaDaFrota(l, true)));
      pega('#frota-rival').replaceChildren(...rival.map((l) => linhaDaFrota(l, false)));
      pega('#nome-rival').textContent = nomeRival;
      const pips = pega('#pips-rival');
      pips.replaceChildren(...[0, 1, 2].map((k) => novo('i', k < cartasRival ? '' : 'usada')));
      pips.setAttribute('aria-label', `Cartas do rival: ${cartasRival}`);
    },

    selo(texto, cor) {
      selo.textContent = texto;
      selo.className = `mc-selo mc-selo--${cor} mc-selo--vivo`;
    },

    prazo(ms) {
      clearInterval(tique);
      relogio.hidden = ms === null;
      if (ms === null) return;
      const fim = performance.now() + ms;
      const conta = () => {
        const s = Math.max(0, Math.ceil((fim - performance.now()) / 1000));
        relogio.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
        relogio.classList.toggle('pouco', s <= 10);
        if (!s) clearInterval(tique);
      };
      conta();
      tique = window.setInterval(conta, 250);
    },

    mao(estado) {
      escolhida = estado.escolhida;
      const ids = estado.cartas.map((c) => c.id).join();
      if (ids !== naMao) {
        naMao = ids;
        botoes = new Map(
          estado.cartas.map(({ id }) => {
            const b = novo('button');
            b.type = 'button';
            montaCarta(b, carta(id));
            b.addEventListener('click', () => pedidos.carta(id));
            return [id, b];
          }),
        );
        mao.replaceChildren(...botoes.values());
      }
      for (const { id, usada } of estado.cartas) {
        const b = botoes.get(id)!;
        const travada = !usada && estado.travadas > 0;
        b.className = `poder poder--${TIPOS[carta(id).tipo].cor}`;
        b.classList.toggle('usada', usada);
        b.classList.toggle('travada', travada);
        b.classList.toggle('espera', !usada && !estado.liberada);
        b.disabled = usada;
        b.setAttribute('aria-pressed', String(estado.escolhida === id));
        const situacao = usada ? ', usada' : travada ? ', travada' : '';
        b.setAttribute('aria-label', `${carta(id).nome}${situacao}. ${carta(id).texto}`);
      }
      gira.hidden = escolhida !== 'linha';
    },

    dica(texto) {
      dica.textContent = texto;
    },

    defesa(ms) {
      fechaDefesa();
      if (ms <= 0) return;
      defender.style.setProperty('--janela', `${ms}ms`);
      void defender.offsetWidth;
      defender.hidden = false; // voltar a aparecer reinicia a barra
      document.body.dataset.defesa = '1';
      janela = window.setTimeout(fechaDefesa, ms);
    },

    anota(coord, texto, classe = '') {
      const li = novo('li', classe);
      li.append(novo('span', 'coord', coord), novo('span', '', texto));
      diario.prepend(li);
      while (diario.children.length > 3) diario.lastElementChild!.remove();
    },

    limpaDiario() {
      diario.replaceChildren();
    },
  };

  return {
    telas,
    defende,
    defendendo: (): boolean => !defender.hidden,
    /** R gira o Bombardeio em linha. */
    teclaGirar(): void {
      if (escolhida === 'linha') pedidos.girar();
    },
    sai(): void {
      fechaDefesa();
      telas.prazo(null);
      desarma();
    },
  };
}
