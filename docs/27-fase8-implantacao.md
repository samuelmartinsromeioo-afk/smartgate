# Fase 8 — Implantação

> Vistoria, instalação, configuração, treinamento, homologação e operação
> assistida (§20). Fase anterior: [`10-fase7-seguranca.md`](10-fase7-seguranca.md)
> e o [relatório de homologação](11-homologacao.md).

Data: 2026-12-15.

---

## 1. A decisão que define a Fase 8

As fases 2 a 7 produziram software. **Esta fase produz, quase toda, documento e
ferramenta de campo** — e isso não é um rebaixamento da fase, é o que ela é.

O produto já funciona. O que decide se ele vai funcionar *num condomínio* não é
mais código: é a altura do poste, se a central do automatizador aceita comando
externo, se o porteiro entende a tela às 3h da manhã, e se alguém mediu o
reconhecimento antes de ligar a abertura automática.

Então a pergunta que organizou a fase foi: **o que um técnico que não participou
da construção precisa ter na mão para implantar isto sozinho?** §23 responde com
uma lista de 23 documentos e um critério duro — *"outro profissional consegue
manter o sistema só com essa documentação"*.

O que foi escrito aqui foi escrito contra esse critério, não para preencher uma
lista.

---

## 2. Três ferramentas novas

### 2.1 `diagnostico` — a tela que responde quase tudo

```bash
node apps/local/dist/main.js diagnostico
```

Existe porque o técnico em visita **não vai abrir o painel da nuvem pelo celular
com a internet do condomínio caída**. Ele quer uma tela no terminal, em
português, dizendo o que está de pé.

Mostra: se o servidor está inscrito, quando sincronizou, quantos eventos estão na
fila, se o relógio é confiável, disco e memória, as câmeras (e **se cada uma tem
segredo próprio**), os portões que subiram e os recusados, e os serviços
configurados.

É também a tela que se mostra ao síndico no fim da instalação.

### 2.2 Vigilância de recursos — o caso "disco cheio" do §19

Ficou pendente na Fase 7 e fecha aqui. `apps/local/src/recursos.ts` mede disco,
memória, carga e temperatura a cada 5 minutos e avisa **na mudança de gravidade**,
nunca a cada medição.

Dois degraus: **ATENÇÃO** abaixo de 15% de disco, **FALHA** abaixo de 5%. Os dois
viram evento, que vira aviso de prioridade alta para a gestão.

**Por que disco é o recurso que importa:** sem disco, o banco local não grava — e
o que não grava é a **fila de eventos**. O portão continua abrindo, a portaria
continua funcionando, e as passagens somem. É o pior tipo de defeito: tudo parece
certo e o histórico fica com buraco.

E o que o vigia **não** faz: parar o portão. Disco cheio não é motivo para trancar
morador do lado de fora. A decisão de acesso nem precisa de disco — ela roda
sobre o cache em memória. Perde-se o registro, e perder registro é melhor do que
prender gente na rua.

### 2.3 Medição do reconhecimento em campo — o que destrava o §24

```bash
node scripts/campo/medir.mjs modelo > medicao.csv
node scripts/campo/medir.mjs medir --sessao medicao.csv --api ... --condominio ... --token ...
```

O §19 exige medir, com a câmera no portão: leituras certas, erradas e não lidas;
acerto de cor; tempo de resposta; e **falsas autorizações, meta ZERO**. Sem esses
números, a abertura automática não pode ser ligada — e era o item que travava o
§24 inteiro.

A ferramenta não mede: quem mede é o carro passando. Ela faz a parte que erra
quando feita à mão — cruzar o que **realmente** passou (a planilha preenchida no
portão) com o que o **sistema** registrou, e fazer a conta.

**Por que planilha de papel e não formulário na tela:** no portão, com o carro em
movimento, dá para anotar uma linha. Não dá para preencher formulário no celular.

#### O caso que justifica a ferramenta

Numa prova com cinco passadas, ela apontou:

```
· 08:20 SDK4B91  esperado ABRIR, o sistema leu SDK4B9I e ABRIR — PLACA DIFERENTE DA QUE PASSOU
```

A câmera leu **I** no lugar de **1**, com 0,91 de confiança, e o portão abriu.
Numa lista de cinquenta linhas, nenhum humano vê isso. É exatamente a falsa
autorização que o §24 manda contar — e ela abre o portão para o carro errado
mesmo quando "a placa lida" tem direito de entrar.

A saída ainda quebra o desempenho **por condição** (clima, iluminação, tipo de
placa), que é o que aponta onde ajustar: ruim só à noite é iluminação; ruim só na
chuva é posição da câmera; falsa autorização com confiança alta é **limite
frouxo**.

### 2.4 Instalador do servidor local

```bash
node scripts/instalar-servidor-local.mjs conferir
node scripts/instalar-servidor-local.mjs instalar --banco ... --api ... --token ...
```

