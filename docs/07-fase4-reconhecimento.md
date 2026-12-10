# Fase 4 — Reconhecimento

Como a placa sai da câmera e chega à decisão, o que o sistema faz quando a
leitura é ruim, e o que ele nunca faz.

---

## 1. O caminho de uma passagem

```mermaid
flowchart LR
  CAM["Câmera LPR<br/>(evento de placa)"] --> REC["Receptor HTTP<br/>apps/local/src/receptor.ts"]
  REC --> DRV["Driver do fabricante<br/>packages/drivers"]
  DRV --> MONT["Montador de passagens<br/>packages/reconhecimento"]
  MONT -->|imagem do melhor quadro| MOTOR["Serviço de reconhecimento<br/>(2ª leitura)"]
  MOTOR --> VIG
  MONT --> VIG["Vigia de fraude"]
  VIG --> DEC["Decisão<br/>packages/regras"]
  DEC --> EV["Evento na fila → nuvem"]
  DEC --> OUV["Ouvinte: portão (Fase 5)<br/>e tela da portaria (Fase 6)"]
```

Três palavras, usadas no código com este sentido exato:

| Palavra | O que é |
|---|---|
| **quadro** | uma captura: um evento de placa da câmera. Um carro entrando rende de 3 a 30 |
| **presença** | quadros seguidos do mesmo veículo, ainda chegando |
| **passagem** | a presença fechada. **Uma decisão por passagem**, nunca uma por quadro |

Uma passagem fecha quando: para de chegar quadro (silêncio, 1,5 s), estoura a
duração máxima (6 s), ou aparece **outro** veículo no mesmo portão. Ao
desligar o servidor, o que estava aberto fecha: nenhum veículo fica sem
registro.

## 2. O que nunca acontece

- **Caractere parecido não é trocado.** `O`/`0`, `I`/`1`, `B`/`8`: uma leitura
  com letra onde deveria haver número é inválida e vai para a portaria.
  Corrigir para conceder acesso é exatamente como a placa do vizinho abriria o
  portão. A única conversão aceita é a oficial do formato antigo para o
  Mercosul (`ABC1234` → `ABC1C34`), que é determinística e é a mesma placa.
- **Confiança não é inventada.** Câmera que não informa confiança gera leitura
  de confiança **zero** (faixa baixa). Nada de "deve ser uns 90%".
- **Juntar quadros não melhora a leitura.** A confiança da passagem é a média
  dos dois melhores quadros da placa vencedora — nunca passa do melhor quadro.
- **Divergência não vira maioria.** Dois quadros que leem placas diferentes
  geram dúvida; se diferem só em caractere ambíguo, a suspeita é **maior**
  (placa adulterada ou encoberta), não menor.
- **Suspeita não nega acesso.** Carona, placa em dois portões e tentativas
  repetidas levam o caso a uma pessoa. Negar automático por suspeita prenderia
  o morador do lado de fora, e a regra de ouro diz o contrário.
- **Mensagem de motivo não contém placa.** Ela é gravada em texto claro no
  histórico e no evento bruto, e placa só pode andar cifrada (§4). Há um teste
  só para isso: `packages/reconhecimento/src/privacidade.test.ts`.

## 3. Qualidade da captura

Cada quadro é avaliado antes de valer como leitura. O que a câmera **não**
informa não vira motivo: métrica ausente é ignorada, não penalizada.

| Código | Quando | O que acontece |
|---|---|---|
| `SEM_PLACA` | veículo na imagem, nenhuma placa legível | a passagem existe e vai para a portaria |
| `PLACA_INCOMPLETA` | menos de 7 caracteres | suspeita de placa encoberta; portaria |
| `FORMATO_INVALIDO` | fora do padrão brasileiro | portaria, sem "consertar" nada |
| `PLACA_PEQUENA` | placa com menos de 90 px de largura | dúvida (câmera longe ou mal apontada) |
| `IMAGEM_SEM_NITIDEZ` | nitidez abaixo do limite | dúvida (chuva, sujeira, movimento) |
| `CONFIANCA_AUSENTE` | a câmera não informou confiança | confiança zero |
| `CARACTERE_DUVIDOSO` | um caractere com confiança baixa | a leitura vale o **pior** caractere dela |

Um quadro ilegível **não é descartado**: ele prova que um veículo esteve no
portão. Só são descartados o evento repetido da câmera (`EVENTO_DUPLICADO`), a
mesma placa lida de novo logo depois (`LEITURA_REPETIDA`, carro parado na
frente da câmera) e o excesso de quadros numa passagem (`QUADROS_DEMAIS`).
Cada descarte vira um evento `reconhecimento` — é com eles que se mede se a
câmera está mal posicionada.

