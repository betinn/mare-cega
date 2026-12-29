# Protocolo cliente-servidor

Este arquivo é o contrato entre `servidor/` (Rust) e `jogo/` (TypeScript).
Os tipos do cliente estão em `jogo/src/protocolo.ts` e os do servidor em `servidor/src/protocolo.rs`.

## 1. Princípios

1. **O servidor decide tudo.** O navegador manda intenções; o servidor valida, resolve e avisa.
2. **Cada lado recebe a sua versão de cada mensagem.** Não existe mensagem "completa" que o cliente filtra.
3. **A frota adversária nunca sai do servidor**, nem no fim da partida. Só saem o resultado dos seus tiros, o navio que você já afundou e o que uma carta sua revela.
4. **O tempo não conta segredo.** Duração de voo e pausas dependem só do que o atirador já pode ver. Um tiro na névoa ou contra quem guarda o Casco reforçado leva o mesmo tempo que os outros.
5. **A Maré joga pelo mesmo cano.** A IA recebe as mesmas mensagens filtradas que um jogador receberia, e nada além.

## 2. Transporte

- WebSocket em `/ws`, um objeto JSON por quadro de texto, com o campo `t` dizendo o tipo.
- `GET /saude` responde `ok` e `GET /versao`, a versão. Em produção só o `/ws` é exposto.
- Limites do servidor:

| Limite | Valor |
| --- | --- |
| Tamanho da mensagem do cliente | 1 KB |
| Taxa | 10 mensagens por segundo, com folga de 20 |
| Primeira mensagem | até 10 s depois de conectar |
| Conexões por endereço | 12 |
| Salas criadas ou tentativas de entrar por endereço | 20 por minuto |
| Conexões e salas no total | 400 e 200, das quais 12 de Tempestade |

- Passar do tamanho ou da taxa, mandar JSON inválido, tipo ou campo desconhecido fecha a conexão.
- O servidor manda ping a cada 20 s e fecha se nada chega em 60 s.
- `Origin` diferente do site é recusado com 403.

## 3. Vocabulário

- **casa**: inteiro de 0 a 99, `linha * 10 + coluna`. `0` é A1, `9` é J1, `90` é A10.
- **quem**: `"voce"` ou `"rival"`, sempre do ponto de vista de quem recebe.
- **navio**: `galeao` (5), `fragata` (4), `corveta` (3), `escuna` (3), `bote` (2).
- **posto**: `{ navio, casa, horiz }`. `casa` é a ponta de menor índice; `horiz: true` cresce na coluna, `false` na linha.
- **carta**: `salva`, `linha`, `arpao`, `carga` (ataque); `casco`, `nevoa`, `isca` (defesa); `sonar`, `farol`, `gaivota` (informação); `tentaculo`, `ressaca` (maré).
- **ms**: em mensagem do servidor, o tempo até o servidor seguir em frente. A animação daquele evento precisa caber nele.
- **sala de canhão**: sala criada com `canhao: true`. Nela o tiro comum é mirado (`disparar`) e quem decide onde a bala cai é o servidor. A seção 9 tem as medidas.

## 4. Fases

`espera` (sala de duelo com um só) → `preparo` → `batalha` → `fim` → (revanche dos dois) → `preparo`

## 5. Do cliente para o servidor

| `t` | Campos | Quando vale | Regra |
| --- | --- | --- | --- |
| `criar` | `modo`: `mare`, `duelo` ou `tempestade` (seção 10); `nivel`: `calmaria`, `ressaca` ou `tormenta` (só em `mare`); `canhao`: `true` para sala de canhão (opcional) | primeira mensagem | cria a sala |
| `entrar` | `codigo` | primeira mensagem | sala de duelo em `espera` |
| `voltar` | `codigo`, `ficha` | primeira mensagem | retoma o lugar depois de queda ou recarga; a conexão antiga é fechada |
| `pronto` | `frota`: 5 postos; `cartas`: 3 | `preparo`, uma vez | frota completa, dentro do mar, sem navio encostado nem na diagonal; 3 cartas, no máximo uma por tipo |
| `atirar` | `casa` | sua vez, fora de sala de canhão | casa ainda não atirada |
| `disparar` | `giro`, `forca` | sua vez, em sala de canhão | `giro` em radianos, de -0,74 a 0,74 (0 aponta para o meio do mar rival, positivo vira para a coluna J); `forca` de 0 a 1 |
| `carta` | `carta` e a mira dela (abaixo) | sua vez | na mão, não usada, não travada, uma por turno |
| `defender` | `tiro` | enquanto o tiro do rival voa | ter `casco` livre e não travado; `tiro` é o número do voo atual |
| `desistir` | | `batalha` | derrota |
| `revanche` | | `fim` | quando os dois pedem, volta ao `preparo`; a Maré sempre aceita |
| `sair` | | sempre | larga a sala |

