# Documentação das APIs

> §23, item 8. Três interfaces distintas, com públicos e garantias diferentes:
>
> 1. **API da nuvem** — painéis e aplicativo do morador falam com ela
> 2. **API da portaria** — servida pelo **servidor local**, na rede do condomínio
> 3. **Receptor de câmeras** — para onde a câmera manda a leitura
>
> Mais o **canal de sincronização** (WebSocket), documentado em
> [`28` §2](28-diagramas.md).

Convenções: todo corpo é JSON (`content-type: application/json`), limite de
**100 kB**. Erro vem como `{ "codigo": "...", "mensagem": "..." }` — o `codigo`
é para o programa, a `mensagem` é para a pessoa.

---

## Parte 1 — API da nuvem

### Autenticação

`authorization: Bearer <token de acesso>`. O token vale **15 minutos**. A
renovação dura 30 dias, **gira a cada uso**, e vai num cookie `HttpOnly`,
`SameSite=Strict`, preso em `/auth`.

> **Reusar uma renovação antiga derruba a família inteira de tokens.** Reuso é
> sinal de roubo, e a resposta é encerrar tudo, não só recusar aquele pedido.

### Papéis

`SUPERADMIN`, `SUPORTE` (plataforma, sem condomínio) · `ADMIN_CONDOMINIO`,
`SINDICO`, `PORTEIRO`, `MORADOR` (por condomínio).

**MFA é obrigatório** para `SUPERADMIN`, `SUPORTE`, `ADMIN_CONDOMINIO` e
`SINDICO`.

### `/auth`

| Método | Rota | Público? | Limite/min | O que faz |
|---|---|---|---|---|
| POST | `/auth/entrar` | sim | 20 | E-mail e senha. Responde `{etapa}`: `PRONTO`, `MFA` ou `CONFIGURAR_MFA` |
| POST | `/auth/mfa` | sim | 10 | Segundo passo: `{desafio, codigo}`. Aceita código do autenticador ou de recuperação |
| POST | `/auth/mfa/configurar` | sim | 10 | Devolve o segredo e a URL `otpauth://` do QR |
| POST | `/auth/mfa/ativar` | sim | 10 | `{desafio, codigo}`. Devolve **uma vez** os códigos de recuperação |
| POST | `/auth/renovar` | sim | 30 | Renovação pelo corpo ou pelo cookie. Gira o token |
| POST | `/auth/sair` | não | — | Revoga a sessão **na hora** |
| POST | `/auth/recuperar` | sim | 5 | `{email}`. **Sempre 204**, inclusive para quem não tem conta |
| POST | `/auth/redefinir` | sim | 10 | `{token, senha, codigo?}`. Quem tem MFA precisa do `codigo` |
| POST | `/auth/senha` | não | 10 | `{senhaAtual, senhaNova}`. Exige a senha atual |
| GET | `/auth/eu` | não | — | Quem sou eu e quais são meus papéis |
| POST | `/auth/criar-conta` | sim | 5 | `{nome, email, senha, aceitouOsTermos: true}`. **Sempre 204**, com ou sem conta no endereço. A conta nasce **sem papel nenhum** |
| POST | `/auth/confirmar-email` | sim | 10 | `{email, codigo}` de 6 números, válido por 30 min |
| POST | `/auth/reenviar-codigo` | sim | 3 | `{email}`. **Sempre 204** |
| GET | `/auth/termos` | sim | — | Versão dos termos que o aplicativo deve mostrar |

> `POST /auth/criar-conta` responde **igual** para endereço com e sem conta, pelo
> mesmo motivo do `/auth/recuperar`: responder diferente faria da rota um
> verificador de quem tem conta no SmartGate. Quem já tem conta recebe um e-mail
> avisando que alguém tentou — a pessoa certa fica sabendo, e quem tentou não
> descobre nada.

