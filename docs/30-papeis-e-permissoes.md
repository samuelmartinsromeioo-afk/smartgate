# Quem pode o quê — e como nasce um condomínio

> Este documento existe para responder duas perguntas sem você precisar abrir o
> código: **o que cada papel consegue fazer** e **qual é o caminho de um
> condomínio novo**, da conta vazia até o portão abrindo sozinho no local.
>
> Os manuais [14](14-manual-do-porteiro.md), [15](15-manual-do-sindico.md),
> [16](16-manual-do-morador.md) e [17](17-manual-do-superadministrador.md)
> ensinam **a usar** cada tela. Este aqui é o mapa por cima deles: o que o
> sistema **deixa** e o que **não deixa**, com a linha entre o administrador da
> plataforma e o síndico desenhada com cuidado, porque é a linha que mais
> confunde.

---

## 1. A regra que explica o resto

Guarde esta frase e metade das dúvidas se resolve sozinha:

> **O administrador da plataforma governa os condomínios. O síndico governa o
> que acontece dentro do dele. Nenhum dos dois entra no território do outro.**

Isso não é só combinado: é aplicado pela API. O administrador da plataforma
recebe **403** ao tentar ler as unidades de um condomínio — e isso não é um bug,
é o desenho. Ele cria o condomínio e entrega a chave; o que acontece lá dentro é
da gestão.

---

## 2. Os seis papéis, em uma tabela

| Papel | Onde vale | O que é | Segundo fator |
|---|---|---|---|
| `SUPERADMIN` | Plataforma (sem condomínio) | **O administrador geral.** Cria condomínios, o primeiro usuário de cada um, e cadastra os servidores locais | **Obrigatório** |
| `SUPORTE` | Plataforma (sem condomínio) | Suporte técnico: enxerga a plataforma, sem os poderes de criação | **Obrigatório** |
| `ADMIN_CONDOMINIO` | Um condomínio | Administração do condomínio | **Obrigatório** |
| `SINDICO` | Um condomínio | **O síndico.** Cadastro, aprovação, configuração, auditoria | **Obrigatório** |
| `PORTEIRO` | Um condomínio | Opera a tela da guarita; decide os casos duvidosos | Não |
| `MORADOR` | Uma ou mais unidades | Os próprios veículos, visitantes e histórico | Não |

### O convite por link, e o que ele custa

O síndico manda um link no grupo; quem abre, preenche e **já é morador**. É o
caminho padrão (`aprovacaoDeMorador: AUTOMATICA`), porque é o que o condomínio
quer na prática.

Vale saber o que isso significa, porque não é óbvio:

> **Morador libera visitante, e liberar visitante abre o portão para uma placa
> que ele escolhe.** Então quem tiver o link tem, na prática, um jeito de abrir
> o portão. Link de WhatsApp é reencaminhado, fica no celular de quem já se
> mudou, e vai parar em grupo de prédio vizinho.

O que segura isso **não é confiar em quem recebeu**, são três coisas, e todas
estão no produto:

| Proteção | Como funciona |
|---|---|
| **Prazo** | O link vale 30 dias por padrão. Quem quiser eterno escolhe isso explicitamente |
| **Número de usos** | O síndico pode dizer "este link serve para 12 pessoas" |
| **Aviso a cada entrada** | O síndico recebe "entrou um morador novo" com a unidade. Entrada silenciosa é o que faz um vazamento passar semanas despercebido |

E a saída, quando algo der errado: **gerar um convite novo** derruba o anterior
na hora, e **desligar o morador** tira o acesso dele.

Condomínio que prefira conferir pessoa por pessoa troca para
`aprovacaoDeMorador: SINDICO` e volta a ter fila — a tela de aprovação continua
lá, inteira.

### O estado que fica entre "tem conta" e "é morador"

Desde o autocadastro existe um terceiro estado, e ele é o mais importante de
entender:

| Estado | Tem papel? | O que consegue fazer |
|---|---|---|
| Conta criada, e-mail não confirmado | não | Nada além de confirmar o e-mail |
| E-mail confirmado, sem pedido | não | Digitar o código de um condomínio |
| **Pedido pendente** | **não** | **Nada.** Carro, visitante e histórico respondem 403 |
| Pedido aprovado | `MORADOR` | A própria unidade |
| Pedido recusado | não | Ler o motivo e pedir de novo |