Mira das cartas:

| Carta | Campos | Validação |
| --- | --- | --- |
| `salva` | `casas`: 3 | distintas e não atiradas (menos de 3 livres: todas as livres) |
| `linha` | `casa`, `horiz` | `casa` é a ponta de menor índice; as 4 cabem no mar; pelo menos uma não atirada; as já atiradas são puladas |
| `arpao`, `carga` | `casa` | não atirada |
| `sonar` | `casa` | centro da área, com linha e coluna de 1 a 8 |
| `isca` | `casa` | do seu mar, sem navio e sem tiro |
| `farol`, `gaivota`, `nevoa`, `tentaculo`, `ressaca` | nenhum | |
| `casco` | | não se joga: use `defender` |

Campo a mais ou a menos é erro.

## 6. Do servidor para o cliente

### Sala

**`sala`** `{ codigo, ficha, modo, nivel, canhao }`: resposta a `criar`, `entrar` e `voltar`. `ficha` é o segredo que permite voltar ao lugar. `canhao: true` só vem em sala de canhão; em sala comum o campo não existe.
Nunca envia: a ficha do rival.

**`rival`** `{ estado, pronto, prazo_ms }`: `estado` é `esperando`, `presente`, `ausente` (caiu; perde o lugar em `prazo_ms`) ou `saiu`.
Nunca envia: frota nem cartas escolhidas; só se está pronto.

**`preparo`** `{ prazo_ms }`: hora de posicionar e escolher cartas. `prazo_ms` é nulo contra a Maré.

**`pronto`** `{}`: sua frota e suas cartas foram aceitas.

**`estado`** `{ fase, pronto, rival_presente, rival_pronto, batalha }`: retrato completo da sua visão, mandado depois de `sala` quando você volta (e na abertura da batalha). `batalha` é nulo fora de `batalha`:

| Campo | Conteúdo |
| --- | --- |
| `frota` | seus postos, cada um com `afundado` |
| `seu_mar` | `[{ casa, marca }]` com `agua`, `acerto`, `fundo` ou `isca` |
| `mar_rival` | `[{ casa, marca }]` com `agua`, `acerto`, `fundo`, `nevoa` ou `revelado` |
| `afundados_rival` | `[{ navio, casa, horiz }]` já anunciados a você |
| `cartas` | `[{ carta, usada }]`, as suas |
| `cartas_rival` | quantas o rival ainda tem |
| `isca` | a sua: `{ casa, mordida }` ou nulo |
| `pistas` | as mensagens `sonar`, `gaivota` e `carga` que você já recebeu das suas cartas |
| `vez` | igual à mensagem `vez`, ou nulo se há bala no ar ou animação em curso; nesse caso a `vez` chega em seguida |

Nunca envia: resultado preso na névoa (a casa vem como `nevoa`), isca do rival (vem como `acerto` ou nem vem), quais cartas o rival tem.

### Turno

**`vez`** `{ quem, tiros, arpao, carta_jogada, suas_travadas, rival_travadas, sua_nevoa, rival_nevoa, rodada, prazo_ms, motivo }`

Vem sempre que alguém pode agir, inclusive quando a vez continua com o mesmo lado. Só depois dela o cliente libera os controles.