Três regras: **confere tudo antes de mexer em qualquer coisa** (falhar na metade
deixa a máquina num estado que ninguém sabe descrever), **diz o que vai fazer e
por quê em português**, e **é repetível** (rodar de novo numa instalação pela
metade continua de onde parou; nada apaga dado).

---

## 3. A documentação do §23

| # | Documento | Onde | Situação |
|---|---|---|---|
| 1 | Relatório de pesquisa | [`01`](01-pesquisa.md) | Fase 0 |
| 2 | Documento de arquitetura | [`02`](02-arquitetura.md) | Fase 1 |
| 3 | Diagrama de infraestrutura | [`28`](28-diagramas.md) | **Fase 8** |
| 4 | Diagrama de comunicação | [`28`](28-diagramas.md) | **Fase 8** |
| 5 | Diagrama elétrico | [`03` §2](03-equipamentos-e-infraestrutura.md) | Fase 1 — **conceitual, para profissional habilitado validar** |
| 6 | Diagramas de sequência | [`28`](28-diagramas.md) | **Fase 8** |
| 7 | Modelo de dados | [`02` §7](02-arquitetura.md) | Fase 1 |
| 8 | Documentação das APIs | [`29`](29-api.md) | **Fase 8** |
| 9 | Manual do superadministrador | [`17`](17-manual-do-superadministrador.md) | **Fase 8** |
| 10 | Manual do síndico e da administração | [`15`](15-manual-do-sindico.md) | **Fase 8** |
| 11 | Manual do porteiro | [`14`](14-manual-do-porteiro.md) | **Fase 8** |
| 12 | Manual do morador | [`16`](16-manual-do-morador.md) | **Fase 8** |
| 13 | Instalação do servidor local | [`13`](13-instalacao-servidor-local.md) | **Fase 8** |
| 14 | Manual de manutenção | [`19`](19-manutencao.md) | **Fase 8** |
| 15 | Contingência e emergência | [`21`](21-contingencia-e-emergencia.md) | **Fase 8** |
| 16 | Recuperação | [`24`](24-recuperacao.md) | **Fase 8** |
| 17 | Política de segurança | [`23`](23-politica-de-seguranca.md) | **Fase 8** |
| 18 | Privacidade e termos (rascunho) | [`22`](22-privacidade-e-termos.md) | **Fase 8** — rascunho, falta advogado |
| 19 | Plano de resposta a incidentes | [`25`](25-resposta-a-incidentes.md) | **Fase 8** |
| 20 | Inventário de equipamentos | [`18`](18-inventario-de-equipamentos.md) | **Fase 8** |
| 21 | Relatório de testes | [`11`](11-homologacao.md) | Fase 7 |
| 22 | Registro de versões | [`26`](26-versoes-e-atualizacao.md) | **Fase 8** |
| 23 | Plano de atualização | [`26`](26-versoes-e-atualizacao.md) | **Fase 8** |

Mais dois que o §23 não lista e a implantação exige:

| | Documento | Para quê |
|---|---|---|
| — | [Vistoria](12-vistoria.md) | Ficha preenchida no local, **antes** de comprar qualquer coisa |
| — | [Homologação em campo](20-homologacao-em-campo.md) | O roteiro do dia que fecha o §24 |

---

## 4. Como uma implantação acontece

| # | Etapa | Documento | Quem | Quanto dura |
|---|---|---|---|---|
| 1 | **Vistoria** | [`12`](12-vistoria.md) | Técnico + eletricista | Meio dia |
| 2 | Orçamento e compra | [`03`](03-equipamentos-e-infraestrutura.md) | Comercial | — |
| 3 | Instalação física | Eletricista e rede | Terceiros | 1–2 dias |
| 4 | **Servidor local** | [`13`](13-instalacao-servidor-local.md) | Técnico | Meio dia |
| 5 | Cadastro inicial | [`15`](15-manual-do-sindico.md) | Síndico | — |
| 6 | **Treinamento** | §5 aqui | Técnico | 2 h |
| 7 | **Homologação em campo** | [`20`](20-homologacao-em-campo.md) | Todos | 1–2 dias |
| 8 | **Operação assistida** | §6 aqui | Suporte | 30 dias |
| 9 | Operação normal | [`19`](19-manutencao.md) | Suporte | — |

**Entre 4 e 7, o condomínio opera em modo assistido:** a leitura acontece, a
decisão acontece, o evento é registrado, e a abertura passa pela portaria.
Ninguém fica sem entrar. É assim que se coleta medição de verdade sem apostar o
portão do condomínio em números que ainda não existem.

---

## 5. Treinamento

Duas horas, no local, com o sistema rodando. **Não é apresentação de slides** — é
cada pessoa fazendo na frente do instrutor.

### Porteiros (40 min, todos os turnos)

Material: [`14`](14-manual-do-porteiro.md), impresso, uma cópia por turno fixada
na guarita.

O porteiro tem de **fazer**, não ver:

1. entrar com a própria senha;
2. resolver um caso da fila (confirmar e negar, com motivo);
3. abrir pela aba Portões, escrevendo o motivo;
4. achar um visitante esperado;
5. bloquear e liberar uma placa;
6. **abrir na chave de emergência**.

