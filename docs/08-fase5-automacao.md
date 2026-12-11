# Fase 5 — Automação e contingência

O que esta fase entrega: a decisão que a Fase 4 produzia agora **chega ao
portão**, e o condomínio continua funcionando quando algo falha — internet,
energia, controladora, câmera ou relógio.

Fica entregue também o **serviço de segunda leitura de verdade** (`fast-alpr`
com modelos ONNX), que na Fase 4 existia só como contrato.

---

## 1. Três regras que explicam o resto

**1. O software não mexe no motor.** Ele dá um PULSO curto na entrada de
comando da central do automatizador — o mesmo que um controle de portão faz.
Não existe no código "ligar motor", "abrir" nem "fechar": quem faz isso é a
central, com as proteções dela (fotocélula, antiesmagamento, reversão). O pulso
tem teto de 2 s no código, acima de qualquer configuração, e o driver é
obrigado a soltar o relé mesmo se a rede cair no meio.

**2. Estado é o que o equipamento diz, nunca o que o software espera.** Comando
enviado não é portão aberto. Enquanto o sensor de posição não se mexer, o
estado é `COMANDO_ENVIADO`; passado o prazo, vira `DESCONHECIDO` e fica
registrado que a abertura não foi confirmada. Em instalação **sem** sensor de
posição, o sistema nunca afirma que o portão abriu.

**3. Nenhum comando sai sem as verificações locais.** São treze, e nenhuma é
opinião: ou um sensor diz, ou o relógio diz, ou o pedido diz.

| Recusa | Quando |
|---|---|
| `EMERGENCIA_ACIONADA` | o dispositivo de emergência do portão está acionado |
| `CENTRAL_EM_FALHA` | a central sinaliza falha, ou o portão está em falha presa |
| `OPERACAO_MANUAL` | alguém está operando o portão à mão |
| `PORTAO_BLOQUEADO` | o portão foi bloqueado (só emergência passa) |
| `ABRE_PELO_LACO` | portão de saída livre: o software não comanda, só registra |
| `PEDIDO_REPETIDO` | este pedido de abertura já foi usado |
| `PEDIDO_VENCIDO` | o pedido passou da validade, ou veio do futuro |
| `BORDA_ACIONADA` | a borda de segurança está acionada |
| `OBSTRUCAO_NO_PORTAO` | a fotocélula está interrompida: há alguém no vão |
| `PORTAO_JA_ABERTO` | um pulso agora mandaria FECHAR |
| `COMANDO_EM_ANDAMENTO` | já há comando em curso, ou o portão está em movimento |
| `PULSO_MUITO_SEGUIDO` | o pulso anterior foi há pouco; a central precisa de intervalo |
| `PULSOS_DEMAIS` | estourou o teto por minuto — isso é defeito, não insistência |

---

## 2. Máquina de estados

Os dez estados do §10 do prompt mestre, na ordem de uma passagem:

```
FECHADO → VEICULO_DETECTADO → PLACA_EM_PROCESSAMENTO → AGUARDANDO_AUTORIZACAO
        → AGUARDANDO_PORTARIA → AUTORIZADO → COMANDO_ENVIADO
        → ABRINDO → ABERTO → FECHANDO → FECHADO
```

À parte: `BLOQUEADO`, `FALHA`, `MANUAL`, `EMERGENCIA`.

**Um estado a mais que o prompt não previa:** `DESCONHECIDO`. É consequência
direta da regra 2 — quando não há sensor de posição, ou ele ainda não falou
desde que o servidor subiu, o software não sabe onde o portão está, e dizer
"FECHADO" seria inventar. Nesse estado o portão aceita comando: instalação sem
sensor de posição é comum, e a decisão sobre o risco é de quem instala.

O estado **não é uma variável que vai mudando**: ele é calculado a cada sinal,
nesta ordem de precedência — emergência, falha, operação manual, bloqueio,
sensor de posição e, só no fim, o que o software sabe da passagem. Assim é
impossível o software "achar" que o portão está aberto enquanto o sensor diz
outra coisa.

Prazos que viram ocorrência registrada:

