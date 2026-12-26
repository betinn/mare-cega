# Maré Cega

Batalha naval às cegas, à noite, num mar que brilha. Só web.
Um ou mais jogadores; quem joga sozinho enfrenta a Maré, a IA do jogo.

**Estado atual: só protótipo visual.** Serve para validar cores, animações e os modelos 3D.
Ainda não existe jogo de verdade nem back-end.

## Abrir o protótipo

Precisa só do Node.js (qualquer versão recente). Não há dependências para instalar nem build.

```
node servir.mjs
```

Depois abra <http://localhost:4173/>. Para usar outra porta: `node servir.mjs 5000`.

Abrir o `index.html` direto do disco não funciona: o navegador bloqueia os módulos e os modelos 3D fora de um servidor.

## O que tem aqui

| Pasta | Conteúdo |
| --- | --- |
| `design-system/` | Tokens (`tokens.css`), componentes (`componentes.css`), fontes e a vitrine (`index.html`). |
| `prototipo/` | Protótipo navegável: abertura, escolha de modo, sala, posicionamento, batalha, fim e o Estaleiro 3D. |
| `prototipo/modelos/` | Modelos 3D de terceiros e as licenças (`LICENCAS.md`). |
| `prototipo/vendor/three/` | three.js r170, copiado para o repositório (sem CDN). |
| `servir.mjs` | Servidor de arquivos estáticos para abrir o protótipo na máquina. |

## Como navegar

- **Zarpar** leva à escolha de modo; **Contra a Maré** leva ao posicionamento e à batalha.
- **Estaleiro 3D**, no topo, mostra cada modelo sozinho, com as animações.
- **Design system**, no topo, abre a vitrine de cores, tipo, forma, movimento e componentes.
- **Protótipo**, no topo, abre atalhos para pular direto para qualquer tela, disparar cada efeito, desligar o brilho e soltar a câmera.

## Cartas de poder

Depois de posicionar a frota, cada lado escolhe três cartas. Cada carta vale uma vez
por batalha e só uma pode ser jogada por turno. As de ataque e o Farol gastam o turno;
as outras não. O Casco reforçado é uma reação: o botão Defender (ou a barra de espaço)
aparece enquanto a bala adversária voa.

No painel de atalhos (tecla P) há dois botões para testar: "Todas as cartas na mão" e
"Maré joga uma carta". As regras e os dados das cartas estão em `prototipo/js/poderes.js`.

## O que é de mentira no protótipo

- A partida inteira roda no navegador, inclusive a frota e as jogadas da Maré. Isso é só para mostrar as animações.
  No jogo de verdade a frota adversária nunca chega ao navegador: o servidor guarda as duas frotas, valida cada tiro e só devolve o resultado.
- A sala de duelo é encenada: o código não conecta ninguém.
- Não há som.

## Licenças de terceiros

Modelos 3D em CC0 (Kenney e Quaternius), three.js em MIT e fontes em SIL OFL 1.1.
A lista completa, com a origem de cada arquivo, está em [`prototipo/modelos/LICENCAS.md`](prototipo/modelos/LICENCAS.md).
