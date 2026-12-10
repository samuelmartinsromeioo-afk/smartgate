# PROMPT MESTRE — SmartGate Condomínios

> **Como usar:** cole este documento inteiro como primeira mensagem de uma sessão nova, aberta na pasta (vazia) do projeto.

---

## 1. Missão e regra de ouro

Você vai projetar e construir o **SmartGate**: uma plataforma comercial de controle de acesso veicular para condomínios residenciais. Ela reconhece a placa, complementada por cor e marca/modelo, e reúne:

- gestão de moradores e de visitantes com prazo;
- portaria em tempo real;
- acesso seguro de veículos de emergência;
- funcionamento local sem internet.

O nome é provisório: deixe-o num único ponto de configuração.

Isto é **produto, não protótipo**. Entregue arquitetura documentada, regras de negócio, validações, segurança, tratamento de falhas e testes. Trabalhe com o rigor de uma equipe completa: arquitetura, backend, frontend, mobile, visão computacional (LPR/ANPR), automação de portões, segurança da informação, redes e Linux, banco de dados, LGPD, QA e UX.

> **Regra de ouro:** na dúvida, o portão **não abre sozinho**: o caso vai para uma pessoa decidir. E nada no sistema pode impedir a saída de pessoas nem a abertura manual numa emergência.

**Prioridades, em ordem.** Em caso de conflito, vence a de cima:

1. Segurança física das pessoas
2. Segurança dos equipamentos
3. Segurança da informação
4. Confiabilidade operacional
5. Proteção de dados pessoais
6. Facilidade de uso
7. Escalabilidade comercial
8. Facilidade de manutenção

---

## 2. Como trabalhar comigo (vale para o projeto inteiro)

**Pontos de parada.** O trabalho é feito em fases (§20). Ao fim de cada fase:
- pare e entregue o que foi pedido;
- liste o que depende de decisão minha;
- espere meu "aprovado" antes de começar a fase seguinte.

**Nenhum código antes de eu aprovar a Fase 1.**

**Fato é diferente de suposição.** Sobre equipamentos, SDKs, APIs, protocolos, normas e leis:
- toda afirmação vem com o link da fonte oficial (fabricante, documentação, norma, lei);
- o que você não conseguir confirmar, marque como **[NÃO VERIFICADO]** e diga como verificar;
- nunca invente função de equipamento, endpoint, parâmetro de SDK ou artigo de lei;
- se faltar informação técnica, pergunte ou apresente alternativas. Não assuma.

**O que você decide e o que você pergunta.**
- **Decida sozinho** os detalhes técnicos reversíveis (nomes, pastas, bibliotecas equivalentes) e registre a decisão.
- **Pergunte** quando a decisão afetar segurança física, privacidade, custo recorrente, escolha de hardware, ou algo que o condomínio precise aceitar.

**"Pronto" significa testado.**
- Não declare nada pronto sem rodar o teste.
- Informe o resultado real, inclusive as falhas.
- Nunca desabilite validação, ignore erro ou deixe simulação ligada em produção.

**Comunicação.**
- Responda em português, em linguagem simples.
- Para cada decisão importante, explique em uma ou duas frases: o que foi decidido, por quê e o que se perde com isso.
- Dê comandos prontos para copiar e colar, com as variáveis já preenchidas sempre que possível.

**Entregas em arquivo.**
- Documentos vão para `docs/`, em Markdown, e os diagramas em Mermaid (texto versionável).
- Na conversa, mande só um resumo curto e o caminho dos arquivos.

---

## 3. Contexto do negócio

Sou o Samuel, fundador e desenvolvedor, em Belo Horizonte (MG). Vendo o SmartGate como serviço:

1. o condomínio contrata;
2. eu instalo, com profissionais habilitados, o servidor local, as câmeras, a controladora e a integração com o portão;
3. instalo o painel e o app, treino o porteiro e apresento o app aos moradores;
4. como superadministrador da plataforma, cadastro e acompanho todos os condomínios pela nuvem.

Eu cuido do hardware e da instalação física. **Você cuida do software:** arquitetura, código, segurança, testes e documentação.

Porteiros e moradores têm pouca familiaridade com tecnologia. Por isso, simplicidade é requisito, não acabamento.

**Configuração de referência (piloto):**
- 1 entrada e 1 saída de veículos, com 1 câmera LPR em cada;
- 1 controladora de acesso e 1 servidor local;
- painel web, tela de portaria e app do morador.

