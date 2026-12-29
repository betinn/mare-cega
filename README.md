# Maré Cega

Batalha naval às cegas, à noite, num mar que brilha. No navegador, no celular ou no computador:
<https://marecega.rascunhos.app>

Três modos: contra **a Maré**, a adversária do jogo, em três níveis; **duelo** entre duas pessoas, por link; e **Tempestade**, em tempo real, para até cinco.

Nos dois primeiros há dois jeitos de atirar, escolhidos ao abrir a partida: o **tiro clássico**, em que a bala cai na casa tocada, ou o **canhão**, em que a batalha inteira se vê do convés, em primeira pessoa: você mira, a bala faz a curva com o vento, a do adversário vem pela frente e o seu mar aparece num mini mapa.

## Regras

- Cada lado esconde 5 navios num mar de 10 × 10: galeão (5), fragata (4), corveta (3), escuna (3) e bote (2). Navios não se encostam.
- Antes da batalha, cada lado escolhe 3 cartas de poder, no máximo uma por tipo. Cada carta vale uma vez, e só uma por turno.
- Ataque e Farol gastam o turno. As outras não.
- Vence quem afundar os 5 primeiro.

| Tipo | Cartas |
| --- | --- |
| Ataque | Salva tripla, Bombardeio em linha, Arpão, Carga de profundidade |
| Defesa | Casco reforçado, Névoa, Isca |
| Informação | Sonar, Farol, Gaivota |
| Maré | Tentáculo, Ressaca |

## Tempestade

Cinco barcos, sem turno e sem cartas. O barco navega sozinho; você fica no canhão e atira para qualquer lado.

- Cinco tiros afundam. Cada um deixa o barco mais torto, mais fumacento e mais lento.
- A tempestade fecha o mar: do lado de fora, os raios castigam. A partida dura um minuto e meio.
- Vence o último a boiar. Quem afunda passa a soltar minas.
- Até 5 pessoas por link. Bots ocupam os lugares vagos e seguram o canhão de quem perde a conexão.

No computador, clique para prender a mira; clique ou espaço atira, botão direito ou L abre a luneta. No celular, arraste para mirar e segure Fogo.

## Sem trapaça

O servidor decide tudo: valida a frota, o turno, cada tiro e cada carta, e manda a cada lado só o que ele pode saber.
A frota adversária nunca chega ao navegador. A Maré joga com as mesmas mensagens que um jogador receberia.
No canhão o navegador manda só a mira e a força: o vento, a curva e a casa em que a bala cai são do servidor.
O contrato está em [`docs/protocolo.md`](docs/protocolo.md), e os testes de `servidor/tests/` conferem, carta por carta, o que cada lado recebe e o que não recebe.

## O que tem aqui

| Pasta | Conteúdo |
| --- | --- |
| `servidor/` | Servidor em Rust (axum e tokio), WebSocket, partidas só na memória. |
| `jogo/` | O jogo no navegador: TypeScript, Three.js e Vite. |
| `docs/protocolo.md` | O contrato entre os dois. |
| `design-system/` | Cores, fontes, componentes e a vitrine (`index.html`). |
| `prototipo/` | O protótipo visual que deu origem ao jogo. Abre com `node servir.mjs`. |

## Rodar na máquina

Precisa de Rust estável e Node.js 24.

```bash
cd servidor
cargo run
```

Em outro terminal:

```bash
cd jogo
npm install
npm run dev
```

Abra <http://localhost:5173>. Para um duelo, abra o link da sala em outra aba.

Testes do servidor: `cargo test`, em `servidor/`. Build do jogo: `npm run build`, em `jogo/`.

## Publicar

O deploy sai no merge para o `main` de um PR de branch `deploy/…`: o GitHub Actions testa, gera o binário e o site e envia o pacote.
O PR passa antes pelo workflow **testes**.

## Licenças de terceiros

Modelos 3D em CC0 (Kenney e Quaternius), three.js em MIT e fontes em SIL OFL 1.1.
A lista completa, com a origem de cada arquivo, está em [`jogo/public/modelos/LICENCAS.md`](jogo/public/modelos/LICENCAS.md).