| Prazo | O que acontece ao estourar |
|---|---|
| comando sem o sensor se mexer | `ABERTURA_NAO_CONFIRMADA`; três seguidas = `FALHA` presa |
| abrindo ou fechando demais | `PORTAO_TRAVADO`, e o portão fica em `FALHA` presa |
| aberto demais | `PORTAO_ABERTO_DEMAIS` (alerta uma vez por episódio) |
| portaria sem responder | `PORTARIA_NAO_RESPONDEU`, e o caso sai da fila do portão |

Falha presa só sai com **pessoa e motivo** (`limparFalha`). Falha que se limpa
sozinha é falha que ninguém conserta.

---

## 3. Drivers de controladora

Mesma ideia da Fase 4 com as câmeras: uma interface nossa, um driver por
fabricante.

| Driver | Estado | Para quê |
|---|---|---|
| `simulada` | verificado | portão simulado com física (curso, temporizador da central, reversão na fotocélula). É o que permite testar a Fase 5 sem hardware |
| `rele-http` | verificado | contrato HTTP **nosso** para placa de relé de rede. Duas chamadas: `POST /pulso` e `GET /entradas` |
| `controlid` | **[NÃO VERIFICADO]** | Control iD (iDAccess / iDBox). A sequência de login e de `set_relay` vem da documentação pública e muda entre linhas e firmwares |

**Trava:** driver não verificado em bancada **não sobe**. O servidor local
recusa e explica o motivo, a menos que quem instala defina
`PERMITIR_CONTROLADORA_NAO_VERIFICADA=1`. É melhor o condomínio abrir na
portaria do que o software comandar equipamento cujo protocolo ninguém
conferiu.

Em todo driver, `null` num campo de sensor significa **este equipamento não tem
esse sensor** — nunca `false`. "Não tenho fotocélula" é diferente de "o vão
está livre", e o código nunca confunde os dois. No Control iD, dois sensores de
posição acionados ao mesmo tempo (defeito) resultam em posição `null`: nada é
afirmado.

---

## 4. Contingência

### Sem internet

Já valia desde a Fase 2 (pacote assinado em cache, fila de eventos). A Fase 5
acrescenta o que **pessoas** podem fazer no portão:

- **bloquear ou liberar uma placa** direto no servidor local (§11 do prompt).
  Toda ordem tem prazo (12 h por padrão, 72 h no máximo), quem mandou e por
  quê, e vira evento `operacao_manual` para a nuvem quando a internet voltar.
  Permissão sem validade é permissão esquecida;
- **bloquear um portão** para manutenção. O bloqueio fica no banco local, então
  sobrevive a falta de luz: portão bloqueado continua bloqueado depois de
  reiniciar;
- **registrar uma abertura feita à mão**, com motivo. O sistema não abriu nada
  aqui: ele está anotando o que uma pessoa fez.

Dois limites na ordem local, que são decisão de projeto:

- ela não vale para emergência confirmada nem para a saída — ninguém fica preso
  dentro do condomínio por uma ordem dada no portão;
- `LIBERAR` **não** desfaz bloqueio permanente do cadastro. Esse é decisão da
  gestão, registrada na nuvem; o conflito vai para a portaria com os dois
  motivos à vista.

### Relógio

A validade de um visitante é uma data, e sem internet o único relógio é o da
máquina. Relógio de PC erra: bateria velha devolve a data para 2000, NTP
malconfigurado puxa a hora para trás — e quem quisesse entrar com liberação
vencida só precisaria mexer na hora.

A defesa não depende de internet: guardamos o **maior instante já visto**. Se o
relógio aparecer atrás dele (com 60 s de folga para ajuste normal de NTP), ele
deixa de servir para conferir prazo, e o visitante passa a ir para a portaria
(`RELOGIO_SUSPEITO`). Morador não depende de prazo e continua normal. A
confiança volta quando a nuvem confirma contato — ou seja, quando existe fonte
de hora externa de novo.

### Reinício

Ao subir, o servidor registra a partida: versão do pacote, quantos eventos
ficaram na fila e há quanto tempo não fala com a nuvem. Dois cuidados:

- o portão parte de `DESCONHECIDO` e só assume estado quando o sensor fala;
- **nenhum comando é reenviado** na partida. Um pulso depois de reiniciar
  abriria o portão sem ninguém lá.

### Câmera e controladora que param de responder

