# SmartGate

Plataforma de controle de acesso veicular para condomínios (leitura de placa, visitantes com prazo, portaria em tempo real, emergência e operação local sem internet).

Estado: **Fase 4 (reconhecimento) entregue.** Fases 0 a 3 concluídas. Detalhes da Fase 4 em [docs/07-fase4-reconhecimento.md](docs/07-fase4-reconhecimento.md).

## O que existe

| Parte | Onde | O que faz |
|---|---|---|
| Regras de acesso | `packages/regras` | Decide abrir / negar / chamar a portaria; função pura testada caso a caso; placas antigas e Mercosul, sem "corrigir" caractere ambíguo |
| Protocolo | `packages/protocolo` | Mensagens nuvem ↔ condomínio e assinaturas Ed25519 |
| Reconhecimento | `packages/reconhecimento` | Quadros da câmera → uma passagem: qualidade da captura, consenso entre quadros, confiança em três faixas, carona, placa em dois portões e tentativas repetidas; nenhuma mensagem carrega placa |
| Drivers | `packages/drivers` | Tradução do evento de cada fabricante (contrato próprio e Hikvision ANPR) e contrato da segunda leitura |
| API da nuvem | `apps/api` | Login com MFA obrigatório para gestão, sessões com detecção de roubo de token, isolamento entre condomínios no próprio banco (RLS), auditoria imutável, cadastro e revogação de servidores locais, canal de sincronização |
| Servidor local | `apps/local` | Instalação por token de uso único, só aplica pacote assinado pela nuvem, fila de eventos (outbox) que entrega cada evento exatamente uma vez, receptor HTTP das câmeras e simulador de cenários |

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