> O item 6 é o mais importante do treinamento inteiro. Termine por ele, e diga
> com todas as letras: *"a chave continua sendo sua; nenhum sistema tira isso"*.

### Síndico e administração (40 min)

Material: [`15`](15-manual-do-sindico.md).

1. cadastrar unidade, morador e veículo;
2. aprovar um veículo pendente;
3. definir e revogar senha de portaria;
4. puxar o histórico e exportar;
5. ler a auditoria;
6. **desligar a abertura automática** pela configuração — e ver que o condomínio
   continua entrando, pela portaria.

### Moradores (assíncrono)

[`16`](16-manual-do-morador.md) por e-mail ou no mural, com o link do aplicativo.
Não se treina morador em sala — treina-se em uma página.

### Lista de presença

| Nome | Papel | Turno | Data | Assinatura |
|---|---|---|---|---|

---

## 6. Operação assistida — 30 dias

### Primeira semana

| Quando | O quê |
|---|---|
| Diário | Olhar o histórico inteiro: toda passagem que não abriu, e por quê |
| Diário | `diagnostico` em cada servidor local |
| Diário | Ligar para a portaria. **Perguntar, não esperar que liguem** |

**Desligar a abertura automática na hora se:** aparecer uma falsa autorização, a
fila da portaria encher sem parar, ou a leitura cair abaixo do medido.

### Semanas 2 a 4

| Quando | O quê |
|---|---|
| Dia sim, dia não | Histórico e alertas |
| Semanal | `diagnostico` |
| Semanal | Conversar com síndico e porteiro |
| Dia 30 | Repetir uma amostra de 15 passadas da medição |

### Passar para operação normal quando

- [ ] 30 dias sem falsa autorização
- [ ] a fila da portaria é rotina, não enchente
- [ ] o porteiro usa a tela sem consultar o manual
- [ ] o síndico cadastrou e aprovou veículo sozinho
- [ ] houve ao menos uma queda de internet e o condomínio nem percebeu
- [ ] backup verificado ao menos uma vez
- [ ] o inventário está preenchido e confere

---

## 7. O que NÃO está entregue

Honestamente, porque é a única forma de a lista servir.

| O quê | Por quê | Quando |
|---|---|---|
| **Nenhuma implantação real** | Não há condomínio piloto contratado. Todos os roteiros desta fase foram escritos e as ferramentas testadas, mas **nenhum deles foi percorrido num condomínio** | Primeiro piloto |
| **Bancada com a controladora comprada** | Depende do equipamento | Piloto |
| **Medição do reconhecimento** | Depende de câmera no portão. A ferramenta está pronta e provada contra caso conhecido | Piloto |
| **Teste de invasão por terceiro** | Precisa ser contratado (§19). Escopo em [`11`](11-homologacao.md) §7 | Antes de produção |
| **HTTPS** | Proxy reverso; `TRUST_PROXY` já existe. Sem ele, o push não funciona | Implantação |
| **Papel `sg_backup`** | Exige um comando de superusuário do Postgres, que é do operador | Operador |
| **Privacidade e termos revisados** | O rascunho descreve fielmente o software; a forma jurídica precisa de advogado | Antes do primeiro contrato |
| **Diagrama elétrico assinado** | O conceitual existe ([`03` §2](03-equipamentos-e-infraestrutura.md)); a assinatura é de profissional habilitado | Piloto |
| **Disco cheio provado de verdade** | O vigia está testado contra limites conhecidos, mas encher uma partição de verdade pede partição dedicada | Piloto |
| **RPO/RTO medidos** | São metas, não medição. O simulado de recuperação ([`24` §8](24-recuperacao.md)) produz o número | Após contratar o provedor |

**Nada disso é código faltando.** É mundo físico, contrato e terceiro.

---

## 8. O que esta fase mudou no software

Pouco, de propósito — mas o pouco importa.

| O quê | Por quê |
|---|---|
| `apps/local/src/recursos.ts` + vigia no agente | Fecha o caso "disco cheio" do §19, que a Fase 7 deixou pendente |
| Comando `diagnostico` | O técnico precisa ver o estado sem depender da nuvem |
| `scripts/campo/medir.mjs` | Sem ele, "medir o reconhecimento" é uma frase |
| `scripts/instalar-servidor-local.mjs` | §23 item 13 pede comandos prontos; um instalador é melhor do que uma lista de comandos |

---

## 9. Arquivos novos desta fase

| Arquivo | O que é |
|---|---|
| `apps/local/src/recursos.ts` | Disco, memória, carga e temperatura (§18) |
| `apps/local/src/recursos.test.ts` | A classificação de gravidade, que é o que acorda alguém às 3h |
| `scripts/campo/medir.mjs` | Medição do reconhecimento em campo |
| `scripts/instalar-servidor-local.mjs` | Instalação guiada do servidor local |
| `docs/12` a `docs/29` | A documentação do §23 (ver §3) |