> `POST /auth/recuperar` responde 204 para endereço com e sem conta, com o mesmo
> corpo. Se respondesse diferente, a rota viraria um verificador de quem mora no
> condomínio.

### `/eu` — o que é da própria pessoa

Sempre filtrado pelo usuário da sessão; não há parâmetro de usuário.

| Método | Rota | O que faz |
|---|---|---|
| GET | `/eu/condominios` | Meus condomínios, papéis e unidades |
| GET | `/eu/pedidos` | Meus pedidos de cadastro: situação, data e o **motivo da recusa** |
| GET | `/eu/notificacoes` | Minha caixa de avisos (`?naoLidas=true`) |
| POST | `/eu/notificacoes/:id/lida` | Marca como lido. **204 mesmo se o aviso não for meu** — e não marca nada. Responder diferente revelaria que o aviso existe |
| GET | `/eu/preferencias` | Quais avisos eu quero receber |
| PUT | `/eu/preferencias` | Muda. Emergência, clone e falha de equipamento **não** se desligam |
| GET | `/eu/push/chave` | Chave pública VAPID, ou `null` se o push não está configurado |
| POST | `/eu/dispositivos` | Registra o aparelho. `WEB` exige `p256dh` e `auth` |
| DELETE | `/eu/dispositivos` | `{token}`. Esquece o aparelho |

### `/condominios/:condominioId/...`

**Duas travas independentes em toda rota daqui:** o usuário precisa ter papel
*naquele* condomínio (403 se não tiver), e a consulta roda com o contexto do
condomínio no banco — mesmo que a primeira falhasse, o PostgreSQL não devolveria
linha de outro.

> Morador vê **só a própria unidade**. Gestão e portaria veem o condomínio
> inteiro, cada uma no que lhe cabe.

#### Gestão

| Método | Rota | Quem | O que faz |
|---|---|---|---|
| GET | `/painel` | qualquer papel | Visão do dia |
| GET | `/unidades` | qualquer | Lista. Para a **gestão** vem também `observacoes` e `limiteDeVeiculos` (a exceção de carros da unidade, **só leitura** — quem define é a plataforma) |
| POST | `/unidades` | gestão | `{bloco, numero}` |
| PATCH | `/unidades/:id` | gestão | Altera |
| GET | `/portoes` | gestão, portaria | Lista. **Só leitura**: portão é cadastrado pela plataforma (`/plataforma/condominios/:id/portoes`) |
| GET | `/equipamentos` | gestão | O que o servidor local relatou |
| GET | `/posso` | qualquer papel | **O que esta pessoa pode fazer**, com números prontos: visitante ligado, prazo e liberações por unidade, vagas de visitante, horários em que visitante entra, aprovação de veículo, limite de carros da unidade, quantos já tem, quantos cabem. Existe para o aplicativo não oferecer botão que vai dar erro — é conveniência de tela, não autorização. **É também de onde o painel tira as regras que mostra em cada tela**, já que a gestão não tem tela de configuração |
| GET | `/configuracao` | gestão | As regras do condomínio. **Só leitura**: quem altera é a plataforma |

#### Pedidos de cadastro (autocadastro do morador)

| Método | Rota | Quem | O que faz |
|---|---|---|---|
| POST | `/condominios/por-codigo` | autenticado | `{codigo}`. Devolve **só** `condominioId`, `nome` e `unidades`. Limite 10/min |
| POST | `/pedidos` | autenticado, e-mail confirmado | `{unidadeId, tipo}`. **Um pendente por pessoa** em cada condomínio |
| GET | `/pedidos` | gestão | A fila. `?situacao=PENDENTE\|APROVADO\|RECUSADO\|TODOS` |
| POST | `/pedidos/:id/aprovar` | gestão | Cria morador **e** o papel MORADOR numa transação. `{unidadeId?}` corrige o apartamento |
| POST | `/pedidos/:id/recusar` | gestão | `{motivo}` de 3 a 300 letras. **O morador lê este texto** |
| GET | `/codigo-de-entrada` | gestão | O código, o **link pronto para mandar**, a mensagem para colar no grupo, prazo, usos restantes e se a entrada é automática |
| POST | `/codigo-de-entrada` | gestão | Gera outro. `{diasDeValidade?, usos?}` — **padrão 30 dias**. Invalida o anterior **na hora** |
| POST | `/codigo-de-entrada/abertura` | gestão | `{pedidosAbertos}`. Fecha sem trocar o código |

