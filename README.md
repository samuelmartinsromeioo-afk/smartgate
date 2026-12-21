# SmartGate

Plataforma de controle de acesso veicular para condomínios (leitura de placa, visitantes com prazo, portaria em tempo real, emergência e operação local sem internet).

Estado: **Fase 8 (implantação) entregue.** Fases 0 a 7 concluídas — o software está pronto; falta o primeiro condomínio.

| O que ler primeiro | |
|---|---|
| **[Relatório de homologação](docs/11-homologacao.md)** | O que foi verificado em software, item por item do §19 |
| **[Homologação em campo](docs/20-homologacao-em-campo.md)** | O roteiro do dia no condomínio — é ele que libera a abertura automática |
| **[Vistoria](docs/12-vistoria.md)** | A ficha que se preenche no local antes de comprar qualquer coisa |
| **[Instalação do servidor local](docs/13-instalacao-servidor-local.md)** | Passo a passo, com comandos prontos |
| [Fase 8](docs/27-fase8-implantacao.md) | O que foi feito nesta fase e por quê |
| **[Índice da documentação](docs/README.md)** | São 30 documentos; este diz por onde começar conforme o que você veio fazer |

Manuais: [porteiro](docs/14-manual-do-porteiro.md) · [síndico](docs/15-manual-do-sindico.md) · [morador](docs/16-manual-do-morador.md) · [superadministrador](docs/17-manual-do-superadministrador.md) · [manutenção](docs/19-manutencao.md).
Procedimentos: [contingência](docs/21-contingencia-e-emergencia.md) · [recuperação](docs/24-recuperacao.md) · [incidentes](docs/25-resposta-a-incidentes.md) · [segurança](docs/23-politica-de-seguranca.md) · [privacidade](docs/22-privacidade-e-termos.md).
Referência: [diagramas](docs/28-diagramas.md) · [APIs](docs/29-api.md) · [versões e atualização](docs/26-versoes-e-atualizacao.md) · [inventário](docs/18-inventario-de-equipamentos.md).

