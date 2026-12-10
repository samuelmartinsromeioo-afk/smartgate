# Fase 1 — Equipamentos, requisitos elétricos e de rede, custos

> Preços são **estimativas de dezembro de 2026, a cotar** **[NÃO VERIFICADO]**.
> Nenhum modelo de equipamento está aprovado antes do teste em bancada.

---

## 1. Equipamentos por condomínio (configuração do piloto)

| Item | Qtd. | Requisito mínimo | Candidatos (validar em bancada) |
|---|---|---|---|
| **Câmera LPR** | 2 (entrada e saída) | Própria para LPR, com IR e obturador rápido; evento de placa por HTTP com imagem; PoE; IP66 | Intelbras VIP 7250/7260 LPR IA FT G2; Hikvision ANPR |
| **Controladora** | 1 | API documentada; pelo menos 2 relés e 4 entradas digitais (presença e posição de 2 portões); funciona sozinha se o servidor cair | Control iD (verificar entradas); módulo de E/S industrial Modbus TCP como alternativa |
| **Servidor local** | 1 | Mini PC x86, 4 núcleos, 16 GB de RAM, SSD de 512 GB, 2 portas de rede, BIOS que liga sozinho ao voltar a energia | Mini PC classe Intel N100/N305 |
| **Sensor de posição do portão** | 2 por portão | Aberto e fechado (magnético ou fim de curso) | Conforme o portão |
| **Sensor de presença** | 1 por portão | Laço indutivo ou barreira | Muitas vezes já existe; senão, laço indutivo |
| **Switch PoE gerenciável** | 1 | VLANs, PoE para as câmeras | Qualquer gerenciável com VLAN |
| **Roteador/firewall** | 1 | VLANs e regras entre redes; failover 4G opcional | Pode ser o do condomínio, se suportar VLAN; senão, um próprio |
| **Nobreak** | 1 ou 2 | Senoidal; autonomia dimensionada pela carga real (ver §2) | — |
| **Chave de emergência** | 1 por portão | Liga direto na central do automatizador, fora do software | Instalada por profissional |
| **Tablet ou PC da portaria** | 1 | Navegador moderno; tela de 10" ou mais | Qualquer; fica na rede local |

### Custo estimado de hardware por condomínio (piloto)

| Item | Faixa |
|---|---|
| 2 câmeras LPR | R$ 3.000 – 8.000 |
| Controladora + sensores | R$ 800 – 2.500 |
| Servidor local | R$ 1.500 – 3.000 |
| Switch, roteador, cabos | R$ 800 – 2.000 |
| Nobreak(s) | R$ 800 – 2.500 |
| **Total** | **≈ R$ 7.000 – 18.000** + mão de obra |

---

## 2. Requisitos elétricos

> O diagrama abaixo é **conceitual**, para validação por profissional
> habilitado. Toda ligação na central do automatizador segue o manual do
> fabricante e é feita por eletricista habilitado.

```mermaid
flowchart LR
  REDE["Rede elétrica"] --> NB["Nobreak"]
  NB --> SRV["Servidor local"]
  NB --> SW["Switch PoE → câmeras"]
  NB --> CTRL["Controladora"]
  NB --> RT["Roteador / 4G"]
  REDE --> AUTO["Central do automatizador<br/>(alimentação própria)"]
  CTRL -- "relé (contato seco, pulso)" --> BOT["Entrada de botoeira<br/>da central"]
  CHAVE["Chave de emergência"] -- "em paralelo, direto" --> BOT
  POS["Sensores de posição"] --> CTRL
  PRES["Sensor de presença"] --> CTRL
  FOTO["Fotocélula / borda"] --> AUTO
```