> **Não existe lista nem busca de condomínios**, e não deve passar a existir: ela
> entregaria quem são os clientes do produto. `por-codigo` é **POST** porque em
> GET o código iria para o log do servidor, o histórico do navegador e o
> `referer`. Código inexistente, condomínio desativado e pedidos fechados
> respondem **o mesmo 404, com a mesma mensagem** — distinguir seria um oráculo
> para varrer o espaço de códigos.
>
> Enquanto o pedido está pendente a pessoa **não tem papel** no condomínio, então
> carro, visitante e histórico respondem 403 pela trava que já existe. Não há
> checagem nova que alguém possa esquecer numa rota futura.
>
> **`aprovacaoDeMorador` decide se existe fila.** No padrão `AUTOMATICA`, `POST
> /pedidos` já devolve `APROVADO` e a pessoa vira moradora na mesma transação —
> é o convite por link. Em `SINDICO`, fica `PENDENTE` e espera.
>
> O que segura um link vazado **não é** a boa vontade de quem recebeu: é
> `diasDeValidade` e `usos` no link. Link vencido, esgotado ou de condomínio com
> pedidos fechados responde o **mesmo 404** de código inexistente.

#### A página do convite

`GET /entrar/<codigo>` é **pública** e não consulta nada: devolve HTML que mostra
o código, oferece abrir o aplicativo (`smartgate://entrar/<codigo>`) e explica
como instalar. Ela **não diz se o código existe** — se dissesse, seria o
verificador público de condomínios que o resto do sistema evita.

#### Moradores

| Método | Rota | Quem | O que faz |
|---|---|---|---|
| GET | `/moradores` | gestão | Lista |
| POST | `/moradores` | gestão | Cria conta se não existir; **a senha inicial volta uma vez** |
| PATCH | `/moradores/:id` | gestão | Tipo e situação |

#### Veículos

| Método | Rota | Quem | O que faz |
|---|---|---|---|
| GET | `/veiculos` | todos | Morador vê a própria unidade. `?unidadeId=`, `?situacao=`, `?placa=` |
| POST | `/veiculos` | gestão, morador | Gestão cria **ATIVO**; morador cria **PENDENTE**. Recusa com **409** acima de `veiculosPorUnidade` |
| POST | `/veiculos/:id/aprovar` | **gestão** | Morador não aprova o próprio |
| POST | `/veiculos/:id/bloquear` | gestão | `{motivo, ate?}`. Sem `ate`, permanente |
| POST | `/veiculos/:id/desbloquear` | gestão | — |
| POST | `/veiculos/:id/desativar` · `/reativar` | gestão | — |
| POST | `/veiculos/:id/remover` | gestão | Libera a placa para outro cadastro |
| POST | `/veiculos/:id/transferir` | gestão | `{unidadeId}` |
| PATCH | `/veiculos/:id` | gestão, morador (da unidade) | Cor, marca, modelo, horários |
| POST/DELETE | `/veiculos/:id/aviso` | quem quiser | Liga/desliga meu aviso deste veículo |

> **A placa viaja em texto claro no corpo e volta decifrada.** No banco ela é
> cifrada, com índice cego para busca e unicidade. `?placa=` usa o índice cego:
> a API não consegue procurar "parecido".

#### Visitantes