O pedido pendente mora em tabela própria (`pedidos_de_cadastro`), e **não** como
morador inativo nem papel "pendente". A razão é de segurança: sem papel, o 403
vem da trava que já existe em toda rota de condomínio. Se o pedido concedesse
algum papel, cada rota futura precisaria lembrar de conferir — e uma delas vai
esquecer.

A pessoa pode ter mais de um papel, inclusive em condomínios diferentes. Uma
síndica que também fica na guarita aparece uma vez só na lista da portaria, com
os dois papéis.

> **Sobre o segundo fator:** os quatro papéis de gestão e plataforma **têm** de
> usar aplicativo autenticador — é a decisão da Fase 1, e não há exceção por
> papel. Em desenvolvimento há uma dispensa por conta
> (`MFA_DISPENSADO_PARA`), descrita no [README](../README.md) e na
> [Fase 7 §7.5](10-fase7-seguranca.md); em produção a API **não sobe** com ela
> preenchida.

---

## 3. O administrador da plataforma (`SUPERADMIN`)

É a conta de maior alcance do sistema. Entrando com ela, o painel abre em
**Plataforma** — outro menu, não o do condomínio.

### O que só ele faz

| Ação | Onde, no painel | Rota |
|---|---|---|
| Ver todos os condomínios de relance | Plataforma → Visão geral | `GET /plataforma/visao-geral` |
| **Criar condomínio** | Plataforma → Condomínios → Novo | `POST /plataforma/condominios` |
| **Criar o primeiro usuário da gestão** de um condomínio | Condomínio → Usuários → Novo | `POST /plataforma/condominios/:id/usuarios` |
| **Cadastrar servidor local** e gerar o token de instalação | Condomínio → Servidores locais | `POST /plataforma/condominios/:id/servidores-locais` |
| **Cadastrar os portões do contrato** (nome, sentido, se abre pelo laço) e ver o id de cada um | Plataforma → Condomínios → escolha o condomínio → Portões do contrato | `GET/POST /plataforma/condominios/:id/portoes` |
| Revogar um servidor local (a conexão cai na hora) | Plataforma → Visão geral → clique no nome do condomínio → **revogar** | `POST /plataforma/servidores-locais/:id/revogar` |
| Renomear ou desligar um portão | Condomínio → Portões do contrato | `PATCH /plataforma/condominios/:id/portoes/:portaoId` |
| Suspender ou desativar um condomínio | Plataforma → Condomínios | `PATCH /plataforma/condominios/:id` |
| Auditoria da plataforma | Plataforma → Auditoria | `GET /plataforma/auditoria` |
| **Alterar as regras de um condomínio**, com a origem do pedido | Condomínio → Regras deste condomínio | `PUT /plataforma/condominios/:id/configuracao` |
| Dar vaga extra a uma unidade | Condomínio → Regras | `PATCH /plataforma/condominios/:id/unidades/:unidadeId` |
| Rodar manutenção à mão (retenção, avisos, push, vigilância) | — | `POST /plataforma/manutencao/...` |

A "visão geral" é a tela de saber se algum condomínio ficou **mudo**: ela mostra,
por condomínio, se o servidor local está conectado, quando sincronizou pela
última vez e qual versão do pacote de cadastros ele aplicou.

### O que ele deliberadamente NÃO faz

Isto é a parte que surpreende, então está aqui com o resultado real:

| Tentativa | Resposta |
|---|---|
| Listar as unidades de um condomínio | `403 SEM_PERMISSAO` — "Você não tem acesso a este condomínio" |
| Cadastrar um veículo num condomínio | `403` |
| Ver o histórico de passagens | `403` |

> **Portão é a exceção, e de propósito.** Portão não é cadastro do condomínio:
> é a instalação que vocês fizeram lá (câmera, controladora, fiação) e entra no
> contrato. Por isso quem cadastra é a plataforma, pela rota dela
> (`/plataforma/condominios/:id/portoes`), e o síndico só vê a lista. Ler
> portões não fere a regra de cima: é nome, sentido e se abre pelo laço — sem
> morador, placa ou passagem.

O painel sabe disso: em **Condomínios → Instalar e administrar**, o botão "Abrir
o painel deste condomínio" **só aparece se você tiver papel lá**. Sem papel, no
lugar dele fica a explicação — antes o botão aparecia para todo mundo e levava a
uma tela de erro.

