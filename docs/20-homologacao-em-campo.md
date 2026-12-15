# Homologação em campo — roteiro do dia

> O [relatório de homologação](11-homologacao.md) diz o que foi verificado em
> software. Este documento é o que falta: o que se faz **no condomínio, com o
> equipamento instalado**, para poder ligar a abertura automática.
>
> Enquanto este roteiro não estiver cumprido e assinado, **a abertura automática
> fica desligada** — é o que o §19 determina, e o software já se comporta assim:
> toda dúvida vai para a portaria.

---

## Como o sistema opera até aqui

Da instalação até a aprovação deste roteiro, o condomínio roda em **modo
assistido**: a leitura acontece, a decisão acontece, o evento é registrado — e
a abertura passa pela portaria. Ninguém fica sem entrar; o porteiro confirma.

É de propósito. É assim que se coleta medição de verdade sem apostar o portão
do condomínio em números que ainda não existem.

Para manter o condomínio assim durante a medição, deixe
`exigirDuasLeituras: true` na configuração (é o padrão) e **não** reduza os
limites de confiança. Com a segunda leitura exigida e os limites de fábrica, a
porta de saída da dúvida é sempre a portaria.

---

## Parte 1 — Bancada do portão com o equipamento real

**Meio dia de trabalho, com o eletricista junto.**

O mesmo roteiro de 41 passos que roda no CI contra um portão simulado roda
contra a controladora comprada:

```bash
node apps/local/dist/main.js simular-portao --real
```

O que se compara **não é "passou"**: é o relatório. O equipamento tem de
produzir os mesmos estados nas mesmas horas que o simulado. Divergência é
assunto, não detalhe.

### O que precisa passar

| Caso | Como provocar | O que tem de acontecer |
|---|---|---|
| Abertura normal | Comando pela portaria | Pulso sai, fim de curso confirma ABERTO |
| Fechamento normal | Deixar o ciclo correr | Fim de curso confirma FECHADO |
| Fotocélula interrompida | Pôr um objeto na frente | **O comando não sai**. Ocorrência registrada |
| Obstáculo no fechamento | Objeto no vão durante o fechamento | O portão reverte |
| Comando em estado incompatível | Mandar abrir com o portão já abrindo | `COMANDO_RECUSADO` com motivo |
| Sensor mudo | Desligar o fio do fim de curso | Vira FALHA; o comando trava |
| Perda da controladora | Tirar a rede dela | Portão vira indisponível; a decisão vai para a portaria |
| Volta da controladora | Religar | Estado é **redescoberto** antes de qualquer comando |
| Falta de energia | Desligar o disjuntor do automatizador | Portão vira FALHA, não "aberto" |
| Acionamento manual | Abrir na chave de emergência | Registrado como operação manual |

> **O caso que mais importa é o da fotocélula.** Se o comando sair com a
> fotocélula interrompida, pare tudo: a fiação está errada e o portão pode
> fechar em cima de alguém. Isso não é defeito de software, e não se contorna
> no software.

**Resultado:** anexe a saída do `simular-portao --real` a este documento.

---

## Parte 2 — Medição do reconhecimento

**Um dia inteiro, em pelo menos dois horários diferentes.** É a parte que
destrava o §24.

### Antes de começar

```bash
node scripts/campo/medir.mjs modelo > medicao.csv
```

Imprima. Leve prancheta, fita métrica e dois carros (um cadastrado e um que
**não** pode entrar).

### Como medir

Uma linha por passada. Preencha **na hora** — memória não serve para isto.

A coluna que faz este trabalho valer é a **`esperado`**: `ABRIR`, `NEGAR` ou
`PORTARIA`, segundo o cadastro. É ela que permite contar falsa autorização.

**Varie o que o §19 manda variar:**

| O quê | Pelo menos |
|---|---|
| Horário | manhã, tarde e noite |
| Clima | seco e, se der, chuva ou garoa |
| Distância | o ponto normal e um metro mais longe |
| Velocidade | parado, devagar (10 km/h) e "como o pessoal passa" (20–30) |
| Iluminação | dia, contraluz e noite |
| Ângulo | de frente e torto |
| Tipo de placa | Mercosul, antiga, moto e uma gasta/suja |

**Mínimo de 30 passadas.** Abaixo disso não dá para concluir nada, e a
ferramenta avisa isso.

Inclua de propósito:

- 3 a 5 passadas do carro que **não pode entrar** (esperado `NEGAR`)
- 2 passadas com a placa **suja ou molhada**
- 1 passada com **dois carros colados** (carona)
- 1 passada de **moto**

### Fazer a conta

```bash
node scripts/campo/medir.mjs medir \
  --sessao medicao.csv \
  --api https://api.seu-dominio \
  --condominio <uuid> \
  --token <token de acesso> \
  --salvar resultado.json
```

A ferramenta cruza cada passada anotada com o evento que o sistema registrou,
pelo horário, e conta: certas, erradas, não lidas, acerto de cor, e **falsas
autorizações**.

### O que reprova

| Critério | Limite |
|---|---|
| **Falsas autorizações** | **ZERO.** Uma só reprova |
| Passadas | ao menos 30 |
| Não lidas | até 10% (acima disso o portão vive chamando a portaria) |

