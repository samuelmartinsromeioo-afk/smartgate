# Plano de resposta a incidentes

> §23, item 19. O que fazer quando a suspeita é de **ataque**, não de defeito.
>
> Diferença prática: num defeito, você conserta. Num incidente, você **primeiro
> preserva a prova e contém**, depois conserta — porque mexer antes de entender
> apaga o rastro de como entraram, e sem isso eles entram de novo.

---

## 1. Classificação

| Nível | Quando | Prazo para agir |
|---|---|---|
| **CRÍTICO** | Abertura de portão sem autorização; acesso a dados de outro condomínio; conta de superadministrador comprometida; vazamento de dado pessoal | **Imediato**, a qualquer hora |
| **ALTO** | Conta de síndico ou administração comprometida; servidor local roubado; backup que não restaura; segredo de equipamento vazado | 4 horas |
| **MÉDIO** | Força bruta persistente; tentativa de travessia entre condomínios; câmera com firmware alterado | 24 horas |
| **BAIXO** | Tentativa isolada e barrada; varredura de porta | Registrar e acompanhar |

> **O que torna um incidente CRÍTICO neste produto** é o acesso físico. Dado
> vazado é grave; portão abrindo para quem não devia é grave **e** imediato,
> porque alguém pode estar entrando agora.

---

## 2. Os cinco passos

### 1) Detectar e registrar a hora

Abra um registro **na hora**, antes de mexer em qualquer coisa:

| | |
|---|---|
| Quando foi percebido (data e hora) | |
| Quem percebeu | |
| Como foi percebido (alerta, morador, porteiro, log) | |
| Condomínio(s) envolvido(s) | |
| Classificação inicial | |

### 2) Conter

| Situação | Contenção | **Não** faça |
|---|---|---|
| Conta comprometida | Revogue as sessões (troque a senha dela) e force MFA novo | Não apague a conta: o histórico dela é prova |
| Servidor local roubado | **Revogue no painel** — a conexão cai e a chave morre | Não espere para "ver se aparece" |
| Segredo de câmera vazado | Gere outro e reinicie o serviço | Não reaproveite o nome da variável sem trocar o valor |
| Portão abrindo sem autorização | Desligue a abertura automática (`exigirDuasLeituras: true`, `limitesDeConfianca.alta: 0.99`) | **Não desligue o sistema**: a portaria perde a tela e a visibilidade |
| Travessia entre condomínios | Revogue as sessões da conta e levante o que ela acessou na auditoria | Não presuma que não vazou: **verifique** |

> Desligar a abertura automática leva segundos e **não tranca ninguém**: tudo
> passa a ir para a portaria. É a contenção mais barata que existe neste produto.

### 3) Preservar a prova

**Antes** de consertar:

```bash
# Auditoria da janela (a tabela é somente-inserção: ninguém apagou)
psql "$BACKUP_DATABASE_URL" -c "\copy (select * from audit_logs where criado_em between '...' and '...') to 'auditoria-incidente.csv' csv header"

# Eventos de acesso da janela
psql "$BACKUP_DATABASE_URL" -c "\copy (select * from access_events where ocorrido_em between '...' and '...') to 'acessos-incidente.csv' csv header"

# Log do servidor local
journalctl -u smartgate-local --since "..." > local-incidente.log
```

E um **backup fora de ciclo**, guardado separado:

```bash
node scripts/backup/backup.mjs fazer --pasta backups/incidente-<data>
```

> A auditoria e o histórico **não podem ser alterados** (gatilho no banco). Isso
> é o que torna a prova utilizável: ninguém, nem com acesso de aplicação,
> reescreve o que aconteceu.

### 4) Entender

Perguntas, nesta ordem:

1. **Por onde entraram?** Conta? Segredo de equipamento? Acesso físico ao
   servidor da guarita?
2. **O que alcançaram?** A auditoria responde: toda ação tem autor, hora e IP.
3. **Vazou dado pessoal?** Se houve leitura de cadastro ou histórico de outro
   condomínio ou de outra unidade: **sim**, e isso aciona o §5 aqui.