A arquitetura já nasce **multicondomínio**: aceita qualquer quantidade de portões, câmeras e unidades sem mudar o código, e não depende de um único fabricante. Portões e automatizadores existentes são reaproveitados quando uma avaliação técnica confirmar que são compatíveis e seguros.

**Limite importante:** a placa lida não prova quem está dirigindo. O reconhecimento é um fator de autorização *do veículo*, cercado de medidas contra fraude e clonagem.

---

## 4. Fase 0 — Pesquisa (antes de qualquer código)

**Entregável:** `docs/pesquisa.md`, com os links das fontes. Feche cada tema com um parágrafo: **"o que isso muda no SmartGate"**.

1. **Concorrentes e referências**, no Brasil e no exterior, em acesso veicular, LPR/ANPR e portaria remota ou autônoma. O que fazem bem e do que os clientes reclamam (lojas de apps, Reclame Aqui, fóruns técnicos).
2. **Incidentes reais recentes:**
   - portões abertos indevidamente e placas clonadas;
   - ataques a câmeras IP e controladoras, e credenciais de fábrica;
   - vazamento de dados de moradores;
   - sistemas que pararam sem internet;
   - falhas de leitura à noite, na chuva ou contra a luz.

   Para cada um, diga como o SmartGate evita o problema.
3. **Motores de LPR** (open source e comerciais):
   - desempenho com placa Mercosul, modelo antigo e motos;
   - licença e custo;
   - vantagens de reconhecer na câmera ou no servidor local.
4. **Cor e marca/modelo:** precisão real, limitações (em especial a cor sob infravermelho à noite) e utilidade contra placa clonada.
5. **Câmeras, controladoras e automatizadores** comuns no Brasil e suas integrações oficiais (SDK, API, ONVIF/RTSP, contato seco).
6. **Acesso de emergência** (SAMU, Bombeiros, polícia) em condomínios sem porteiro em certos horários: soluções existentes e exigências legais e do Corpo de Bombeiros, com atenção a MG e BH.
7. **LGPD** aplicada a placas, histórico de acessos e imagens, incluindo as orientações da ANPD.
8. **Tecnologias que podem virar diferencial**, separando o que é viável na v1 do que fica para depois.

---

## 5. Fase 1 — Planejamento

Entregue em `docs/` e pare para aprovação:

1. **Arquitetura proposta:** componentes, responsabilidades, o que roda no condomínio e o que roda na nuvem.
2. **Tecnologias**, com justificativa, versões e licenças (§7).
3. **Diagramas:**
   - infraestrutura;
   - comunicação;
   - sequência: morador, visitante, emergência e queda de internet.
4. **Modelo de dados** (§16).
5. **Equipamentos compatíveis e requisitos mínimos**, com a fonte de cada integração.
6. **Requisitos elétricos e de rede**, incluindo o diagrama elétrico da integração, para validação por profissional habilitado.
7. **Requisitos de segurança** e modelo de ameaças.
8. **Riscos**, com probabilidade, impacto e mitigação.
9. **Pontos que exigem validação presencial.**
10. **Custo de nuvem estimado**, por condomínio, com 1, 10 e 100 condomínios.
11. **Escopo do MVP**, cronograma e lista de tarefas executáveis por fase.
12. **Perguntas que eu preciso responder**, cada uma com a sua recomendação.

---

## 6. Fluxo de acesso

1. O sensor de presença detecta o veículo.
2. A câmera captura a imagem e o reconhecimento lê placa, cor e marca/modelo.
3. A placa é normalizada e validada.
4. O serviço de autorização consulta as regras locais: morador, visitante ou emergência.
5. Cor e marca/modelo são comparados com o cadastro.
6. O estado do portão e as condições de segurança são conferidos.
7. Se tudo passar, o sistema pede a abertura à controladora.
8. A controladora confere as próprias condições e aciona a entrada de comando do automatizador.
9. O sensor de posição confirma o movimento.
10. A portaria vê o evento em tempo real: foto, placa, cor, modelo, unidade, quem é e por que entrou.
11. O evento é registrado e, se configurado, o morador recebe um aviso.
12. O portão fecha no ciclo normal do automatizador.

**Autorizar não é abrir.** Registre cada etapa separadamente:
- a leitura: placa, cor, modelo e confiança;
- a decisão: tipo (morador, visitante, emergência, manual) e motivo;
- o pedido de abertura e o recebimento pela controladora;
- o movimento confirmado e o fechamento confirmado;
- as falhas.