Controladora muda (três leituras falhadas seguidas) deixa o portão **não
apto**, e a decisão passa a negar com `PORTAO_INDISPONIVEL`. O raciocínio: se
não dá para ler a fotocélula, não dá para afirmar que o vão está livre. Volta a
responder, volta a ser apto, e as duas transições viram evento
`estado_do_equipamento` com aviso de prioridade alta para a gestão.

---

## 5. O que vai para a nuvem (e o que não vai)

Uma passagem gera oito mudanças de estado. Mandar todas encheria a fila sem
ninguém olhar. Vai para a nuvem:

- tudo com gravidade acima de informativo (aviso e alerta);
- `COMANDO_ACEITO` — um por abertura, e é o que o histórico precisa;
- mudança de estado para `ABERTO`, `FALHA`, `BLOQUEADO`, `MANUAL` ou
  `EMERGENCIA`.

O resto fica no log local. Quem precisa de tudo ao vivo (a tela da portaria, na
Fase 6) escuta o ouvinte `aoOcorrer`, que recebe todas as ocorrências.

Na nuvem, ocorrência de **alerta** no portão, equipamento com problema e
operação manual viram notificação de prioridade alta para síndico,
administração e portaria.

**Privacidade:** nenhuma mensagem de ocorrência do portão contém placa — a
mesma regra da Fase 4, pelo mesmo motivo (mensagem é gravada em claro no
histórico e no evento bruto). A placa de uma ordem local viaja no campo
próprio, que a nuvem cifra e indexa cego. E o **motivo** digitado por uma
pessoa é recusado se parecer com uma placa, com explicação do porquê — é o
único lugar do sistema onde entra texto livre de gente.

---

## 6. Serviço de segunda leitura (o motor de verdade)

`servicos/reconhecimento/` — Python, processo separado, contrato HTTP.
Documentação completa no [README do serviço](../servicos/reconhecimento/README.md).

| Peça | Licença |
|---|---|
| fast-alpr 0.4.0 | MIT |
| open-image-models (detector YOLOv9, ONNX) | MIT |
| fast-plate-ocr (OCR, ONNX) | MIT |
| onnxruntime | MIT |
| opencv-python-headless | Apache 2.0 |

Licenças conferidas em 2026-12-10 nos metadados dos pacotes instalados: nenhuma
cobra, nenhuma impede uso comercial, nenhuma obriga abrir o nosso código. Os
pesos (cerca de 11 MB) são baixados na primeira execução e ficam fora do git.

Medido nesta máquina: **4 s** para carregar os modelos e **15 ms** por leitura
em CPU comum.

Três decisões do serviço:

1. **`placaDaCamera` nunca volta na resposta.** Ela vai no pedido só para o log
   do serviço, para dar para medir depois o quanto as duas leituras concordam.
   Um serviço que devolvesse a placa da câmera fabricaria concordância, e a
   segunda opinião deixaria de existir.
2. **A confiança é a do elo mais fraco:** o menor valor entre a confiança do
   detector (*isto é uma placa?*) e a do caractere pior lido — a mesma regra do
   `packages/reconhecimento`.
3. **Cor e tipo de veículo voltam `null`,** porque estes modelos leem placa e
   nada mais. A decisão trata ausência como ausência, em vez de palpite.

Segurança do serviço, porque ele recebe uma referência de imagem pela rede:
caminho só dentro da pasta autorizada (subir de pasta é recusado com 403), URL
só de máquina na lista de câmeras, teto de 8 MB e prazo de 2 s na busca, token
`Bearer` quando configurado, e localhost por padrão.

---

## 7. O que foi testado

| Onde | O que |
|---|---|
| `packages/portao` | 33 testes: precedência dos sinais, as treze recusas, prazos, falha presa, trilha completa de uma passagem, e a trava de privacidade das mensagens |
| `packages/drivers` | 17 testes: física do portão simulado (incluindo reversão na fotocélula), contrato do relé HTTP e o driver Control iD |
| `packages/regras` | 9 testes novos: ordem local, conflito com bloqueio permanente, emergência por cima da ordem, saída livre e relógio suspeito |
| `apps/local` | 21 testes: runtime do portão (pulso, saúde da controladora, filtro do que vai para a nuvem, tradução da decisão), validação das ordens locais e o roteiro de bancada |
| `servicos/reconhecimento` | 23 testes: travas de onde a imagem pode vir, token, regra da confiança e leitura de ponta a ponta de uma placa sintética pelos modelos ONNX |
| `scripts/e2e/verifica-fase5.ts` | 55 verificações com HTTP de verdade: da câmera ao pulso, obstrução, controladora muda, central que não obedece, bloqueio que sobrevive a reinício, ordens na portaria, relógio, avisos na nuvem e LGPD |