| Método | Rota | Quem | O que faz |
|---|---|---|---|
| GET | `/visitantes` | todos | `?periodo=vigentes\|hoje\|recentes` |
| POST | `/visitantes` | gestão, morador | `{unidadeId, placa, cor, ate\|duracao}`. Respeita vagas, simultâneos e prazo máximo |
| POST | `/visitantes/:id/cancelar` | quem criou, gestão | — |
| PATCH | `/visitantes/:id` | quem criou, gestão | **Só encurta** o prazo |

#### Emergências

| Método | Rota | Quem | O que faz |
|---|---|---|---|
| GET | `/emergencias` | todos | Morador vê as da unidade |
| POST | `/emergencias` | morador, gestão | `{unidadeId?, tipo}` com tipo `SAUDE\|INCENDIO\|POLICIA\|GERAL`. Abre a janela |
| POST | `/emergencias/:id/encerrar` | quem acionou, gestão | Fecha antes do prazo |

#### Histórico e auditoria

| Método | Rota | Quem | O que faz |
|---|---|---|---|
| GET | `/acessos` | todos | Morador vê a própria unidade. `?limite=`, `?unidadeId=` |
| GET | `/acessos.csv` | gestão | **Fica na auditoria**: é dado pessoal saindo |
| GET | `/auditoria` | gestão | Quem mexeu em quê |
| GET | `/eventos` | gestão | Eventos brutos do servidor local |
| GET | `/servidores-locais` | gestão | Estado dos servidores |

#### Portaria

| Método | Rota | Quem | O que faz |
|---|---|---|---|
| GET | `/portaria/usuarios` | gestão | Quem pode usar a tela da portaria |
| PUT | `/portaria/usuarios/:usuarioId/senha` | **gestão** | Define. **O porteiro não define a própria** |
| DELETE | `/portaria/usuarios/:usuarioId/senha` | gestão | Revoga na hora |

### `/plataforma` — só SUPERADMIN

| Método | Rota | O que faz |
|---|---|---|
| GET | `/plataforma/visao-geral` | Uma linha por condomínio |
| GET/POST | `/plataforma/condominios` | Lista e cria |
| PATCH | `/plataforma/condominios/:id` | `{situacao, motivo}`. **SUSPENSO para a sincronização, não o portão** |
| POST | `/plataforma/condominios/:id/usuarios` | Cria com papel; a senha inicial volta uma vez |
| POST | `/plataforma/condominios/:id/servidores-locais` | Gera o **token de instalação** (uma vez, 24 h) |
| GET | `/plataforma/condominios/:id/servidores-locais` | Lista |
| GET | `/plataforma/condominios/:id/portoes` | Lista os portões, com o id que vai no `portoes.json` |
| POST | `/plataforma/condominios/:id/portoes` | `{nome, sentido, abrePeloLaco?}`. Cadastra um portão do contrato. Sobe a versão dos cadastros. Nome repetido no condomínio: **409** |
| PATCH | `/plataforma/condominios/:id/portoes/:portaoId` | `{nome?, ativo?}`. Renomeia e liga/desliga. **Não apaga**: o histórico aponta para o portão |
| GET | `/plataforma/condominios/:id/configuracao` | As regras como estão |
| PUT | `/plataforma/condominios/:id/configuracao` | `{configuracao, pedidoPor}`. **`pedidoPor` é obrigatório.** Sobe a versão do pacote e avisa a gestão |
| PATCH | `/plataforma/condominios/:id/unidades/:unidadeId` | `{limiteDeVeiculos, pedidoPor}`. A exceção de vagas de uma unidade |