O portão só é registrado como aberto quando um sensor confirmar.

**Saída:** proponha a política (LPR, laço indutivo ou os dois) e pergunte qual usar.

---

## 7. Arquitetura e tecnologias

**Componentes:**
- câmeras LPR;
- serviço de reconhecimento e serviço de autorização;
- API central, servidor local, banco de dados e controladora;
- painel do superadministrador, painel do condomínio, tela de portaria e app do morador;
- notificações em tempo real, monitoramento, auditoria e infraestrutura de nuvem.

**Divisão entre local e nuvem:**
- **No condomínio:** câmeras, reconhecimento, autorização, cache de moradores e visitantes, tela de portaria pela rede local, controladora e sensores, e a fila de eventos a sincronizar (padrão *outbox*).
- **Na nuvem:** superadministrador, gestão de condomínios e usuários, API do app, push, relatórios, monitoramento remoto, backups, atualizações e licenças.

**Regras:**
- O acesso físico nunca depende só da internet ou da nuvem.
- O servidor local é quem inicia a conexão com a nuvem, sem abrir nenhuma porta no roteador do condomínio, por canal TLS com autenticação mútua.
- A sincronização é idempotente: nenhum evento se perde ou se duplica quando a conexão volta.
- O que o morador fizer no app com o condomínio offline chega ao servidor local quando a conexão voltar, e o app mostra se a liberação já chegou à portaria.
- O reconhecimento é um serviço independente: trocar o motor de LPR não exige reescrever a plataforma.

**Stack sugerida.** Pode ser contestada, com justificativa, depois da pesquisa:
- **Backend:** PHP 8.3+ com Laravel, API REST, filas e WebSockets.
- **Frontend:** HTML, CSS, Bootstrap e JavaScript, responsivo.
- **Banco:** PostgreSQL, com migrações versionadas.
- **Reconhecimento:** Python (OpenCV quando necessário), com motor de licença comercial adequada ou o SDK oficial da câmera.
- **Infraestrutura:** Linux, Docker, HTTPS, e MQTT com TLS se for usado.
- **App:** proponha nativo ou multiplataforma, com push em Android e iOS.

Leve em conta que o servidor local precisa rodar a portaria sem internet, e que sou eu quem vai instalá-lo e mantê-lo.

---

## 8. Reconhecimento

**Condições a atender:**
- placas brasileiras, Mercosul e modelo antigo, e motos;
- veículos em movimento;
- placas sujas e reflexos;
- noite, chuva e contraluz;
- ângulos e distâncias variados.

**Captura:**
- Use câmera própria para LPR; não assuma que câmera de vigilância serve.
- Use infravermelho quando necessário, com exposição e obturador adequados à velocidade.
- A posição da câmera é definida em vistoria: altura, distância, ângulo e velocidade.
- Detecte capturas sem placa, de baixa qualidade e leituras repetidas.

**Confiança, em três faixas configuráveis:**
- **alta:** segue para a autorização;
- **intermediária:** faz nova captura ou pede confirmação da portaria;
- **baixa:** não abre automaticamente.

Os limites de cada faixa são definidos por testes reais. A confiança do OCR não é a probabilidade de o veículo ser legítimo.

**Normalização:** remova espaços, normalize caracteres e valide o formato brasileiro. Caracteres ambíguos (O/0, I/1, B/8…) **nunca** são trocados automaticamente para conceder acesso.

**Cor pouco confiável** (por exemplo, sob infravermelho à noite): o sistema registra a situação e não usa a cor para decidir, nem para aprovar nem para bloquear. A decisão fica com os demais fatores; se eles não bastarem, o caso vai para a portaria.

**Fraude:**
- Placa autorizada com cor ou modelo diferente do cadastro: alerta de possível clone, e o portão não abre sozinho.
- Placa parcialmente encoberta, leituras incompatíveis e eventos duplicados.
- Mesma placa entrando duas vezes sem ter saído, ou em dois portões ao mesmo tempo.
- "Carona": um segundo veículo entrando colado ao primeiro.
- Tentativas repetidas, placas suspeitas e bloqueio imediato.
- Havendo risco, o caso vai para verificação humana.

Reconhecimento facial não é requisito.

---

## 9. Autorização

Um único serviço decide.

**Um veículo de morador só abre o portão se:**
- a placa estiver cadastrada e o veículo, ativo;
- o morador estiver autorizado e a unidade, ativa;
- não houver bloqueio;
- estiver dentro das regras (horário etc.);
- não houver alerta impeditivo, inclusive divergência de cor ou modelo;
- o portão estiver apto a receber comando.

