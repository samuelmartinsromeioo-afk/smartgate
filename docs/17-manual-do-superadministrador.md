# Manual do superadministrador

> Você opera a plataforma, não um condomínio. Tudo que você faz aqui fica na
> auditoria — inclusive o que você só olhou, quando olhar exigiu privilégio.

Sua conta exige MFA, sem exceção. A primeira conta nasce do `npm run db:seed` e
a senha vai para `credenciais/superadmin.txt`, fora do git. **Apague esse
arquivo depois de configurar o MFA.**

O seed **só age enquanto não houver nenhum** administrador da plataforma: rodar
de novo não faz nada, e é assim de propósito — um seed que sobrescreve credencial
é um jeito de perder o acesso. Para um segundo administrador (férias, um sócio,
troca de pessoa) use `scripts/criar-superadmin.ts`, que escolhe o e-mail e
registra `SUPERADMIN_CRIADO_POR_SCRIPT` na auditoria:

```bash
npx tsx --env-file=.env scripts/criar-superadmin.ts outro@suaempresa.com.br "Nome de Quem Administra"
```

Ele avisa quantos administradores já existiam antes — conta de maior alcance do
sistema não se cria no escuro.

---

## 1. O que você vê

**Plataforma → Visão geral.** Uma linha por condomínio: nome, situação, se o
servidor local está conectado, última sincronização, versão do pacote aplicada.
É a tela para saber de relance se algum condomínio está mudo.

---

## Alterar as regras de um condomínio

Desde 21/12/2026 **a configuração é sua, não do síndico**. Ele consulta; você
altera, a pedido formal do condomínio.

Em **Condomínios**, escolha o condomínio e vá a **Regras deste condomínio**.
Mude o que foi pedido e preencha **"Quem pediu esta mudança"** — o campo é
obrigatório e vai inteiro para a auditoria.

Escreva algo que sirva numa assembleia: *"e-mail da síndica Marta em
20/12/2026"*, *"ata da assembleia de 15/12"*. Não escreva "solicitado" nem
"ajuste": daqui a um ano, isso não diz nada a ninguém.

O que acontece ao salvar:

1. a configuração vai para o servidor da guarita no próximo pacote, assinada;
2. **o síndico recebe um aviso de prioridade alta** dizendo que as regras
   mudaram e a pedido de quem;
3. a auditoria guarda o antes, o depois e a origem.

> **Por que isto saiu das mãos do síndico.** A configuração decide com que
> confiança o portão abre sozinho, se visitante entra e se carro de morador
> precisa de aprovação. Um síndico que baixe o limite de confiança faz o portão
> abrir para placa parecida, e o registro diria apenas "configuração alterada
> pelo síndico" — exatamente o que ninguém consegue contestar. Passando por
> você, existe um pedido, um registro e um aviso.
>
> O mesmo vale para dar **vaga extra a uma unidade**: também é sua, pelo mesmo
> motivo.

Guarde o e-mail do pedido. O `pedidoPor` aponta para ele; o e-mail é a prova.


## 2. Abrir um condomínio novo

1. **Plataforma → Condomínios → Novo.** Nome, CNPJ (opcional) e fuso.
2. **Criar o primeiro usuário da gestão:** Condomínio → Usuários → Novo, com
   papel `ADMIN_CONDOMINIO` ou `SINDICO`. A senha inicial aparece **uma vez**.
3. **Cadastrar o servidor local:** Condomínio → Servidores locais → Cadastrar.
   Sai um **token de instalação** — uma vez só, válido por 24 h.
4. **Cadastrar os portões do contrato:** Condomínios → Instalar e administrar →
   escolha o condomínio → **Portões do contrato**. Um cadastro por portão
   instalado, com nome, sentido e se a central abre sozinha pelo laço. Só você
   faz isso: o contrato é por portão, e o síndico apenas vê a lista. Portão não
   se apaga, então confira o nome; nome repetido é recusado.