> **A configuração do condomínio é da plataforma, não do síndico** (21/12/2026).
> Ela decide com que confiança o portão abre sozinho, se visitante entra, se
> carro de morador precisa de aprovação e se morador entra sem passar por
> ninguém. Nas mãos de quem o condomínio elege, isso é poder de abrir o portão
> para quem quiser sem deixar de parecer regra — e o registro diria
> "configuração alterada pelo síndico", que é o que ninguém contesta numa
> assembleia.
>
> `pedidoPor` é obrigatório porque, sem a origem do pedido, o poder teria apenas
> mudado de mãos. A gestão **é avisada** a cada mudança, com prioridade ALTA: a
> alteração silenciosa é como o síndico descobre tarde demais.
>
> A exceção de vagas de uma unidade saiu junto, pelo mesmo motivo: dar cinco
> vagas ao apartamento de um amigo é o mesmo excesso de poder.
| GET | `/condominios/:id/codigo-de-entrada/qr.svg` | gestão | O QR do convite, **gerado aqui**. SVG, para imprimir sem borrar |
| POST | `/plataforma/servidores-locais/:id/revogar` | A conexão cai **na hora** |
| GET | `/plataforma/auditoria` | Auditoria da plataforma. Alertas aparecem como `ALERTA_*` |
| POST | `/plataforma/manutencao/retencao` · `/avisos` · `/push` · `/vigilancia` | Roda agora o que roda sozinho |

> O superadministrador **não** entra nas rotas de condomínio: elas exigem papel
> *naquele* condomínio, e ele recebe 403. Menor privilégio também para quem é
> dono da plataforma. Portão é a exceção deliberada: é instalação e contrato, não
> cadastro do condomínio, então tem rota própria aqui — e a gestão só lê.

### `/sync` e `/saude`

| Método | Rota | O que faz |
|---|---|---|
| POST | `/sync/inscricao` | **Público.** `{token, chavePublica, versaoDoSoftware}`. Token de uso único |
| GET | `/saude` | **Público.** `{ok: true}` |
| WS | `/sync` | Canal do servidor local ([`28` §2](28-diagramas.md)) |

---

## Parte 2 — API da portaria (servidor local)

`http://<ip-do-servidor>:8081` — **na rede do condomínio, não na internet.**
Funciona sem internet: é o ponto dela.

**Autenticação:** sessão própria por cookie `HttpOnly`, com a **senha de
portaria** (separada da senha da conta).

**Todo pedido que muda algo exige o cabeçalho `x-smartgate-portaria`.** É o
anti-CSRF: um site aberto no mesmo navegador não consegue mandar cabeçalho
próprio para cá sem CORS, e este servidor nunca responde CORS.

| Método | Rota | O que faz |
|---|---|---|
| GET | `/portaria/pessoas` | Quem pode entrar (nome e papel; **sem senha**) |
| POST | `/portaria/entrar` | `{usuarioId, senha}` |
| POST | `/portaria/sair` | — |
| GET | `/portaria/estado` | Pessoa, condomínio, nuvem, portões, fila, resolvidos |
| GET | `/portaria/visitantes` | Esperados |
| GET | `/portaria/eventos` | Fluxo ao vivo (SSE) |
| POST | `/portaria/casos/:id/confirmar` · `/negar` | `{motivo}`. Negar **exige** motivo |
| POST | `/portaria/portoes/:nome/abrir` | `{motivo}` |
| POST | `/portaria/portoes/:nome/bloquear` · `/liberar` · `/limpar-falha` | **Só síndico ou administração** |
| POST | `/portaria/placas/bloquear` · `/liberar` | `{placa, motivo, horas?}`. Funciona offline |

> **O motivo não pode conter placa.** O texto é gravado em claro no histórico, e
> a placa só pode existir cifrada. A API recusa — é a única entrada de texto
> livre digitado por pessoa no sistema, e por isso tem trava própria.

---

## Parte 3 — Receptor de câmeras (servidor local)

`http://<ip-do-servidor>:8080`

```
POST /camera/<driver>/<nome-da-camera>
authorization: Bearer <o segredo DAQUELA câmera>
```