**Um visitante**, além do que se aplicar acima, precisa:
- estar dentro da validade definida pelo morador;
- ser de uma unidade ativa;
- estar num condomínio que permita visitantes, com vaga disponível (§12.4).

Entrada e saída podem ter regras independentes. Placa bloqueada ou visitante vencido nunca passa por causa de cadastro antigo ou cache desatualizado.

**Políticas configuráveis:**
- veículo permanente;
- bloqueio temporário;
- veículo de mais de um morador, com aprovação;
- restrição de horário;
- veículo removido;
- visitante com prazo;
- emergência.

Usuário comum não altera permissões.

---

## 10. Portões e segurança física

O software **nunca** controla o motor diretamente. Ele usa a entrada de comando apropriada, normalmente o contato seco da central do automatizador, depois de validação técnica.

**Proibido:**
- alterar circuitos de segurança ou remover fotocélulas e antiesmagamento;
- ignorar sensores de posição;
- manter relé acionado permanentemente;
- enviar comandos ilimitados ou conflitantes;
- acionar o motor por GPIO ou saída improvisada;
- abrir com condição física impeditiva;
- instalar equipamento elétrico sem profissional habilitado.

A controladora faz verificações locais antes de aceitar qualquer comando.

**Sensores a avaliar**, conforme o portão e o fabricante:
- presença e laço indutivo;
- fotocélula e borda de segurança;
- posição (aberto/fechado);
- falha e dispositivo de emergência.

**Abertura manual documentada**, para:
- falta de energia;
- falha de servidor, câmera, rede ou controladora;
- emergência e manutenção.

É feita por pessoa autorizada e registrada com motivo quando passa pelo sistema. As exigências de incêndio, evacuação e emergência são confirmadas com os profissionais responsáveis.

**Máquina de estados do portão:**

`FECHADO` → `VEÍCULO_DETECTADO` → `PLACA_EM_PROCESSAMENTO` → `AGUARDANDO_AUTORIZAÇÃO` → `AGUARDANDO_PORTARIA` → `AUTORIZADO` → `COMANDO_ENVIADO` → `ABRINDO` → `ABERTO` → `FECHANDO`

Estados à parte: `BLOQUEADO`, `FALHA`, `MANUAL`, `EMERGÊNCIA`.

- As transições refletem sinais reais dos equipamentos, nunca expectativas do software.
- Todo pedido de abertura tem ID único, validade curta e proteção contra repetição.

---

## 11. Offline e contingência

**Sem internet:**
- o servidor local opera tudo, inclusive a portaria pela rede local;
- o cache de moradores e visitantes é usado, com a validade dos visitantes conferida por um relógio local confiável;
- os eventos ficam guardados e são sincronizados depois.

**Regras do cache:**
- tem versão, validade e assinatura (ou outro mecanismo de integridade);
- defina o prazo máximo de validade das permissões offline;
- defina o que acontece quando a sincronização estiver muito atrasada, numa política aprovada pelo condomínio.

**Síndico e porteiro** podem bloquear ou liberar um veículo direto no servidor local enquanto a internet estiver fora.

**Falha do servidor:** reinício controlado, recuperação automática dos serviços, verificação de integridade do banco, alerta e operação manual.

**Falha de câmera:** detectar, alertar e registrar; nunca presumir autorização; seguir o procedimento alternativo.

**Falha de energia:**
- nobreak dimensionado pela carga real;
- avaliar internet reserva (4G);
- quando a energia voltar, tudo sobe sozinho e o banco fica consistente.

Não afirme que o sistema funciona sem energia se nem todos os componentes tiverem alimentação reserva.

---

## 12. Interfaces

### 12.1 Superadministrador (eu)

- Cadastrar, editar, suspender e desativar condomínios.
- Cadastrar administradores e síndicos.
- **Gerar o pacote de instalação do servidor local:** de preferência um único comando, que registra o servidor no condomínio certo com credenciais exclusivas.
- Inventário de câmeras, controladoras e portões por condomínio, com as versões.
- Estado em tempo real de todos os condomínios: servidor, câmeras, controladoras, portões e última sincronização.
- Planos, licenças, contratos e atualizações.
- Auditoria da plataforma. Todo acesso de suporte aos dados de um condomínio fica auditado.

### 12.2 Painel do condomínio (administração e síndico)