As rotas de condomínio exigem papel **naquele** condomínio, e o administrador da
plataforma não tem nenhum. Ele **não lê placa, não vê morador, não vê quem
entrou e a que horas**. Se quiser entrar no cadastro de um condomínio, precisa
que a gestão lhe dê um papel lá — e esse ato fica na auditoria.

É menor privilégio aplicado a quem é dono da plataforma, e é o que permite olhar
um cliente nos olhos e dizer que a empresa não lê a movimentação do prédio dele.

### Suspender um condomínio não fecha o portão

`SUSPENSO` para a **sincronização**: o condomínio deixa de receber pacote novo de
cadastros. O portão continua abrindo com o último pacote que o servidor local já
tem. Nenhum estado da plataforma tranca ninguém do lado de fora — morador preso
no portão por causa de inadimplência não acontece aqui.

---

## 4. O síndico (`SINDICO`)

Governa o cadastro e a política do condomínio. Tudo o que ele faz que mexe em
cadastro **sobe a versão dos cadastros**, e o servidor local recebe o pacote novo
em seguida — é assim que uma decisão na nuvem vira comportamento no portão.

### O que ele faz

| Assunto | O que pode | Rota |
|---|---|---|
| **Pedidos de cadastro** | Aprovar (corrigindo o apartamento, se a pessoa errou) ou recusar com motivo | `POST /condominios/:id/pedidos/:id/aprovar` · `/recusar` |
| **Código do condomínio** | Ver, gerar outro (o anterior cai na hora) e fechar os pedidos | `GET/POST /condominios/:id/codigo-de-entrada` |
| **Unidades e blocos** | Criar, inativar, anotar observações, **limite de carros da unidade** | `POST/PATCH /condominios/:id/unidades` |
| **Moradores** | Cadastrar, alterar, desligar; vê o e-mail deles | `POST/PATCH /condominios/:id/moradores` |
| **Veículos** | Aprovar o que o morador pediu, bloquear, desbloquear, desativar, reativar, **transferir de unidade**, alterar | `POST /condominios/:id/veiculos/:v/...` |
| **Portões** | **Só ver** a lista: nome, sentido e se a central abre sozinha pelo laço. Quem cadastra é a plataforma (§3) | `GET /condominios/:id/portoes` |
| **Portaria** | Ver quem pode entrar na tela da guarita e **definir a senha** de cada um | `PUT /condominios/:id/portaria/usuarios/:u/senha` |
| **Histórico** | Todas as passagens, de todas as unidades, e exportar CSV | `GET /condominios/:id/acessos[.csv]` |
| **Auditoria** | Tudo que foi feito no condomínio, por quem | `GET /condominios/:id/auditoria` |
| **Equipamentos** | Estado dos portões, câmeras e servidores locais | `GET /condominios/:id/equipamentos` |
| **Emergência** | Acionar e encerrar o modo de emergência | `POST /condominios/:id/emergencias` |

> **O síndico não tem tela de configuração** (21/12/2026). Nem para consultar: a
> tela de consulta foi retirada porque não deixava mexer em nada — era mais um
> item de menu para abrir, ler e fechar.
>
> **Mas ele consegue ver cada regra**, na tela em que ela vale, num quadro sem
> botão nenhum: o limite de carros e a aprovação de veículo em **Veículos**, o
> limite de cada apartamento (com "(exceção)" quando é próprio) na coluna
> **Carros** de **Unidades**, e prazo, vagas e horário de visitante em
> **Visitantes**. A fonte é `GET /condominios/:id/posso`, que já existia para o
> aplicativo não oferecer botão fadado a erro, mais `limiteDeVeiculos` em
> `GET /condominios/:id/unidades` — só para a gestão, e só leitura.
>
> Isto não devolve poder nenhum: ele lê o número, não o muda. O que resolve é o
> atendimento ao morador — sem isso, o síndico não tinha como responder "por que
> não consigo cadastrar meu carro?" nem "liberei o visitante e ele não entrou",
> e abria um chamado para cada caso.
>
> **Por que a configuração não é dele**: ela decide com
> que confiança o portão abre sozinho, se visitante entra, se carro de morador
> precisa de aprovação e se morador entra sem passar por ninguém. Nas mãos de
> quem é eleito pelo condomínio e responde a ele, isso é poder de abrir o portão
> para quem quiser sem deixar de parecer regra do prédio.
>
> O condomínio pede a mudança por escrito; a plataforma altera e registra **quem
> pediu**; o síndico recebe um aviso de prioridade alta. Protege o condomínio de
> fraude — e protege o síndico de pressão para afrouxar a regra, porque ele
> passa a poder dizer "não é comigo".

