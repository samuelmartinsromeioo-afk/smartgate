# Manual de manutenção

> §23, item 14. Para quem mantém o sistema depois que ele está rodando — e para
> o profissional que assumir isto sem ter participado da construção.

---

## 1. Rotina

| Quando | O quê | Como |
|---|---|---|
| **Diário** (automático) | Backup da nuvem | `node scripts/backup/backup.mjs fazer` em cron, com cópia para fora da máquina |
| **Semanal** | Olhar os alertas | Painel da plataforma → Auditoria, filtrando `ALERTA_` |
| **Mensal** | Backup **restaurado** | `node scripts/backup/backup.mjs verificar` |
| **Mensal** | Diagnóstico de cada servidor local | `node apps/local/dist/main.js diagnostico` |
| **Trimestral** | Conferir o [inventário](18-inventario-de-equipamentos.md) | No local |
| **Trimestral** | Limpar a lente das câmeras | Pano de microfibra. É a manutenção que mais rende |
| **Semestral** | Medir a autonomia do nobreak | Desligar o disjuntor e cronometrar |
| **Semestral** | Repetir a [medição do reconhecimento](20-homologacao-em-campo.md) | Amostra menor (15 passadas) só para detectar degradação |

> A limpeza da lente parece boba e é a maior causa de queda de leitura. Poeira e
> teia num poste de guarita acumulam rápido.

---

## 2. O comando que responde quase tudo

```bash
node apps/local/dist/main.js diagnostico
```

Em uma tela: se o servidor está inscrito, quando sincronizou, quantos eventos
estão na fila, se o relógio é confiável, disco e memória, as câmeras (e se cada
uma tem segredo próprio), os portões que subiram e os recusados, e os serviços
configurados.

**Comece por ele.** Noventa por cento dos chamados morrem aqui.

---

## 3. Sintoma → causa → o que fazer

### "O portão não abre sozinho para ninguém"

| Olhe | Se estiver assim | Faça |
|---|---|---|
| `diagnostico` → Portões | "nenhum em portoes.json" | A fiação não está configurada. Ver [instalação §7](13-instalacao-servidor-local.md) |
| `diagnostico` → Portões | "RECUSADO: driver não verificado" | Driver `controlid` sem a autorização explícita. Decida e registre |
| Aba Portões na portaria | FALHA | Problema físico. Chame a manutenção do portão |
| Aba Portões na portaria | BLOQUEADO | O síndico travou. Fale com ele |
| `diagnostico` → segunda leitura | "NÃO configurada" | Sem ela **toda** passagem vira dúvida. Suba o serviço Python |

### "Os carros caem na portaria todo dia"

| Causa provável | Como confirmar | O que fazer |
|---|---|---|
| Cor errada no cadastro | Histórico mostra `COR_DIVERGENTE` | Corrigir o cadastro. **Causa mais comum** |
| Lente suja | Olhar a câmera | Limpar |
| Segunda leitura fora | `diagnostico` | Subir o serviço |
| Limite de confiança apertado demais | Histórico mostra `CONFIANCA_BAIXA` com placa certa | Medir de novo e ajustar `limitesDeConfianca` |
| Câmera desalinhada | Placa pequena na imagem | Realinhar e medir a largura da placa em pixels |

### "O condomínio sumiu do painel"

| Olhe | O que quer dizer |
|---|---|
| `diagnostico` → última sincronização | "há 180 min" → internet do condomínio caiu |
| `diagnostico` → eventos na fila | Crescendo → o servidor está decidindo e guardando. **Normal** |
| Painel → situação do condomínio | SUSPENSO → a plataforma parou a sincronização de propósito |

> Internet caída **não para o portão**. O servidor local decide pelo cache. O que
> para é cadastro novo chegar lá e o aplicativo do morador. Passados os dias
> configurados (padrão 7), o servidor passa a mandar tudo para a portaria — é a
> trava para o cache não ficar velho demais.

### "Disco cheio"

O servidor avisa em dois degraus: **ATENÇÃO** abaixo de 15% e **FALHA** abaixo
de 5%, e os dois viram aviso para a gestão.

