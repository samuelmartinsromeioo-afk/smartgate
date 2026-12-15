# Relatório de homologação — SmartGate v1

> Entregável da Fase 7 (§20 do prompt mestre). Documento de aceite: ele diz o
> que foi verificado, **como qualquer pessoa reproduz a verificação**, o que
> falhou, o que foi corrigido e o que ainda não pode ser homologado.

| | |
|---|---|
| **Versão** | 0.1.0 |
| **Data** | 2026-12-15 |
| **Escopo** | Fases 2 a 7: infraestrutura, backend, reconhecimento, automação e contingência, interfaces, segurança |
| **Fora do escopo** | Fase 8 (vistoria, instalação, treinamento e operação assistida) |
| **Ambiente verificado** | Desenvolvimento, com portão e câmera **simulados**. Nenhum equipamento de campo foi usado |

---

## 1. Em uma página

**Pode ser homologado em software:** cadastro e autorização, decisão de acesso,
contingência sem internet, portaria funcionando com a internet fora, interfaces,
avisos (inclusive push), auditoria, isolamento entre condomínios e entre
unidades, recuperação de conta e o backup com restauração conferida.

**NÃO pode ser homologado ainda**, e não por falta de código:

1. **Reconhecimento em campo.** Nenhuma medição vale sem câmera no local. Todo
   número de reconhecimento deste relatório vem de imagem sintética ou cenário
   simulado. O §19 exige medir leituras certas, erradas e não lidas, acerto de
   cor e modelo, tempo de resposta e **falsas autorizações (meta: zero)** com a
   câmera comprada, no portão, variando horário, clima, distância, velocidade,
   iluminação, ângulo e tipo de placa.
2. **Bancada do portão com o equipamento real.** O roteiro de 41 passos existe e
   roda contra portão simulado; contra a controladora comprada, ainda não.
3. **Teste de invasão por terceiro.** O §19 pede isso antes de produção. A suíte
   desta fase foi escrita por quem escreveu o sistema: ela encontra o que eu sei
   procurar. Escopo sugerido na seção 7.
4. **HTTPS.** Sem ele o push não funciona (o navegador exige origem segura) e
   nada no §14 sobre "HTTPS obrigatório" está atendido. É configuração do proxy
   reverso, não da API.