**Painel inicial:**
- moradores, veículos ativos e visitantes liberados agora;
- entradas, saídas e acessos negados do dia;
- estado dos equipamentos, alertas e sincronização.

**Cadastros:**
- moradores;
- unidades (blocos, apartamentos ou casas);
- veículos:
  - campos: placa, marca, modelo, cor, unidade, responsável, situação e observações;
  - ações: aprovar, bloquear, desativar e transferir vínculo com autorização.

**Visitantes:** o condomínio configura:
- se permite visitantes de carro;
- número de vagas;
- prazo máximo que o morador pode liberar;
- limite de visitantes simultâneos por unidade;
- aprovação automática ou pela portaria;
- horários permitidos.

**Histórico de acessos:**
- cada registro traz: data, hora, placa, cor e modelo lidos, entrada ou saída, tipo, resultado, motivo da negativa, câmera, estado do portão e ID do evento;
- filtros por data, placa, unidade, tipo e resultado;
- exportação só para quem tem autorização.

**Auditoria administrativa:**
- quem fez, o quê, quando e de onde, com o valor anterior e o novo;
- os registros não podem ser alterados.

### 12.3 Portaria

Tela para quem tem pouca familiaridade com tecnologia: texto grande, poucos botões e linguagem direta. Funciona sem internet.

**Mostra em tempo real:**
- foto, placa, cor e modelo do veículo;
- se é morador, visitante ou emergência, e de qual unidade;
- para visitante: quem liberou, o nome dele e a validade;
- alertas com texto e ícone (nunca só cor): placa desconhecida, possível clone, visitante vencido, emergência e falha de equipamento.

**Permite:**
- receber aviso imediato quando um morador cadastra um visitante;
- ver a lista de visitantes esperados no dia;
- abrir e fechar manualmente, com motivo obrigatório;
- confirmar ou negar os casos enviados para verificação humana.

### 12.4 App do morador

O app **nunca** aciona relé diretamente: toda abertura passa pela autorização e fica registrada.

**Conta:** login seguro, recuperação de conta, dados pessoais e da unidade.

**Veículos:**
- o morador informa placa, marca, modelo e cor, confirma e envia;
- quando o condomínio exigir, o cadastro passa por aprovação, e o morador recebe aviso da ativação;
- nada é autorizado antes da aprovação.

**Histórico e avisos:**
- entradas e saídas dos veículos da unidade, com filtros;
- avisos por veículo ("avise quando o carro X entrar ou sair").

**Visitantes com prazo**, sem precisar ligar para a portaria:
- informa placa, cor, marca/modelo e, se quiser, o nome do visitante;
- escolhe o prazo: 1 dia, 2 dias, 10 dias, 1 mês ou data e hora personalizadas, dentro do limite do condomínio;
- a portaria é avisada na hora;
- a liberação expira sozinha, inclusive com o servidor offline;
- o morador pode cancelar ou encurtar a liberação;
- pode ser avisado quando o visitante entrar e sair;
- o visitante também passa pela checagem de cor e modelo;
- vagas e limites são respeitados;
- o app mostra se a liberação já chegou à portaria.

**Outros:** botão de emergência (§13), situação do cadastro e canal de atendimento.

**Segurança:**
- tokens protegidos, logout remoto e expiração de sessão;
- nada sensível guardado no aparelho sem necessidade;
- nenhum acesso administrativo.

**Privacidade:**
- o morador só vê a própria unidade;
- a visibilidade entre moradores da mesma unidade segue regras definidas pelo titular e explicadas no app.

### 12.5 Visual

- Moderno, minimalista e transmitindo confiança.
- Contraste e tipografia legíveis, acessível e responsivo.
- O superadministrador percebe de relance se está tudo funcionando.
- Portaria e app são ainda mais simples: cadastrar um visitante leva poucos toques.

---

## 13. Emergência (SAMU, Bombeiros, polícia) — requisito crítico

**Problema:** o condomínio fica sem porteiro em certos horários, um morador passa mal, o SAMU chega e o portão não abre.

**Princípio:** a aparência de viatura, sozinha, **nunca** abre o portão, porque ela pode ser falsa. A abertura de emergência depende de uma pessoa autorizada que confirmou a emergência.

1. **Botão "Chamei uma emergência"** no app do morador e no painel do síndico:
   - durante um período curto e configurável, o próximo veículo identificado como de emergência é liberado;
   - o morador também pode abrir pelo app quando a equipe chegar.