**O portão continua abrindo** — a decisão não depende de disco. O que se perde é
o **registro** das passagens, e isso é pior do que parece: tudo funciona e o
histórico fica com buraco.

O que costuma ocupar:

```bash
du -sh apps/local/dados-locais/*
# no Windows:
Get-ChildItem apps\local\dados-locais -Recurse | Measure-Object -Property Length -Sum
```

Normalmente é log do serviço. Configure rotação (`AppRotateFiles` no NSSM,
`journald` no systemd). **Nunca apague `dados-locais/chave-do-servidor.json`:**
sem ela o servidor perde a identidade e precisa de token novo.

### "O relógio está suspeito"

O servidor desconfia do próprio relógio quando ele anda para trás ou salta. Com
relógio suspeito, **prazo de visitante e janela de horário não valem** e tudo vai
para a portaria — de propósito: validade conferida por relógio errado não é
validade.

Conserte a hora (NTP) e deixe o servidor sincronizar com a nuvem. A suspeita só
sai quando houver fonte de hora externa de novo.

### "Uma câmera parou"

1. `diagnostico` mostra se ela está configurada.
2. `curl` de teste ([instalação §8](13-instalacao-servidor-local.md)) mostra se o
   caminho está certo:
   - `401` → segredo errado
   - `404` → nome ou driver fora do `cameras.json`
   - `202` → o servidor recebe; o problema é na câmera
3. Na câmera: energia (PoE), rede, e se o destino do evento ainda aponta para o
   servidor. Atualização de firmware costuma zerar isso.

---

## 4. Atualizar o software

Ver [versões e atualização](26-versoes-e-atualizacao.md). Em resumo:

```bash
git pull
npm install
npm run ci          # lint, typecheck, testes e build — tudo tem de passar
npm run db:deploy   # migrações
# reiniciar o serviço
node apps/local/dist/main.js diagnostico
```

**Nunca atualize firmware de automatizador junto com software.** §18 é explícito:
nada de firmware automático que mude o comportamento do automatizador sem
validação técnica. Se precisar, é outra janela, com bancada de novo.

---

## 5. Trocar o servidor local

1. Instale o novo pelo [roteiro](13-instalacao-servidor-local.md) (token novo).
2. Confira pelo `diagnostico` que ele aplicou o pacote.
3. **Só então** revogue o antigo no painel da plataforma.
4. Atualize o [inventário](18-inventario-de-equipamentos.md).

Nessa ordem: revogar antes deixa o condomínio sem sincronizar no intervalo.

> Eventos que ainda estavam na fila do servidor antigo **não migram**. Se ele
> ainda liga, deixe-o conectado até a fila zerar (`diagnostico` mostra) antes de
> revogar.

---

## 6. O que NÃO fazer

| Nunca | Por quê |
|---|---|
| Rodar o banco da nuvem com usuário superusuário | O RLS é ignorado, e o isolamento entre condomínios some |
| Dar `BYPASSRLS` ao usuário da aplicação | Mesma coisa. O papel do backup é separado por isso |
| Apagar linha de `access_events`, `audit_logs` ou `local_sync_events` | Há gatilho que recusa. E se não houvesse, não se faz |
| Editar `cameras.json`/`portoes.json` com o serviço rodando sem reiniciar | A configuração é lida na partida |
| Pôr segredo dentro de `cameras.json`/`portoes.json` | O arquivo guarda o **nome** da variável de ambiente (§21) |
| Compartilhar um segredo entre equipamentos | §14. O `diagnostico` avisa |
| Baixar `limitesDeConfianca` para "parar de cair na portaria" | É assim que nasce falsa autorização. Meça antes |

---

## 7. Quando escalar

| Situação | Para quem |
|---|---|
| Portão em FALHA física | Manutenção do portão (telefone no inventário) |
| Suspeita de placa clonada | Síndico **e** suporte da plataforma |
| Alerta de travessia entre condomínios | Suporte da plataforma, na hora |
| Backup que não restaura | Suporte da plataforma, na hora — **trate o backup como inexistente até resolver** |
| Qualquer suspeita de invasão | [Plano de resposta a incidentes](25-resposta-a-incidentes.md) |