5. Entregue o token e os **ids dos portões** (aparecem na lista) a quem vai
   instalar ([`13-instalacao-servidor-local.md`](13-instalacao-servidor-local.md)):
   cada id vai no `portaoId` do `portoes.json`.

A partir daí a gestão do condomínio cuida de unidades, moradores e veículos.
**Você não entra no cadastro deles** — e o sistema reforça isso: as rotas de
condomínio exigem papel *naquele* condomínio, então você recebe 403 ao tentar.
É menor privilégio aplicado a quem é dono da plataforma.

---

## 3. Situação do condomínio

| Situação | O que faz |
|---|---|
| **ATIVO** | Normal |
| **SUSPENSO** | **Para a sincronização**, não o portão |
| **DESATIVADO** | Encerrado |

> Suspender **não tranca o condomínio.** O servidor local continua decidindo pelo
> cache que já tem; o que para é o cadastro novo chegar lá. Isso é deliberado:
> inadimplência não é motivo para deixar morador na rua. O que a suspensão faz é
> congelar o cadastro — e, passados os dias configurados sem sincronizar, o
> servidor local passa a mandar tudo para a portaria.

Toda mudança de situação exige **motivo** e vai para a auditoria.

---

## 4. Revogar um servidor local

Condomínio → Servidores locais → Revogar.

A conexão aberta **cai na hora** e a chave daquele servidor deixa de valer.
Use quando a máquina for trocada, roubada ou desativada.

Depois de revogar, instalar de novo exige **token novo**. Não há como reativar o
anterior — por desenho.

---

## 5. Manutenção

| Ação | O que faz |
|---|---|
| **Retenção** | Aplica os prazos de guarda agora (roda sozinha de hora em hora) |
| **Avisos** | Varre avisos por tempo agora (roda a cada 10 min) |
| **Push** | Empurra a fila de avisos agora (roda a cada 10 s) |
| **Vigilância** | Roda a varredura de segurança agora (roda a cada 5 min) |

Servem para destravar uma fila depois de um serviço externo voltar, e para
conferir em homologação.

---

## 6. Auditoria da plataforma

Tudo que você e a gestão dos condomínios fazem. Só inserção: nem você apaga.

Alertas de segurança aparecem aqui com a ação `ALERTA_*`. Os que chegam até
você, e não ao síndico, são os que atravessam condomínios:

- **`ALERTA_FORCA_BRUTA_DE_LOGIN`** — muitas tentativas erradas numa conta. Ela
  trava sozinha a cada 5 erros; o alerta é para o caso de ser ataque.
- **`ALERTA_TRAVESSIA_ENTRE_CONDOMINIOS`** — alguém tentou abrir um condomínio
  onde não tem papel. Nenhum dado saiu (o banco não devolve linha de outro
  condomínio), mas isso não costuma acontecer por engano.

---

## 7. Backup

```bash
node scripts/backup/backup.mjs verificar
```

**O usuário da aplicação não consegue fazer backup** — as tabelas têm `FORCE ROW
LEVEL SECURITY`, que vale até para o dono. É o isolamento funcionando. Quem faz
backup precisa de um papel próprio com `BYPASSRLS`, usado **só** pelo backup
([docs/10 §7](10-fase7-seguranca.md)).

Rotina mínima:

| Quando | O quê |
|---|---|
| Diário | `fazer`, com cópia para fora da máquina |
| Mensal | `verificar` (restaura em banco descartável e confere) |
| A cada mudança de esquema | `verificar` de novo |

---

## 8. O que você não consegue fazer, e por quê

| | |
|---|---|
| Ver a senha de alguém | Ninguém vê: é hash Argon2id |
| Entrar como outra pessoa | Não existe "entrar como" — seria um buraco na auditoria |
| Apagar histórico ou auditoria | Gatilho de somente-inserção no banco |
| Ler o cadastro de um condomínio pelas rotas dele | 403: você não tem papel lá. Use as rotas de `/plataforma` |
| Desligar o MFA da sua conta | Obrigatório para o seu papel |
