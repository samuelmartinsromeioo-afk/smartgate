# Diagramas

> §23, itens 3 (infraestrutura), 4 (comunicação) e 6 (sequência: morador,
> visitante e emergência).
>
> Em Mermaid, que o GitHub renderiza e que continua legível como texto puro —
> diagrama em imagem envelhece sem ninguém notar; diagrama em texto aparece no
> `git diff` quando a arquitetura muda.
>
> O **diagrama elétrico** (item 5) está em
> [`03-equipamentos-e-infraestrutura.md` §2](03-equipamentos-e-infraestrutura.md):
> ele é conceitual e precisa da validação de profissional habilitado.

---

## 1. Infraestrutura

```mermaid
flowchart TB
  subgraph nuvem["NUVEM"]
    api["API<br/>(NestJS)"]
    db[("PostgreSQL<br/>RLS com FORCE")]
    painel["Painéis<br/>(servidos pela API em /)"]
    app["App do morador<br/>(servido pela API em /app)"]
    api --- db
    api --- painel
    api --- app
  end

  subgraph condo["CONDOMÍNIO"]
    subgraph vadm["VLAN administrativa"]
      local["Servidor local<br/>(agente)"]
      dblocal[("PostgreSQL local<br/>cache + outbox")]
      tela["Tela da portaria<br/>servida pelo servidor local :8081"]
      py["Segunda leitura<br/>Python :8099"]
      local --- dblocal
      local --- tela
      local --- py
    end
    subgraph vcam["VLAN das câmeras"]
      cam1["Câmera LPR<br/>entrada"]
      cam2["Câmera LPR<br/>saída"]
    end
    subgraph vaut["VLAN da automação"]
      ctrl["Controladora<br/>relés + entradas"]
      portao["Automatizador<br/>do portão"]
      sens["Sensores<br/>fim de curso, fotocélula, laço"]
      ctrl --- portao
      sens --- ctrl
    end
    cam1 -->|"POST /camera/...<br/>segredo próprio"| local
    cam2 -->|"POST /camera/...<br/>segredo próprio"| local
    local -->|"pulso de relé"| ctrl
    tablet["Tablet da portaria"] --- tela
  end

  celular["Celular do morador"] -->|HTTPS| app
  navegador["Navegador do síndico"] -->|HTTPS| painel
  local <-->|"WebSocket<br/>desafio Ed25519"| api

  classDef rede fill:#eef,stroke:#88a
  class vadm,vcam,vaut rede
```

**O que o desenho afirma, e é o que importa:**

- **As câmeras não alcançam as demais redes** (§14). Elas falam com o servidor
  local e mais nada.
- **A tela da portaria é servida pelo servidor local**, não pela nuvem. É por
  isso que ela funciona sem internet.
- **O comando do portão nunca sai da nuvem.** Quem pulsa o relé é o servidor
  local, a metros do portão.
- Há **um único canal** entre condomínio e nuvem: o WebSocket do servidor local.
  Nenhuma câmera, nenhuma controladora fala com a internet.

---

## 2. Comunicação nuvem ↔ servidor local

```mermaid
sequenceDiagram
  autonumber
  participant L as Servidor local
  participant N as Nuvem (API)

  Note over L,N: Instalação, uma vez só
  L->>N: POST /sync/inscricao {token de uso único, chave pública}
  N-->>L: {servidorLocalId, condominioId, chave pública da nuvem}

  Note over L,N: Toda conexão
  L->>N: abre WebSocket
  N-->>L: desafio {nonce}
  L->>N: resposta {assinatura Ed25519 do nonce, versão do pacote}
  alt assinatura confere
    N-->>L: pronto
  else não confere
    N-->>L: erro NAO_AUTENTICADO e fecha
  end

  Note over L,N: Cadastro
  N-->>L: pacote {cadastros, configuração, assinatura da nuvem}
  L->>L: confere a assinatura; recusa o que não for da nuvem
  L->>N: pacote_recebido {versão}

  Note over L,N: Eventos (outbox)
  L->>N: eventos [{id, tipo, ocorridoEm, dados}]
  N-->>L: eventos_confirmados [ids]
  L->>L: só então apaga da fila

  Note over L,N: Mudança de cadastro
  N-->>L: pacote (versão nova, em segundos)
```

**As decisões que o diagrama carrega:**

- **O servidor local assina um desafio; a nuvem assina o pacote.** Autenticação
  mútua, sem mTLS (decisão registrada em [`02` §5](02-arquitetura.md)).
- **O token de instalação é de uso único e vale 24 h.** No banco fica só o hash.
- **O evento só sai da fila depois de confirmado.** É o que garante "sem perda e
  sem duplicidade": o id do evento nasce no servidor local e é a chave de
  idempotência.
- **O condomínio na mensagem é o do servidor autenticado**, nunca o que o evento
  disser. Um servidor local não planta evento no vizinho.

---

## 3. Sequência: morador chegando

```mermaid
sequenceDiagram
  autonumber
  participant C as Carro
  participant S as Sensor/laço
  participant Cam as Câmera LPR
  participant L as Servidor local
  participant Py as Segunda leitura
  participant Ctrl as Controladora
  participant P as Portaria
  participant N as Nuvem

  C->>S: chega
  S->>Ctrl: presença
  Cam->>L: leitura {placa, confiança, cor, imagem}
  L->>Py: /ler {imagem}
  Py-->>L: {placa, confiança}
  L->>L: consenso entre as duas leituras
  L->>L: decide com o cache (morador? ativo? horário? cor bate?)

  alt tudo confere e a confiança é alta
    L->>Ctrl: 13 verificações locais, depois pulso
    Ctrl->>C: portão abre
    Ctrl-->>L: fim de curso confirma ABERTO
    L->>N: evento de acesso {ABRIR, MORADOR}
    N->>N: aviso ao morador (push, placa escondida)
  else ficou dúvida
    L->>P: caso na fila, com o motivo
    P->>L: confirma e abre (com nome) OU nega (com motivo)
    L->>Ctrl: pulso, se confirmado
    L->>N: evento {CONSULTAR_PORTARIA, depois a decisão da pessoa}
  else não confere
    L->>N: evento {NEGAR, com o motivo}
    L->>P: aparece em "últimas decisões"
  end
```