### A configuração, que é onde mora a política

É o que o síndico decide e o portão obedece:

| Ajuste | O que muda |
|---|---|
| `aprovacaoDeVeiculo` | `GESTAO` (padrão): veículo do morador nasce pendente. `AUTOMATICA`: entra valendo |
| `aprovacaoDeMorador` | `AUTOMATICA` (padrão): quem abre o link e preenche **já é morador**. `SINDICO`: fila de aprovação. Ver o aviso abaixo |
| `veiculosPorUnidade` | Quantos carros cada apartamento pode ter. **Padrão: sem limite.** Contam ATIVOS **e** PENDENTES — senão bastaria pedir dez de uma vez. Uma unidade pode ter exceção, para a cobertura com duas vagas |
| `limitesDeConfianca` | A partir de que confiança da leitura o portão abre sozinho, e abaixo de que vai para a portaria |
| `exigirDuasLeituras` | Confirmar a placa em dois quadros antes de abrir (padrão: sim) |
| `saidaLivre` | Saída abre pelo laço, sem o software comandar |
| `prazoMaximoDeVisitanteDias` | Teto do prazo que o morador pode dar (padrão 30) |
| `visitantesSimultaneosPorUnidade` | Quantas liberações valendo ao mesmo tempo (padrão 3) |
| `horariosDeVisitante` | Faixas de horário em que visitante pode entrar. Vazio = qualquer horário |
| `diasMaximosSemSincronizar` | Depois de quantos dias sem nuvem o servidor local começa a reclamar |
| `minutosDoModoEmergencia` | Quanto dura o modo emergência antes de voltar sozinho |

### O que o síndico NÃO faz

- **Não cria condomínio** nem cadastra servidor local — isso é da plataforma.
- **Não cria portão.** Cada portão é câmera, controladora e fiação no local, e o
  contrato é feito em cima da quantidade de portões. Um terceiro portão criado
  pelo síndico num contrato de dois apareceria no painel sem nada instalado. A
  rota antiga (`POST /condominios/:id/portoes`) não existe mais: responde 404.
- **Não entra em outro condomínio**, nem se for síndico de dois: cada login
  enxerga um por vez, e a rota é checada por condomínio.
- **Não apaga histórico nem auditoria.** O banco tem gatilho de
  **somente-inserção** nessas tabelas: um `DELETE` falha no próprio Postgres,
  mesmo partindo de quem tem a senha do banco. Nem eu consigo, e já tentei: o
  script de demonstração teve de ser reescrito por causa disso.
- **Não vê a placa decifrada no banco** — a placa fica cifrada; o painel a
  mostra, o banco não.

---

## 5. `ADMIN_CONDOMINIO` e `SINDICO` são iguais hoje

Vale saber, para não procurar diferença que não existe. A autorização usa um
único sinal:

```ts
gestao: papeis.includes('ADMIN_CONDOMINIO') || papeis.includes('SINDICO')
```

Tudo que é cadastro pede esse sinal. **Não há nada que só o admin do condomínio
possa e o síndico não**, nem o contrário. Existe um campo `sindico` no perfil,
mas ele é calculado e **nunca usado** — resto de uma distinção que não chegou a
existir.

Na prática, use `SINDICO` para quem é síndico e `ADMIN_CONDOMINIO` para a
administradora, se houver uma: hoje a diferença é só de nome na auditoria, e é
onde ela vale alguma coisa. Se um dia o condomínio precisar que a administradora
faça menos que o síndico (ou mais), o lugar de mexer é
`apps/api/src/modulos/condominio/perfil.ts`, num ponto só.

---

## 6. Um condomínio novo, do zero ao portão abrindo

O caminho inteiro. Os passos 1 a 3 você faz **antes** de ir ao local; o 4 em
diante é no local, com os equipamentos já instalados.

### Passo 1 — Criar o condomínio (de onde você estiver)

