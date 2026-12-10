# Fase 3 — Backend

O que a API faz, quem pode fazer o quê, e o que mudou em relação ao planejamento.

---

## 1. Perfis e permissões

O condomínio vem da rota (`/condominios/:id/...`), mas **quem pode agir nele é conferido no servidor a cada pedido**, pelos papéis da sessão. Depois disso, toda leitura acontece dentro do contexto do condomínio no banco (RLS). Se a primeira trava falhar, a segunda não mostra a linha.

| Ação | Gestão (admin/síndico) | Portaria | Morador | Superadmin |
|---|---|---|---|---|
| Unidades, moradores, portões, configuração | cria e altera | vê unidades e portões | vê a própria unidade | — |
| Veículos | cadastra (já ativo), aprova, bloqueia, desativa, transfere, altera | vê | pede para a própria unidade (fica pendente), remove o próprio, liga aviso | — |
| Visitantes | libera para qualquer unidade | vê todos e os esperados do dia | libera, cancela e encurta os da própria unidade | — |
| Emergência | aciona (com ou sem unidade), encerra | encerra | aciona pela própria unidade, encerra a que acionou | — |
| Histórico | vê e **exporta** (auditado) | vê | vê só os acessos da própria unidade | — |
| Auditoria e painel | vê | painel | — | — |
| Condomínios, servidores locais, retenção | — | — | — | sim |

- O superadmin **não** lê os dados de um condomínio só por ser superadmin. Acesso de suporte precisa de papel explícito naquele condomínio.
- Privacidade dentro da unidade: o titular vê os moradores da unidade, o dependente vê só a si mesmo, e o e-mail só aparece para a gestão.
- Morador de unidade inativa perde o acesso ao condomínio até a reativação.

## 2. Fluxos principais

**Veículo:**
1. O morador cadastra o veículo, que fica `PENDENTE`, e a gestão é avisada.
2. A gestão aprova, o veículo vira `ATIVO` e o morador é avisado.
3. Nada é autorizado antes de `ATIVO`.
4. Uma placa só pode estar ativa ou pendente uma vez por condomínio (índice único no banco). `ABC1234` e `ABC1C34` contam como a mesma placa.

**Visitante:**
- O morador informa a placa, a cor e, se quiser, o nome, o modelo e o prazo (1 dia, 2 dias, 10 dias, 1 mês ou data final).
- O sistema confere: se o condomínio aceita visitantes, o prazo máximo e o número de liberações simultâneas por unidade. Essa conferência é travada por unidade, então dois pedidos ao mesmo tempo não estouram o limite.
- A portaria é sempre avisada.
- O app mostra **"na portaria"** quando o servidor do condomínio confirma que recebeu a liberação.
- A liberação vence sozinha pelo relógio, mesmo sem internet. Cancelar e encurtar valem na hora. Estender não existe: é preciso criar uma liberação nova, que passa pelos limites.

**Emergência:**
1. "Chamei uma emergência" abre uma janela de 20 minutos (configurável).
2. A portaria, o síndico e a administração recebem alerta de prioridade alta.
3. Durante a janela, um veículo identificado como viatura entra. Sem a janela, a viatura vai para a portaria.
4. Acima de 3 acionamentos por unidade em 30 dias, o síndico é alertado. O botão **nunca** é recusado: negar uma emergência real é o risco maior.

**Mudança chega ao portão:**
1. Toda alteração de cadastro sobe a versão do condomínio na mesma transação.
2. Depois de gravada, os servidores conectados recebem o pacote novo.
3. No teste, um bloqueio chegou ao portão em menos de 1 segundo.

## 3. Servidor do condomínio

- **Decisor** (`apps/local/src/decisor.ts`):
  - busca a placa lida no último pacote aplicado e aplica a regra única (`packages/regras`);
  - o horário é conferido no fuso do condomínio, não no do computador;
  - sem pacote nenhum, nada abre sozinho;
  - cadastros sem sincronizar há mais de 7 dias: morador continua entrando, visitante passa pela portaria.
- **Estado das placas:** o último sentido de cada placa serve para dois controles: "entrou de novo sem ter saído" e o número de visitantes dentro (vagas).
- **Evento:** cada passagem vira um evento `acesso` na fila. Na nuvem ele entra no histórico com a placa cifrada. O evento bruto guarda só o índice cego.
- **Simulador de câmera** (sem hardware):
  ```
  npm run build
  node --env-file=.env apps/local/dist/main.js simular-leitura --placa ABC1D23 --cor prata
  ```
  Opções: `--placa2`, `--confianca`, `--sem-segunda-leitura`, `--cor-noturna`, `--categoria`, `--sentido SAIDA`, `--viatura`, `--portao-inapto`.

## 4. Dados pessoais (LGPD)

- **Placas e nome do visitante:** guardados cifrados (AES-256-GCM). A busca usa índice cego (HMAC). O CSV exportado e as telas mostram a placa legível só para quem tem permissão.
- **Retenção:** roda a cada hora e também sob demanda (`POST /plataforma/manutencao/retencao`).
  - visitante: 30 dias depois do fim da liberação, nome, placa, cor e modelo são apagados;
  - histórico de acessos: 12 meses. O banco só deixa apagar evento com mais de 12 meses, e só quando a transação declara a retenção.
- **Exportação:** só a gestão exporta, e cada exportação fica na auditoria. As células do CSV são protegidas contra fórmula injetada.

## 5. Diferenças em relação ao modelo da Fase 1

| Planejado | Feito | Por quê |
|---|---|---|
| `vehicle_authorizations` separada | Bloqueio, horários e aprovação ficam no próprio veículo | Uma autorização por veículo cobre todas as políticas da §9; uma tabela a menos para sincronizar |
| `visitors` + `visitor_authorizations` | Uma tabela só: `visitor_authorizations` com os dados do visitante | O visitante só existe por causa da liberação; apagar por retenção fica trivial |
| Veículo de mais de um morador | Veículo pertence a uma unidade e pode ser vinculado a vários moradores **dela** | Uma placa só ativa uma vez por condomínio. Vínculo entre unidades diferentes fica para depois |
| Limite de emergência "por mês" | Janela móvel de 30 dias | Não zera no dia 1 |

## 6. O que ficou para as próximas fases

- **Fase 5:**
  - comando físico ao portão;
  - abertura remota pelo morador e pelo síndico;
  - confirmação do porteiro nos casos "consultar portaria";
  - painel local da portaria sem internet.
- **Fase 6:**
  - push e e-mail (hoje os avisos ficam na caixa do sistema, `GET /eu/notificacoes`);
  - convite por e-mail no lugar da senha inicial;
  - aviso de "visitante perto de vencer";
  - horários permitidos para visitantes;
  - aprovação de visitante pela portaria.

## 7. Testes

- `npm test`: 144 testes de unidade (regra, placa, fuso, protocolo, decisor, simulador, configuração, segurança).
- `npm run e2e`: 165 verificações ponta a ponta, cada suíte contra uma API recém-iniciada:
  - Fase 2: 66 verificações;
  - Fase 3: 99 verificações. Os cenários incluem bloqueio em segundos, unidade inativa, possível clone, vagas, emergência e abuso do botão, queda de internet, filtros e exportação do histórico, avisos e retenção.