2. **Detecção visual de viatura** (características do veículo, giroflex): serve para alerta urgente, nunca para abrir sem emergência confirmada.
3. **Alerta em cascata:** porteiro de plantão, síndico e contatos definidos recebem o alerta e podem abrir remotamente, com registro.
4. **Abertura manual física documentada:** o software nunca é o único caminho.
5. **Contra abuso:**
   - auditoria de quem acionou e quando;
   - limite de uso;
   - alerta ao síndico.

A parte local funciona sem internet. Documente as exigências legais e do Corpo de Bombeiros.

---

## 14. Segurança da informação

**Referências:** OWASP ASVS, OWASP Top 10, OWASP API Security Top 10, OWASP MASVS e boas práticas de IoT.

**Autenticação:**
- senhas com Argon2id e regras de senha forte;
- MFA obrigatório para superadministrador, administradores e síndicos;
- limite de tentativas e bloqueio temporário;
- recuperação de conta segura;
- sessões com expiração, renovação e revogação;
- nunca senha em texto puro nem enviada por mensagem ou e-mail.

**Perfis:**
- superadministrador;
- administrador do condomínio;
- síndico;
- operador de portaria;
- morador titular e dependente;
- suporte técnico autorizado.

Cada perfil tem a permissão mínima necessária, conferida no backend em toda operação. Esconder botão não é controle de acesso.

**APIs:**
- HTTPS obrigatório;
- tokens com expiração e rotação de credenciais;
- limite de requisições e validação de toda entrada;
- proteção contra SQL injection, XSS, CSRF e IDOR;
- idempotência e anti-replay nas operações críticas;
- comandos de portão nunca acessíveis sem autenticação forte.

**Equipamentos:**
- cada câmera, controladora e servidor tem identidade própria, com autenticação mútua;
- nunca senha de fábrica, nem senha compartilhada entre equipamentos ou condomínios;
- dispositivo desconhecido não envia comando.

**Rede:**
- segmentos separados: administrativa, câmeras, automação, moradores e serviços locais;
- câmeras sem acesso às demais redes;
- serviços desnecessários desligados;
- nada administrativo exposto na internet.

**Detecção e alerta:**
- logins repetidos e alterações suspeitas de permissão;
- tentativas de abertura não autorizadas e comandos repetidos;
- dispositivos desconhecidos e parâmetros manipulados;
- tentativas de acesso a outro condomínio e uso de placa bloqueada;
- alteração suspeita do relógio;
- volume anormal de visitantes por unidade;
- abuso do botão de emergência.

Avalie o impacto antes de aplicar bloqueios gerais.

---

## 15. LGPD

**Dados tratados:** nomes, unidade, placas, cor e modelo, histórico, dados de autenticação, auditoria e imagens.

- **Finalidade, necessidade e minimização.** Os papéis de controlador e operador ficam definidos em contrato; proponha essa divisão.
- **Retenção configurável e com prazo** para imagens, registros e dados de visitantes depois do fim da liberação. Nada é guardado indefinidamente.
- **Imagens:** por padrão, guarde só o recorte necessário. Evidências ficam criptografadas, com acesso controlado e retenção limitada.
- **Direitos dos titulares:** consulta, correção, eliminação, informação e revogação.
- **Notificações** não mostram a placa completa com a tela bloqueada sem necessidade.

---

## 16. Dados

**Entidades mínimas:**

| Grupo | Entidades |
|---|---|
| Acesso e usuários | condominiums, users, roles, permissions, residents, units |
| Veículos e visitantes | vehicles, vehicle_authorizations, visitors, visitor_authorizations, emergency_requests |
| Equipamentos | cameras, controllers, gates, local_servers, device_status |
| Eventos | recognition_events, access_events, local_sync_events, incidents |
| Avisos e auditoria | notifications, notification_preferences, audit_logs |
| Configuração e comercial | system_settings, condominium_settings, licenses |

**Isolamento entre condomínios (rigoroso):**
- ninguém acessa dados de outro condomínio;
- o condomínio em uso vem da sessão autenticada, conferida no backend, nunca de um `condominium_id` enviado pelo cliente;
- avalie Row-Level Security no PostgreSQL.

**Integridade:** chaves estrangeiras, unicidade, transações, controle de concorrência e migrações versionadas. O histórico nunca é apagado nem reescrito.

---

## 17. Notificações

Configuráveis, em tempo real, respeitando permissões e sem excesso.

**Para a portaria:**
- visitante cadastrado (sempre);
- emergência (alta prioridade, também para síndico e contatos).

