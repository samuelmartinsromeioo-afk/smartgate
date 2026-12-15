# Procedimento de recuperação

> §23, item 16. Como voltar depois de uma perda. Diferente da
> [contingência](21-contingencia-e-emergencia.md), que é *operar enquanto está
> quebrado*: aqui é *reconstruir o que se perdeu*.
>
> **Metas (§18):** RPO de até 15 minutos e RTO de até 4 horas na nuvem. As duas
> dependem do provedor contratado e precisam ser conferidas na implantação —
> hoje elas são a meta, não uma medição.

---

## 1. Antes de qualquer coisa

Três perguntas, nesta ordem:

1. **O condomínio está entrando?** Se o portão abre (mesmo que na chave),
   ninguém está preso. Respire.
2. **O que se perdeu: dado ou serviço?** Serviço volta reiniciando. Dado volta
   de backup — ou não volta.
3. **A perda está parando?** Disco enchendo, banco corrompendo, laço de erro:
   primeiro pare a sangria, depois recupere.

---

## 2. Tabela de recuperação

| Perdeu | Volta de onde | Perde o quê | Tempo típico |
|---|---|---|---|
| Servidor local (máquina) | Reinstalação + pacote da nuvem | A fila de eventos não sincronizada | 2 h |
| Banco local | Migrações + pacote da nuvem | A fila de eventos | 30 min |
| Chave do servidor local | **Não volta.** Revogar e inscrever de novo | A fila de eventos | 1 h |
| Banco da nuvem | Backup | Até o último backup (RPO) | 1–4 h |
| API (máquina) | Reinstalação | Nada (o estado está no banco) | 1 h |
| Chave de cifra (`CHAVE_DE_CIFRA`) | **Não volta.** Ver §6 | **Todas as placas e segredos de MFA** | — |
| Chave do backup (`BACKUP_CHAVE`) | **Não volta.** Ver §6 | **Todos os backups** | — |
| Conta de superadministrador | Código de recuperação, ou novo seed | Nada | 15 min |

---

## 3. Recuperar o servidor local

A máquina da guarita é a mais fácil de recuperar, porque **ela não é fonte da
verdade**: o cadastro vem da nuvem, assinado.

1. Enquanto isso, o condomínio opera na chave. Avise a portaria.
2. No painel da plataforma: **revogue** o servidor perdido.
3. Gere **token novo**.
4. [Instalador](13-instalacao-servidor-local.md), do começo.
5. Copie `cameras.json` e `portoes.json` do backup da pasta de dados, se houver;
   senão, refaça pelo [inventário](18-inventario-de-equipamentos.md).
6. `diagnostico` até sair limpo.
7. Suba o serviço e confirme que o pacote chegou.

**O que se perde:** os eventos que estavam na fila e não subiram. Se a máquina
antiga ainda liga, **suba o serviço nela antes de revogar** para a fila escoar —
é a diferença entre perder nada e perder um dia de histórico.

> Guarde uma cópia de `apps/local/dados-locais/` junto com o backup da nuvem. São
> poucos KB e evitam refazer a fiação de memória.

---

## 4. Recuperar o banco da nuvem

```bash
# 1. Confira o que você tem, antes de precisar
ls -la backups/

# 2. Restaure num banco NOVO, nunca por cima do atual
node scripts/backup/backup.mjs restaurar \
  --arquivo backups/2026-12-15T...-nuvem.sgbak \
  --banco smartgate_recuperado

# 3. Confira o que veio
psql "$BACKUP_DATABASE_URL" -c "select count(*) from access_events"
```

O comando **recusa** restaurar sobre o banco da `DATABASE_URL` sem `--forcar`,
e confere o manifesto antes de tocar no banco. Arquivo adulterado ou chave errada
param a restauração em vez de restaurar lixo.

**Só então** aponte a API para o banco recuperado, ou renomeie.

**O que conferir antes de declarar recuperado:**

- [ ] as tabelas principais existem
- [ ] as contagens fazem sentido para a data do backup
- [ ] **o RLS e as políticas vieram junto** (sem elas, todo condomínio vê todo
      mundo)
- [ ] uma placa decifra com a `CHAVE_DE_CIFRA` atual
- [ ] um login funciona

O `verificar` faz todas essas conferências de uma vez — é por isso que ele existe.

---

## 5. Depois de restaurar: a janela perdida

Entre o último backup e a falha há uma janela. O que aconteceu nela:

| Dado | Volta sozinho? |
|---|---|
| Eventos de acesso | **Sim**, em boa parte: os servidores locais reenviam o que ainda está na fila deles |
| Cadastro feito na janela | **Não.** Precisa ser refeito |
| Liberação de visitante feita na janela | **Não.** O morador refaz |
| Avisos | **Não.** Perdidos |
| Auditoria da janela | **Não.** Registre a perda como incidente |

> A fila dos servidores locais é o que salva o histórico. Por isso ela **nunca**
> deve ser apagada para liberar disco.

Depois de restaurar, avise os síndicos: *"cadastro feito entre X e Y precisa ser
refeito"*. É melhor do que descobrirem sozinhos.

---

## 6. As duas chaves que não voltam

### `CHAVE_DE_CIFRA`

Cifra as placas e os segredos de MFA. **Sem ela, esses dados são ruído
permanente.** Backup não ajuda: o backup guarda o texto cifrado.

Se ela se perder:

1. As contas com MFA precisam reconfigurar o segundo fator (o segredo não
   decifra).
2. **Todas as placas precisam ser cadastradas de novo**, uma a uma, com os
   moradores.
3. O histórico fica sem placa legível. Ele não é apagado — fica como registro de
   que houve passagem, sem dizer de quem.

**Onde guardar:** em cofre de segredos, com cópia offline em dois lugares
físicos diferentes. Não no mesmo servidor, não no mesmo backup.

### `BACKUP_CHAVE`

Cifra os backups. Sem ela, **nenhum backup abre**. Guarde separada da
`CHAVE_DE_CIFRA` — o motivo de serem duas é exatamente que uma vazada não
entrega a outra.

> Teste anualmente se você ainda consegue abrir um backup antigo com a chave que
> está guardada. Chave guardada e nunca testada é chave que talvez não exista.

---

## 7. Recuperar o superadministrador

| Situação | O que fazer |
|---|---|
| Perdeu o celular do MFA | Use um **código de recuperação** (mostrados uma vez na configuração) |
| Perdeu celular **e** códigos | Precisa de acesso ao banco: limpe `mfa_segredo`, `mfa_ativado_em` e `mfa_segredo_pendente` da conta. Na entrada seguinte o sistema pede para configurar de novo |
| Não há nenhum superadministrador | `npm run db:seed` cria o primeiro se não existir nenhum. A senha vai para `credenciais/superadmin.txt` |

> Mexer no MFA direto no banco é operação de última instância e fica na
> auditoria. Faça com duas pessoas presentes e registre.

---

## 8. Simulado de recuperação

Uma vez por ano, com hora marcada:

1. Escolha um backup com mais de 30 dias.
2. Restaure num banco descartável.
3. Suba uma API apontada para ele, num ambiente isolado.
4. Entre, abra um condomínio, veja um histórico.
5. Cronometre: **do começo até "entrei e vi dado"**.
6. Compare com a meta de RTO (4 h). Anote o número real.

| Data | Backup usado | Tempo até operar | Problemas | Quem fez |
|---|---|---|---|---|
| | | | | |

Sem esse número medido, "RTO de 4 horas" é uma frase. Com ele, é um
compromisso.