**Enquanto 1 e 2 não forem feitos, a abertura automática não deve ser ligada** —
é o que o §19 determina ("sem abertura automática enquanto os critérios de
aceitação não forem atingidos"), e o software respeita isso: toda dúvida vai
para a portaria em vez de abrir.

---

## 2. Como reproduzir tudo

Pré-requisitos: Node 22+, PostgreSQL 17 com usuário **sem** superusuário, e
`.env` gerado (`npm run gerar-env`).

```bash
npm install
npm run db:migrate && npm run db:migrate:local
npm run build

npm run lint          # eslint, zero aviso tolerado
npm run typecheck     # TypeScript em todos os pacotes
npm test              # verificações de unidade
npm run e2e           # ponta a ponta: sobe uma API nova por suíte (porta 4000 livre)
```

Resultado nesta máquina, nesta data:

| Comando | Resultado |
|---|---|
| `npm run lint` | sem erro, sem aviso |
| `npm run typecheck` | sem erro |
| `npm test` | **469 verificações** em 38 arquivos, todas passando |
| `npm run e2e` | **6 suítes**, todas passando (contagem por suíte na seção 3) |

Para olhar o produto funcionando com conteúdo, e não só os testes:

```bash
npx tsx --env-file=.env scripts/demo/popular.ts   # condomínio fictício completo
node scripts/demo/placa-de-rele-falsa.mjs         # portão simulado na porta 9100
```

---

## 3. Mapa do §19, item por item

Marcação: **A** = automatizado e passando; **S** = verificado em simulação (o
software está pronto, falta o equipamento); **P** = pendente, com o porquê.

### 3.1 Funcionais

| Item do §19 | | Onde |
|---|---|---|
| Veículo autorizado | **A** | `decisao.test.ts`, `decisor.test.ts`, `verifica-fase3.ts` |
| Veículo não cadastrado | **A** | `decisao.test.ts`, `verifica-fase3.ts` |
| Veículo bloqueado | **A** | `decisao.test.ts`, `decisor.test.ts`, `verifica-fase3.ts` |
| Placa inválida | **A** | `placa.test.ts` (formatos antigo e Mercosul, caractere inválido) |
| Placa parcialmente ilegível | **A** | `qualidade.test.ts`, `consenso.test.ts`, `verifica-fase4.ts` |
| Placa duplicada | **A** | `verifica-fase3.ts` (unicidade por condomínio), `passagem.test.ts` |
| Morador ou unidade inativos | **A** | `decisao.test.ts`, `decisor.test.ts`, `verifica-fase3.ts` |
| Autorização expirada | **A** | `decisor.test.ts`, `portaria-fila.test.ts`, `verifica-fase3.ts` |
| Cor ou modelo divergentes | **A** | `cor.test.ts`, `consenso.test.ts`, `verifica-fase4.ts` |
| Visitante no prazo | **A** | `decisao.test.ts`, `verifica-fase3.ts` |
| Horário permitido para visitante (§12.2) | **A** | `decisao.test.ts` (dentro, fora, dia errado, saída livre), `verifica-fase3.ts` (configuração) |
| Visitante vencido | **A** | `decisao.test.ts`, `verifica-fase5.ts` (inclusive offline) |
| Visitante cancelado | **A** | `decisao.test.ts`, `verifica-fase3.ts` |
| Vagas esgotadas | **A** | `configuracao.test.ts`, `decisao.test.ts`; limite de 3 simultâneas por unidade confirmado em execução |
| Aviso à portaria ao cadastrar visitante | **A** | `verifica-fase6.ts` (a liberação viaja no pacote e aparece na tela da portaria) |
| Avisos de entrada e saída ao morador | **A** | `verifica-fase3.ts`, `verifica-fase7.ts` (push entregue e cifrado) |

### 3.2 Emergência

| Item do §19 | | Onde |
|---|---|---|
| Botão acionado e viatura chegando | **A** | `decisor.test.ts`, `verifica-fase3.ts` |
| Viatura sem emergência acionada (alerta, não abre) | **A** | `decisao.test.ts` (`VIATURA_SEM_EMERGENCIA`), `cenario.test.ts` (cenário `viatura.json`) |
| Abertura remota pelo morador e pelo síndico | **A** | `verifica-fase3.ts`. O aplicativo **nunca** abre portão (§12.4): o que o morador aciona é a janela de emergência |
| Abuso do botão | **A** | `verifica-fase3.ts` (`EMERGENCIA_ACIMA_DO_LIMITE`), e agora também alerta de vigilância |
| Emergência sem internet | **A** | `verifica-fase5.ts` |

### 3.3 Segurança física

Todos por `bancada.test.ts` (roteiro de 41 passos com relógio simulado),
`maquina.test.ts` e `controladora.test.ts`. **S**, não A: a lógica está provada;
o equipamento comprado, não.

| Item do §19 | | Observação |
|---|---|---|
| Fotocélula acionada | **S** | A máquina de estados não comanda com fotocélula interrompida |
| Obstáculo no fechamento | **S** | Borda de segurança reverte o movimento |
| Falha de sensor | **S** | Sensor mudo por tempo demais vira falha, e falha trava o comando |
| Falha do automatizador | **S** | Portão que não confirma movimento vira `FALHA`, não "aberto" |
| Falha de alimentação | **S** | `verifica-fase5.ts`: na volta, o estado é redescoberto antes de qualquer comando |
| Acionamento manual | **S** | Registrado como operação manual e sincronizado |
| Comando em estado incompatível | **S** | `COMANDO_RECUSADO` com motivo; 13 verificações locais antes de qualquer pulso |
| Perda de comunicação com a controladora | **S** | `portao.test.ts`, `portoes.test.ts`: o portão vira indisponível e a decisão vai para a portaria |

> Exercitado também contra uma placa de relé **de mentira** falando o contrato
> `rele-http` (`scripts/demo/placa-de-rele-falsa.mjs`), com a cadeia completa:
> câmera → reconhecimento → dúvida → fila da portaria → porteiro confirma →
> máquina de estados → pulso → portão abre, fica aberto e fecha sozinho; e o
> evento chega à nuvem.

### 3.4 Infraestrutura

| Item do §19 | | Onde |
|---|---|---|
| Queda de internet | **A** | `verifica-fase5.ts`: decide local, enfileira, sincroniza na volta |
| Queda de energia | **A** | `verifica-fase5.ts` (partida: redescobre o estado antes de comandar) |
| Reinício do servidor | **A** | `verifica-fase5.ts`, `verifica-fase6.ts` |
| Reinício da câmera | **A** | `receptor.test.ts`, `reconhecimento.test.ts` (evento repetido é idempotente) |
| Banco indisponível | **A** | `verifica-fase5.ts` (o portão continua operando pelo cache local) |
| Falha de sincronização | **A** | `verifica-fase2.ts`, `verifica-fase5.ts` (outbox, sem perda e sem duplicidade) |
| Visitante cadastrado durante a queda | **A** | `verifica-fase5.ts` |
| **Disco cheio** | **P** | Ver seção 6 |
| **Falha de backup** | **A/P** | Falha de integridade e chave errada: **A** (seção 3.6). Disco cheio no meio do backup: **P** |

### 3.5 Segurança da informação

Suíte dedicada: `scripts/e2e/verifica-fase7.ts`, **192 verificações**, todas
passando. Detalhe em [`10-fase7-seguranca.md`](10-fase7-seguranca.md) §2.

| Item do §19 | | Verificações |
|---|---|---|
| Acesso sem autenticação | **A** | 17 rotas → 401; JWT de outra chave, token inventado e desafio de MFA recusados |
| Escalada de privilégio | **A** | 21 combinações papel × rota de plataforma → 403; morador não vira gestão; morador não aprova o próprio veículo |
| Acesso cruzado entre condomínios | **A** | 10 rotas do vizinho → 403; id do vizinho no corpo recusado; IDOR → 404; RLS confirmado na listagem |
| Acesso cruzado entre unidades | **A** | Veículo, visitante, emergência, histórico e caixa de avisos |
| SQL injection | **A** | 4 cargas em filtro, corpo e e-mail do login; tabelas intactas depois |
| XSS | **A** | Carga volta como dado; rota de dados só responde JSON; cabeçalhos do helmet |
| CSRF | **A** | Cookie HttpOnly + SameSite=Strict + preso em `/auth`; sem CORS; formulário de outro site barrado |
| Reuso de token | **A** | Renovação gira; reuso derruba a família; sair revoga na hora |
| Repetição de comando | **A** | Mesmo código TOTP recusado na segunda vez; evento idempotente pelo id; token de instalação de uso único |
| Adulteração de parâmetros | **A** | `situacao: ATIVO` ignorado; id fora de UUID barrado; corpo > 100 kB recusado; prazo invertido → 400 |
| Adulteração de eventos | **A** | Evento gravado com o condomínio do servidor **autenticado**, não com o que o evento disser |
| Análise de vulnerabilidades e teste de invasão | **P** | Seção 7 |

### 3.6 Backup (§18)

| O que | | Como foi verificado |
|---|---|---|
| Backup cifrado, com manifesto | **A** | `scripts/backup/backup.mjs fazer`: AES-256-GCM em fluxo, SHA-256 do dump e do arquivo |
| Verificação de integridade | **A** | Um byte trocado no meio do arquivo faz a restauração parar — pelo manifesto e, sem ele, pelo GCM |
| Chave errada não restaura | **A** | GCM recusa em vez de restaurar lixo |
| Restauração em banco novo | **A** | Executada: tabelas e contagens conferidas contra a origem |
| Restauração **do banco da nuvem** | **P** | Falta o papel `sg_backup` (exige superusuário do Postgres) — ver seção 6 |
| Não sobrescrever produção por acidente | **A** | Destino obrigatório; se for o da `DATABASE_URL`, exige `--forcar` |
| Cópia externa | **P** | Rotina de cópia para fora da máquina é da implantação |
| RPO 15 min / RTO 4 h | **P** | Metas de nuvem; dependem do provedor contratado na Fase 8 |

---

## 4. Achados de segurança

### 4.1 Corrigidos nesta fase

| # | Achado | Gravidade | Correção |
|---|---|---|---|
| 1 | Texto de quatro avisos (`VEICULO_PASSOU`, `VISITANTE_PASSOU`, `POSSIVEL_CLONE`, `SUSPEITA_NO_PORTAO`) trazia a **placa completa**. Inofensivo enquanto só existia na caixa atrás do login; ao ligar o push, viraria placa de morador na tela bloqueada, à vista de quem passasse perto (§15) | **Alta** | Push esconde a placa (`•••••17`); a caixa continua completa. Trava em `web-push.test.ts` |
| 2 | A fila de push era lida pelo cliente cru, e a tabela de avisos está sob RLS com FORCE: a consulta devolvia **zero linhas, sem erro**. Nenhum push sairia e nada no log diria por quê | **Alta** (indisponibilidade silenciosa) | Leitura por `comPlataforma`. Foi o isolamento falhando fechado, como desenhado |
| 3 | Cookie da renovação com `SameSite=Lax`: um site de terceiro conseguiria fazer o navegador girar a sessão de quem estivesse logado | Média | `SameSite=Strict` |
| 4 | **Nenhuma forma de trocar a própria senha.** Quem recebia a senha inicial ficava com ela para sempre | Média | `POST /auth/senha`, exigindo a senha atual |
| 5 | Nenhuma recuperação de conta, contrariando o §14 | Média | Fluxo completo; ver [`10-fase7-seguranca.md`](10-fase7-seguranca.md) §3 |
| 6 | O backup não funcionava: `pg_dump` do usuário da aplicação falha por causa do `FORCE ROW LEVEL SECURITY` | Média | Papel `sg_backup` com `BYPASSRLS`, separado da API. O script detecta e imprime o SQL |
| 7 | `SITE_DA_PORTARIA` relativo não funcionava com o comando do próprio README: a tela respondia 404 sem dizer por quê | Baixa | Caminho conferido na partida, com a pasta nomeada no erro |
| 8 | **Todas as câmeras de um condomínio compartilhavam um segredo só** (`CAMERAS_TOKEN`), contra o §14 ("nem senha compartilhada entre equipamentos"). Arrancar uma câmera do poste daria o direito de falar em nome de todas | Média | `segredoEm` por câmera; o comum sobrevive para instalação antiga, com aviso alto no log. Ver [docs/10 §4.6](10-fase7-seguranca.md) |
| 9 | Visitante não tinha horário permitido, embora o §12.2 liste isso entre o que o condomínio configura | Baixa | `horariosDeVisitante`, só na entrada. Ver [docs/10 §4.5](10-fase7-seguranca.md) |

### 4.2 Examinados e aceitos como estão

Precisam do seu "de acordo" (§24: "vulnerabilidades críticas e altas corrigidas
ou formalmente aceitas por mim"). **Nenhum destes é crítico ou alto.**

| Achado | Gravidade | Por que aceito |
|---|---|---|
| Em algumas rotas de escrita, a validação do corpo roda antes da autorização: corpo malformado responde 400 mesmo para quem levaria 403, revelando os nomes dos campos do esquema | Baixa | O formato do pedido não é segredo — o JavaScript do painel o contém. Nada é escrito; o controle de acesso continua aplicado |
| O limite de requisições é em memória, por instância de API | Baixa | Há uma instância no piloto. Com mais de uma, trocar por contador compartilhado (anotado no código) |
| Marcar como lido um aviso alheio responde 204 e não marca nada | Nenhuma | Responder igual nos dois casos é de propósito: 404 revelaria que aquele aviso existe |
| Driver `controlid` **não verificado** em bancada | Média | Só sobe com `PERMITIR_CONTROLADORA_NAO_VERIFICADA=1`, que não é o padrão. Precisa ser conferido no manual do equipamento comprado (Fase 8) |
| Câmera e controladora autenticam-se ao servidor local, mas **não ao contrário** (o §14 pede "autenticação mútua"). O servidor local ↔ nuvem é mútuo: desafio Ed25519 num sentido, pacote assinado no outro | Baixa | Autenticação mútua com câmera e controladora exigiria TLS com certificado de cliente **dentro da rede do condomínio**, em equipamento que muitas vezes nem suporta. A mitigação é de rede: segmento isolado só para câmeras e automação, verificado na vistoria (Fase 8). Cada equipamento já tem segredo próprio, então um aparelho desconhecido não envia comando |

---

## 5. Critérios de aceitação da v1 (§24)

| Critério | Situação |
|---|---|
| Reconhecimento validado em condições reais, sem falsas autorizações | **Pendente** — exige câmera no local (Fase 8) |
| Moradores e visitantes autorizados corretamente, com expiração automática inclusive offline | **Atendido** (`verifica-fase3.ts`, `verifica-fase5.ts`) |
| Portaria avisada na hora quando um visitante é cadastrado | **Atendido** (`verifica-fase6.ts`) |
| Morador consulta histórico e recebe avisos dos veículos da unidade | **Atendido** (`verifica-fase3.ts`, `verifica-fase7.ts`) |
| Fluxo de emergência testado, sem abertura só pela aparência de viatura | **Atendido** (`decisao.test.ts`, cenário `viatura.json`) |
| Portões integrados, com todos os sensores funcionando | **Simulado** — falta a bancada com o equipamento real |
| Abertura manual documentada e testada | **Atendido** em simulação; documentar no treinamento (Fase 8) |
| Operação local sem internet dentro das regras | **Atendido** (`verifica-fase5.ts`, `verifica-fase6.ts`) |
| Eventos sincronizados sem perda nem duplicidade | **Atendido** (`verifica-fase2.ts`, `verifica-fase5.ts`) |
| Superadministrador cadastra condomínios e gera a instalação do servidor local | **Atendido** (`verifica-fase2.ts`, `verifica-fase6.ts`) |
| Isolamento entre condomínios e entre unidades testado | **Atendido** (`verifica-fase7.ts`, seções 4 e 5) |
| **Backup restaurado em teste** | **Parcial** — caminho inteiro exercitado contra o banco do servidor local; contra o da nuvem falta o papel `sg_backup` (seção 6) |
| Vulnerabilidades críticas e altas corrigidas ou formalmente aceitas | **Atendido quanto ao que foi encontrado** (seção 4); falta o teste de terceiro |
| Equipe do condomínio treinada | **Fase 8** |

---

## 6. O que falta, e de quem é

### Precisa de você, uma vez só

**Criar o papel do backup.** Exige superusuário do Postgres, que é seu:

```sql
CREATE ROLE sg_backup WITH LOGIN PASSWORD 'troque-esta-senha' BYPASSRLS;
GRANT CONNECT ON DATABASE smartgate_dev TO sg_backup;
GRANT USAGE ON SCHEMA public TO sg_backup;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO sg_backup;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO sg_backup;
```

Depois, em `.env`:
`BACKUP_DATABASE_URL=postgresql://sg_backup:SENHA@localhost:5432/smartgate_dev`
e `node scripts/backup/backup.mjs verificar` fecha o critério do §24.

### Precisa do mundo físico (Fase 8)

| O que | Roteiro pronto |
|---|---|
| Bancada do portão com a controladora comprada | `node apps/local/dist/main.js simular-portao --real` (41 passos, mesmo roteiro do CI) |
| Conferir o driver Control iD no manual do equipamento | — |
| Medição do reconhecimento no portão | §19; planilha de medição na Fase 8 |
| Disco cheio | Partição pequena e dedicada para `dados-locais/`; encher e conferir que o servidor local recusa gravar sem perder evento já enfileirado |
| Rede segmentada | Vistoria |
| HTTPS | Proxy reverso; `TRUST_PROXY` já existe na API |
| Cópia externa do backup | Rotina de cópia para fora da máquina |

---

## 7. Escopo sugerido para o teste de invasão

A ser contratado antes de produção (§19). Sugestão de escopo, para o
contratante não precisar escrever do zero:

- **Caixa cinza**: dar ao testador uma conta de morador, uma de porteiro e uma
  de síndico, em dois condomínios, e o código.
- **Foco**: travessia entre condomínios e entre unidades (é o que mais importa
  neste produto), cadeia de autenticação e MFA, recuperação de conta, canal de
  sincronização (WebSocket com desafio Ed25519) e a tela da portaria, que é
  servida na rede local e é a máquina mais exposta do condomínio.
- **Explicitamente no escopo**: tentar fazer o portão abrir sem autorização, por
  qualquer caminho — é o único ativo em que uma falha vira risco físico.
- **Explicitamente fora**: negação de serviço volumétrica e engenharia social
  com os moradores.
- **Entregar**: achados com gravidade, prova de conceito e reteste depois da
  correção.

---

## 8. Assinaturas

O §24 pede aprovação final com três partes. Esta página existe para elas.

| Papel | Nome | Data | De acordo |
|---|---|---|---|
| Responsável técnico pelos equipamentos | | | |
| Responsável pela infraestrutura | | | |
| Administração do condomínio | | | |
| Plataforma (SmartGate) | | | |

**Ao assinar, as partes estão de acordo com:** o que está atendido (seções 3 e
5), os achados aceitos como estão (seção 4.2) e o fato de que **a abertura
automática só será ligada depois da medição de reconhecimento em campo e da
bancada com o equipamento real** (seção 1).