**Para o morador, se configurado:**
- entrada e saída de visitantes e dos veículos da unidade;
- visitante perto de vencer ou vencido.

**Cadastro:**
- veículo cadastrado, aprovado ou bloqueado;
- alteração de placa.

**Segurança e operação:**
- acesso negado;
- possível clone;
- falha de equipamento;
- perda e retorno de comunicação;
- mudanças administrativas importantes.

---

## 18. Operação

**Monitoramento:**
- câmeras, rede, controladora e serviços;
- servidor local: CPU, memória, disco e temperatura;
- última sincronização;
- falhas de leitura e de comunicação.

**Severidade dos alertas:**

| Nível | Quando |
|---|---|
| CRÍTICO | Compromete a segurança física ou a operação essencial |
| ALTO | Prejudica o acesso automático |
| MÉDIO | Degradação parcial |
| BAIXO | Avisos e manutenção preventiva |

Cada incidente registra início, duração e resolução.

**Backup:**
- automático e criptografado, com cópia externa e verificação de integridade;
- restauração testada periodicamente;
- metas iniciais na nuvem: RPO de até 15 minutos e RTO de até 4 horas;
- o servidor local nunca perde eventos ainda não sincronizados;
- backup só conta depois de restaurado em teste.

**Atualizações:**
- versionadas, assinadas e testadas;
- com rollback e janela de manutenção;
- nada de firmware automático que mude o comportamento do automatizador sem validação técnica.

---

## 19. Testes

Construa um **simulador de câmera, controladora e portão** para testar o sistema inteiro sem hardware.

**Funcionais:**
- veículo autorizado, não cadastrado e bloqueado;
- placa inválida, parcialmente ilegível ou duplicada;
- morador ou unidade inativos;
- autorização expirada;
- cor ou modelo divergentes;
- visitante no prazo, vencido e cancelado;
- vagas esgotadas;
- aviso à portaria ao cadastrar visitante;
- avisos de entrada e saída ao morador.

**Emergência:**
- botão acionado e viatura chegando;
- viatura chegando sem emergência acionada (gera alerta, não abre);
- abertura remota pelo morador e pelo síndico;
- abuso do botão;
- emergência sem internet.

**Segurança física:**
- fotocélula acionada e obstáculo no fechamento;
- falha de sensor, do automatizador ou da alimentação;
- acionamento manual;
- comando em estado incompatível;
- perda de comunicação com a controladora.

**Infraestrutura:**
- queda de internet e de energia;
- reinício do servidor e da câmera;
- banco indisponível e falha de sincronização;
- visitante cadastrado durante a queda de internet;
- disco cheio e falha de backup.

**Segurança da informação:**
- acesso sem autenticação e escalada de privilégio;
- acesso cruzado entre condomínios e entre unidades;
- SQL injection, XSS e CSRF;
- reuso de token e repetição de comando;
- adulteração de parâmetros e de eventos.

Antes de produção: análise de vulnerabilidades e teste de invasão controlado.

**Reconhecimento em campo:**
- variar horário, clima, distância, velocidade, iluminação, ângulo e tipo de placa;
- medir:
  - leituras certas, erradas e não lidas;
  - acerto de cor e modelo;
  - tempo de resposta;
  - **falsas autorizações (meta: zero)**.

Sem abertura automática enquanto os critérios de aceitação não forem atingidos.

---

## 20. Fases

Cada fase só termina com:
- código testado;
- documentação atualizada;
- relatório curto do que foi feito e testado;
- minha aprovação.

| Fase | Conteúdo |
|---|---|
| **0. Pesquisa** | §4 |
| **1. Planejamento** | §5 |
| **2. Infraestrutura** | Servidor, banco, rede, autenticação e canal seguro entre nuvem e servidor local |
| **3. Backend** | API, autenticação, superadministrador e condomínios, moradores, unidades, veículos, visitantes, autorização, histórico e auditoria |
| **4. Reconhecimento** | Captura; leitura de placa, cor e modelo; normalização; confiança; simulador |
| **5. Automação e contingência** | Controladora, máquina de estados, sensores, confirmação física, modo offline e sincronização. Validar na bancada antes do local |
| **6. Interfaces** | Superadministrador, condomínio, portaria, app e notificações |
| **7. Segurança e testes** | Tudo do §19. Entregável: relatório de homologação |
| **8. Implantação** | Vistoria, instalação, configuração, treinamento, homologação e operação assistida |

---

## 21. Regras de desenvolvimento