**Regras:**
- O relé da controladora fica **em paralelo com a botoeira**: o SmartGate tem exatamente o mesmo poder que o botão que já existe, e nada além disso.
- Fotocélula, borda de segurança e antiesmagamento continuam ligados **só na central**. O SmartGate pode *ler* esses sinais, nunca interrompê-los.
- O comando é um **pulso** de duração definida (ex.: 500 ms), nunca um relé mantido ligado.
- **Motor do portão no nobreak?**
  - **Se sim:** o portão funciona na falta de energia, mas o nobreak precisa ser bem maior.
  - **Se não:** sem energia, o portão é manual, com destravamento mecânico.

  Essa decisão é por condomínio (pergunta 6 de `05-mvp-e-perguntas.md`).
- **Autonomia mínima proposta:** 2 horas para servidor, rede, câmeras e controladora. Uma estimativa de 60 a 100 W pede um nobreak de 1,5 a 2 kVA com bateria extra **[NÃO VERIFICADO]**; medir no piloto.

---

## 3. Requisitos de rede

```mermaid
flowchart TB
  NET["Internet (+ 4G opcional)"] --- FW["Roteador/firewall"]
  FW --- V10["VLAN 10 — Serviços locais<br/>servidor local"]
  FW --- V20["VLAN 20 — Câmeras<br/>sem internet"]
  FW --- V30["VLAN 30 — Automação<br/>controladora"]
  FW --- V40["VLAN 40 — Portaria<br/>tablet/PC"]
  FW --- V50["VLAN 50 — Administração do condomínio"]
  FW --- V60["VLAN 60 — Moradores / Wi-Fi"]
```

| De → Para | Permitido |
|---|---|
| Câmeras → servidor local | Só o envio de evento (HTTP) e o vídeo (RTSP) |
| Câmeras → internet | **Bloqueado** |
| Servidor local → controladora | Só a API da controladora |
| Servidor local → internet | Só a API central (443) e o NTP |
| Portaria → servidor local | Só a tela da portaria (443) |
| Moradores e administração → câmeras, controladora ou servidor | **Bloqueado** |
| Internet → condomínio | **Nada.** Nenhuma porta aberta |

**Outras exigências:**
- **Banda:** os eventos são pequenos (recorte de placa, dezenas de KB). Uma conexão de 10 Mbps sobra.
- **4G de reserva:** só para sincronização e alertas. O acesso ao portão não depende dela.
- **Senhas:** sem senha de fábrica em nenhum equipamento; senhas únicas geradas na instalação e guardadas cifradas.

---

## 4. Custos de nuvem

| Escala | Infraestrutura sugerida | Custo mensal estimado **[NÃO VERIFICADO]** |
|---|---|---|
| **1 condomínio** (piloto) | 1 servidor virtual (2 vCPU, 4 GB), Postgres no mesmo servidor, backup cifrado em armazenamento de objetos | R$ 60 – 150 |
| **10 condomínios** | 1 servidor (4 vCPU, 8 GB) + Postgres gerenciado ou réplica + armazenamento de objetos | R$ 250 – 600 |
| **100 condomínios** | 2 servidores de API com balanceador, Postgres gerenciado com réplica, armazenamento de objetos, monitoramento | R$ 1.500 – 4.000 |

**O que fica de graça:**
- push: Expo Push, FCM e APNs;
- TLS: Let's Encrypt;
- monitoramento básico: Uptime Kuma, Prometheus e Grafana auto-hospedados;
- CI: GitHub Actions dentro da cota gratuita.

**O que custa por condomínio:** praticamente nada a mais na nuvem. O peso está no servidor local, que é hardware do condomínio, e nos 4G opcionais (R$ 30 a 60/mês por chip).

---

## 5. Requisitos mínimos de software no servidor local

- Ubuntu Server LTS, com atualizações de segurança automáticas (só do sistema; o SmartGate atualiza em janela).
- Docker + Compose; serviços com `restart: always`.
- PostgreSQL local, com backup diário cifrado para a nuvem e cópia local em outro disco ou partição.
- Disco cifrado (LUKS), com a chave guardada pelo TPM, para religar sozinho sem digitar senha.
- Instalação por um comando, gerado no painel do superadministrador, que traz o certificado e o condomínio corretos.
