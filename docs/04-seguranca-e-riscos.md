# Fase 1 — Segurança, riscos e validação presencial

---

## 1. Modelo de ameaças (o que pode dar errado e a defesa)

| Ameaça | Exemplo | Defesa principal | Defesa de reserva |
|---|---|---|---|
| Placa clonada | Carro com a placa de um morador | Cor e categoria conferidas de dia; mesma placa sem saída registrada → portaria | Alerta ao morador: "seu carro entrou" quando ele está em casa |
| "Carona" | Segundo carro colado ao primeiro | Sensor de presença conta passagens; segundo veículo sem leitura gera alerta | Câmera de saída registra quem não entrou |
| Leitura errada | OCR troca 0 por O e acerta a placa de outro | Duas leituras precisam concordar; caracteres ambíguos nunca são corrigidos para conceder | Portaria confirma na dúvida |
| Câmera invadida | Senha de fábrica, CVE | VLAN isolada sem internet; senha única; firmware no inventário | A câmera não abre portão: só o servidor decide |
| Comando forjado | Alguém na rede envia "abrir" à controladora | Controladora na VLAN de automação, acessível só pelo servidor; credencial única | Pedido de abertura com ID único, validade de segundos e anti-repetição |
| Servidor local roubado ou invadido | Acesso físico ao mini PC | Disco cifrado; certificado revogável no painel; nenhuma senha de equipamento em texto puro | Auditoria na nuvem mostra o último estado conhecido |
| Conta de morador tomada | Senha vazada | MFA opcional para morador; limite de tentativas; aviso de login novo | Visitante criado gera aviso à portaria |
| Conta de síndico ou superadmin tomada | Phishing | **MFA obrigatório**; sessões curtas; auditoria de toda ação | Alerta de ação administrativa ao superadmin |
| Abuso do botão de emergência | Morador libera amigo pela "emergência" | Limite de uso, auditoria e alerta ao síndico | O modo dura minutos e libera só veículo de emergência ou abertura com registro |
| Acesso entre condomínios ou unidades | IDOR na API | Contexto vindo da sessão + Row-Level Security + testes automatizados de isolamento | Auditoria |
| Relógio adulterado | Visitante vencido "volta a valer" | NTP com várias fontes; relógio só anda para a frente; alerta de salto | Validade também conferida pela versão do cache |
| Internet fora por muito tempo | Morador bloqueado na nuvem continua entrando | Cache com validade máxima; síndico bloqueia direto no servidor local | Política aprovada pelo condomínio |

---

## 2. Requisitos de segurança (resumo)

Referências: OWASP ASVS 4.0.3 (nível 2, nível 3 nas rotas de portão), API Security Top 10, MASVS para o app.

**Contas e sessões**
- Senhas com Argon2id.
- MFA obrigatório para superadministrador, administradores e síndicos.
- Bloqueio por tentativas.
- Sessões revogáveis, com refresh token rotativo e detecção de reuso.

**Permissões**
- Perfis conferidos no backend em toda rota.
- Isolamento por condomínio e por unidade, com teste automatizado.

**Equipamentos**
- Certificado por servidor local, credencial única por câmera e controladora.
- Nenhuma senha de fábrica.

**Dados**
- Placa e telefone cifrados (AES-256-GCM) com índice cego.
- Backups cifrados.
- Auditoria imutável.

**Comandos de portão**
- Só o servidor local emite.
- ID único, validade de segundos, anti-repetição e registro de cada etapa.

**Detecção**
- Alertas por e-mail e push para os padrões do §10 do prompt.
- Plano de resposta a incidentes.

**Antes de produção**
- Varredura de vulnerabilidades e teste de invasão controlado, só no nosso ambiente.

---

## 3. Riscos do projeto

| # | Risco | Prob. | Impacto | Mitigação |
|---|---|---|---|---|
| 1 | LPR com acerto abaixo do esperado à noite ou na chuva | Média | Alto | Teste de campo antes de ligar a abertura automática; faixa de dúvida vai para a portaria |
| 2 | Câmera escolhida sem API de evento acessível (Intelbras exige pedido ao suporte) | Média | Alto | Testar em bancada antes de comprar em volume; driver para duas marcas |
| 3 | Automatizador sem entrada de comando ou sem como ler a posição | Média | Alto | Vistoria técnica; sensor de posição próprio |
| 4 | Exigência do Corpo de Bombeiros desconhecida para portão autônomo | Média | Alto | Consultar o CBMMG antes de vender; chave física sempre |
| 5 | Falsa autorização por placa clonada | Baixa | Crítico | Cor/categoria + regra de "sem saída" + alerta ao morador |
| 6 | Portão travado aberto ou fechado por falha do sistema | Baixa | Alto | Pulso, nunca relé mantido; botoeira e chave física continuam funcionando |
| 7 | Uma pessoa só (você) para suporte de vários condomínios | Alta | Médio | Monitoramento com alerta antecipado; manuais; instalação por um comando |
| 8 | LGPD: tratamento sem base clara ou retenção longa | Média | Médio | Contrato de operador; retenção padrão curta; revisão jurídica |
| 9 | Licença do motor open source inadequada para uso comercial | Média | Médio | Confirmar licença dos pesos; alternativa: LPR da câmera ou motor comercial |
| 10 | Escopo grande demais para a v1 | Alta | Médio | MVP enxuto (`05-mvp-e-perguntas.md`), fases com aprovação |

---

## 4. O que precisa de validação presencial

**No portão**
1. Tipo de portão e automatizador (marca, modelo, central), e se a central tem entrada de comando livre.
2. Se existem sensor de posição e laço indutivo ou se precisam ser instalados.
3. Estado da fotocélula e do antiesmagamento. Se estiverem com defeito, **o condomínio corrige antes** da integração.

**Na instalação das câmeras**
4. Posição das câmeras: altura, distância, ângulo e velocidade de chegada.
5. Luz ao longo do dia (contraluz de manhã ou à tarde) e à noite.

**Infraestrutura do condomínio**
6. Energia: tomadas, carga para o nobreak, se o motor entra no nobreak.
7. Rede: rota dos cabos, onde fica o servidor (local trancado e ventilado), qualidade da internet e sinal 4G.
8. Portaria: onde fica a tela e quem é o porteiro de cada turno.

**Emergência e regras locais**
9. Caminho da viatura até o portão e lugar para a chave de emergência.
10. Exigências do condomínio (regimento), do município e do Corpo de Bombeiros.
