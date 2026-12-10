# SmartGate

Plataforma de controle de acesso veicular para condomínios (leitura de placa, visitantes com prazo, portaria em tempo real, emergência e operação local sem internet).

Estado: **Fase 3 (backend) entregue.** Fases 0, 1 e 2 aprovadas. Detalhes da Fase 3 em [docs/06-fase3-backend.md](docs/06-fase3-backend.md).

## O que existe

| Parte | Onde | O que faz |
|---|---|---|
| Regras de acesso | `packages/regras` | Decide abrir / negar / chamar a portaria; função pura testada caso a caso; placas antigas e Mercosul, sem "corrigir" caractere ambíguo |
| Protocolo | `packages/protocolo` | Mensagens nuvem ↔ condomínio e assinaturas Ed25519 |
| API da nuvem | `apps/api` | Login com MFA obrigatório para gestão, sessões com detecção de roubo de token, isolamento entre condomínios no próprio banco (RLS), auditoria imutável, cadastro e revogação de servidores locais, canal de sincronização |
| Servidor local | `apps/local` | Instalação por token de uso único, só aplica pacote assinado pela nuvem, fila de eventos (outbox) que entrega cada evento exatamente uma vez |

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