- `tiros`: tiros que restam no turno (2 depois da Ressaca). `arpao`: tiros extras ainda possíveis.
- `suas_travadas`, `rival_travadas`: turnos que faltam para as cartas destravarem.
- `sua_nevoa`, `rival_nevoa`: turnos que faltam para cada névoa abrir.
- `prazo_ms`: só no duelo. Se acabar, a vez passa. Três seguidas e o lado perde.
- `motivo`: nulo ou `tempo`, quando a vez passou por tempo.
- `vento`: `{ x, z }`, só em sala de canhão. É o vento do próximo disparo, igual para os dois lados, cada um no seu mar: `x` empurra para a coluna J e `z` para a linha 10 do mar em que a bala cai. Muda um pouco depois de cada disparo.

### Tiro

**`voo`** `{ tiro, quem, casa, ms }`: a bala saiu; `quem` é o atirador. Vai igual aos dois. `ms` é a janela para `defender`.
Nunca envia: se há Casco reforçado do outro lado. A janela existe em todo tiro.

No disparo de canhão, `casa` é onde a bala vai cair, já decidido: nulo se for fora do mar. O atirador recebe também `bala` `{ giro, elev, vel, vento }`, o disparo como saiu de verdade, com o espalhamento do canhão e a rajada, para desenhar a mesma curva que o servidor calculou. O rival não recebe `bala`. Tiro de carta nunca tem `bala`.

**`tiro`** `{ tiro, quem, casa, resultado, navio, posto, ms }`: a bala caiu.

| O que aconteceu | Atirador recebe | Dono do mar recebe |
| --- | --- | --- |
| água | `agua` | `agua` |
| casco | `acerto`, `navio` nulo | `acerto` com `navio` |
| última casa do navio | `fundo` com `navio` e `posto` | `fundo` com `navio` e `posto` |
| Casco reforçado usado | `defendido` | `defendido` |
| isca | `acerto`, `navio` nulo (idêntico a um acerto) | `isca` |
| qualquer um dos três primeiros, com névoa | `nevoa`, `navio` e `posto` nulos | o resultado de verdade |

- Tiro `defendido` não conta como casa atirada: dá para atirar nela de novo. Não diz se havia navio.
- Só do canhão: `fora` (caiu fora do mar, `casa` nula) e `repetida` (caiu em casa já atirada). Os dois lados recebem igual. Nada muda no mar, o tiro está gasto e a sequência do Arpão acaba. Não dá para usar o Casco reforçado contra essas balas: `defender` volta `casa_invalida` e a carta fica.
- O tiro que acaba a batalha nunca é escondido.

**`isca_revelada`** `{ quem, casa, ms }`: a isca foi mordida e já caíram mais 2 tiros de quem mordeu. `quem` é o dono da isca. A casa vira água para o atirador. Tiro defendido não conta nesses 2, e no retrato do dono a casa também passa a `agua`.

**`nevoa_abriu`** `{ quem, tiros, cargas, ms }`: `quem` é o dono da névoa.

- Para o atirador, `tiros` é `[{ casa, resultado, navio, posto }]` na ordem dos tiros, e `cargas` é `[{ casa, cascos }]`.
- Vários tiros no mesmo navio afundado: só o último vem como `fundo`.
- Para o dono, os dois vêm vazios: ele já sabia.

### Cartas

**`carta`** `{ quem, carta, ms }`: uma carta foi jogada. O detalhe vem em seguida, na mensagem da própria carta.
Para o rival de quem jogou a isca, `carta` vem como `virada`.