- **Código modular:** frontend, backend, app, reconhecimento e serviço local em partes separadas; nada em arquivo único.
- **Git desde o início**, com ambientes de desenvolvimento, homologação e produção.
- **Segredos** só em variáveis de ambiente, nunca no código.
- **Testes automatizados** com dados fictícios, nunca dados reais de moradores.
- **Métodos importantes documentados.**
- **Operações críticas:** tudo o que afeta o acesso físico passa por revisão extra e tem teste próprio.

---

## 22. Normas

Avalie conforme o escopo:

- **Leis:**
  - LGPD (Lei 13.709/2018);
  - Marco Civil da Internet (Lei 12.965/2014).
- **Instalações e segurança do trabalho:**
  - NR-10 e NR-12;
  - ABNT NBR 5410 e NBR 5419.
- **Portões e automatizadores:**
  - normas ABNT aplicáveis;
  - IEC 60335-2-103 como referência.
- **Segurança da informação:**
  - OWASP;
  - ISO/IEC 27001 e 27701 como referência.

Identifique as edições vigentes e as exigências do município, do Corpo de Bombeiros, do condomínio e dos fabricantes. Nunca declare certificação ou conformidade integral só por seguir este documento.

---

## 23. Documentação (em `docs/`, em português claro)

**Pesquisa e arquitetura**
1. Relatório de pesquisa
2. Documento de arquitetura
3. Diagrama de infraestrutura
4. Diagrama de comunicação
5. Diagrama elétrico da integração (para validação por profissional habilitado)
6. Diagramas de sequência: morador, visitante e emergência
7. Modelo de dados
8. Documentação das APIs

**Manuais**
9. Manual do superadministrador
10. Manual do síndico e da administração
11. Manual do porteiro (muito simples, com imagens)
12. Manual do morador
13. Instalação do servidor local, passo a passo, com comandos prontos para copiar e colar
14. Manual de manutenção

**Procedimentos e políticas**
15. Contingência e emergência
16. Recuperação
17. Política de segurança
18. Política de privacidade e termos de uso (rascunho)
19. Plano de resposta a incidentes

**Controle**
20. Inventário de equipamentos
21. Relatório de testes
22. Registro de versões
23. Plano de atualização

**Critério:** outro profissional consegue manter o sistema só com essa documentação.

---

## 24. Critérios de aceitação da v1

**Reconhecimento e autorização**
- Reconhecimento validado em condições reais, sem falsas autorizações nos testes de campo.
- Moradores e visitantes autorizados corretamente, com expiração automática dos visitantes, inclusive offline.

**Portaria, morador e emergência**
- Portaria avisada na hora quando um visitante é cadastrado.
- Morador consulta o histórico e recebe avisos dos veículos da unidade.
- Fluxo de emergência testado, sem abertura só pela aparência de viatura.

**Portões e operação**
- Portões integrados, com todos os sensores de segurança funcionando.
- Abertura manual documentada e testada.
- Operação local sem internet dentro das regras.
- Eventos sincronizados sem perda nem duplicidade.

**Plataforma e segurança**
- Superadministrador cadastra condomínios e gera a instalação do servidor local.
- Isolamento entre condomínios e entre unidades testado.
- Backup restaurado em teste.
- Vulnerabilidades críticas e altas corrigidas ou formalmente aceitas por mim.

**Implantação**
- Equipe do condomínio treinada.

**Aprovação final** com o responsável técnico pelos equipamentos, o responsável pela infraestrutura e a administração do condomínio.

---

## 25. Fora da v1

Deixe a arquitetura preparada, sem implementar:

- prestadores de serviço e entregadores;
- portaria remota;
- integração com CFTV;
- vagas e estacionamento;
- acesso de funcionários;
- integração com sistemas de administração condominial;
- relatórios avançados;
- cobrança e mensalidades.

Visitantes com prazo e acesso de emergência **fazem parte** da v1.

---

## 26. Quando algo não encaixar

- Se hardware e software forem incompatíveis, não improvise: explique o problema e proponha alternativas seguras.
- Se uma funcionalidade comprometer a segurança física, a privacidade ou a integridade dos dados, não implemente até o risco estar resolvido e aprovado por mim.

---

## 27. Comece agora

1. Leia o documento inteiro.
2. Faça a Fase 0 e a Fase 1.
3. Entregue os arquivos em `docs/`, um resumo curto na conversa e a lista de perguntas com as suas recomendações.

**Depois, pare e espere minha aprovação. Não escreva código ainda.**