## 4. Confiança, em três faixas

Como na Fase 1: **alta** segue para a autorização, **intermediária** pede
confirmação da portaria, **baixa** não abre automaticamente. Os limites
(padrão 0,90 e 0,70) são configuráveis por condomínio e só valem de verdade
depois de medidos no local, à noite e na chuva (docs/01 §3).

A confiança do OCR **não** é a probabilidade de o veículo ser legítimo: ela
mede a leitura, não o direito de entrar.

## 5. Duas leituras

A leitura principal é a da **própria câmera**; a segunda vem do serviço de
reconhecimento, a partir da imagem do melhor quadro. Com
`exigirDuasLeituras` (padrão), o portão só abre sozinho quando as duas
concordam.

O serviço é um processo separado (Python + ONNX no plano da Fase 1), atrás de
um contrato nosso (`packages/drivers/src/motor/contrato.ts`):

```
POST {RECONHECIMENTO_URL}/ler
{ "imagem": "<url ou caminho>", "placaDaCamera": "ABC1D23" }
200 { "placa": "ABC1D23", "confianca": 0.93, "cor": "prata", "motor": "..." }
```

- prazo curto (800 ms): ninguém espera atrás do portão;
- depois de falhas seguidas, o cliente para de tentar por 30 s;
- a placa da câmera vai no pedido **só para o log** do serviço: se o motor a
  devolvesse de volta, a segunda opinião seria falsa;
- serviço fora do ar = segunda leitura indisponível = dúvida, não bloqueio.

**O motor em si não entra nesta fase.** `fast-alpr` e os pesos do modelo são
download de terceiros com licença ainda não verificada (docs/01 §3): depende
da sua autorização. Até então, tudo o que está acima roda e é testado com o
simulador e com um serviço de mentira no teste ponta a ponta.

## 6. Cor e categoria

- Cada fabricante escreve do seu jeito (`silver`, `prata`, `PRATA METÁLICO`):
  tudo é traduzido para nove cores.
- **Com infravermelho, ou cena escura, a cor não decide.** Ela é registrada e
  marcada como não confiável. Quem decide são os outros fatores; se não
  bastarem, o caso vai para a portaria (§8 do prompt mestre).
- Categoria (carro, moto, utilitário, caminhão, ônibus) é mais estável e
  entra na comparação com o cadastro. Marca e modelo ficam informativos na v1.

## 7. Fraude

| Código | O que é | Resposta |
|---|---|---|
| `POSSIVEL_CARONA` | outro veículo no mesmo portão em menos de 4 s | portaria |
| `PLACA_EM_DOIS_PORTOES` | a mesma placa indo para o **mesmo lado** em dois portões em menos de 1 min | portaria |
| `TENTATIVAS_REPETIDAS` | 3 tentativas sem sucesso da mesma placa em 5 min | portaria + aviso de prioridade alta |
| `VERIFICACAO_REFORCADA` | depois do alerta, 15 min sem abrir sozinho | portaria |
| `AMBIGUIDADE_ENTRE_QUADROS` | leituras que diferem só em caractere confundível | portaria + aviso |

Sair por um portão e entrar por outro **não** é alerta: é o carro circulando.
O que é impossível é a mesma placa entrando (ou saindo) por dois portões quase
ao mesmo tempo.

"Entrou duas vezes sem sair" continua na regra de acesso, que já guarda o
último sentido de cada placa.

## 8. Captura: câmeras e drivers

A câmera avisa o servidor local por HTTP. O receptor é a única porta de
entrada do mundo externo no servidor local, e trata tudo como não confiável:

- só `POST /camera/<driver>/<camera>` e `GET /saude`;
- segredo obrigatório (`Authorization: Bearer`, mínimo 32 caracteres, vindo de
  `CAMERAS_TOKEN`), comparado em tempo constante;
- corpo com teto de 64 KB, lido em pedaços;
- **portão e sentido vêm da nossa configuração**, nunca do corpo recebido:
  senão a câmera escolheria por qual portão o carro entrou;
- 600 eventos por minuto por câmera; o excedente é recusado com 429;
- responde 202 e decide depois: a câmera não espera a decisão.

| Driver | Situação |
|---|---|
| `generico` | **nosso contrato**, testado ponta a ponta. Alvo do simulador e de qualquer integração que a gente escreva |
| `hikvision` | evento ANPR por HTTP Listening (JSON). **NÃO VERIFICADO**: nomes de campo variam com modelo e firmware, e alguns mandam XML em multipart. Confirmar na bancada (Fase 5) |

Intelbras fica para a bancada: o formato do evento HTTP não está publicado e
depende da documentação que o suporte envia (docs/01 §5).

