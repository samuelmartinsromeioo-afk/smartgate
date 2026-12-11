# Fase 1 — Arquitetura, tecnologias e dados

> Proposta para aprovação. As decisões que dependem de você estão em
> `05-mvp-e-perguntas.md`.

---

## 1. A ideia central, em uma frase

**Quem decide abrir é sempre o servidor local do condomínio, com ou sem internet.**

A nuvem é a dona dos *cadastros*: condomínios, moradores, veículos e visitantes. Ela entrega ao servidor local uma cópia assinada desses cadastros, e recebe dele o histórico.

Com isso:
- existe **uma única regra de decisão**, não uma online e outra offline;
- a queda de internet não muda o comportamento no portão, só atrasa a chegada de cadastros novos e o envio do histórico.

---

## 2. Componentes

```mermaid
flowchart LR
  subgraph COND["Condomínio (rede local segmentada)"]
    CAM_E["Câmera LPR<br/>entrada"]
    CAM_S["Câmera LPR<br/>saída"]
    SRV["Servidor local<br/>(edge)"]
    REC["Serviço de<br/>reconhecimento (Python)"]
    CTRL["Controladora<br/>de acesso"]
    AUT["Central do<br/>automatizador"]
    SENS["Sensores: presença,<br/>posição, fotocélula"]
    PORT["Tela da portaria<br/>(navegador na rede local)"]
    CHAVE["Chave de emergência<br/>(física, fora do software)"]
  end
  subgraph NUVEM["Nuvem"]
    API["API central"]
    DB[("PostgreSQL")]
    PUSH["Push (FCM/APNs)"]
    MON["Monitoramento"]
  end
  APP["App do morador"]
  WEB["Painéis web<br/>(superadmin e condomínio)"]

  CAM_E -- "evento de placa + imagem" --> SRV
  CAM_S -- "evento de placa + imagem" --> SRV
  SRV -- "imagem para 2ª leitura" --> REC
  SRV -- "pedido de abertura (ID, validade)" --> CTRL
  CTRL -- "contato seco" --> AUT
  SENS --> CTRL
  CHAVE --> AUT
  SRV <--> PORT
  SRV -- "conexão de saída, TLS + chave Ed25519" --> API
  API --- DB
  API --> PUSH --> APP
  APP --> API
  WEB --> API
  SRV --> MON
```

| Componente | Faz | Não faz |
|---|---|---|
| **Câmera LPR** | Captura e lê a placa; envia o evento ao servidor | Não decide nada |
| **Reconhecimento** (Python) | Segunda leitura da placa, cor e categoria do veículo, a partir da imagem | Não autoriza |
| **Servidor local** | Decide, registra, comanda a controladora, serve a portaria, guarda eventos e sincroniza | Não depende da internet para decidir |
| **Controladora** | Aciona o relé quando mandado e lê os sensores | Não guarda regra de negócio nem decide. *Mudança da Fase 5: as verificações locais antes de qualquer comando (fotocélula, borda, posição, bloqueio, falha, intervalo e teto de pulsos) ficam no servidor local, em `packages/portao`, e não na controladora — assim elas são as mesmas em qualquer fabricante e cada uma tem teste próprio* |
| **Central do automatizador** | Move o portão, com os próprios dispositivos de segurança | Nunca é modificada pelo SmartGate |
| **Chave de emergência** | Abre o portão por fora de todo o software | — |
| **API central** | Cadastros, app, painéis, push, histórico consolidado, licenças | Não abre portão diretamente |

---

## 3. Fluxos

### 3.1 Morador chegando

```mermaid
sequenceDiagram
  participant V as Veículo
  participant C as Câmera LPR
  participant S as Servidor local
  participant R as Reconhecimento
  participant K as Controladora
  participant G as Portão
  participant P as Portaria
  participant N as Nuvem
  V->>C: aproxima (sensor de presença)
  C->>S: placa ABC1D23, confiança 0,97, imagem
  S->>R: 2ª leitura (imagem)
  R-->>S: ABC1D23, cor prata, carro
  S->>S: normaliza, valida formato, aplica regras (cache local)
  alt tudo confere e confiança alta
    S->>K: abrir (pedido único, válido por 3 s)
    K->>K: confere condições locais
    K->>G: pulso no contato seco
    G-->>K: sensor: abrindo → aberto
    K-->>S: movimento confirmado
    S->>P: "Morador, apto 302, João" + foto
  else dúvida (confiança média, cor/modelo divergente, leituras discordantes)
    S->>P: "Confirmar acesso?" + motivo
    P->>S: confirmar (motivo registrado)
  end
  S-->>N: evento (outbox, quando houver conexão)
  N-->>N: push ao morador, se configurado
```

