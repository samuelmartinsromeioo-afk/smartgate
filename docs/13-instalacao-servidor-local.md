# Instalação do servidor local, passo a passo

> §23, item 13. Comandos prontos para copiar e colar. Este documento assume que
> a [vistoria](12-vistoria.md) foi feita e os equipamentos estão no local.
>
> Quem segue este roteiro é um técnico na guarita. Cada passo tem um jeito de
> conferir se deu certo antes de ir para o próximo — porque descobrir no fim que
> o passo 3 falhou custa a visita inteira.

---

## 0. O que você precisa em mãos

| | |
|---|---|
| Acesso ao painel da plataforma | para gerar o token de instalação |
| O `portaoId` de cada portão | aparece no painel da plataforma: Condomínios → escolha o condomínio → Portões do contrato |
| IP da controladora | definido na instalação elétrica |
| IP de cada câmera | definido na configuração de rede |
| Senha do banco do servidor local | você define agora, no passo 2 |

Nada disso vai para o código. Tudo vira variável de ambiente ou linha de
configuração nesta máquina.

---

## 1. Sistema operacional e programas

A máquina pode ser Windows ou Linux. O servidor local roda nos dois.

**O que instalar:**

```bash
# Node 22 ou mais novo — confira com:
node --version

# PostgreSQL 17 (servidor e cliente)
psql --version
```

No Windows, se o `psql` não estiver no PATH, aponte:

```bash
# Git Bash
export PG_BIN="C:/Program Files/PostgreSQL/17/bin"
```

**Ligue a máquina para subir sozinha quando a energia voltar.** Na BIOS,
procure *Restore on AC Power Loss* → *Power On*. Sem isso, uma queda de luz às
3h deixa o condomínio sem servidor até alguém ir lá apertar o botão.

---

## 2. Banco de dados do servidor local

Crie um usuário **sem superusuário** e um banco só para ele:

```sql
-- rode como postgres
CREATE ROLE sg_local WITH LOGIN PASSWORD 'troque-esta-senha';
CREATE DATABASE smartgate_local OWNER sg_local;
```

Confira:

```bash
psql "postgresql://sg_local:troque-esta-senha@localhost:5432/smartgate_local" -c "select current_user"
```

> Por que sem superusuário: nesta máquina o banco não tem RLS (ele guarda só o
> cache deste condomínio), mas superusuário é privilégio a mais numa máquina que
> fica numa guarita. O instalador avisa se você usar um.

---

## 3. Código

```bash
git clone <repositório> smartgate
cd smartgate
npm install
```

---

## 4. Conferir antes de instalar

```bash
node scripts/instalar-servidor-local.mjs conferir \
  --banco "postgresql://sg_local:troque-esta-senha@localhost:5432/smartgate_local"
```

Ele confere Node, `psql`, disco, as portas 8080 e 8081, e se o banco responde.
**Resolva tudo que aparecer como `[FALHA]` antes de seguir.** Um `[aviso]` você
pode aceitar sabendo o que está aceitando.

---

## 5. Gerar o token de instalação

No painel da plataforma: **Condomínio → Servidores locais → Cadastrar**.

O token aparece **uma vez**, vale **24 horas** e serve **uma vez só**. Se
perder, gere outro — não há como recuperar o anterior, por desenho: no banco
fica só o hash dele.

---

## 6. Instalar

```bash
node scripts/instalar-servidor-local.mjs instalar \
  --banco "postgresql://sg_local:troque-esta-senha@localhost:5432/smartgate_local" \
  --api https://api.seu-dominio \
  --token COLE_O_TOKEN_AQUI
```

O que ele faz, nesta ordem: confere tudo de novo, cria `dados-locais/`, escreve
o `.env` com os segredos gerados na hora, aplica as migrações, compila, inscreve
este servidor na nuvem e deixa modelos de `cameras.json` e `portoes.json`.

Rodar de novo numa instalação pela metade continua de onde parou. Nada aqui
apaga dado.

---

## 7. A fiação, que só quem está no local sabe

Dois arquivos em `apps/local/dados-locais/`. Eles descrevem **o que está ligado
onde** — informação de instalação, não de política.

**`portoes.json`:**

```json
[
  {
    "nome": "portao-entrada",
    "portaoId": "cole-aqui-o-id-do-painel",
    "driver": "rele-http",
    "endereco": "http://192.168.30.60",
    "saida": 1,
    "segredoEm": "PORTAO_ENTRADA_SEGREDO",
    "entradas": { "posicaoAberto": 1, "posicaoFechado": 2, "fotocelula": 3 }
  }
]
```

**`cameras.json`:**

```json
[
  { "nome": "cam-entrada", "driver": "generico", "portaoId": "o-mesmo-id", "sentido": "ENTRADA", "segredoEm": "CAM_ENTRADA_SEGREDO" },
  { "nome": "cam-saida", "driver": "hikvision", "portaoId": "id-do-portao-de-saida", "sentido": "SAIDA", "segredoEm": "CAM_SAIDA_SEGREDO" }
]
```

**O segredo nunca entra no arquivo.** O arquivo diz o NOME da variável de
ambiente que o guarda (§21). Gere um por equipamento:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

e acrescente ao `.env`:

```
CAM_ENTRADA_SEGREDO=...
CAM_SAIDA_SEGREDO=...
PORTAO_ENTRADA_SEGREDO=...
```

