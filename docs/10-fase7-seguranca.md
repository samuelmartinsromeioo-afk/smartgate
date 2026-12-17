# Fase 7 — Segurança e testes

> Entregável da fase, pelo §20: **relatório de homologação**. Ele está em
> [`11-homologacao.md`](11-homologacao.md). Este documento é o que foi
> construído e por quê.

Data: 2026-12-15. Fase anterior: [`09-fase6-interfaces.md`](09-fase6-interfaces.md).

---

## 1. A decisão que define a Fase 7

As fases 2 a 6 construíram o sistema. Esta fase tentou **quebrá-lo**.

A diferença não é retórica. Uma suíte que exercita o caminho feliz prova que o
produto funciona para quem o usa direito; ela não diz nada sobre quem o usa
torto de propósito. Então a suíte desta fase (`scripts/e2e/verifica-fase7.ts`,
**192 verificações**) é escrita do ponto de vista de quem ataca: cada
verificação é um abuso concreto, e o que se afirma é que a API recusou.

Isso mudou o que se descobre. Uma suíte de caminho feliz nunca teria achado as
quatro coisas da seção 5.

**Regra que valeu para a fase inteira: nenhum controle foi afrouxado para um
teste passar.** Quando a suíte precisou de mais de 20 logins por minuto e
tomou 429, a resposta não foi aumentar o limite — foi fazer a suíte respeitar o
limite, esperando a janela virar. Um teste que só passa com o controle
desligado não está medindo o sistema que vai para produção.

---

## 2. O que foi atacado (§19, "Segurança da informação")

Quinze seções, cada uma com os abusos que o §19 lista.

| # | Seção | O que se prova |
|---|---|---|
| 1 | Limite de tentativas | A conta trava em 5 erros, a trava fica no banco, e a senha certa também não passa durante o bloqueio |
| 2 | Acesso sem autenticação | 17 rotas sensíveis respondem 401 sem token; JWT de outra chave, token inventado e desafio de MFA não valem como acesso |
| 3 | Escalada de privilégio | Síndica, porteiro e morador em 7 rotas de plataforma → 403; morador não vira gestão; morador não aprova o próprio veículo; porteiro não define a própria senha de portaria |
| 4 | Travessia entre condomínios | 10 rotas do vizinho → 403; escrita no vizinho → 403; id do vizinho no corpo → recusado; veículo do vizinho pelo id → 404; e a listagem não traz placa de lá |
| 5 | Travessia entre unidades | Morador vê a própria unidade e não a vizinha, em veículo, visitante, emergência, histórico e caixa de avisos |
| 6 | SQL injection | 4 cargas em filtro, em corpo e no e-mail do login; as tabelas continuam de pé depois |
| 7 | XSS | Carga guardada volta como DADO, nunca como marcação; rota de dados só responde JSON; cabeçalhos do helmet presentes |
| 8 | CSRF | Cookie HttpOnly, SameSite=Strict, preso em `/auth`; a API não responde CORS; formulário de outro site não passa |
| 9 | Reuso de token e anti-replay | Renovação gira; reuso derruba a família inteira; sair revoga na hora; o mesmo código TOTP não entra duas vezes |
| 10 | Adulteração de parâmetros | `situacao: ATIVO` no corpo é ignorado; id fora de UUID morre no pipe; corpo acima de 100 kB é recusado; prazo invertido → 400 |
| 11 | Adulteração de eventos | Token de instalação é de uso único; token inventado não inscreve; evento é gravado com o condomínio do servidor AUTENTICADO |
| 12 | Recuperação de conta | Ver seção 3 |
| 13 | Push | Ver seção 4 |
| 14 | Detecção e alerta | Ver seção 6 |
| 15 | Vazamento em mensagem de erro | Conta inexistente e senha errada respondem idêntico; erro não vaza pilha, caminho de arquivo nem nome de ferramenta; a placa está cifrada no banco |

O resto do §19 (funcionais, emergência, segurança física, infraestrutura) já
estava coberto pelas fases 4 e 5 — o roteiro de bancada de 41 passos, os
cenários de câmera e as 474 verificações de unidade. O mapa completo, item por
item do §19, está no relatório de homologação.

---

## 3. Recuperação de conta, que não existia