### 3.2 Visitante com prazo

```mermaid
sequenceDiagram
  participant M as App do morador
  participant N as Nuvem
  participant S as Servidor local
  participant P as Portaria
  M->>N: visitante: placa, cor, modelo, nome, até 12/12 18:00
  N->>N: confere vagas, limite da unidade, prazo máximo
  N->>S: liberação (assinada, com versão)
  S-->>N: recebido (versão N)
  N-->>M: "Liberação já está na portaria" ✓
  S->>P: aviso: visitante esperado do apto 302
  Note over S: no fim do prazo, expira sozinho pelo relógio local
```

Se o condomínio estiver offline, o app mostra **"aguardando chegar à portaria"** até o servidor confirmar o recebimento.

### 3.3 Emergência

```mermaid
sequenceDiagram
  participant M as Morador
  participant N as Nuvem
  participant S as Servidor local
  participant P as Portaria/síndico/contatos
  M->>N: "Chamei uma emergência" (SAMU)
  N->>S: modo emergência por 20 min (configurável)
  N->>P: alerta urgente em cascata
  Note over S: câmera detecta veículo de emergência → abre e registra
  Note over S: sem detecção: morador, porteiro ou síndico abrem pelo app
  Note over S: sem nada disso: chave física no portão
```

**Sem emergência acionada**, uma viatura detectada gera **só alerta**.

---

## 4. Máquina de estados do portão

```mermaid
stateDiagram-v2
  [*] --> FECHADO
  FECHADO --> VEICULO_DETECTADO: sensor de presença
  VEICULO_DETECTADO --> PLACA_EM_PROCESSAMENTO: imagem recebida
  PLACA_EM_PROCESSAMENTO --> AGUARDANDO_AUTORIZACAO
  AGUARDANDO_AUTORIZACAO --> AUTORIZADO: regras OK
  AGUARDANDO_AUTORIZACAO --> AGUARDANDO_PORTARIA: dúvida
  AGUARDANDO_AUTORIZACAO --> FECHADO: negado
  AGUARDANDO_PORTARIA --> AUTORIZADO: porteiro confirma
  AGUARDANDO_PORTARIA --> FECHADO: porteiro nega / tempo esgota
  AUTORIZADO --> COMANDO_ENVIADO
  COMANDO_ENVIADO --> ABRINDO: sensor confirma movimento
  COMANDO_ENVIADO --> FALHA: sem confirmação no prazo
  ABRINDO --> ABERTO: sensor de fim de curso
  ABERTO --> FECHANDO: sensor
  FECHANDO --> FECHADO: sensor de fim de curso
  FECHANDO --> ABRINDO: fotocélula/obstáculo (a central reverte)
  FALHA --> MANUAL: operação manual
  MANUAL --> FECHADO: sensor confirma
```

Estados especiais, a partir de qualquer estado: `BLOQUEADO` (por um administrador) e `EMERGÊNCIA` (modo ativo).

**Regra:** toda transição a partir de `COMANDO_ENVIADO` só acontece por **sinal de sensor**. Sem sensor de posição, o portão fica com estado "desconhecido", e isso é um alerta, não um palpite.

**Implementado na Fase 5** em `packages/portao` (puro, sem I/O), com três
diferenças em relação a este desenho, todas para o lado seguro:

1. `DESCONHECIDO` é um estado de verdade, com nome, e não um "alerta": é onde o
   portão parte ao ligar e para onde ele volta quando o comando sai e não há
   sensor de posição para confirmar.
2. `COMANDO_ENVIADO` sem confirmação **não vai direto para `FALHA`**. Uma
   falha de sensor isolada deixaria o portão morto. A ocorrência é registrada
   como alerta e, na **terceira** seguida, o portão fica em `FALHA` presa, que
   só sai com pessoa e motivo.
3. O estado não é guardado: é **calculado** a cada sinal, com precedência
   emergência → falha → manual → bloqueio → sensor de posição → fase da
   passagem. Assim o software não pode discordar do equipamento.

Detalhes, as treze verificações locais e os prazos em
[08-fase5-automacao.md](08-fase5-automacao.md).

---

## 5. Comunicação nuvem ↔ servidor local