4. **Ainda estão dentro?** Sessões ativas, servidores locais conectados,
   dispositivos de push registrados.
5. **Dá para reproduzir?** Se sim, é falha nossa e vira correção com teste.

### 5) Corrigir e reabrir

- Falha de software: correção **com teste que falha antes e passa depois**, nos
  moldes de [`verifica-fase7.ts`](../scripts/e2e/verifica-fase7.ts).
- Falha de operação: muda o procedimento **e** este plano.
- Falha de equipamento: troca, com registro no inventário.

Só volte ao normal quando souber **por onde entraram**. Reabrir sem saber é
convidar de novo.

---

## 3. Quem avisa quem

| Quem | Quando | O quê |
|---|---|---|
| **Suporte da plataforma** | Imediato, em qualquer nível | Tudo |
| **Síndico / administração** | Imediato em CRÍTICO e ALTO | O que aconteceu, o que foi contido, o que ainda está em aberto |
| **Porteiros** | Imediato, se mudar a operação | "A abertura automática está desligada; libere pela fila" |
| **Moradores** | Se houver vazamento de dado deles, ou mudança visível | Em linguagem simples, sem minimizar |
| **ANPD e titulares** | Se houver vazamento de dado pessoal com risco | §5 aqui |
| **Polícia** | Roubo de equipamento, invasão física | Boletim de ocorrência |

**Regra de comunicação:** diga o que se sabe, diga o que não se sabe, e diga
quando vai haver notícia nova. Não minimize — o condomínio descobre e a
confiança não volta.

---

## 4. Modelo de aviso ao condomínio

> **Comunicado — incidente de segurança**
>
> **Quando:** _______________
> **O que aconteceu:** _______________
> **O que já foi feito:** _______________
> **O que ainda está em aberto:** _______________
> **O acesso ao condomínio foi afetado?** ( ) não ( ) sim: _______________
> **Dados pessoais foram afetados?** ( ) não ( ) ainda apurando ( ) sim: ____
> **O que pedimos de vocês:** _______________
> **Próxima notícia:** até _______________
>
> Contato: _______________

---

## 5. Vazamento de dado pessoal (LGPD)

Se houve acesso indevido a nome, unidade, placa ou histórico:

1. **Não demore para decidir se é vazamento.** Na dúvida, trate como se fosse.
2. **O controlador é o condomínio**; a plataforma é operadora. A notificação à
   ANPD e aos titulares é do controlador — a plataforma dá todos os elementos
   técnicos, por escrito, **em até 24 h**.
3. **O que a plataforma entrega:** o que foi acessado, de quem, quando, por qual
   caminho, o que foi contido e o que foi corrigido.
4. **Prazo:** a LGPD pede comunicação em prazo razoável. Alinhe com o jurídico;
   não espere "ter todos os detalhes" para a primeira comunicação.

---

## 6. Registro do incidente

Um arquivo por incidente, em `docs/incidentes/<data>-<resumo>.md`:

```markdown
# Incidente <data> — <resumo em cinco palavras>

| | |
|---|---|
| Classificação | |
| Detectado em | |
| Contido em | |
| Resolvido em | |
| Condomínios afetados | |
| Dado pessoal afetado | |

## O que aconteceu
## Como entraram
## O que alcançaram
## O que foi feito, em ordem
## O que mudou para não repetir
## O que ainda está em aberto
```

§18 pede início, duração e resolução de cada incidente. Este registro é o que
atende isso — e é o que um auditor vai pedir primeiro.

---

## 7. Exercício anual

Uma vez por ano, simule um incidente CRÍTICO **em ambiente de teste**: conta de
síndico comprometida, com abertura indevida.

Cronometre: detectar → conter → preservar prova. Anote os três tempos. É o
número que diz se este plano funciona ou se é só um documento bonito.

| Data | Cenário | Detectar | Conter | Preservar | O que falhou |
|---|---|---|---|---|---|
| | | | | | |
