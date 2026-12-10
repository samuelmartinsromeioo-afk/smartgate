# Fase 0 — Pesquisa

> Data: dezembro de 2026. Toda afirmação técnica traz a fonte. O que não foi
> confirmado na fonte primária está marcado **[NÃO VERIFICADO]**, com o jeito de
> verificar. Esta pesquisa é a base das decisões de `02-arquitetura.md` em diante.

---

## 1. Concorrentes e referências

### No Brasil

| Quem | O que faz | Fonte |
|---|---|---|
| Pegasus + Axis | Leitura de placa embarcada na câmera; abre o portão em cerca de 2 s e mantém fechado para placa fora da lista. Vendido como reforço ao controle já existente | [Sindiconet](https://www.sindiconet.com.br/informese/tecnologia-na-garagem-noticias-manutencao) |
| Group Software (Group Portaria, Condomínio21) | Plataforma de portaria com cadastro de moradores, facial, LPR e tag; liberação pelo app | [Group Software](https://www.groupsoftware.com.br/blog/group-portaria/) |
| Apps de liberação de visitante (UCS Acesso, Libera Acesso, FREAccess e outros) | QR code ou "chave virtual" para visitantes | [App Store](https://apps.apple.com/br/app/ucs-acesso/id1642781849) |
| Portaria remota/autônoma (vários) | Central remota abre portões; muitas usam tag, facial e app | [Sindiconet: autônoma × remota](https://www.sindiconet.com.br/informese/portaria-autonoma-e-diferente-da-portaria-remota-entenda-mercado-coluna-de-olho-no-mercado) |

### No exterior

| Quem | O que faz | Fonte |
|---|---|---|
| ButterflyMX | LPR para moradores e "Visitor Pass" por placa com prazo, para convidados e entregas | [ButterflyMX](https://help.butterflymx.com/hc/en-us/articles/52135110673428-License-Plate-Recognition-Access-One-Pager) |
| Verkada | Controle de acesso veicular com LPR integrado às câmeras da própria marca | [Verkada](https://www.verkada.com/solutions/vehicle-access-control/) |
| SymLiv, IZCloud, Gate Sentry | LPR, passes digitais e alertas de veículo para condomínios fechados (HOAs) | [Comparativo (blog de concorrente)](https://butterflymx.com/blog/symliv-gate-access-hub-review/) |

### Do que os clientes reclamam (Reclame Aqui)

- **"O portão falha toda hora e ninguém resolve"**, em Belo Horizonte, numa portaria autônoma ([Reclame Aqui](https://www.reclameaqui.com.br/brcondos/falha-recorrente-no-portao-de-veiculos-e-dificuldade-de-acesso-ao-condominio_w8JqQTV60ZwSKGSw/)).
- **App que não abre, reconhecimento que falha, link de visitante que não funciona** ([Reclame Aqui](https://www.reclameaqui.com.br/minha-portaria/servico-de-portaria-remota-ineficiente-interfone-e-armario-inteligente-com-problemas-recorrentes_9Igq3P0vU8lC6aIV/)).
- **Dependência de Wi-Fi/internet:** sem luz ou com rede instável, moradores ficam trancados ou com o portão aberto ([Reclame Aqui](https://www.reclameaqui.com.br/jdg-sindico/portaria-remota-falta-de-suporte-e-plano-de-contingencia-em-problema-critico-de-acesso_CsxHM6GBt_d1gjEt/)).
- **Dados de um morador aparecendo em outro apartamento** no app de portaria ([Reclame Aqui, 2026](https://www.reclameaqui.com.br/atende-portaria/vazamento-de-dados-e-impossibilidade-de-votar-no-aplicativo-atende-portaria_T7efB0YTyFXFMiyE/)).

**O que isso muda no SmartGate**
- O diferencial não é "ler placa": várias empresas fazem. É **não falhar e, quando falhar, falhar bem**:
  - operação local sem internet;
  - plano de contingência escrito;
  - monitoramento que me avisa antes do síndico perceber.
- O isolamento entre unidades e condomínios precisa de **teste automatizado**, não de confiança. Vazamento entre apartamentos é reclamação real.
- O visitante por placa com prazo já existe lá fora (ButterflyMX). Aqui, o diferencial é juntar isso com a **portaria avisada na hora** e o **acesso de emergência**.

---

## 2. Incidentes reais e como o SmartGate evita cada um

| Incidente | Fonte | Como o SmartGate evita |
|---|---|---|
| **Controle remoto clonado** (código fixo) usado para invadir condomínios. É a forma de invasão de garagem mais noticiada hoje | [Band, 2026](https://www.band.com.br/noticias/criminosos-usam-controles-clonados-para-invadir-condominios-e-furtar-residencias-202603091941/); [SBT, morte de engenheiro em SP](https://sbtnews.sbt.com.br/noticia/policia/morte-de-engenheiro-em-sp-acende-alerta-sobre-clonagem-de-controles-de-acesso) | O acesso deixa de depender de algo copiável sozinho: placa + cor + modelo, e a mesma placa não entra duas vezes sem ter saído. Recomendar ao condomínio **desativar os controles de código fixo** |
| **Controle obtido de terceiros** (imobiliária) | [Band, Santo André](https://www.band.com.br/nacional/brasil/criminosos-destroem-portao-de-condominio-durante-fuga-em-santo-andre-sp) | Cada credencial pertence a uma pessoa e a um veículo, é revogável na hora e fica registrada. Veículo vendido é desativado |
| **Placa clonada** | Nenhum caso documentado de clonagem contra LPR de condomínio foi encontrado **[NÃO VERIFICADO]**; é risco conhecido | Placa certa com cor ou modelo diferentes não abre e vai para a portaria; a mesma placa em dois lugares gera alerta |
| **Câmera IP invadida.** A Hikvision CVE-2017-7921 entrou no catálogo de vulnerabilidades exploradas da CISA em março de 2026, com tentativas por senha fraca ou de fábrica em 2025 | [The Hacker News](https://thehackernews.com/search/label/Hikvision); [SANS ISC](https://isc.sans.edu/forums/diary/POODLE+Strikes+Bites+Again) | Câmeras numa rede isolada, sem internet e sem senha de fábrica; firmware no inventário; nenhuma câmera exposta. A câmera **não decide** abrir: quem decide é o servidor |
| **Abridor de portão com credencial fixa no código**: Nexx (CVE-2023-1748, mais de 40 mil aparelhos) e Hörmann BiSecur (15 falhas, abertura remota) | [SecurityWeek: Nexx](https://www.securityweek.com/nexx-ignores-vulnerabilities-allowing-hackers-to-remotely-open-garage-doors/amp/); [SecurityWeek: Hörmann](https://www.securityweek.com/hackers-can-open-doors-exploiting-vulnerabilities-hormann-device/amp/) | Identidade e chave **próprias** por equipamento e condomínio, autenticação mútua, nenhuma porta aberta no roteador, comando com validade curta e anti-repetição |
| **Vazamento de fotos de moradores** (reconhecimento facial, Jundiaí-SP, 2024) | [Sindiconet](https://www.sindiconet.com.br/informese/biometria-condominios-administracao-juridico) | Sem reconhecimento facial. Imagens guardadas só como recorte, criptografadas e por prazo curto |
| **Sistema parado sem internet ou sem energia** | Reclamações acima | Servidor local autônomo, cache assinado, nobreak dimensionado e procedimento manual |
| **Falha de leitura à noite, na chuva ou contra a luz** | [Guia de boas práticas LPR da Intelbras](https://backend.intelbras.com/sites/default/files/2025-07/Guia%20Boas%20praticas%20LPR%27s%20-%20V3.pdf); [Axis: captura de placas](https://whitepapers.axis.com/download/wp_license_plate_capture_t10167951_pt_2507.pdf) | Câmera própria para LPR com infravermelho; posição definida em vistoria; faixas de confiança, e na dúvida o caso vai para a portaria |

---

## 3. Motores de LPR

| Opção | Tipo | Brasil (Mercosul e modelo antigo) | Licença e custo | Fonte |
|---|---|---|---|---|
| **LPR embarcado na câmera** (Intelbras VIP 7250/7260 LPR IA, Hikvision ANPR) | Comercial, roda na câmera | Produtos vendidos no Brasil para placas brasileiras | Incluído no preço da câmera | [Intelbras VIP 7250](https://www.intelbras.com/pt-br/camera-ip-com-leitura-automatica-de-placas-vip-7250-lpr-ia-ft-g2) |
| **fast-alpr** (detecção YOLOv9 + fast-plate-ocr) | Open source, roda no servidor (ONNX, sem GPU obrigatória) | Modelo "global", **sem lista de países publicada [NÃO VERIFICADO]** | Código MIT. **Licença dos pesos treinados não declarada [NÃO VERIFICADO]**; YOLOv9 tem termos próprios | [fast-alpr](https://github.com/ankandrew/fast-alpr); [fast-plate-ocr](https://github.com/ankandrew/fast-plate-ocr); [open-image-models](https://github.com/ankandrew/open-image-models) |
| **Plate Recognizer** (Snapshot SDK) | Comercial, na nuvem ou no servidor local | Diz suportar o país, sem números para o Brasil **[NÃO VERIFICADO]** | Assinatura; marca, modelo e cor custam +50% | [Preços](https://platerecognizer.com/pricing/); [FAQ](https://guides.platerecognizer.com/docs/snapshot/faq) |
| **Pesquisa UFPR** (Laroca et al.) | Acadêmico | Conjunto público de 20 mil imagens, metade Mercosul. Alguns sistemas comerciais ficaram abaixo de 70% nesses testes | Uso acadêmico | [arXiv 2201.00267](https://arxiv.org/pdf/2201.00267v4) |

**Na câmera ou no servidor?**

| | Vantagens | Desvantagens |
|---|---|---|
| **Na câmera** | Câmera e algoritmo vêm ajustados juntos; menos carga no servidor; menos imagem trafegando | Cada fabricante tem sua integração; o resultado depende do firmware |
| **No servidor** | Um motor só para qualquer câmera; posso medir e trocar | Exige trazer a imagem e mais processamento |

**O que isso muda no SmartGate**
- **Recomendação:** usar o **LPR da própria câmera como leitura principal** e o servidor como **segunda opinião** (fast-alpr). Os dois precisam concordar para abrir sozinho. Isso reduz o risco de leitura errada sem custo de licença.
- O serviço de reconhecimento tem uma interface própria, para trocar de motor sem mexer no resto.
- **Antes de vender:** medir com nossas câmeras, no local, à noite e na chuva. Os números de fabricante e de artigo não valem para a nossa instalação.

---

## 4. Cor e marca/modelo

- O infravermelho é monocromático: **à noite, a câmera LPR com IR não enxerga cor de forma confiável**. A luz branca resolve a cor, mas ofusca e incomoda ([asmag](https://www.asmag.com/mobile/article_detail.aspx?aid=33264)).
- A pesquisa da UFPR sobre cor em condições adversas mostra que os testes "limpos" (até cerca de 95% de acerto) **não refletem o mundo real**, e que as imagens noturnas concentram a maior parte dos erros do melhor modelo ([arXiv 2408.11589](https://arxiv.org/abs/2408.11589)).
- Em imagem térmica, a classificação do tipo de veículo cai de 92,7% (luz visível) para 65,8% ([EURASIP 2018](https://jivp-eurasipjournals.springeropen.com/track/pdf/10.1186/s13640-018-0245-2)).
- Plate Recognizer: 9 cores (preto, azul, marrom, verde, vermelho, prata, branco, amarelo, desconhecido) e uma base de mais de 9 mil marcas e modelos ([FAQ](https://guides.platerecognizer.com/docs/snapshot/faq)).

**O que isso muda no SmartGate**
- **De dia, com boa luz:** a cor e o tipo de veículo servem como indício contra clone.
- **À noite com IR:** a cor é registrada como "não confiável" e não entra na decisão (regra §8 do prompt).
- **Marca e modelo:** na v1, usar só a categoria (carro, moto, SUV, caminhonete), que é mais estável. Marca e modelo completos entram como dado informativo até os testes de campo provarem a precisão.

---

## 5. Câmeras, controladoras e automatizadores

### Câmeras LPR

- **Intelbras (VIP 7250, 7260, 94120, 93200, 94180 LPR IA FT):**
  - API e SDK são pedidos pelo suporte, e o uso fica sob responsabilidade do integrador ([Intelbras: API/SDK](https://backend.intelbras.com/sites/default/files/2022-08/api-sdk-seguranca-intelbras-whatsapp.pdf));
  - a Senior integra essas câmeras pela "API V2.84" ([Senior](https://documentacao.senior.com.br/en/samsenior/7.0.0/integracoes-com-dispositivos/lpr.htm));
  - há também saída Wiegand para controladoras ([Guia Wiegand LPR](https://backend.intelbras.com/sites/default/files/2026-01/Guia_Wiegand_LPR_01-26_site%202.pdf)).
  - **O formato do evento HTTP com placa e imagem ainda não foi confirmado [NÃO VERIFICADO]:** pedir a documentação ao suporte.
- **Hikvision ANPR:**
  - envia o evento de placa para um servidor nosso ("HTTP Listening", `/ISAPI/Event/notification/httpHosts`), com imagem completa e/ou recorte da placa ([Hikvision UK, FAQ](https://www.hikvision.com/content/dam/hikvision/uk/products/ip-/deepinview/anpr/ZatPark-Configuration-FAQ.pdf));
  - o suporte varia com modelo e firmware;
  - a documentação completa fica no portal de parceiros ([TPP Hikvision](https://tpp.hikvision.com/solution/SolutionDetail?Id=325)).
- **ONVIF/RTSP:** serve para vídeo e para o nosso motor de LPR no servidor. Não substitui o evento de placa da câmera.

### Controladoras

- **Control iD (brasileira):** API REST pública e documentada ([Access API](https://www.controlid.com.br/docs/access-api-en)).
  - A abertura remota é a ação `door` via `execute_actions.fcgi` no iDFlex, iDAccess Pro e Nano ([abertura remota](https://controlid.com.br/docs/access-api-en/actions/remote-door-and-turnstile-opening)).
  - O relé do iDFlex fica num módulo externo de até 30 V / 5 A ([guia iDFlex](https://www.controlid.com.br/userguide/idflex.pdf)).
  - **Ainda não confirmado se há entradas digitais suficientes para sensor de posição aberto/fechado em portão [NÃO VERIFICADO]:** ver os manuais do iDAccess e do iDBox.
- **Alternativa:** módulo industrial de entradas e saídas (relés + entradas digitais, Modbus TCP). É mais flexível para ler vários sensores; é a opção a avaliar se a Control iD não ler a posição do portão.

### Automatizadores

- **Integração padrão:** contato seco na entrada de botoeira/comando da central do automatizador (PPA, Garen, Rossi, Nice e outros), feita por profissional.
- **Sinais a ler:** fim de curso ou sensor magnético de posição (aberto/fechado). Muitas centrais **não expõem** o estado, e aí é preciso **sensor próprio** no portão.

**O que isso muda no SmartGate**
- Uma camada de "drivers" por fabricante (câmera e controladora), atrás de interfaces nossas.
- A v1 suporta **uma** câmera e **uma** controladora, escolhidas depois de testar em bancada. As demais entram uma de cada vez.
- O sensor de posição do portão é **obrigatório**: sem ele não existe "abertura confirmada".

---

## 6. Acesso de emergência

**Minas Gerais (CBMMG):**
- A IT 04 ("Acesso de viaturas") trata de portões e vias de condomínios com arruamento interno: portão de no mínimo 4,0 m de largura e 4,5 m de altura ([IT 04, 2ª ed., Portaria 61/2020](https://hml.bombeiros.mg.gov.br/storage/files/shares/legislacaoantiga/IT_04_2a_ed_portaria_61_2020.pdf)).
- Não foi encontrada regra do CBMMG sobre **portão automático sem porteiro** **[NÃO VERIFICADO]**. É preciso confirmar a edição vigente da IT 04 e consultar o CBMMG ou a seção de atividades técnicas de BH.

**Espírito Santo (CBMES), Parecer Técnico 053/2025** ([PDF](https://cb.es.gov.br/Media/CBMES/PDF's/CAT/Normas%20Técnicas/PT_053_2025_GNC_-_Portaria_Virtual.pdf)):
- Trata de **portas de rota de fuga** com controle eletrônico, motivado pela portaria virtual.
- Exige:
  - **dois modos de abertura**, eletrônico e manual (chave ou acionador em invólucro rompível);
  - **destravar na falta de energia**;
  - destravar pelo alarme de incêndio, quando houver.
- Não é de MG e não fala de portão de veículos, mas mostra **para onde os bombeiros caminham**.

**Estados Unidos (referência):**
- O padrão é uma **chave de bombeiro (Knox key switch)** no portão, que passa por cima de qualquer sistema ([Round Rock, TX](https://www.roundrocktexas.gov/wp-content/uploads/2023/07/Emergency-Access-Controlled-Gate-Systems-Guidelines.pdf)).
- Algumas cidades exigem sensor de sirene ou de giroflex ([Vista, CA](https://vista.gov/home/showpublisheddocument/754/635591748789130000)).
- **Miami-Dade proíbe sensor de sirene e aceita só a chave** ([Miami-Dade](https://www.miamidade.gov/resources/fire/documents/gated-entry-notice.pdf)).

**O que isso muda no SmartGate**
1. **Caminho físico independente do software:** chave de emergência (ou acionador em caixa rompível) ligada direto à central do portão, instalada por profissional. Recomendar em todo condomínio.
2. **Botão "Chamei uma emergência"** no app, com janela curta e abertura remota pelo morador, porteiro ou síndico.
3. **Detecção de viatura só como alerta**, nunca como abertura sozinha. Até autoridades americanas desconfiam de sensor de sirene.
4. Levar o desenho ao CBMMG antes de vender.

---

## 7. LGPD aplicada a placas, histórico e imagens

- **A placa é dado pessoal?** A LGPD considera dado pessoal toda informação ligada a pessoa identificada ou **identificável** ([Guia LGPD do governo](https://www.gov.br/mcti/pt-br/acesso-a-informacao/lei-geral-de-protecao-de-dados-pessoais-lgpd/09-2025_protecao-de-dados.pdf)). No condomínio, a placa está ligada a um morador cadastrado, então é tratada como dado pessoal.
  - A leitura de placa **não é dado sensível**, ao contrário da biometria. Essa é a visão do setor ([Sindiconet](https://www.sindiconet.com.br/guias/direitocondominial-administracao-juridico/biometria-condominios-administracao-juridico)); **não há posição oficial da ANPD sobre LPR [NÃO VERIFICADO]**.
- **O condomínio é agente de tratamento de pequeno porte** (Resolução CD/ANPD nº 2/2022) e é o **controlador**; a empresa contratada é a **operadora** ([Conjur](https://www.conjur.com.br/?p=330444); [Sindiconet](https://www.sindiconet.com.br/guias/direitocondominial-administracao-juridico/lei-geral-de-protecao-de-dados-pessoais-e-condominio-administracao-juridico)).
- **Responsabilidade em vazamento:** o condomínio pode ser processado e multado ([Sindiconet](https://www.sindiconet.com.br/informese/vazamento-dados-condominios-sp-noticias-seguranca)). O contrato precisa deixar claras as obrigações do SmartGate como operador.

**O que isso muda no SmartGate**
- Contrato de operador de dados com cada condomínio.
- Retenção com prazo:
  - imagens de evento: 30 dias por padrão;
  - histórico: 12 meses;
  - visitante: dados apagados ou anonimizados 30 dias depois do fim da liberação.

  São padrões a aprovar com o jurídico.
- Sem reconhecimento facial.
- Aviso de câmera na entrada.
- Atendimento aos direitos dos titulares pelo painel.

---

## 8. Tecnologias que podem virar diferencial

| Tecnologia | v1? | Por quê |
|---|---|---|
| Visitante por placa com prazo + portaria avisada na hora | **Sim** | Resolve a dor real (interfone e ligação) e quase ninguém junta as duas coisas |
| Duas leituras (câmera + servidor) precisando concordar | **Sim** | Barato e reduz leitura errada |
| Painel de saúde de todos os condomínios + aviso antes do cliente perceber | **Sim** | Ataca a reclamação nº 1 (falha sem resposta) |
| Internet reserva 4G automática | Opcional por condomínio | Custo mensal pequeno; a decisão é do cliente |
| QR code da placa Mercosul contra clone | **Não** | Exige leitura a curta distância; a consulta oficial é manual ([Serpro](https://serpro.gov.br/menu/noticias/noticias-2018/placa-mercosul-comeca-a-ser-adotada-no-pais)) |
| Tag veicular (UHF) como segundo fator | Futuro | Forte contra clone de placa, mas é hardware a mais por veículo |
| Marca e modelo completos | Futuro (informativo na v1) | Precisão real ainda não provada no nosso cenário |
| Portaria remota, CFTV, entregadores | Futuro | Fora do escopo da v1 (§25 do prompt) |

---

## Lacunas desta pesquisa (resolver na Fase 1 ou em campo)

1. Documentação do evento HTTP de placa da Intelbras (pedir ao suporte).
2. Entradas digitais da Control iD para sensor de posição.
3. Licença dos pesos do fast-alpr e o desempenho dele com placas brasileiras (testar com o conjunto da UFPR).
4. Exigência vigente do CBMMG para portão automático sem porteiro.
5. Normas ABNT aplicáveis a portões automáticos de correr e basculantes. A NBR 15202 e a NBR 16025 tratam de **portas** automáticas ([Target](https://www.normas.com.br/visualizar/abnt-nbr-nm/31491/abnt-nbr16025-sistemas-de-portas-automaticas-requisitos-e-metodos-de-ensaios)); a IEC 60335-2-103 cobre portões motorizados. Confirmar o que vale no Brasil.