> **Autorizar não é abrir** (§6). O diagrama separa de propósito: a decisão, o
> pedido de abertura, a confirmação pelo sensor e o registro são quatro coisas
> distintas. **O portão só é registrado como aberto quando um sensor confirma.**

---

## 4. Sequência: visitante com prazo

```mermaid
sequenceDiagram
  autonumber
  participant M as Morador (app)
  participant N as Nuvem
  participant L as Servidor local
  participant P as Portaria
  participant V as Carro do visitante

  M->>N: libera visitante {placa, cor, prazo}
  N->>N: confere limites (vagas, simultâneos, prazo máximo)
  N-->>M: liberado
  N->>L: pacote com versão nova
  L->>P: o visitante aparece em "esperados"

  Note over V,L: quando o carro chega
  V->>L: leitura da placa
  L->>L: liberação vigente? unidade ativa? horário permitido? vaga?
  alt dentro do prazo e das regras
    L->>V: portão abre
    L->>N: evento {ABRIR, VISITANTE}
    N->>M: "seu visitante chegou"
  else fora do prazo
    L->>N: evento {NEGAR, VISITANTE_VENCIDO}
  else sem vaga
    L->>P: caso na fila {SEM_VAGA_DE_VISITANTE}
  end

  Note over M,L: o prazo vence sozinho
  L->>L: liberação deixa de valer, mesmo sem internet
```

> **O prazo vence no servidor local, sem depender da nuvem.** É a diferença entre
> "visitante com prazo" e "visitante que alguém precisa lembrar de remover".
>
> **Horário permitido vale só para entrar** (§12.2): quem já está dentro sai a
> qualquer hora, senão o portão prenderia gente lá dentro.

---

## 5. Sequência: emergência

```mermaid
sequenceDiagram
  autonumber
  participant M as Morador (app)
  participant N as Nuvem
  participant L as Servidor local
  participant Amb as Viatura
  participant P as Portaria

  alt com internet
    M->>N: aciona emergência {unidade, tipo}
    N->>N: registra, audita, avisa a gestão
    N->>L: pacote com a janela (20 min)
  else sem internet
    M->>P: liga para a portaria
    P->>P: abre na CHAVE de emergência
    Note over P: mais rápido que qualquer sistema
  end

  Amb->>L: chega e é lida
  alt janela aberta
    L->>Amb: portão abre
    L->>N: evento {ABRIR, EMERGENCIA}
  else janela NÃO acionada
    L->>L: viatura detectada, mas sem janela
    L->>P: caso na fila {VIATURA_SEM_EMERGENCIA}
    L->>N: ALERTA à gestão
    Note over L: aparência de viatura NÃO é autorização
  end
```

> **Viatura sem janela acionada não abre.** Se abrisse, qualquer carro com
> adesivo entraria. O que ela faz é gerar alerta e chamar a portaria — e o
> porteiro, com ambulância no portão, **abre na chave**. Primeiro abre, depois
> registra; o registro de abertura manual existe para isso.

---

## 6. Máquina de estados do portão

Detalhada em [`02` §4](02-arquitetura.md); aqui em desenho.

```mermaid
stateDiagram-v2
  [*] --> DESCONHECIDO
  DESCONHECIDO --> FECHADO: sensores respondem
  FECHADO --> VEICULO_DETECTADO: presença
  VEICULO_DETECTADO --> AGUARDANDO_AUTORIZACAO: leitura chegou
  AGUARDANDO_AUTORIZACAO --> AUTORIZADO: regra liberou
  AGUARDANDO_AUTORIZACAO --> AGUARDANDO_PORTARIA: ficou dúvida
  AGUARDANDO_AUTORIZACAO --> FECHADO: negado
  AGUARDANDO_PORTARIA --> AUTORIZADO: pessoa confirmou
  AGUARDANDO_PORTARIA --> FECHADO: pessoa negou ou venceu o prazo
  AUTORIZADO --> COMANDO_ENVIADO: 13 verificações passaram
  COMANDO_ENVIADO --> ABRINDO: sensor confirma movimento
  COMANDO_ENVIADO --> FALHA: não confirmou no prazo
  ABRINDO --> ABERTO: fim de curso aberto
  ABERTO --> FECHANDO: ciclo do automatizador
  FECHANDO --> FECHADO: fim de curso fechado
  FECHANDO --> ABRINDO: borda ou fotocélula (reverte)
  FALHA --> FECHADO: pessoa limpou a falha, com motivo
  FECHADO --> BLOQUEADO: síndico bloqueou
  BLOQUEADO --> FECHADO: síndico liberou
```

**O que não aparece como seta, e é o ponto:**

- **nada vai para `COMANDO_ENVIADO` sem passar pelas 13 verificações locais** —
  fotocélula livre, portão não em falha, intervalo mínimo entre pulsos, limite de
  pulsos por minuto, entre outras;
- **`ABERTO` só se chega por sensor**, nunca por expectativa do software;
- **`FALHA` só sai com pessoa e motivo** — nenhum temporizador limpa falha
  sozinho.