Painel da plataforma → **Condomínios → Novo**: nome, CNPJ (opcional) e fuso.

Pela API, que é o que dá para conferir num teste:

```bash
curl -X POST https://api.seu-dominio/plataforma/condominios \
  -H "authorization: Bearer $TOKEN" -H 'content-type: application/json' \
  -d '{"nome":"Residencial Exemplo","fuso":"America/Sao_Paulo"}'
```

Guarde o `id` que volta: ele é o **condomínio** em todo o resto.

### Passo 2 — Criar o síndico dele

**Condomínio → Usuários → Novo**, papel `SINDICO` (ou `ADMIN_CONDOMINIO`).

A resposta traz `senhaInicial` **uma vez só**. Entregue em mãos ou por canal
seguro; na primeira entrada a pessoa configura o aplicativo autenticador, que é
obrigatório para esse papel.

> Se o e-mail já existir no sistema (a pessoa é síndica de outro condomínio), a
> resposta **não** traz senha: a conta é a mesma, só ganhou mais um papel.

### Passo 3 — Cadastrar o servidor local e pegar o token

**Condomínio → Servidores locais → Cadastrar**. A resposta traz:

- o `servidorLocalId`;
- o **token de instalação** — aparece **uma vez**, vale **24 horas**, serve
  **uma vez**. No banco fica só o hash: perdeu, gere outro;
- o comando pronto de inscrição.

É o token que **liga** a máquina da guarita a esse condomínio. Até aqui nada foi
instalado — você pode fazer tudo isso na véspera.

### Passo 4 — No local: instalar o servidor local

Com os equipamentos montados e a rede pronta ([12 Vistoria](12-vistoria.md) e
[03 Equipamentos](03-equipamentos-e-infraestrutura.md) antes disto):

```bash
node scripts/instalar-servidor-local.mjs instalar \
  --banco "postgresql://sg_local:SENHA@localhost:5432/smartgate_local" \
  --api https://api.seu-dominio \
  --token COLE_O_TOKEN
```

Ele confere o ambiente, cria `dados-locais/`, escreve o `.env` com segredos
gerados na hora, aplica migrações, compila e **inscreve o servidor na nuvem**.
Rodar de novo numa instalação pela metade continua de onde parou; nada aqui
apaga dado.

O passo a passo completo, com sistema operacional, banco e serviço que sobe
sozinho, está em [13 Instalação](13-instalacao-servidor-local.md).

### Passo 5 — Cadastrar os portões no painel, e só então ligar a fiação

**Esta é a ordem que importa e a que mais se erra.**

1. **Você**, no painel da plataforma, cadastra os portões **do contrato**:
   Plataforma → Condomínios → Instalar e administrar → escolha o condomínio →
   **Portões do contrato**. Nome, sentido (`ENTRADA`/`SAIDA`) e se a central abre
   sozinha pelo laço. Um cadastro por portão instalado — nem mais, nem menos. Dá
   para fazer na véspera, junto com o passo 3. O síndico não cria portão; ele só
   vê a lista no painel dele.
2. Cada portão aparece na lista com o **id** ao lado. Copie esse id.
3. No servidor local, em `apps/local/dados-locais/portoes.json`, o campo
   `portaoId` de cada portão recebe **o id do painel**:

```json
[
  {
    "nome": "portao-entrada",
    "portaoId": "cole-aqui-o-id-do-painel",
    "driver": "rele-http",
    "endereco": "http://192.168.30.60",
    "saida": 1,
    "segredoEm": "PORTAO_ENTRADA_SEGREDO",
    "entradas": { "posicaoAberto": 1, "posicaoFechado": 2, "fotocelula": 3 }
  }
]
```

É esse `portaoId` que amarra **o relé na parede** ao **portão no painel**. Sem
ele batendo, o portão abre mas o evento não encontra dono — e é o sintoma mais
comum de "instalei e o histórico está vazio".

`cameras.json` segue a mesma lógica, com **um segredo por câmera**: tirar uma
câmera do poste não dá a ninguém o direito de falar pelas outras.

### Passo 6 — Conferir antes de soltar

```bash
cd apps/local
node --env-file-if-exists=../../.env dist/main.js diagnostico
```

Ele mostra numa tela só: banco, conexão com a nuvem, versão do pacote aplicada,
portões configurados, câmeras com segredo próprio e espaço em disco.