As câmeras instaladas ficam em `dados-locais/cameras.json` (informação de
vistoria, não segredo):

```json
[
  { "nome": "cam-entrada", "driver": "generico", "portaoId": null, "sentido": "ENTRADA" },
  { "nome": "cam-saida", "driver": "hikvision", "portaoId": null, "sentido": "SAIDA", "infravermelhoSempre": true }
]
```

## 9. Simulador

Sem hardware, um cenário é um arquivo JSON com quadros e o tempo entre eles. O
que o arquivo não diz vale o caso fácil (dia claro, placa nítida): cada
cenário descreve só o que é difícil nele.

```bash
npm run build
node --env-file=.env apps/local/dist/main.js simular-cenario apps/local/cenarios/noite-chuva.json
```

Os cenários de `apps/local/cenarios/` também **são testes**: o mesmo arquivo
que se roda na mão para conferir uma instalação é verificado no CI
(`apps/local/src/cenario.test.ts`).

| Cenário | O que ele prova |
|---|---|
| `dia-claro` | linha de base: uma passagem, confiança alta, cor confiável |
| `noite-chuva` | cor não decide; a confiança cai da faixa alta |
| `placa-encoberta` | nada é adivinhado; o porteiro vê o motivo |
| `ambiguidade` | diferença entre quadros é indício, não erro a corrigir |
| `carona` | duas passagens; a segunda com alerta |
| `leitura-repetida` | carro parado gera **uma** decisão |
| `dois-portoes` | a mesma placa em dois portões vira alerta |
| `viatura` | a passagem chega marcada; quem decide é a regra |

O comando `simular-leitura` da Fase 3 continua existindo, para testar a
decisão sem passar pelo reconhecimento.

## 10. Configuração (vem da nuvem, no pacote)

Em `configuracao.reconhecimento`, ajustável por condomínio pela gestão:

| Campo | Padrão | Para quê |
|---|---|---|
| `larguraMinimaDaPlacaPx` | 90 | abaixo disso, a leitura não é confiável |
| `nitidezMinima` | 0,35 | chuva, sujeira, movimento |
| `confiancaMinimaDoCaractere` | 0,5 | caractere duvidoso |
| `luminanciaMinimaParaCor` | 0,25 | abaixo disso, a cor não decide |
| `silencioDaPassagemMs` | 1500 | quando a passagem fecha |
| `duracaoMaximaDaPassagemMs` | 6000 | teto, para carro parado não prender a decisão |
| `quadrosMaximosPorPassagem` | 60 | defesa de memória |
| `leituraRepetidaMs` | 30000 | mesma placa, mesmo portão: é o mesmo carro |
| `caronaMs` | 4000 | janela da carona |
| `doisPortoesMs` | 60000 | janela dos dois portões |
| `tentativasAntesDeAlertar` | 3 | insistência |
| `janelaDeTentativasMs` | 300000 | em quanto tempo |
| `verificacaoReforcadaMs` | 900000 | quanto tempo sem abrir sozinho depois do alerta |

Valor fora da faixa é recusado pela API: configuração inválida não chega ao
portão. Troca de limites só entra quando não há passagem em andamento —
trocar no meio perderia quadros.

## 11. Testes

- `npm test`: 256 testes de unidade, dos quais 112 novos nesta fase (qualidade,
  cor, consenso, passagem, fraude, privacidade das mensagens, drivers de
  câmera, receptor HTTP, cliente da segunda leitura, cenários).
- `npm run e2e`: 41 verificações novas (`scripts/e2e/verifica-fase4.ts`), com
  HTTP de verdade da câmera até o histórico na nuvem: três quadros virando uma
  decisão, segredo do receptor, placa encoberta, ambiguidade, noite com
  infravermelho, carona, dois portões, divergência entre câmera e servidor,
  serviço de reconhecimento fora do ar, leitura repetida, driver Hikvision,
  avisos à gestão, nenhuma placa legível no evento bruto e encerramento
  ordenado.

## 12. O que ficou para as próximas fases

- **Fase 5:** comando físico ao portão a partir do ouvinte de decisões; estado
  real do portão (hoje o reconhecimento assume apto); medição de bancada dos
  limites com a câmera comprada; confirmação do driver Hikvision e do driver
  Intelbras.
- **Fase 6:** tela da portaria mostrando a passagem com a imagem e os motivos;
  aviso de câmera muda (nenhum evento por muito tempo); ajuste dos limites
  pela interface.
- **Depende de autorização sua:** baixar `fast-alpr` e os pesos do modelo
  (licença não verificada) e subir o serviço da segunda leitura de verdade.