| Carta | Quem jogou recebe | O outro recebe | O outro nunca recebe | Quem jogou nunca recebe |
| --- | --- | --- | --- | --- |
| Salva, Linha, Arpão | `voo` e `tiro` de cada bala | idem, na versão dele | as casas antes de cada voo | navio do acerto |
| Carga | mais **`carga`** `{ quem, casa, casas, cascos, ms }` | `carga` com `cascos` nulo | a leitura, já que não é dele | em qual braço está o casco; com névoa, `cascos` vem nulo até ela abrir |
| Casco | `tiro` com `defendido` | idem | que a carta existia antes disso | |
| Névoa | `vez` com `sua_nevoa: 2` | `vez` com `rival_nevoa: 2` | resultado, acerto ou afundamento até abrir | |
| Isca | **`isca`** `{ casa }` | só `carta` com `virada` | a casa, e que aquele `acerto` era falso | |
| Sonar | **`sonar`** `{ quem, casa, casas, achou, ms }` com `achou` | `sonar` com `achou` nulo | a resposta | quantos cascos, quais casas ou qual navio |
| Farol | **`farol`** `{ quem, casa, ms }` | igual | | qual navio é |
| Gaivota | **`gaivota`** `{ quem, casas, navio, ms }` | igual | | em qual das duas linhas está |
| Tentáculo | `vez` com `rival_travadas: 3` | `vez` com `suas_travadas: 3` | | quais cartas foram travadas |
| Ressaca | `vez` com `tiros: 2` | idem | | |

Regras finas:

- **Carga**: `casas` são os braços dentro do mar que ainda não tinham sido atirados. `cascos` conta navio só nelas. A isca não conta.
- **Sonar**: `achou` olha só casas ainda não atiradas. A isca não conta. As casas atiradas ficam fora de `casas`.
- **Farol**: casa de navio ainda não atirada nem revelada.
- **Gaivota**: faixa de 2 linhas ou colunas, no sentido do navio. O "maior vivo" é pelo que já foi anunciado a quem jogou: um navio afundado dentro da névoa ainda conta como vivo.
- **Arpão**: só `acerto` e `fundo` dão tiro extra. Na névoa não dá, porque isso contaria o resultado. A isca dá, porque não dar contaria que era isca.
- **Névoa e Tentáculo** contam turnos inteiros do rival. Um turno de Ressaca ou de Arpão conta como um.
- **Tentáculo** trava também o Casco reforçado.
- Ataque e Farol gastam o turno. As outras não.

### Fim e erros

Ao voltar numa sala em `fim`, a mensagem `fim` é repetida depois do `estado`.

**`fim`** `{ resultado, motivo, numeros }`: `resultado` é `vitoria` ou `derrota`; `motivo` é `frota`, `desistencia`, `abandono` ou `tempo`; `numeros` é `{ tiros, acertos, rodadas }`, só os seus.
Nunca envia: a posição da frota que sobrou.

**`revanche`** `{ quem }`: esse lado quer jogar de novo.

**`encerrada`** `{ motivo }`: a sala acabou (`saiu`, `tempo`, `outra_conexao`). A conexão fecha em seguida.

**`erro`** `{ codigo, texto }`: o pedido foi recusado e nada mudou.

| `codigo` | Sentido |
| --- | --- |
| `sala_nao_existe` | código errado, sala cheia ou já encerrada |
| `lotado` | limite de salas |
| `muitas_tentativas` | limite por endereço |
| `fora_de_hora` | não é sua vez ou não é a fase |
| `frota_invalida`, `cartas_invalidas` | recusa do `pronto` |
| `casa_invalida` | casa fora do mar, repetida ou proibida |
| `mira_invalida` | `giro` ou `forca` fora da faixa, ou que não é número |
| `carta_indisponivel` | não está na mão, já usada, travada ou segunda no turno |
| `tarde` | a janela de defesa fechou |

Na conexão que nunca entrou em sala, o servidor fecha depois do erro.

## 7. Tempos

| Evento | `ms` |
| --- | --- |
| `voo` de tiro único | 1700 |
| `voo` de disparo de canhão | o tempo de voo da bala, entre 1400 e 2400 |
| `voo` da Salva e da Linha | 1200 |
| `tiro` com `agua`, `defendido`, `nevoa`, `fora` ou `repetida` para o atirador | 1000 |
| `tiro` com `acerto` para o atirador (isca inclusive) | 1200 |
| `tiro` com `fundo` para o atirador | 3000 |
| `carta` | 1100 |
| `sonar`, `gaivota`, `farol`, `carga` | 1300 |
| `isca_revelada` | 900 |
| `nevoa_abriu` | 900 + 500 por tiro + 1500 por navio afundado |
| turno no duelo | 60 000 |
| preparo no duelo | 300 000 |
| lugar guardado depois de queda | 60 000 na batalha do duelo, 300 000 no resto |
| sala sem nenhum comando | 1 800 000 |