> **O que é falsa autorização:** o sistema ABRIU para um carro que não devia
> passar. Vale quando o esperado era `NEGAR`, e vale também quando ele abriu
> tendo lido uma placa **diferente** da que passou — mesmo que aquela outra
> placa tivesse direito de entrar, quem entrou foi outro carro.
>
> É o caso sutil: `SDK4B9I` no lugar de `SDK4B91`, com 0,91 de confiança, e o
> portão abre. Olhando uma lista, ninguém vê. A ferramenta vê.

### Quando reprova

Não é o fim: é informação. A saída mostra o desempenho **por condição**, então
costuma apontar onde está o problema:

| O que a tabela mostra | O que costuma ser | O que fazer |
|---|---|---|
| Ruim só à noite | Iluminação ou IR | Ajustar IR, acrescentar luz |
| Ruim só com chuva | Posição da câmera | Abrigo, ou mudar o ângulo |
| Ruim só com placa antiga | Modelo de leitura | Medir mais, ajustar limites |
| Ruim com velocidade | Obturador, ou ponto de leitura | Reduzir exposição; lombada antes da câmera |
| Não lidas em qualquer condição | Enquadramento ou foco | Realinhar; medir a largura da placa em pixels |
| Falsa autorização com confiança alta | **O limite está frouxo** | Subir `limitesDeConfianca.alta` e medir de novo |

Ajustou? **Mede de novo, do zero.** Medição antiga com equipamento novo não
vale.

---

## Parte 3 — Fluxo completo, com gente

Meia hora, com o porteiro e o síndico presentes.

| # | O quê | Passou? |
|---|---|---|
| 1 | Morador chega, carro cadastrado → portão abre (assistido: porteiro confirma) | ( ) |
| 2 | Morador recebe o aviso no celular | ( ) |
| 3 | Síndico cadastra um veículo no painel e ele chega no servidor local em segundos | ( ) |
| 4 | Morador libera um visitante pelo aplicativo → **aparece na tela da portaria** | ( ) |
| 5 | O visitante chega e passa | ( ) |
| 6 | A liberação vence e o mesmo carro **não** passa mais | ( ) |
| 7 | Carro desconhecido → cai na fila da portaria | ( ) |
| 8 | Porteiro nega com motivo → fica no histórico com o nome dele | ( ) |
| 9 | Morador aciona emergência → viatura entra na janela | ( ) |
| 10 | Viatura **sem** emergência acionada → **não abre**, gera alerta | ( ) |
| 11 | **Tira a internet**: morador continua entrando, portaria continua funcionando | ( ) |
| 12 | Volta a internet: os eventos da queda chegam à nuvem, sem repetir | ( ) |
| 13 | Reinicia o servidor: volta sozinho e redescobre o estado do portão | ( ) |
| 14 | Abre na chave de emergência → registrado como operação manual | ( ) |

> O passo 11 é o que convence o síndico. Tire a internet na frente dele.

---

## Parte 4 — Backup restaurado

§18: "backup só conta depois de restaurado em teste".

```bash
node scripts/backup/backup.mjs verificar
```

Precisa do papel `sg_backup` com `BYPASSRLS`
([docs/10 §7](10-fase7-seguranca.md)). Sem ele, o `pg_dump` do usuário da
aplicação falha — e isso é o isolamento funcionando, não defeito.

| | Passou? |
|---|---|
| Backup gerado e cifrado | ( ) |
| Restaurado em banco descartável | ( ) |
| Contagens batem com a origem | ( ) |
| RLS e políticas vieram junto | ( ) |
| Uma placa do banco restaurado decifra | ( ) |
| Cópia levada para fora da máquina | ( ) |

---

## Parte 5 — Ligar a abertura automática

**Só depois de tudo acima.**

1. Confirme na saída da medição: `0` falsas autorizações.
2. Ajuste `limitesDeConfianca` com os números medidos, não com os de fábrica.
3. Comunique os moradores **antes** — o portão vai começar a abrir sozinho, e
   quem não souber vai achar que quebrou.
4. Acompanhe os primeiros **7 dias** olhando o histórico todo dia. Uma falsa
   autorização em operação é motivo para desligar na hora e medir de novo.

### Como desligar, se precisar

Pela configuração do condomínio, sem tocar no código:

```
exigirDuasLeituras: true      (volta a exigir câmera + servidor de acordo)
limitesDeConfianca.alta: 0.99 (praticamente tudo vira dúvida)
```

Em segundos o pacote chega ao servidor local e tudo volta a passar pela
portaria. **Nenhum morador fica sem entrar** — só passa a esperar o porteiro.

---

## Assinaturas

Só assine o que você viu acontecer.

| Parte | Data | Quem conferiu | De acordo |
|---|---|---|---|
| 1. Bancada do portão | | | |
| 2. Medição do reconhecimento | | | |
| 3. Fluxo completo | | | |
| 4. Backup restaurado | | | |
| 5. Abertura automática ligada | | | |

**Anexos obrigatórios:** saída do `simular-portao --real`, o `medicao.csv`
preenchido, o `resultado.json` da medição e a saída do `backup verificar`.

| Papel | Nome | Assinatura |
|---|---|---|
| Responsável técnico pelos equipamentos | | |
| Responsável pela infraestrutura | | |
| Administração do condomínio | | |
| Plataforma (SmartGate) | | |