> **Um segredo por equipamento, sempre.** O §14 proíbe senha compartilhada entre
> equipamentos, e o motivo é concreto: com um segredo só, arrancar uma câmera do
> poste e ler a configuração dela dá o direito de mandar leitura em nome de
> qualquer outra — inclusive a do portão social. O servidor avisa no log quando
> alguma câmera ainda usa o segredo comum.

### Drivers disponíveis

| Driver | Para quê |
|---|---|
| `generico` (câmera) | Nosso contrato próprio: simulador, script de borda, gateway |
| `hikvision` (câmera) | Evento ANPR da Hikvision |
| `rele-http` (controladora) | Nosso contrato de placa de relé de rede |
| `controlid` (controladora) | **Não verificado em bancada.** Só sobe com `PERMITIR_CONTROLADORA_NAO_VERIFICADA=1`, e isso é uma decisão sua, registrada |

---

## 8. Apontar as câmeras para o servidor

Cada câmera envia o evento de placa para:

```
POST http://<ip-do-servidor>:8080/camera/<driver>/<nome-da-camera>
authorization: Bearer <o segredo DAQUELA câmera>
content-type: application/json
```

Teste sem esperar carro nenhum:

```bash
curl -i -X POST "http://127.0.0.1:8080/camera/generico/cam-entrada" \
  -H "authorization: Bearer $CAM_ENTRADA_SEGREDO" \
  -H 'content-type: application/json' \
  -d '{"id":"teste-1","placa":"ABC1D23","confianca":0.95}'
```

`202` quer dizer que o servidor recebeu. `401` quer dizer segredo errado.
`404` quer dizer nome de câmera ou driver que não está no `cameras.json`.

---

## 9. Conferir tudo

```bash
node apps/local/dist/main.js diagnostico
```

Ele mostra, em uma tela: se o servidor está inscrito, quando foi a última
sincronização, quantos eventos estão na fila, se o relógio é confiável, disco e
memória, as câmeras (e se cada uma tem segredo próprio), os portões que subiram
e os que foram recusados, e quais serviços estão configurados.

**É esta tela que você mostra ao síndico no fim da instalação.**

---

## 10. Subir

```bash
npm run agente -w @sg/local
```

Deixe rodando e acompanhe o log por alguns minutos. Você deve ver:

```
[portão] portao-entrada em rele-http (http://192.168.30.60, saída 1)
[portaria] tela da portaria em http://<ip-do-servidor>:8081
[receptor] ouvindo na porta 8080 para 2 câmera(s)
[partida] servidor subiu: pacote N, 0 evento(s) na fila, último contato com a nuvem há 0 min
[portão] portao-entrada: MUDOU_DE_ESTADO — O portão passou de DESCONHECIDO para FECHADO.
```

Se aparecer `ATENÇÃO: ... usa(m) o segredo COMUM`, volte ao passo 7.

---

## 11. Subir sozinho quando a máquina ligar

### Linux (systemd)

`/etc/systemd/system/smartgate-local.service`:

```ini
[Unit]
Description=SmartGate — servidor local do condomínio
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
Type=simple
User=smartgate
WorkingDirectory=/opt/smartgate/apps/local
ExecStart=/usr/bin/node --env-file-if-exists=/opt/smartgate/.env dist/main.js agente
Restart=always
RestartSec=10
# O portão não pode ficar refém de um vazamento de memória nosso.
MemoryMax=2G

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now smartgate-local
sudo systemctl status smartgate-local
journalctl -u smartgate-local -f
```

### Windows (serviço)

Com [NSSM](https://nssm.cc):

```bat
nssm install SmartGateLocal "C:\Program Files\nodejs\node.exe" ^
  "--env-file-if-exists=C:\smartgate\.env" "dist\main.js" "agente"
nssm set SmartGateLocal AppDirectory C:\smartgate\apps\local
nssm set SmartGateLocal AppStdout C:\smartgate\log\local.log
nssm set SmartGateLocal AppStderr C:\smartgate\log\local.log
nssm set SmartGateLocal AppRotateFiles 1
nssm set SmartGateLocal Start SERVICE_AUTO_START
nssm start SmartGateLocal
```

Confira que ele volta sozinho: reinicie a máquina e rode o `diagnostico` de
novo. **Faça esse teste na instalação**, não depois da primeira queda de luz.

---

## 12. A tela da portaria

A tela é servida pelo próprio servidor local, na rede do condomínio:

```
http://<ip-do-servidor>:8081
```

Abra no tablet ou PC da guarita e deixe como página inicial. Ela **funciona sem
internet** — é todo o ponto dela.

A senha de cada porteiro é definida **no painel do condomínio**, pela gestão
(Portaria → Usuários), e é **separada da senha da conta**. O servidor local
recebe só o hash dela, dentro do pacote assinado.

---

## 13. Terminou quando

- [ ] `diagnostico` sem nenhuma linha de ATENÇÃO
- [ ] o portão abriu pelo comando da portaria, com fim de curso confirmando
- [ ] uma leitura de teste apareceu na tela da portaria
- [ ] a máquina reiniciou e o serviço voltou sozinho
- [ ] a tela da portaria abre no aparelho da guarita
- [ ] cada porteiro entrou com a própria senha
- [ ] o inventário foi preenchido em [`18-inventario-de-equipamentos.md`](18-inventario-de-equipamentos.md)

**O que ainda NÃO terminou:** a medição do reconhecimento em campo. Enquanto ela
não for feita e aprovada, **não ligue a abertura automática** — ver
[`20-homologacao-em-campo.md`](20-homologacao-em-campo.md).
