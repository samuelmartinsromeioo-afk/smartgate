# Contingência e emergência

> §23, item 15. O que fazer quando alguma coisa para. Escrito para ser lido com
> pressa: cada situação tem a resposta primeiro e a explicação depois.
>
> **A regra que organiza tudo:** o portão nunca fica refém do software. Em
> qualquer cenário desta lista, a chave de emergência abre o portão na mão.

---

## Tabela de decisão rápida

| O que parou | O portão abre? | Quem decide | O que o condomínio perde |
|---|---|---|---|
| **Internet** | Sim, sozinho | Servidor local | Cadastro novo, aplicativo do morador, avisos |
| **Nuvem (API)** | Sim, sozinho | Servidor local | O mesmo de cima |
| **Servidor local** | Não automaticamente | Portaria, na chave | Leitura automática e a tela da portaria |
| **Câmera** | Não para aquele portão | Portaria | Leitura naquele portão |
| **Controladora** | Não pelo software | Portaria, na chave | Comando automático |
| **Segunda leitura (Python)** | Sim, mas tudo vira dúvida | Portaria | A abertura automática, na prática |
| **Energia** | Enquanto o nobreak durar | Portaria, depois na chave | Tudo, até voltar |
| **Banco local** | Sim, pelo cache em memória | Servidor local | O registro das passagens |

---

## 1. Internet caiu

**Nada a fazer.** É o cenário para o qual o sistema foi desenhado.

O servidor local tem o cache de moradores e visitantes, decide sozinho, comanda
o portão e guarda cada evento numa fila. A tela da portaria continua
funcionando, porque ela é servida pelo próprio servidor local, na rede do
condomínio.

Quando a internet volta, a fila sobe para a nuvem — **sem perder e sem
duplicar** (cada evento tem id próprio; reenviar não cria segunda linha).

**O que o condomínio perde enquanto isso:**

- cadastro novo não chega ao condomínio (quem cadastrar um carro só vai valer
  depois);
- o aplicativo do morador não abre;
- avisos não saem.

**A trava do prazo:** passados os dias configurados sem sincronizar (padrão 7),
o servidor local passa a mandar **tudo** para a portaria, com o motivo
`CADASTROS_DESATUALIZADOS`. Não é defeito: é a recusa de decidir com cadastro
velho demais. O porteiro continua liberando na mão.

---

## 2. O servidor local parou

**Primeiro: abra na chave.** Depois diagnostique.

```bash
# o serviço está de pé?
systemctl status smartgate-local        # Linux
nssm status SmartGateLocal              # Windows

# o que ele diz de si mesmo?
node apps/local/dist/main.js diagnostico
```

| O que você encontra | O que fazer |
|---|---|
| Serviço parado | `systemctl start smartgate-local` / `nssm start SmartGateLocal` |
| Serviço reiniciando em laço | Olhe o log: `journalctl -u smartgate-local -n 100` |
| Banco não responde | Suba o PostgreSQL; o serviço volta sozinho |
| Disco cheio | Libere espaço ([manutenção §3](19-manutencao.md)) |
| "não inscrito" | A identidade sumiu. **Não reinstale por cima**: ver §7 aqui |

**Enquanto ele estiver fora**, o condomínio opera 100% na chave. Avise a
portaria: ninguém vai "ver" o carro chegando na tela.

---

## 3. Falta de energia

1. O nobreak segura a guarita (servidor, switch, roteador).
2. As câmeras são PoE: elas caem junto com o switch, não antes.
3. Se o portão tiver nobreak próprio, ele continua abrindo pelo comando.
4. Quando o nobreak acabar: **chave de emergência**.

Quando a energia volta, o servidor precisa **ligar sozinho** (BIOS: *Restore on
AC Power Loss*). Se isso não foi testado na instalação, teste agora — a primeira
queda de luz não é hora de descobrir.

Na volta, o servidor **redescobre o estado do portão pelos sensores** antes de
mandar qualquer comando. Ele nunca assume que o portão está como estava.

---

## 4. Uma câmera parou

O portão daquela câmera deixa de ter leitura automática. O outro portão continua
normal.

O sistema avisa a gestão (prioridade alta) quando a câmera para de responder.
Enquanto não volta, a portaria libera na mão pela aba Portões.

---

## 5. A controladora parou

O software deixa de comandar aquele portão: ele vira **indisponível**, e toda
decisão daquele portão vai para a portaria com o motivo
`PORTAO_INDISPONIVEL`.

**Abra na chave** até a controladora voltar. Quando ela voltar, o servidor
redescobre o estado antes de comandar.

---

## 6. A segunda leitura (serviço Python) parou

Tudo continua funcionando, mas **toda passagem vira dúvida**
(`SEGUNDA_LEITURA_INDISPONIVEL`) e vai para a portaria.

É deliberado: o condomínio configurou "exigir duas leituras", e uma leitura só
não é duas. A saída correta é subir o serviço, não desligar a exigência.

```bash
cd servicos/reconhecimento
RECONHECIMENTO_TOKEN="..." .venv/bin/python servico.py
```

> Se a portaria não der conta do volume e o serviço não voltar logo, a gestão
> **pode** desligar `exigirDuasLeituras` na configuração — assumindo, por
> escrito, que o condomínio está abrindo com uma leitura só. É decisão do
> condomínio, não do suporte.

---

## 7. O servidor local perdeu a identidade

Acontece se `dados-locais/chave-do-servidor.json` for apagado ou o banco local
for recriado.

**Não dá para recuperar a identidade anterior** — por desenho: a chave privada
existia só ali.

1. No painel da plataforma, **revogue** o servidor antigo.
2. Gere um **token novo**.
3. Rode o [instalador](13-instalacao-servidor-local.md) de novo.

**Os eventos que estavam na fila dele se perdem.** Se a máquina ainda liga, vale
tentar subir o serviço antes de revogar, para a fila escoar.

---

## 8. Emergência de verdade (SAMU, bombeiros, polícia)

### Como funciona

O morador (pelo aplicativo) ou a gestão aciona a **janela de emergência**: 20
minutos no padrão. Durante ela, veículo de emergência entra.

**Viatura chegando sem janela acionada NÃO abre.** Gera alerta e vai para a
portaria. Aparência de viatura não é autorização — qualquer carro com adesivo
seria.

### Sem internet

Funciona igual: a janela é decidida no servidor local. Se o morador não
conseguir acionar pelo aplicativo (porque o aplicativo precisa de internet), ele
liga para a portaria, e **o porteiro abre na chave**. É mais rápido do que
qualquer sistema.

### O que o porteiro faz

Na dúvida, com ambulância no portão: **abre.** Primeiro abre, depois registra.
Nenhuma regra deste sistema vale mais do que isso, e o registro de abertura
manual existe exatamente para esse caso.

---

## 9. O que nunca se faz numa contingência

| Nunca | Por quê |
|---|---|
| Deixar o portão travado esperando o sistema voltar | A chave de emergência existe para isso |
| Baixar `limitesDeConfianca` para "desafogar a portaria" | É assim que nasce falsa autorização |
| Apagar a fila de eventos para "liberar disco" | É o histórico do condomínio |
| Reinstalar o servidor local sem revogar o anterior | Ficam dois servidores com direito ao mesmo condomínio |
| Compartilhar a senha de portaria "porque é urgente" | A abertura fica no nome de quem emprestou |

---

## 10. Telefones (preencher por condomínio)

| | |
|---|---|
| Suporte da plataforma | |
| Manutenção do portão | |
| Eletricista responsável | |
| Provedor de internet (e nº do contrato) | |
| Síndico | |
| Administradora | |