**O que falta não é código** ([Fase 8 §7](docs/27-fase8-implantacao.md#7-o-que-não-está-entregue)): nenhuma implantação real ainda aconteceu, falta a bancada com a controladora comprada, a medição do reconhecimento com a câmera no portão, HTTPS, o teste de invasão por terceiro, a revisão jurídica do rascunho de privacidade e um comando de superusuário para o papel do backup.

## O que existe

| Parte | Onde | O que faz |
|---|---|---|
| Regras de acesso | `packages/regras` | Decide abrir / negar / chamar a portaria; função pura testada caso a caso; placas antigas e Mercosul, sem "corrigir" caractere ambíguo |
| Protocolo | `packages/protocolo` | Mensagens nuvem ↔ condomínio e assinaturas Ed25519 |
| Reconhecimento | `packages/reconhecimento` | Quadros da câmera → uma passagem: qualidade da captura, consenso entre quadros, confiança em três faixas, carona, placa em dois portões e tentativas repetidas; nenhuma mensagem carrega placa |
| Portão | `packages/portao` | Máquina de estados do portão e as treze verificações locais antes de qualquer comando; o estado é calculado a partir dos sensores, nunca da expectativa do software |
| Drivers | `packages/drivers` | Tradução do evento de cada fabricante de câmera (contrato próprio e Hikvision ANPR), contrato da segunda leitura e controladoras de portão (relé HTTP, Control iD e um portão simulado com física) |
| API da nuvem | `apps/api` | Login com MFA obrigatório para gestão, sessões com detecção de roubo de token, isolamento entre condomínios no próprio banco (RLS), auditoria imutável, cadastro e revogação de servidores locais, canal de sincronização |
| Servidor local | `apps/local` | Instalação por token de uso único, só aplica pacote assinado pela nuvem, fila de eventos (outbox) que entrega cada evento exatamente uma vez, receptor HTTP das câmeras, comando do portão, ordens dadas na portaria sem internet, relógio conferido e simuladores de cenário e de bancada |
| Segunda leitura | `servicos/reconhecimento` | Serviço Python separado (fast-alpr + ONNX, tudo MIT) que dá a segunda opinião sobre a placa; se cair, o condomínio segue e a passagem vira dúvida |
| Tela da portaria | `apps/portaria` | Fila dos casos que a regra mandou para uma pessoa, abertura com motivo, visitantes esperados e bloqueio de placa. Servida pelo servidor local: **funciona sem internet** |
| Painéis | `apps/web` | Painel do condomínio (cadastros, histórico, auditoria) e da plataforma (visão geral, instalação, suspensão, **configuração de cada condomínio**) |
| Aplicativo do morador | `apps/morador` | Web instalável: veículos, liberação de visitante com prazo, histórico da unidade, avisos e botão de emergência. Nunca abre portão |
| Avisos por push | `apps/api/src/modulos/avisos` | Web Push cifrado fim a fim (RFC 8291) e assinado (VAPID), provado contra o vetor oficial do RFC. A placa sai do push e fica só na caixa: push aparece em tela bloqueada |
| E-mail e recuperação | `apps/api/src/modulos/email`, `.../auth/recuperacao.service.ts` | SMTP falado direto no socket, sem dependência nova; recuperação de senha com token de uso único, e o segundo fator continua obrigatório para quem tem MFA |
| Detecção e alerta | `apps/api/src/modulos/vigilancia` | Transforma padrão em alerta (§14): abertura negada em série, placa bloqueada, permissões em lote, força bruta, enumeração de condomínio, visitantes demais, relógio suspeito. **Avisa, não bloqueia** |
| Recursos da máquina | `apps/local/src/recursos.ts` | Disco, memória, carga e temperatura (§18). Avisa na mudança de gravidade, nunca a cada medição. Disco cheio não para o portão — só o registro |

## Como rodar (desenvolvimento)

Pré-requisitos: Node 22+ e PostgreSQL 17 com um usuário **sem** superusuário (superusuário ignora o RLS).

```bash
npm install
BANCO_BASE="postgresql://usuario:senha@localhost:5432" npm run gerar-env   # .env com segredos novos
npm run db:migrate && npm run db:migrate:local
npm run db:seed          # superadmin; credenciais em credenciais/superadmin.txt (fora do git)
npm run build
node --env-file=.env apps/api/dist/main.js     # API na porta 4000
npm test                 # testes de unidade
npm run e2e              # verificação ponta a ponta (sobe a própria API; porta 4000 livre)
```

`npm run e2e` roda seis suítes; a da Fase 7 **ataca** a API (acesso sem login,
escalada de privilégio, travessia entre condomínios e unidades, injeção, XSS,
CSRF, reuso de token, adulteração). Ela respeita o limite de 20 logins por
minuto da própria rota em vez de desligá-lo, e por isso espera uma janela no
meio do caminho — isso é esperado, não travamento.

### Implantar num condomínio

```bash
# o que está de pé nesta máquina (não precisa de nuvem)
node apps/local/dist/main.js diagnostico

# instalar um servidor local do zero
node scripts/instalar-servidor-local.mjs conferir --banco "postgresql://..."
node scripts/instalar-servidor-local.mjs instalar --banco "postgresql://..." --api <url> --token <token>

# medir o reconhecimento em campo (é o que libera a abertura automática)
node scripts/campo/medir.mjs modelo > medicao.csv
node scripts/campo/medir.mjs medir --sessao medicao.csv --api <url> --condominio <uuid> --token <token>
```

### Backup (§18: "backup só conta depois de restaurado em teste")

```bash
node scripts/backup/backup.mjs fazer                                 # dump cifrado + manifesto
node scripts/backup/backup.mjs restaurar --arquivo X.sgbak --banco Y
node scripts/backup/backup.mjs verificar                             # faz, restaura, confere e descarta
```

O usuário da aplicação **não** consegue fazer backup: as tabelas têm `FORCE ROW
LEVEL SECURITY`, que vale até para o dono. Isso é o isolamento funcionando.
Crie um papel só para o backup, com `BYPASSRLS` — o script imprime o SQL — e
aponte `BACKUP_DATABASE_URL` para ele. Detalhes em
[docs/10 §7](docs/10-fase7-seguranca.md#7-backup-com-restauração-testada-18).

Instalar um servidor local: gere o token em `POST /plataforma/condominios/:id/servidores-locais` e rode `npm run inscrever -w @sg/local -- --api <URL> --token <TOKEN>`; depois `npm run agente -w @sg/local`.

Ligar as câmeras: descreva-as em `dados-locais/cameras.json` e defina `CAMERAS_TOKEN` (o segredo que elas enviam). Sem hardware, rode um cenário:

```bash
node --env-file=.env apps/local/dist/main.js simular-cenario apps/local/cenarios/noite-chuva.json
```

Ligar os portões: descreva a fiação em `dados-locais/portoes.json` (driver,
endereço, saída de relé, qual entrada é qual sensor); os segredos das
controladoras ficam em variáveis de ambiente, nomeadas no próprio arquivo. Sem
hardware, rode o roteiro de bancada — 41 passos com relógio simulado, sem banco
de dados:

```bash
node apps/local/dist/main.js simular-portao
```

Subir a segunda leitura de verdade (ver [servicos/reconhecimento/README.md](servicos/reconhecimento/README.md)):

```bash
cd servicos/reconhecimento
python -m venv .venv && .venv/bin/python -m pip install -r requirements.txt
RECONHECIMENTO_TOKEN="o mesmo do .env" .venv/bin/python servico.py   # baixa ~11 MB de modelos na 1ª vez
```

As telas são servidas pelos próprios servidores, sem nada a mais para instalar:

```bash
# Na nuvem: painéis em / e aplicativo do morador em /app.
SITE_DO_PAINEL=apps/web/dist SITE_DO_APP=apps/morador/dist node --env-file=.env apps/api/dist/main.js

# No condomínio: a tela da portaria, na rede local (porta 8081).
# Caminho ABSOLUTO: `npm run -w` entra em apps/local antes de rodar, e um
# caminho relativo seria procurado a partir de lá.
SITE_DA_PORTARIA="$PWD/apps/portaria/dist" npm run agente -w @sg/local
```

Para desenvolver as telas com recarga automática: `npm run dev -w @sg/portaria`
(porta 5173), `-w @sg/web` (5174) ou `-w @sg/morador` (5175); cada uma
encaminha a API para a porta certa.

## Ver as telas com conteúdo (demonstração)

As telas recém-instaladas abrem vazias. `scripts/demo/` monta um condomínio
fictício para olhar o produto funcionando — **não é teste e não roda na CI**:

```bash
npx tsx --env-file=.env scripts/demo/popular.ts        # condomínio, moradores, veículos, 2 semanas de histórico
npx tsx scripts/demo/codigo.ts                        # código do MFA da síndica de demonstração
npx tsx --env-file=.env scripts/demo/criar-sindico.ts # conta de síndico que entra SEM código (ver abaixo)
npx tsx --env-file=.env scripts/demo/servidor-local.ts # token para inscrever um servidor local
node scripts/demo/placa-de-rele-falsa.mjs             # portão de mentira na porta 9100, para a portaria ter um portão
```

A placa falsa responde ao contrato `rele-http` com física simulada (abre em 6 s,
fica 10 s aberta) e aceita mexer nos sensores à mão:

```bash
curl "http://127.0.0.1:9100/bancada?laco=1"
curl "http://127.0.0.1:9100/bancada?fotocelula=INTERROMPIDA"
curl "http://127.0.0.1:9100/bancada?falha=1"
```

As senhas ficam no que `popular.ts` imprime. O condomínio chama-se
"Residencial Jardim das Acácias". Rodar o script de novo **aposenta** a execução
anterior (condomínio desativado, com sufixo no nome) e cria outra com os mesmos
nomes e senhas — ele não apaga a anterior porque histórico e auditoria têm
gatilho de somente-inserção no banco, e isso vale inclusive para um script de
demonstração.

### Entrar no painel sem o segundo fator

Síndico, administrador, suporte e superadmin **têm** de usar segundo fator
(decisão da Fase 1), e digitar código de aplicativo autenticador a cada login
atrapalha quem só quer olhar as telas. Para isso existe
`scripts/demo/criar-sindico.ts`: ele cria a conta com papel de síndico no
condomínio da demonstração e põe o e-mail em `MFA_DISPENSADO_PARA` no `.env`.

```bash
npx tsx --env-file=.env scripts/demo/criar-sindico.ts
# ou: ... criar-sindico.ts eu@teste.local "Meu Nome" MinhaSenha@2026
```

Reinicie a API depois (ela lê o `.env` na partida) e entre em
<http://localhost:4000> — o login devolve `PRONTO` direto, sem o passo do
código.

Para o **painel da plataforma** (criar condomínios, cadastrar o primeiro
usuário da gestão de cada um, inscrever servidores locais) o papel é
`SUPERADMIN`. Numa instalação nova ele nasce do `npm run db:seed`, que só age
enquanto não houver nenhum. Para acrescentar outro — ou para um que entre sem
o autenticador:

```bash
npx tsx --env-file=.env scripts/criar-superadmin.ts admin@suaempresa.com.br "Nome" --sem-codigo
```

Sem senha no comando ele sorteia uma forte e a imprime uma vez; sem
`--sem-codigo` a conta configura o autenticador na primeira entrada, como em
produção.

A dispensa é **por conta** e tem três travas:

- **não vale em produção**: com `NODE_ENV=production` e a lista preenchida a API
  se recusa a subir, com a mensagem dizendo por quê — não é um aviso que dá para
  deixar passar;
- **grita na partida**: com alguém na lista, o `AuthService` registra um `WARN`
  nomeando as contas dispensadas em todo boot;
- **deixa rastro**: toda entrada por esse caminho grava
  `LOGIN_SEM_SEGUNDO_FATOR_DISPENSADO` na auditoria, com autor e IP. Dispensar o
  fator não dispensa a trilha.

As outras contas não mudam: `sindico@demonstracao.local` continua parando no
passo `MFA`. Para voltar ao normal, apague o e-mail da linha
`MFA_DISPENSADO_PARA` do `.env` e reinicie — a conta continua de pé e volta a
configurar um segundo fator na primeira entrada.

Com a internet fora, síndico e porteiro operam pelo próprio servidor local
(`bloquear-placa`, `liberar-placa`, `bloquear-portao`, `registrar-manual`); toda
ordem tem prazo, quem mandou e por quê, e vira evento para a nuvem depois.

**Antes de produção:** separar o papel do banco que roda as migrações (dono das tabelas) do papel que a API usa (sem poder de `ALTER TABLE`), para que nem uma injeção de SQL consiga desligar o RLS.

## Documentos

| Documento | Conteúdo |
|---|---|
| [docs/00-prompt-mestre.md](docs/00-prompt-mestre.md) | Requisitos do projeto |
| [docs/01-pesquisa.md](docs/01-pesquisa.md) | Fase 0: concorrentes, incidentes, LPR, emergência, LGPD |
| [docs/02-arquitetura.md](docs/02-arquitetura.md) | Arquitetura, fluxos, estados do portão, tecnologias, dados |
| [docs/03-equipamentos-e-infraestrutura.md](docs/03-equipamentos-e-infraestrutura.md) | Equipamentos, elétrica, rede, custos |
| [docs/04-seguranca-e-riscos.md](docs/04-seguranca-e-riscos.md) | Ameaças, requisitos de segurança, riscos, validação presencial |
| [docs/05-mvp-e-perguntas.md](docs/05-mvp-e-perguntas.md) | MVP, cronograma, próximas tarefas e perguntas |
| [docs/06-fase3-backend.md](docs/06-fase3-backend.md) | Fase 3: permissões, fluxos, servidor do condomínio, simulador, LGPD |
| [docs/07-fase4-reconhecimento.md](docs/07-fase4-reconhecimento.md) | Fase 4: captura, leitura da placa, confiança, cor, fraude, drivers de câmera e cenários |
| [docs/08-fase5-automacao.md](docs/08-fase5-automacao.md) | Fase 5: máquina de estados do portão, verificações locais, drivers de controladora, contingência, relógio, bancada e o serviço de segunda leitura |
| [docs/09-fase6-interfaces.md](docs/09-fase6-interfaces.md) | Fase 6: portaria sem internet, painéis do condomínio e da plataforma, aplicativo do morador e notificações |