| Aspecto | Decisão |
|---|---|
| Quem conecta | O **servidor local**, por conexão de saída (WebSocket sobre TLS na porta 443). Nenhuma porta aberta no roteador |
| Identidade | **Par de chaves Ed25519 por servidor**, gerado na própria máquina na instalação. A nuvem recebe só a chave pública, trocada por um **token de instalação de uso único** (24 h, guardado só como hash). A cada conexão, dentro do TLS, a nuvem manda um desafio aleatório e o servidor devolve a assinatura (validade de 30 s). Revogável pelo painel: a conexão aberta cai na hora. *Mudança da Fase 2: substitui o mTLS com certificado X.509 — dá a mesma garantia sem manter uma autoridade certificadora e funciona atrás de qualquer proxy ou balanceador, que costumam terminar o TLS e quebrar o mTLS.* |
| Da nuvem para o local | Cadastros em **pacotes versionados e assinados** (Ed25519). O servidor fixa a chave pública da nuvem na instalação e só aplica pacote assinado por ela, endereçado a ele mesmo e com versão maior que a atual; pacote recusado vira evento de diagnóstico |
| Do local para a nuvem | **Outbox**: cada evento tem ID único (UUIDv7) e vai numa fila no banco local; a nuvem confirma por ID; reenvio é idempotente |
| Relógio | NTP com várias fontes + relógio da placa-mãe com bateria; alerta se o relógio pular |
| Cache offline | Validade máxima configurável (padrão proposto: 7 dias sem sincronizar). Passado o prazo, **moradores continuam** e **visitantes novos não entram sem a portaria**. Política a aprovar pelo condomínio |

---

## 6. Tecnologias

### Recomendação

Muda a sugestão inicial do prompt (PHP/Laravel) para **TypeScript**. Justificativa abaixo.

| Parte | Tecnologia | Por quê |
|---|---|---|
| API central e servidor local | **TypeScript + NestJS + Prisma**, mesma base de código em dois modos (`nuvem` e `local`) | Você já opera essa pilha em produção no D&D CLUB, com isolamento por tenant, auditoria imutável, 2FA, cifra de campos, CI e backup cifrado prontos e testados. Reaproveitar isso é segurança que já existe, não código novo. A regra de autorização fica num pacote único, usado pela nuvem (validar cadastros) e pelo local (decidir) |
| Banco | **PostgreSQL 17** na nuvem e no servidor local | O mesmo banco nos dois lados; transações; Row-Level Security |
| Painéis e portaria | **React (Vite)**, servido pela nuvem e também pelo servidor local | A portaria precisa funcionar na rede local sem internet; um só código para as duas |
| App do morador | **Expo / React Native** | Android e iOS com o mesmo código; push pela Expo/FCM/APNs; é a pilha do D&D CLUB |
| Reconhecimento | **Python + FastAPI + ONNX Runtime** (fast-alpr), OpenCV para pré-processamento | O ecossistema de visão é Python; roda em CPU; serviço isolado e substituível |
| Tempo real | WebSocket (Socket.IO ou `ws`) | Portaria e painéis ao vivo; o mesmo canal do servidor local |
| Infraestrutura | Linux (Ubuntu LTS), Docker Compose, systemd, Caddy para TLS na nuvem | Simples de instalar e reinstalar; reinício automático |
| Simulador | TypeScript, no mesmo repositório | Câmera, controladora e portão falsos para testes ponta a ponta sem hardware |

**Se você preferir manter PHP/Laravel**, o desenho acima não muda; muda a linguagem da API e do servidor local, e perdemos o reaproveitamento do D&D CLUB. A pergunta 1 de `05-mvp-e-perguntas.md` trata disso.

### Organização do repositório

```
smartgate/
├── packages/
│   ├── regras/          ← decisão de acesso (pura, 100% testada): usada pela nuvem e pelo local
│   ├── protocolo/       ← mensagens nuvem ↔ local, assinaturas, versões
│   ├── reconhecimento/  ← quadro → passagem: qualidade, consenso, confiança, fraude (puro)
│   ├── portao/          ← máquina de estados do portão e verificações locais (puro)
│   └── drivers/         ← câmeras e controladoras (Hikvision, Control iD, relé HTTP, simulada)
├── apps/
│   ├── api/             ← NestJS, modo "nuvem"
│   ├── local/           ← servidor local: canal com a nuvem, receptor de câmeras, decisão
│   ├── portaria/        ← tela da portaria (React), servida pelo servidor local
│   ├── web/             ← painéis do condomínio e da plataforma (React)
│   └── morador/         ← aplicativo do morador (React, web instalável)
├── servicos/
│   └── reconhecimento/  ← Python: segunda leitura (fast-alpr + ONNX), processo separado
├── infra/               ← docker-compose, instalador do servidor local, backup
└── docs/
```