O §14 pede "recuperação de conta segura" e **não havia nenhuma**. Pior: não
havia nem como trocar a própria senha — quem recebia a senha inicial ficava com
ela para sempre, e a única saída era pedir outra à administração.

Quatro decisões desenham o que foi feito:

1. **A resposta é sempre a mesma.** `POST /auth/recuperar` responde 204 tanto
   para quem tem conta quanto para quem não tem. Se respondesse diferente, a
   rota viraria um verificador de endereços: alguém descobriria quem mora no
   condomínio só perguntando.

2. **O token só existe dentro do e-mail.** No banco fica o SHA-256 dele, com 30
   minutos de validade e uso único. Cópia do banco não redefine senha de
   ninguém. Um pedido novo invalida o anterior, para um e-mail antigo numa
   caixa esquecida deixar de servir.

3. **Quem tem MFA continua precisando do segundo fator.** Sem isso, tomar a
   caixa de e-mail da síndica bastaria para entrar, e o MFA obrigatório do §14
   viraria enfeite. O código é conferido **antes** da política de senha: quem
   tem só o link não chega nem a descobrir qual senha o sistema aceitaria.

4. **Redefinir derruba todas as sessões.** Se a senha foi trocada porque alguém
   entrou na conta, deixar a sessão desse alguém viva anula a troca. Já a troca
   feita por quem está logado (`POST /auth/senha`, que exige a senha atual)
   derruba as *outras* — senão a pessoa seria deslogada no meio da própria
   troca.

### E-mail sem dependência nova

`apps/api/src/modulos/email/email.service.ts` fala SMTP direto no socket:
EHLO, STARTTLS, AUTH LOGIN, envelope, DATA. São as únicas seis coisas de que
estas duas mensagens precisam. Uma biblioteca de e-mail traria MIME multipart,
templates, pools e agendamento — nada do que é usado aqui — e mais superfície
para manter atualizada. STARTTLS é obrigatório quando há usuário e senha:
mandar credencial em texto claro pela rede seria pior do que não mandar e-mail.

**Sem `SMTP_HOST`, o transporte é de ARQUIVO**: a mensagem é gravada em
`dados-locais/emails/` e o caminho vai para o log. É assim que a recuperação é
desenvolvida e testada de ponta a ponta sem contratar serviço nenhum — e é de
lá que a suíte pega o token, como a pessoa pegaria da caixa de entrada.

Nada de sensível viaja por e-mail: nunca senha, nunca token de acesso, nunca
placa. Só um link de uso único e prazo curto.

---

## 4. Push de verdade

O registro de aparelho existia desde a Fase 6 e **nada era enviado**. Agora é
Web Push completo: cifragem do RFC 8291 e identificação VAPID do RFC 8292,
escritas sobre `node:crypto`.

**Por que sem biblioteca**, pelo mesmo critério do `totp.ts`: o algoritmo é
inteiramente especificado, curto, e — o que decide — **tem vetor de teste
oficial**. `web-push.test.ts` reproduz o exemplo do RFC 8291 §5 byte a byte,
com as mesmas chaves e o mesmo salt. Com isso, "está certo" deixa de ser
opinião. Erro de cifragem não dá erro: dá aviso que nunca chega, e numa
dependência opaca isso ficaria invisível até alguém reclamar que não foi
avisado.

**A caixa de avisos continua sendo a fonte da verdade.** O push só empurra o
que `notificar()` já gravou na mesma transação do fato, e `empurradaEm` impede
a repetição. Se o serviço de push estiver fora do ar, o aviso continua na caixa
e a pessoa o vê ao abrir o aplicativo — nunca se perde um aviso porque o Google
caiu. Inscrição que responde 404/410 é apagada; falha de rede conta até cinco e
zera na primeira entrega boa.

### A placa saiu do push

Quatro avisos traziam a placa inteira no texto: `VEICULO_PASSOU`,
`VISITANTE_PASSOU`, `POSSIVEL_CLONE` e `SUSPEITA_NO_PORTAO`.