- O dono do mar recebe o mesmo `ms` do atirador, mesmo quando sabe mais.
- O servidor aceita `defender` até 150 ms depois do fim do voo, para compensar a rede. O `tiro` só sai depois disso.
- Quando chega um `voo` do rival, o cliente larga o que ainda estiver animando: a janela de defesa vem primeiro.

## 8. Sequências

Tiro comum: `voo` → `tiro` → (`isca_revelada`) → (`nevoa_abriu`) → `vez`

Disparo de canhão: `disparar` → `voo` (com `bala` para quem atirou) → `tiro` → (`isca_revelada`) → (`nevoa_abriu`) → `vez` (com o `vento` novo)

Salva: `carta` → `voo` → `tiro` → `voo` → `tiro` → `voo` → `tiro` → `vez`

Arpão com acerto: `carta` → `voo` → `tiro` → `vez` (mesmo lado, `arpao: 2`) → `atirar` …

Sonar: `carta` → `sonar` → `vez` (mesmo lado)

## 9. Canhão

Em sala de canhão o tiro comum sai de um canhão no convés. O navegador manda só para onde apontou e com que força. O servidor soma o vento, o espalhamento do canhão e a rajada, calcula a curva e decide a casa. As cartas de ataque (Salva, Linha, Arpão, Carga) continuam certeiras, na casa escolhida; os tiros extras do Arpão saem do canhão.

No navegador a batalha de canhão inteira se vê do convés, sem vista de cima: a força sobe o cano enquanto enche, a bala do rival vem de além do mar dele e o seu mar aparece num mini mapa. Nada disso muda as mensagens.

O mar rival ocupa de -5 a 5 em `x` (coluna A a J) e em `z` (linha 1 a 10), uma unidade por casa. O canhão fica em `(0, 1,55, 12,1)`, do lado da linha 10, e o cano tem 1,3.

| Medida | Valor |
| --- | --- |
| `forca` 0 a 1 | elevação de 22° a 40°, velocidade de 6,4 a 15,4 |
| Gravidade e arrasto | 9,8 e 0,28 (o arrasto puxa a bala para a velocidade do vento) |
| Passo da conta | 1/120 s, Euler semi-implícito, até 900 passos |
| Alcance sem vento | de 6,1 a 19,7 |
| Casa | `coluna = piso(x + 5)`, `linha = piso(z + 5)`; fora de 0 a 9, é `fora` |

A conta é a mesma em `servidor/src/canhao.rs` e em `jogo/src/cena/canhao/balistica.ts`. O navegador só a usa para desenhar: a prévia da mira (sem vento) e a curva da `bala` que o servidor mandou.

Vento e espalhamento por nível da Maré. No duelo vale o da `ressaca`.

| Nível | Vento | Espalhamento do giro e da pólvora |
| --- | --- | --- |
| `calmaria` | nenhum | 0,004 rad e 0,4% |
| `ressaca` | 1,6 a 4,4, sem rajada | 0,005 rad e 0,5% |
| `tormenta` | 4,2 a 7,4, com rajada de 0,55 | 0,007 rad e 0,7% |

A Maré também dispara: mira no meio da casa que escolheu, compensa o vento que recebeu na `vez` e treme a mão um pouco, mais na `calmaria` e menos na `tormenta`.

## 10. Tempestade

O modo em tempo real, para até 5 pessoas. Não usa turno, frota, carta nem vento, e as fases e mensagens são outras.
O servidor simula o mar 20 vezes por segundo e manda um retrato a cada 200 ms; tiros, golpes e minas vão na hora em que acontecem.
Tudo o que se vê é igual para todos: não há segredo a filtrar.

