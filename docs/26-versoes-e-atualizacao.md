# Registro de versões e plano de atualização

> §23, itens 22 e 23. Estão juntos porque respondem à mesma pergunta: *o que está
> rodando agora, e como se muda isso sem derrubar o condomínio.*

---

## 1. Como as versões funcionam aqui

| Peça | Versão | Onde se vê |
|---|---|---|
| Plataforma (tudo) | `package.json` da raiz | `0.1.0` |
| Servidor local | `VERSAO_DO_SOFTWARE` em `apps/local/src/agente.ts` | `diagnostico`, e no painel |
| **Pacote de cadastros** | Número inteiro, sobe a cada mudança | `diagnostico` e painel → Equipamentos |
| Migrações do banco | Pasta em `prisma/migrations/` | `_prisma_migrations` |

> **Pacote não é versão de software.** Ele é a versão do *cadastro* que o
> condomínio tem. "Pacote 7" quer dizer que o servidor local tem a sétima versão
> do cadastro daquele condomínio. Os dois números são independentes: o painel
> mostra os dois lado a lado de propósito.

**Regra do pacote:** o servidor local só aplica pacote **assinado pela nuvem**
(Ed25519). Pacote adulterado é recusado e vira evento de diagnóstico.

---

## 2. Registro de versões

Uma linha por versão que foi para produção. Preencha **ao publicar**, não depois.

| Versão | Data | O que mudou | Migração? | Quem publicou | Rollback feito? |
|---|---|---|---|---|---|
| 0.1.0 | — | Fases 0 a 8. Ainda não publicada em condomínio real | — | — | — |

### O que já existe no repositório

| Fase | Entregue em | Resumo | Relatório |
|---|---|---|---|
| 0 — Pesquisa | 2026-12-10 | Levantamento e viabilidade | [`01`](01-pesquisa.md) |
| 1 — Planejamento | 2026-12-10 | Arquitetura, equipamentos, riscos, MVP | [`02`](02-arquitetura.md) a [`05`](05-mvp-e-perguntas.md) |
| 2 — Infraestrutura | 2026-12-10 | Banco, autenticação, canal nuvem ↔ local | — |
| 3 — Backend | 2026-12-10 | API, cadastros, autorização, auditoria | [`06`](06-fase3-backend.md) |
| 4 — Reconhecimento | 2026-12-10 | Captura, leitura, confiança, simulador | [`07`](07-fase4-reconhecimento.md) |
| 5 — Automação | 2026-12-10 | Controladora, máquina de estados, offline | [`08`](08-fase5-automacao.md) |
| 6 — Interfaces | 2026-12-11 | Painéis, portaria, aplicativo do morador | [`09`](09-fase6-interfaces.md) |
| 7 — Segurança e testes | 2026-12-15 | Suíte de ataque, recuperação de conta, push, vigilância, backup | [`10`](10-fase7-seguranca.md), [`11`](11-homologacao.md) |
| 8 — Implantação | 2026-12-15 | Vistoria, instalação, manuais, homologação em campo, operação | [`27`](27-fase8-implantacao.md) |

---

## 3. Plano de atualização

### Princípios (§18)

1. **Versionada**: toda mudança tem commit e, quando vai a produção, uma linha
   na tabela acima.
2. **Assinada**: o pacote de cadastros é assinado pela nuvem; o servidor local
   recusa o que não for.
3. **Testada**: `npm run ci` e `npm run e2e` passam **antes** de publicar. Sem
   exceção, nem para "correção de uma linha".
4. **Com rollback**: toda atualização tem caminho de volta, decidido antes de
   subir.
5. **Em janela**: atualização de servidor local é combinada com o condomínio.
6. **Nada de firmware automático** que mude o comportamento do automatizador sem
   validação técnica.

### Ordem obrigatória

```
1. Banco (migração)  →  2. API  →  3. Servidores locais  →  4. Telas
```

**Por que nesta ordem:** a API nova sabe ler o banco velho e o novo (migrações
são aditivas); o servidor local velho sabe falar com a API nova. O contrário não
é verdade. Inverter a ordem derruba condomínio.

### Atualizar a nuvem

```bash
git pull
npm install
npm run ci                 # TEM de passar
npm run db:deploy          # migrações (aditivas)
# reiniciar a API
curl -fsS https://api.../saude
```

Confira depois: um login, um condomínio no painel, e um servidor local
reconectando (painel → Equipamentos).

### Atualizar um servidor local

Janela combinada. **Avise a portaria**: durante o reinício, o portão abre na
chave.

```bash
cd /opt/smartgate
git pull && npm install && npm run ci
sudo systemctl stop smartgate-local
npm run db:deploy
sudo systemctl start smartgate-local
node apps/local/dist/main.js diagnostico
```

**Terminou quando** o `diagnostico` sai limpo, o pacote foi aplicado e o portão
respondeu a um comando da portaria.

> Atualize **um condomínio de cada vez**, com pelo menos um dia entre eles. Se o
> primeiro revelar problema, os outros não foram afetados.

---

## 4. Rollback

### Código

```bash
git checkout <tag-anterior>
npm install && npm run build
# reiniciar o serviço
```

### Migração

**Migração é aditiva** — coluna nova é opcional, tabela nova não quebra quem não
a conhece. Por isso o rollback de código quase nunca precisa de rollback de
banco: a versão antiga ignora o que não conhece.

Quando a migração **não** for aditiva (renomeia, remove, muda tipo), ela precisa
de:

1. um plano de volta escrito **antes** de subir;
2. backup verificado imediatamente antes;
3. janela combinada;
4. e, de preferência, ser quebrada em duas versões (uma que acrescenta, outra que
   remove depois que ninguém usa mais).

### Quando NÃO dá para voltar

| Situação | O que fazer |
|---|---|
| A migração apagou coluna | Restaurar do backup ([recuperação §4](24-recuperacao.md)) |
| O servidor local já aplicou pacote de formato novo | Ele continua funcionando com o cadastro que tem; atualize em vez de voltar |
| A chave VAPID foi trocada | Todo mundo registra o aparelho de novo. Não há volta |

---

## 5. Checklist de publicação

Antes:

- [ ] `npm run ci` passou
- [ ] `npm run e2e` passou (6 suítes)
- [ ] backup da nuvem feito **e verificado**
- [ ] migrações revisadas: são aditivas?
- [ ] rollback escrito
- [ ] janela combinada, se mexer em servidor local

Depois:

- [ ] `/saude` responde
- [ ] um login funciona
- [ ] os servidores locais reconectaram (painel → Equipamentos)
- [ ] nenhum alerta novo na auditoria
- [ ] linha acrescentada no registro de versões (§2)

---

## 6. O que fica para depois da v1

§25 deixa de fora, com a arquitetura preparada: prestadores e entregadores,
portaria remota, integração com CFTV, vagas e estacionamento, acesso de
funcionários, integração com administração condominial, relatórios avançados,
cobrança e mensalidades.

**Não comece nenhum desses antes da homologação em campo do primeiro
condomínio.** O que vem do campo muda prioridade — e costuma mudar muito.