| Resposta | O que quer dizer |
|---|---|
| `202 {recebido}` | Aceito |
| `401 TOKEN_INVALIDO` | Segredo errado — **ou câmera que não existe** |
| `404 DRIVER_DESCONHECIDO` | Driver fora da lista |
| `404 CAMERA_NAO_CONFIGURADA` | Nome não está no `cameras.json` (com o segredo comum certo) |
| `409 DRIVER_DIFERENTE_DO_CONFIGURADO` | A câmera está configurada com outro driver |
| `413 CORPO_GRANDE_DEMAIS` | Acima de 64 kB |
| `429 EVENTOS_DEMAIS` | Limite por câmera por minuto |

> **Cada câmera tem o seu segredo** (§14). O de uma não vale para outra, e o
> comum não abre a que tem o seu. Câmera desconhecida responde **401**, não 404,
> para a rota não virar um descobridor dos nomes instalados.

**Driver `generico`** — nosso contrato:

```json
{
  "id": "evt-1024",
  "em": "2026-12-16T08:10:00-03:00",
  "placa": "ABC1D23",
  "confianca": 0.95,
  "caracteres": [{ "caractere": "A", "confianca": 0.99 }],
  "cor": "prata", "categoria": "carro", "marcaModelo": "Fiat Argo",
  "larguraDaPlacaPx": 180, "nitidez": 0.8, "luminancia": 0.7,
  "infravermelho": false, "viatura": false,
  "imagem": "http://192.168.40.50/snap/1024.jpg"
}
```

`id` é obrigatório e é a chave de idempotência: reenviar o mesmo evento não
duplica. **Driver `hikvision`** aceita o formato ANPR da fabricante.

---

## Parte 4 — Contrato da controladora (`rele-http`)

O que o servidor local **espera** de uma placa de relé de rede:

```
POST {endereco}/pulso     { "saida": 1, "duracaoMs": 400 }  → 200 {"ok": true}
GET  {endereco}/entradas  → 200 { "posicao": "FECHADO", "laco": true,
                                  "fotocelula": "LIVRE", "borda": false,
                                  "falha": false, "emergencia": false,
                                  "manual": false }
```

Campo ausente ou `null` quer dizer "este equipamento não tem esse sensor".
Autenticação por `authorization: Bearer <segredo>`.

> **É responsabilidade do equipamento soltar o relé sozinho** depois de
> `duracaoMs`, mesmo se a rede cair no meio. É a última barreira contra relé
> preso acionado — e por isso não se aceita uma placa que não faça isso.

---

## Códigos de erro que aparecem no dia a dia

| Código | Onde | O que quer dizer |
|---|---|---|
| `CREDENCIAIS_INVALIDAS` | login | E-mail ou senha errados. **Idêntico para conta inexistente** |
| `CONTA_BLOQUEADA_TEMPORARIAMENTE` | login | 5 erros; 15 minutos |
| `MUITAS_TENTATIVAS` | qualquer | Limite por IP |
| `SEM_LOGIN` · `TOKEN_INVALIDO` · `SESSAO_ENCERRADA` | qualquer | Entre de novo |
| `SEM_PERMISSAO` | qualquer | Papel insuficiente, ou condomínio que não é seu |
| `DADOS_INVALIDOS` | qualquer | Com `campos[]` dizendo o quê |
| `PLACA_INVALIDA` | veículos | Fora de `ABC1D23` ou `ABC1234` |
| `PLACA_JA_CADASTRADA` | veículos | Já existe ativa ou pendente neste condomínio |
| `LIMITE_DE_VISITANTES` | visitantes | A unidade chegou ao limite de simultâneos |
| `SENHA_FRACA` · `SENHA_REPETIDA` · `SENHA_ATUAL_INCORRETA` | senha | — |
| `LINK_INVALIDO` | recuperação | Vencido, já usado ou inventado |
| `MFA_OBRIGATORIO` · `CODIGO_INVALIDO` | MFA | — |
| `INSCRICAO_INCOMPLETA` | dispositivos | Aparelho `WEB` sem `p256dh`/`auth` |
| `SEM_CABECALHO` | portaria | Faltou `x-smartgate-portaria` |