### Roteiro de bancada

`node apps/local/dist/main.js simular-portao` roda os **41 passos** do roteiro
de bancada contra o portão simulado, com relógio simulado, e imprime o
relatório passo a passo (segundo, estado, ocorrências). Ele cobre passagem
normal, obstrução, borda, insistência, falha da central, operação manual,
bloqueio com emergência por cima, dispositivo de emergência e controladora
muda.

O mesmo roteiro serve na bancada de verdade, apontando para a controladora
comprada: o que se compara é o relatório — o equipamento tem que produzir os
mesmos estados nas mesmas horas.

---

## 8. O que NÃO está entregue (depende do mundo físico)

Isto é honesto e importante: a Fase 5 do prompt mestre pede "validar na bancada
antes do local", e bancada é hardware.

1. **O teste de bancada em si.** Falta: fonte, placa de relé (ou a
   controladora Control iD), um automatizador ou um relé com lâmpada no lugar
   dele, e sensores de fim de curso. Com isso em mãos, o roteiro já existe e o
   relatório sai comparável.
2. **Confirmação do driver Control iD.** Os nomes de endpoint, de ação e de
   parâmetro precisam ser conferidos no manual do equipamento comprado. Até
   então ele não sobe sem a variável de ambiente que assume o risco.
3. **Qual entrada é qual sensor** em cada instalação: isso sai da vistoria e
   vira `dados-locais/portoes.json`.
4. **Taxa de acerto do reconhecimento com a câmera comprada**, de dia, à noite
   com infravermelho e com placa suja. O serviço funciona de ponta a ponta com
   imagem sintética; o número real é medição no local (Fase 7).
5. **Nobreak e internet reserva (4G)** dimensionados pela carga real — docs/03
   trata do que avaliar. O software não afirma em lugar nenhum que o sistema
   funciona sem energia.

---

## 9. Comandos novos no servidor local

```bash
# Bancada, sem hardware e sem banco:
node apps/local/dist/main.js simular-portao

# Contingência (funciona com a internet fora):
node apps/local/dist/main.js bloquear-placa --placa ABC1D23 --quem sindico-1 --motivo "veiculo de terceiro" --horas 12
node apps/local/dist/main.js liberar-placa  --placa ABC1D23 --quem porteiro-1 --motivo "mudanca do 302"
node apps/local/dist/main.js revogar-placa  --placa ABC1D23 --quem sindico-1 --motivo "desfazendo"
node apps/local/dist/main.js ordens-locais
node apps/local/dist/main.js bloquear-portao --portao unico --quem sindico-1 --motivo "manutencao do trilho"
node apps/local/dist/main.js liberar-portao  --portao unico --quem sindico-1 --motivo "manutencao concluida"
node apps/local/dist/main.js registrar-manual --portao unico --quem porteiro-1 --motivo "falta de energia"
```

A fiação dos portões fica em `dados-locais/portoes.json` (driver, endereço,
saída de relé, qual entrada é qual sensor). Os **limites** (duração do pulso,
intervalos, prazos) são política e vêm da nuvem, no pacote. Os **segredos** das
controladoras ficam em variáveis de ambiente, nomeadas pelo campo `segredoEm`
do arquivo.

---

## 10. Onde a Fase 6 encaixa

- a tela da portaria escuta `aoOcorrer` (todas as ocorrências do portão) e
  `aoDecidir` (as decisões), e ganha o botão de abrir chamando
  `Portoes.abrir(portaoId, 'PORTARIA', { quem })`;
- bloquear/liberar placa e portão já existem como mecanismo e como evento; o
  que falta é a tela e a API local que a serve;
- `PORTARIA_NAO_RESPONDEU` já marca o caso que ninguém atendeu, que é o que a
  tela precisa para destacar a fila.