**Sala.** `criar` com `modo: "tempestade"`. Com `nivel`, é uma pessoa contra 4 bots e a partida larga na hora. Sem `nivel`, é uma sala com código e link, que larga quando alguém manda `comecar`. Bots ocupam os lugares vagos. Quem chega no meio assume o barco de um bot, de preferência um que ainda navega. Há no máximo 12 salas de Tempestade ao mesmo tempo; passou disso, `lotado`.

**Queda.** O lugar de quem caiu fica guardado por 90 s (45 s na espera) e um bot atira por ele. `voltar` com a ficha devolve o barco e o retrato completo. O cliente troca a conexão sozinho se passar 4 s sem mensagem durante a partida.

### Medidas

- **giro** e **rumo**: radianos no mundo. 0 aponta para z negativo, positivo vira para a direita.
- **k**: relógio da partida, em tiques de 50 ms.
- **barco**: `[x, z, rumo, velocidade, guinada]`. O navegador projeta a curva entre um retrato e outro.
- **olho**: `[x, z, raio]` do mar calmo.
- Mar calmo: raio 23. Fecha até 8 entre 10 s e 80 s depois da largada, e some entre 95 s e 115 s. Fora dele, um raio cai no barco 4 s depois e a cada 4,5 s.
- Barco: 5 de vida, um tiro tira 1. Anda a 1,7 por segundo e perde velocidade a cada golpe. O casco acertável tem 5 de comprimento e 1,9 de largura no meio.
- Canhão: eixo a 2,3 da água, qualquer `giro`, recarga de 2,4 s. `alcance` vai de 3,7 a 22,5 e o servidor escolhe elevação e pólvora pela tabela de tiro. A conta do voo é a da seção 9, sem vento.
- Mina: só de quem afundou. A primeira sai 6 s depois do naufrágio e as outras a cada 9 s. Arma em 1,5 s, dura 26 s, tira 1 de vida e estoura se levar um tiro. No máximo 4 no mar, dentro do mar calmo e a 3,6 de qualquer barco.

### Do cliente

| `t` | Campos | Regra |
| --- | --- | --- |
| `comecar` | | larga a partida na espera. Depois que ninguém mais navega entre as pessoas presentes, pede outra: larga quando todos pedirem ou em 10 s |
| `nome` | `nome` | até 12 letras, números e espaços; vazio volta ao padrão |
| `fogo` | `giro`, `alcance` | navegando, depois da largada, com o canhão carregado |
| `mina` | `x`, `z` | afundado, com a mina pronta |
| `sair` | | o barco volta a ser de bot |

### Do servidor

| `t` | Campos | Quando |
| --- | --- | --- |
| `sala` | `codigo`, `ficha`, `modo`, `nivel` | ao sentar |
| `saguao` | `fase` (`espera`, `batalha`, `fim`), `eu`, `lugares`: 5 de `{ nome, bot, presente, pronto }`, `prazo_ms` | a cada mudança de quem está na sala; `prazo_ms` conta para a próxima partida |
| `arena` | `eu`, `largada`, `naus`: `{ vida, lugar }`, `minas`, `k`, `olho`, `n`: 5 barcos | na largada, ao chegar no meio e ao voltar |
| `mar` | `k`, `olho`, `n` | 5 vezes por segundo |
| `bala` | `id`, `de`, `k`, `x`, `z`, `giro`, `elev`, `vel` | um tiro saiu; o navegador refaz o voo |
| `impacto` | `causa` (`bala`, `mina`, `raio`), `id`, `de`, `alvo`, `vida`, `x`, `y`, `z` | um barco foi ferido |
| `afundou` | `alvo`, `por`, `causa`, `lugar` | foi a pique; `lugar` é a colocação |
| `mina` | `id`, `de`, `x`, `z` | caiu no mar |
| `mina_fim` | `id`, `estouro` | estourou ou perdeu a validade |
| `podio` | `ordem`: `{ i, lugar, tiros, acertos, afundou }` | sobrou um |

Recusa: `erro` com `fora_de_hora`, `mira_invalida` ou `casa_invalida` (mina em lugar que não pode), sem efeito na partida.

## 11. Link da sala

`/#sala=CODIGO`. O código vai no fragmento, que o navegador não manda ao servidor de arquivos, então não aparece em log.