**Mudou em relação ao plano da Fase 1:** o reconhecimento virou dois pedaços em
vez de um app Python só. A parte que decide o que a leitura vale (qualidade,
consenso entre quadros, confiança, indício de fraude) é TypeScript puro em
`packages/reconhecimento`, testável sem câmera e sem modelo; o Python fica
apenas com a segunda leitura da imagem, atrás de um contrato HTTP. O simulador
não é um app: é um formato de cenário lido pelo próprio servidor local
(`apps/local/cenarios`), e cada cenário também roda como teste. Detalhes em
[07-fase4-reconhecimento.md](07-fase4-reconhecimento.md).

**Mudou na Fase 5:** o serviço Python saiu de `apps/` para `servicos/`, porque
ele não é um app do monorepo (não é workspace npm, tem o próprio ambiente e o
próprio ciclo de vida) — o que o liga ao resto é só o contrato HTTP. E a lógica
do portão ganhou pacote próprio, `packages/portao`, pelo mesmo motivo que a do
reconhecimento ganhou: ela decide o que pode ser comandado, e isso tem que ser
testável sem portão nenhum.

**Mudou na Fase 6:** as telas viraram três aplicações, não duas. A da
portaria é separada porque ela é servida pelo SERVIDOR LOCAL e não pode
conter código que fale com a nuvem — é o que garante que ela funcione sem
internet. E o aplicativo do morador saiu do Expo para web instalável: o que
o §12.4 pede não exige recurso nativo, e assim a correção chega sem esperar
revisão de loja. O que falta disso é o push do sistema operacional, que é
Fase 7 — o registro de aparelho já existe. Detalhes em
[09-fase6-interfaces.md](09-fase6-interfaces.md).

---

## 7. Modelo de dados

### Entidades principais

| Entidade | Campos principais | Observações |
|---|---|---|
| `condominiums` | id, nome, cnpj, situação, fuso, configurações | Raiz do isolamento |
| `users` | id, e-mail, hash Argon2id, MFA, situação | Uma pessoa; papéis por condomínio |
| `roles`, `permissions`, `user_roles` | papel por condomínio (`condominium_id`) | Superadmin é papel global |
| `units` | id, condomínio, bloco, número, situação | |
| `residents` | id, usuário, unidade, tipo (titular/dependente), situação | Pessoa ↔ unidade |
| `vehicles` | id, condomínio, unidade, placa (normalizada), placa_hash, marca, modelo, cor, categoria, situação | Placa única **ativa** por condomínio |
| `vehicle_authorizations` | veículo, regra (permanente, horário), portões, de/até, situação, aprovado_por | |
| `visitors` | id, condomínio, nome (opcional), placa, cor, modelo | Apagado ou anonimizado após a retenção |
| `visitor_authorizations` | visitante, unidade, criado_por, de/até, cancelada_em, versão_entregue_ao_local | Expira pelo relógio |
| `emergency_requests` | condomínio, unidade, acionado_por, tipo, de/até, encerrado_por | |
| `gates`, `cameras`, `controllers`, `local_servers` | identidade, certificado, firmware, último contato | Inventário |
| `recognition_events` | id, câmera, placa lida, confiança, cor (+ confiável?), categoria, leitura 2, imagem (ref.) | Uma linha por leitura |
| `access_events` | id, portão, sentido, reconhecimento, decisão, tipo, motivo, comando_id, confirmado_em, fechado_em, operador | Uma linha por passagem; **somente inserção** |
| `gate_commands` | id (único), portão, pedido_em, validade, recebido_em, resultado | Anti-repetição |
| `device_status`, `incidents` | equipamento, estado, severidade, início/fim | Monitoramento |
| `notifications`, `notification_preferences` | por usuário e veículo | |
| `audit_logs` | quem, o quê, quando, origem, antes/depois | **Somente inserção** (gatilho no banco) |
| `local_sync_events` | outbox: id, tipo, conteúdo, enviado_em, confirmado_em | Só no servidor local |
| `condominium_settings`, `system_settings`, `licenses` | regras de visitante, emergência, retenção; plano e licença | |

### Regras de integridade

- Todas as tabelas de dados do condomínio têm `condominium_id`, preenchido pelo **servidor** a partir da sessão.
- Row-Level Security no PostgreSQL como segunda trava. A primeira é a camada de acesso, como no D&D CLUB.
- `access_events`, `recognition_events` e `audit_logs` não aceitam UPDATE nem DELETE (gatilho). Correção se faz com um novo evento.
- Placa: guardada normalizada e cifrada, com índice cego (HMAC) para busca. É dado pessoal (`01-pesquisa.md` §7).
- Placa ativa única por condomínio: índice único parcial (`WHERE situação = 'ATIVO'`).