E a bancada, que confere a automação **sem depender do portão de verdade**:

```bash
node --env-file-if-exists=../../.env dist/main.js simular-portao
```

### Passo 7 — Medir no local antes de deixar abrir sozinho

O portão só passa a abrir sozinho depois da homologação em campo
([20](20-homologacao-em-campo.md)): é medição com veículos reais, dia e noite,
chuva e sol, contando **falsas autorizações** — abrir para quem não devia. A
meta é zero, e é a única medida que importa de verdade.

Até lá, o condomínio opera com a portaria confirmando os casos. Funciona desde o
primeiro dia; o que muda depois é quanto a portaria precisa ser chamada.

---

## 7. O que viaja entre a nuvem e a guarita

Ajuda a entender por que uma mudança "não pegou ainda".

| Decidido na nuvem | Vai para o servidor local? |
|---|---|
| Veículo aprovado, bloqueado, transferido | **Sim** — sobe a versão dos cadastros |
| Liberação de visitante | **Sim** |
| Configuração do condomínio | **Sim**, a parte que é decisão do portão |
| Senha da portaria | **Sim** |
| Qual relé está em qual portão (`portoes.json`) | **Não** — é informação de instalação, fica local |
| Endereço e segredo das câmeras | **Não** — idem |
| Histórico de passagens | Sobe no sentido contrário: nasce local e vai para a nuvem |

O servidor local guarda o **último pacote aplicado** e funciona com ele mesmo
sem internet. Passados `diasMaximosSemSincronizar` dias sem contato, ele muda de
comportamento — mas com cuidado, e só onde o risco está:

- **veículo de morador cadastrado continua abrindo normalmente.** Cadastro velho
  de morador não é motivo para prender ninguém na rua;
- **visitante passa a ir para a portaria.** A liberação de visitante é curta e
  muda o tempo todo: com o pacote velho, o servidor não sabe se aquela liberação
  foi cancelada, então quem decide é a pessoa na guarita.

Em nenhum dos casos o portão para de funcionar.

---

## 8. Limites conhecidos, para você não descobrir no cliente

| Limite | Consequência prática |
|---|---|
| **Unidade que já passou do limite não perde carros.** Ligar `veiculosPorUnidade: 1` num condomínio onde há apartamento com 3 carros **não apaga nada**: os 3 continuam, e o apartamento só não cadastra mais | É o comportamento certo — limite novo não tira o acesso de ninguém —, mas o síndico precisa saber, senão espera uma limpeza que não vem |
| **Portão não se apaga** — e isso é por desenho, não lacuna | O histórico de passagens aponta para o portão, e apagá-lo deixaria passagem órfã. O que existe é **renomear e desligar** (`PATCH /plataforma/condominios/:id/portoes/:portaoId`, com botão no painel): desligado, ele some da operação e para de receber comando, que é o que "tirei o portão" quer dizer na prática |
| A primeira conta de plataforma nasce de `npm run db:seed`, que **só age se não houver nenhuma** | Para uma segunda, use `scripts/criar-superadmin.ts` |
| `ADMIN_CONDOMINIO` e `SINDICO` são indistinguíveis na autorização | Não dê um esperando que ele possa menos que o outro |
| O campo `sindico` do perfil é calculado e nunca usado | Não construa nada em cima dele sem antes implementá-lo |

---

## 9. Para testar tudo isso sem equipamento

```bash
npx tsx --env-file=.env scripts/demo/popular.ts          # condomínio completo, com histórico
npx tsx --env-file=.env scripts/demo/criar-sindico.ts    # síndico que entra sem código
npx tsx --env-file=.env scripts/criar-superadmin.ts admin@teste.local "Admin" --sem-codigo
node scripts/demo/placa-de-rele-falsa.mjs                # portão de mentira na porta 9100
```

Com esses quatro você percorre o caminho inteiro do §6 na sua máquina: cria
condomínio, cria síndico, inscreve servidor local, cria portão, aponta o
`portoes.json` para a placa falsa e vê o portão percorrer
`AUTORIZADO → ABRINDO → ABERTO → FECHANDO → FECHADO` na tela da portaria.

O `--sem-codigo` **só vale fora de produção**: a API se recusa a subir com
`NODE_ENV=production` e a lista de dispensa preenchida, e toda entrada por esse
caminho fica na auditoria.
