# SmartGate

Plataforma de controle de acesso veicular para condomínios (leitura de placa, visitantes com prazo, portaria em tempo real, emergência e operação local sem internet).

Estado: **Fase 6 (interfaces) entregue.** Fases 0 a 5 concluídas. Detalhes da Fase 6 em [docs/09-fase6-interfaces.md](docs/09-fase6-interfaces.md).

O que ainda não está entregue está listado no fim de cada relatório de fase: hardware em [docs/08 §8](docs/08-fase5-automacao.md#8-o-que-não-está-entregue-depende-do-mundo-físico) (bancada e medição com a câmera no local) e, em [docs/09 §9](docs/09-fase6-interfaces.md#9-o-que-não-está-entregue), push nativo, e-mail e HTTPS na rede da portaria.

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
| Painéis | `apps/web` | Painel do condomínio (cadastros, histórico, configuração, auditoria) e da plataforma (visão geral, instalação, suspensão) |
| Aplicativo do morador | `apps/morador` | Web instalável: veículos, liberação de visitante com prazo, histórico da unidade, avisos e botão de emergência. Nunca abre portão |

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
"Residencial Jardim das Acácias"; rodar o script de novo refaz o mesmo conjunto.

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
