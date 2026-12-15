# Política de privacidade e termos de uso — RASCUNHO

> §23, item 18. **Rascunho para advogado revisar antes de ir ao ar.** O que está
> aqui descreve fielmente o que o software faz; a forma jurídica, os prazos
> contratuais e a divisão de responsabilidade precisam de revisão profissional.
>
> O que **não** é rascunho é a descrição técnica: ela foi escrita olhando o
> código, e o que ela afirma está verificado por teste automatizado.

---

## 1. Quem é quem (proposta)

| Papel na LGPD | Quem | Por quê |
|---|---|---|
| **Controlador** | O condomínio | É ele que decide quem entra, define as regras de acesso e tem a finalidade |
| **Operador** | SmartGate (a plataforma) | Trata os dados **em nome** do condomínio, seguindo as instruções dele |

Isso precisa estar no contrato entre a plataforma e cada condomínio, com as
obrigações do art. 39 da LGPD. **Proposta, não fato consumado** — é exatamente o
ponto que o §15 manda propor.

Encarregado (DPO): a definir, com nome e canal de contato publicados.

---

## 2. Que dados são tratados

| Dado | De quem | Para quê | Base legal (proposta) |
|---|---|---|---|
| Nome e e-mail | Moradores, gestão, porteiros | Identificar e autenticar | Execução de contrato |
| Unidade (bloco/apartamento) | Moradores | Saber a quem o veículo pertence | Execução de contrato |
| **Placa** | Moradores e visitantes | Decidir a entrada | Legítimo interesse (segurança do condomínio) |
| Cor, marca e modelo | Veículos | Conferir se o carro bate com o cadastro | Legítimo interesse |
| Histórico de passagem | Quem passou pelo portão | Registro de acesso | Legítimo interesse |
| Nome do visitante | Visitantes | A portaria saber quem esperar | Legítimo interesse |
| Dados de autenticação | Todos | Segurança da conta | Execução de contrato |
| Registros de auditoria | Quem opera o sistema | Responsabilização | Obrigação do controlador |
| Imagem da leitura | Quem passou | Conferir a leitura | Legítimo interesse |
| Endereço do aparelho para push | Quem liga o aviso | Entregar a notificação | Consentimento |

**Legítimo interesse** sobre placa e histórico precisa de avaliação formal
(LIA) documentada pelo condomínio. A plataforma fornece a descrição técnica; a
avaliação é do controlador.

---

## 3. Como os dados são protegidos (isto é descrição, não promessa)

| Proteção | Como é, de fato |
|---|---|
| **Placa cifrada** | Guardada com AES-256-GCM. Cópia do banco não revela placa. Para buscar e exigir unicidade existe um índice cego (HMAC), que também não permite testar placas sem a chave |
| **Senha** | Argon2id. Ninguém vê a senha de ninguém, nem a plataforma |
| **Isolamento entre condomínios** | Row-Level Security com FORCE no PostgreSQL: sem o contexto certo, a linha não existe. Falha **fechado** |
| **Isolamento entre unidades** | O morador só enxerga a própria unidade, conferido no servidor a cada pedido |
| **Placa fora das mensagens** | Nenhuma mensagem de motivo, ocorrência ou alerta carrega placa — há teste automatizado que recusa isso |
| **Placa escondida no push** | A notificação que chega ao celular mostra só os dois últimos caracteres (`•••••17`), porque ela aparece na tela bloqueada |
| **Auditoria imutável** | Gatilho no banco recusa alteração e exclusão |
| **Exportação registrada** | Baixar o histórico em CSV fica na auditoria: é dado pessoal saindo |
| **MFA obrigatório** | Para superadministrador, administração e síndico |
| **Segredo por equipamento** | Cada câmera e controladora tem o seu; senha de fábrica é proibida |

---

## 4. Por quanto tempo

| Dado | Prazo | O que acontece no fim |
|---|---|---|
| Histórico de acesso | 12 meses | Apagado pela rotina de retenção |
| Dados do visitante | 30 dias após o fim da liberação | **Anonimizados** (a liberação fica, sem identificar ninguém) |
| Imagens | O recorte necessário, prazo curto e configurável | Apagadas |
| Auditoria | Enquanto o condomínio for cliente, e o prazo legal depois | Guardada |
| Conta de morador que saiu | Desativada na saída | Dados de acesso seguem o prazo do histórico |

Os prazos são **configuráveis pelo condomínio** e aplicados automaticamente — não
dependem de alguém lembrar. §16 é explícito: nada é guardado indefinidamente.

---