Na caixa, atrás do login, tudo bem — é a placa do próprio morador, e ele
precisa dela. Num push, não: ele aparece na **tela bloqueada**, à vista de quem
estiver por perto, e o §15 é explícito ("notificações não mostram a placa
completa com a tela bloqueada sem necessidade"). Enquanto o push não existia,
isso era teórico; ao ligá-lo, virou vazamento.

Agora o push esconde a placa deixando os dois últimos caracteres
(`•••••17`): o dono reconhece qual dos carros dele é, quem olha por cima do
ombro não lê a placa. A caixa continua completa. A trava está em
`web-push.test.ts`, nos moldes das outras travas de privacidade do projeto.

### O trabalhador de serviço que faltava

`apps/morador/public/sw.js` recebe o push e, de quebra, torna o aplicativo
**instalável de verdade** no Android — o Chrome só oferece "instalar" quando há
um trabalhador de serviço com tratador de `fetch`; o manifesto sozinho rende um
atalho. Isso fecha a lacuna que a Fase 6 deixou anotada.

Ele **não** guarda resposta da API em cache, de propósito: isso criaria uma
segunda cópia de dado pessoal fora do controle do servidor e mostraria
informação velha como se fosse atual. Num sistema de acesso, "o carro está
liberado" desatualizado é pior do que não aparecer nada.

---

## 4.5. Horário permitido para visitante

A Fase 6 deixou anotado que o §12.2 lista "horários permitidos" entre o que o
condomínio configura para visitantes, e que isso não existia nem na regra nem na
API. Entrou aqui, porque é decisão de acesso.

`horariosDeVisitante` na configuração do condomínio (e, portanto, no pacote
assinado que chega ao servidor local). Três decisões:

- **Vazio é o padrão.** A maioria dos condomínios não quer essa restrição, e
  ligá-la sozinha trancaria visitante na madrugada sem ninguém ter pedido.
- **Vale só para a ENTRADA.** Visitante que já está dentro sai a qualquer hora.
  Se a saída também fechasse, o portão prenderia gente lá dentro quando a janela
  terminasse — o pior resultado possível num sistema de acesso.
- **Fora da janela é NEGAR, não "consultar a portaria".** O condomínio que
  configurou o horário tirou essa decisão da portaria de propósito; devolvê-la
  anularia a configuração.

---

## 4.6. Um segredo por câmera

O §14 diz "nunca senha de fábrica, nem senha compartilhada entre equipamentos ou
condomínios". Até aqui, **todas as câmeras de um condomínio usavam o mesmo
segredo** (`CAMERAS_TOKEN`). Arrancar uma câmera do poste e ler a configuração
dela daria o direito de mandar leitura em nome de qualquer outra — inclusive a
do portão social.

Agora `cameras.json` aceita `segredoEm` por câmera, igual ao `portoes.json`: o
arquivo guarda o NOME da variável de ambiente, nunca o segredo (§21). O segredo é
resolvido na partida, então apontar para uma variável que não existe é erro ali,
e não um 401 misterioso na primeira leitura.

Duas sutilezas:

- **A câmera sem `segredoEm` ainda cai no segredo comum**, para a instalação que
  já está no ar não parar — mas o servidor local **avisa alto** no log, em vez de
  deixar a instalação seguir achando que está tudo certo.
- **Câmera que não existe responde 401, não 404.** O segredo é conferido depois
  de saber qual é a câmera, mas uma câmera desconhecida é comparada contra o
  segredo comum mesmo assim: se respondesse 404 para nome errado e 401 para
  segredo errado, bastaria variar o nome para descobrir quais câmeras estão
  instaladas no condomínio.

---

## 5. O que a suíte encontrou

Quatro coisas, todas corrigidas nesta fase.

| O que | Gravidade | O que era | O que é agora |
|---|---|---|---|
| Cookie da renovação com `SameSite=Lax` | Média | Um site de terceiro conseguiria fazer o navegador girar a sessão de quem estivesse logado | `SameSite=Strict`. A única rota que aceita o cookie é chamada pela própria tela, de mesma origem, então nada se perde |
| Nenhuma forma de trocar a própria senha | Média | Quem recebia a senha inicial ficava com ela para sempre | `POST /auth/senha`, exigindo a senha atual |
| Placa inteira no texto de quatro avisos | **Alta** (depois que o push ligou) | Placa de morador na tela bloqueada de quem passasse perto | Escondida no push, completa na caixa |
| Fila de push lida pelo cliente cru | Alta | A tabela de avisos está sob RLS com FORCE: a consulta devolvia **zero linhas, sem erro**. Nenhum push sairia, e nada no log diria por quê | Leitura por `comPlataforma` |

O último merece nota: foi o isolamento **falhando fechado**, exatamente como
foi desenhado. O defeito foi meu, ao escrever a consulta; o banco se recusou a
entregar o dado e o sintoma apareceu no teste em vez de em produção.

### O que foi examinado e aceito como está

- **Validação antes da autorização.** Em algumas rotas de escrita, um corpo
  malformado responde 400 mesmo para quem levaria 403. O controle de acesso
  continua sendo aplicado (nada é escrito), mas quem não tem permissão aprende
  os nomes dos campos do esquema. Risco baixo: o formato do pedido não é
  segredo — o próprio JavaScript do painel o contém. Reordenar isso em todos os
  controladores custaria mais do que entrega.
- **O superadministrador não entra pelas rotas de condomínio.** `GET
  /condominios/:id/eventos` exige papel *naquele* condomínio, então o
  superadmin recebe 403 e age pelas rotas de `/plataforma`, que ficam todas na
  auditoria. Menor privilégio também para quem é dono da plataforma.
- **Marcar como lido um aviso alheio responde 204** e não marca nada. Responder
  igual nos dois casos é de propósito: 404 revelaria que aquele aviso existe.

---

## 6. Detecção e alerta (§14)

O §14 lista o que precisa ser **percebido**.
`apps/api/src/modulos/vigilancia/vigilancia.service.ts` é quem percebe: a cada
5 minutos ele lê o que o sistema já grava — auditoria, eventos de acesso,
liberações — e transforma padrão em alerta.

| Sinal | Limiar (por hora) | De onde sai |
|---|---|---|
| Aberturas negadas em série | 10 por condomínio | `access_events.acao = 'NEGAR'` |
| Placa bloqueada no portão | 1 | motivo `VEICULO_BLOQUEADO` |
| Permissões concedidas em lote | 5 pelo mesmo autor | auditoria `PAPEL_CONCEDIDO` |
| Força bruta de login | 10 pela mesma conta | auditoria `LOGIN_*_INCORRETA` |
| Enumeração de condomínio alheio | 3 pela mesma pessoa | auditoria `ACESSO_A_OUTRO_CONDOMINIO_NEGADO` |
| Volume anormal de visitantes | 10 pela mesma unidade | `visitor_authorizations` |
| Relógio suspeito | 1 | motivo `RELOGIO_SUSPEITO` |

**Ela avisa e não bloqueia**, e isso é decisão, não preguiça. O §14 termina com
"avalie o impacto antes de aplicar bloqueios gerais", e num sistema de portão
isso é literal: um bloqueio automático errado tranca moradores do lado de fora
às 23h. Quem decide é o síndico, a administração e a plataforma. As únicas
travas automáticas do sistema continuam sendo as que já existiam — bloqueio de
conta por erro de senha, limite por IP, limite de visitantes simultâneos — e
**nenhuma delas toca no portão**.

**Cada alerta sai uma vez a cada três horas por assunto**, usando a própria
auditoria como memória (nenhuma tabela nova). Alerta que se repete a cada cinco
minutos é alerta que a pessoa aprende a ignorar — e aí o próximo, o de verdade,
também passa batido.

**Nenhum alerta carrega placa**, pelo mesmo motivo de sempre: o texto é gravado
em claro e pode ir para uma tela bloqueada. O alerta diz quantas e onde; quem
precisa da placa abre o histórico.

### Para a enumeração ser percebida

O 403 de "você não tem papel aqui" passou a virar registro
(`ACESSO_A_OUTRO_CONDOMINIO_NEGADO`). Dois cuidados:

- **Fora da transação do pedido.** Quando o 403 sobe, a transação é desfeita, e
  um registro gravado lá dentro sumiria junto com ela. Por isso
  `SemAcessoAoCondominio` é uma classe própria, capturada por fora.
- **Um registro por minuto por pessoa+condomínio.** Sem isso, um atacante
  autenticado encheria a tabela de auditoria só repetindo o pedido. Como efeito
  colateral desejado, três registros passam a significar *três condomínios
  diferentes ou três minutos de insistência* — que é exatamente o sinal que se
  quer, e não um clique perdido num link velho.

---

## 7. Backup com restauração testada (§18)

O §18 diz que "backup só conta depois de restaurado em teste", e é essa frase
que organiza `scripts/backup/backup.mjs`:

```bash
node scripts/backup/backup.mjs fazer                       # dump cifrado + manifesto
node scripts/backup/backup.mjs restaurar --arquivo X --banco Y
node scripts/backup/backup.mjs verificar                   # backup → restaura → confere → descarta
```

- **Chave própria** (`BACKUP_CHAVE`), separada da `CHAVE_DE_CIFRA` dos campos:
  quem obtiver o backup não ganha a chave dos campos, e vice-versa.
- **AES-256-GCM em fluxo**: o dump nunca precisa caber na memória, e o GCM
  autentica — arquivo adulterado não decifra, em vez de restaurar lixo.
  Verificado: trocar **um byte** no meio do arquivo faz a restauração parar,
  pelo manifesto e, sem ele, pelo GCM.
- **Manifesto ao lado**, com SHA-256 do dump em claro e do arquivo cifrado,
  tamanhos, data e versão do Postgres. É ele que torna a "verificação de
  integridade" do §18 conferível.
- **Restaurar nunca escreve no banco de produção por acidente**: o destino é
  obrigatório e, se for o da `DATABASE_URL`, exige `--forcar`.
- **`verificar`** restaura num banco descartável e confere: as tabelas
  principais existem, as contagens batem com a origem, **o RLS e as políticas
  vieram junto** e uma placa do banco restaurado **decifra** com a chave de
  cifra. Um dump que restaura mas cujas placas ninguém lê é um backup inútil
  com cara de bom; um que restaura sem as políticas devolve um banco onde todo
  condomínio enxerga todo mundo.

### O papel do backup é separado — e precisa ser

Descoberto ao rodar: **o usuário da aplicação não consegue fazer backup**. As
tabelas têm `FORCE ROW LEVEL SECURITY`, que vale inclusive para o dono, então o
`pg_dump` dele falha ao copiar as linhas.

Isso é o isolamento funcionando, e não se mexe nele. Quem faz backup precisa de
um papel com `BYPASSRLS`, usado **só** pelo backup e nunca pela API:

```sql
CREATE ROLE sg_backup WITH LOGIN PASSWORD 'troque-esta-senha' BYPASSRLS;
GRANT CONNECT ON DATABASE smartgate TO sg_backup;
GRANT USAGE ON SCHEMA public TO sg_backup;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO sg_backup;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO sg_backup;
```

E então `BACKUP_DATABASE_URL=postgresql://sg_backup:SENHA@host:5432/smartgate`.
O script detecta a falta disso e imprime este SQL na hora, em vez de deixar o
operador adivinhar.

### Um sinal quebrado não derruba os outros

Descoberto em 16/12/2026, ao acrescentar dois sinais: os nove eram montados numa
lista só, dentro de um `try`, e **um deles falhando devolvia lista vazia** — ou
seja, um erro de SQL num sinal novo apagava a vigilância inteira (força bruta,
placa clonada, travessia entre condomínios), deixando como único rastro uma
linha de log que dizia apenas `falha na varredura:`, sem nem o nome do erro.

Foi exatamente o que aconteceu: um `autor_id` onde a coluna é `actor_id`. A
suíte pegou, com quatro falhas em sequência, todas mostrando `[]`.

Agora cada sinal roda isolado, e o que falha **diz qual é**:

```
o sinal "códigos de condomínio errados" falhou e foi ignorado nesta varredura: ...
```

A lição não é sobre o nome da coluna. É que **defesa agrupada num `try` só vira
defesa nenhuma**: a parte que deveria avisar que algo está errado foi a que
sumiu calada.

---

## 7.5. A dispensa de segundo fator para demonstração

Acrescentada depois da fase, a pedido: olhar o painel de síndica exigia digitar
um código de aplicativo autenticador a cada entrada, e a decisão da Fase 1 não
abre exceção por papel.

A exceção é **por conta e nomeada**: `MFA_DISPENSADO_PARA` no ambiente lista
e-mails que entram direto. `scripts/demo/criar-sindico.ts` cria a conta e
escreve a linha.

Furar o próprio controle é o tipo de coisa que vaza para produção meses depois,
então a dispensa tem três travas, e nenhuma delas depende de alguém lembrar:

| Trava | Onde | O que faz |
|---|---|---|
| Recusa de partida | `apps/api/src/nucleo/config.ts` | Com `NODE_ENV=production` e a lista preenchida, a configuração não valida e a API **não sobe**, nomeando o campo |
| Segunda checagem | `AuthService.dispensaDeMfa` | Devolve `false` em produção mesmo que a lista chegue preenchida — de propósito redundante com a trava acima |
| Rastro | auditoria | Toda entrada assim grava `LOGIN_SEM_SEGUNDO_FATOR_DISPENSADO` com autor e IP |

Mais um `WARN` nomeando as contas em todo boot, para que ninguém descubra isso
por acidente.

A diferença entre isto e um interruptor global tipo `MFA_DESLIGADO=1` é que aqui
quem configura precisa **escrever o e-mail da conta**: não há como desligar o
segundo fator do condomínio inteiro sem listar nominalmente cada pessoa, e a
auditoria mostra exatamente quem entrou por esse caminho. `MFA_DESLIGADO=1` em
produção seria um caractere; isto não sobe de jeito nenhum.

---

## 8. O que NÃO está entregue

Honestamente listado, porque o §24 cobra cada um.

- **Teste de invasão controlado e análise de vulnerabilidades** (§19, "antes de
  produção"). A suíte desta fase é teste de segurança automatizado, escrito por
  quem escreveu o sistema — ela encontra o que eu sei procurar. Um terceiro
  olhando com outras ferramentas encontra o que eu não sei. Precisa ser
  contratado antes de produção; o relatório de homologação traz o escopo
  sugerido.
- **HTTPS** (§14, "HTTPS obrigatório"). A API não termina TLS: isso é do proxy
  reverso à frente dela, e `TRUST_PROXY` já existe para quando ele estiver lá.
  Enquanto não houver HTTPS, o push **não funciona** (o navegador exige origem
  segura) e o aplicativo diz isso na tela em vez de falhar calado.
- **Restauração verificada neste ambiente.** O caminho inteiro foi exercitado
  (dump, cifra, manifesto, decifra, restauração num banco novo, comparação de
  contagens, recusa de arquivo adulterado), mas contra o banco do **servidor
  local**, que não tem RLS. Contra o banco da nuvem falta criar o papel
  `sg_backup` — e isso exige um comando de superusuário do Postgres, que é do
  operador, não meu.
- **Disco cheio e falha de backup** (§19, infraestrutura). O que existe é o
  servidor local relatando disco no diagnóstico (§18) e o backup falhando alto
  em vez de calado. Simular disco cheio de verdade pede uma partição pequena e
  dedicada; fica para a implantação, com o roteiro no relatório.
- **Rede segmentada** (§14). É configuração de rede do condomínio, verificada na
  vistoria da Fase 8, não software.
- **Reconhecimento em campo** (§19). Depende de câmera instalada no local;
  Fase 8.

---

## 9. Arquivos novos desta fase

| Arquivo | O que é |
|---|---|
| `scripts/e2e/verifica-fase7.ts` | A suíte de ataque: 192 verificações |
| `apps/api/src/modulos/auth/recuperacao.service.ts` | Recuperação e troca de senha |
| `apps/api/src/modulos/email/email.service.ts` | SMTP próprio, com transporte de arquivo |
| `apps/api/src/modulos/avisos/web-push.ts` | RFC 8291 e RFC 8292 |
| `apps/api/src/modulos/avisos/web-push.test.ts` | Vetor oficial + travas de privacidade |
| `apps/api/src/modulos/avisos/push.service.ts` | Envio, repetição e aparelho morto |
| `apps/api/src/modulos/vigilancia/vigilancia.service.ts` | Detecção e alerta |
| `apps/morador/public/sw.js` | Trabalhador de serviço |
| `apps/morador/src/push.ts` | Ligar e desligar o push no aparelho |
| `scripts/backup/backup.mjs` | Backup, restauração e teste de restauração |
| `docs/11-homologacao.md` | **O entregável da fase** |