## 5. Direitos do titular

Qualquer morador, visitante ou funcionário pode pedir à **administração do
condomínio** (o controlador):

| Direito | Como é atendido |
|---|---|
| **Confirmação e acesso** | O morador já vê os próprios dados e o histórico da unidade no aplicativo. Para visitante, a administração extrai |
| **Correção** | Pelo painel, pela gestão; o morador corrige os próprios veículos |
| **Eliminação** | Desativar a conta e remover os veículos. O **histórico de acesso não é apagado por pedido** enquanto estiver dentro do prazo de retenção: ele é registro de segurança do condomínio, com base em legítimo interesse, e é imutável por desenho. Isso precisa estar claro no contrato e no aviso aos moradores |
| **Informação sobre compartilhamento** | A plataforma não compartilha com terceiro nenhum. Não há publicidade, perfilamento comercial nem venda de dado |
| **Revogação do consentimento** | Vale para o que é por consentimento: o aviso no celular. Desligar é um toque no aplicativo |

**Prazo de resposta:** 15 dias, conforme a LGPD.

> A limitação do direito de eliminação sobre o histórico é o ponto que mais
> precisa de revisão jurídica. Está declarado aqui porque é o que o software faz,
> e seria desonesto prometer o contrário.

---

## 6. Quem consegue ver o quê

| Papel | Vê |
|---|---|
| **Morador** | A própria unidade: veículos, visitantes liberados por ele, histórico da unidade, os próprios avisos |
| **Porteiro** | Os casos que a regra mandou para uma pessoa, os visitantes esperados, o estado dos portões. **Não** vê cadastro nem histórico completo |
| **Síndico / administração** | Todo o condomínio: cadastro, histórico, auditoria, configuração |
| **Superadministrador** | A plataforma: condomínios, servidores locais, auditoria. **Não** entra no cadastro dos condomínios pelas rotas deles |
| **Suporte técnico** | Só o que o papel dele permitir, e tudo registrado |

Nenhum perfil tem "entrar como outra pessoa". Não existe essa função — seria um
buraco na auditoria.

---

## 7. Aviso aos moradores (modelo para afixar)

> **Controle de acesso por leitura de placa**
>
> Este condomínio usa leitura automática de placa nos portões de veículo.
>
> **O que é registrado:** placa, cor e modelo lidos, data e hora, entrada ou
> saída, e o resultado (abriu, não abriu, foi à portaria).
>
> **Para quê:** controlar o acesso de veículos e manter o registro de quem
> entrou e saiu.
>
> **Por quanto tempo:** 12 meses.
>
> **Quem vê:** a administração do condomínio e a portaria, cada uma no que lhe
> cabe. A placa é guardada cifrada.
>
> **Seus direitos:** consulta, correção, eliminação e informação. Fale com a
> administração.
>
> **Encarregado de dados:** _______________ — contato: _______________
>
> A gravação de imagem segue a política de CFTV do condomínio, que é separada
> desta.

---

## 8. Termos de uso (esqueleto)

A revisar com advogado. Os pontos que **precisam** estar:

1. **O sistema não substitui a portaria.** Ele automatiza a abertura quando tem
   certeza e chama uma pessoa quando não tem.
2. **A chave de emergência continua existindo** e é a última palavra.
3. **Indisponibilidade não tranca o condomínio:** sem internet, sem nuvem ou sem
   servidor local, o portão abre na mão.
4. **A abertura automática só é ligada depois da homologação em campo**, com
   zero falsas autorizações medidas ([`20`](20-homologacao-em-campo.md)).
5. **O condomínio é responsável pelo cadastro.** Placa ou cor errada no cadastro
   produz recusa indevida — e o registro mostra isso.
6. **Cada pessoa responde pela própria senha.** A abertura fica no nome de quem
   mandou abrir.
7. **Limites de uso:** o sistema não identifica pessoas, não faz reconhecimento
   facial e não compara com base de terceiros. Lê placa.
8. **Prestadores e entregadores estão fora desta versão** e continuam entrando
   pela portaria.

---

## 9. O que esta plataforma NÃO faz

Dito explicitamente, porque a pergunta aparece:

- não faz reconhecimento facial;
- não identifica pessoas, só veículos;
- não consulta base de órgão de trânsito nem de segurança pública;
- não compartilha dado com terceiro;
- não vende dado, não faz publicidade, não faz perfil comercial;
- não grava vídeo contínuo (o CFTV do condomínio é outro sistema);
- não permite a ninguém, em nenhum papel, entrar na conta de outra pessoa.
