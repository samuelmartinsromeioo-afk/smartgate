# Fase 6 — Interfaces

O que esta fase entrega: as quatro telas que o §12 pede, cada uma para quem
vai usá-la, e as notificações do §17.

| Tela | Onde roda | Fala com | Para quem |
|---|---|---|---|
| **Portaria** (`apps/portaria`) | navegador na portaria | o **servidor local** | porteiro, síndico |
| **Painel do condomínio** (`apps/web`) | navegador | a nuvem | administração e síndico |
| **Painel da plataforma** (`apps/web`) | navegador | a nuvem | superadministrador |
| **Aplicativo do morador** (`apps/morador`) | celular, instalável | a nuvem | morador |

---

## 1. A decisão que define a Fase 6

**A portaria não fala com a nuvem.** Ela fala com o servidor local, que também
entrega a tela dela.

O §12.3 exige que a portaria funcione sem internet, e o portão está no
condomínio. Se a tela dependesse da nuvem, uma queda de link deixaria o
porteiro sem ver a fila e sem o botão de abrir — exatamente quando ele mais
precisa. Com a tela servida pelo próprio servidor local, o condomínio inteiro
continua operando com o cabo da internet desligado.

Efeito colateral bom: no computador da portaria não há nada para instalar além
de um navegador.

Os painéis e o aplicativo do morador, ao contrário, são servidos **pela própria
API**. Isso elimina CORS (nada para configurar errado) e deixa o cookie de
renovação funcionar sem ajuste. Em produção:

```
SITE_DO_PAINEL=apps/web/dist      # painéis, em /
SITE_DO_APP=apps/morador/dist     # aplicativo do morador, em /app
SITE_DA_PORTARIA=apps/portaria/dist   # no servidor local, em /
```

---

## 2. Entrar na portaria sem internet

Para conferir uma senha offline, o servidor local precisa do hash dela. Ele
vem no pacote assinado — e a senha é **separada da senha da conta**.

Por quê, em três passos:

1. o computador da portaria é a máquina mais exposta do condomínio;
2. o servidor local guarda o pacote em disco, com o hash dentro;
3. se esse hash fosse o da conta, o que vazasse de lá serviria também para a
   nuvem, onde se mexe em cadastro de morador e de veículo.

Com senha própria, o pior caso fica limitado à portaria, e dá para revogar sem
tocar na conta da pessoa. Pelo mesmo raciocínio não há MFA aqui: é um terminal
compartilhado, dentro da portaria, na rede local. O painel da nuvem — que
altera cadastros — continua exigindo duas etapas.

A senha gerada é legível de propósito: `k7m2-9qx4-vb3t`, minúsculas e dígitos,
**sem `0`, `O`, `1`, `l` e `I`**. São 12 caracteres de um alfabeto de 31, cerca
de 59 bits. Uma senha que ninguém consegue digitar acaba anotada num papel
colado no monitor, e aí a entropia não vale nada.

Trocar ou revogar na nuvem derruba a sessão no pacote seguinte: a sessão guarda
o hash de quando nasceu, e hash diferente não vale mais.

---

## 3. A fila: o que a regra de ouro precisava

Desde a Fase 3 a decisão já dizia `CONSULTAR_PORTARIA`. Faltava o lugar onde
esse caso espera uma pessoa — e ele é de **memória**, não do banco.

Um caso é um carro parado no portão **agora**. Depois de um reinício do
servidor, é informação velha, e oferecer ao porteiro um botão de abrir para um
carro que já foi embora é pior que não oferecer nada. O que precisa durar — a
passagem e a decisão do porteiro — já vira evento na fila de saída, que é
persistente.

Outras duas escolhas da fila:

- **o mesmo veículo insistindo substitui o caso anterior**, para a tela não
  mostrar a mesma placa três vezes;
- **caso sem ninguém atender vence** no prazo configurado e fica registrado
  como "ninguém atendeu" — que é diferente de "negado".

---

## 4. A tela da portaria

Feita para quem tem pouca familiaridade com tecnologia (§12.3), em pé, às
vezes com sol na tela:

- base de 20 px, placa em 2,6 rem, alvo de clique de 56 px;
- **ícone e texto em todo alerta, nunca só cor** — 8% dos homens não
  distinguem vermelho de verde;
- jargão traduzido: `SEGUNDA_LEITURA_INDISPONIVEL` aparece como "o servidor não
  conseguiu conferir a placa";
- tema claro e escuro, porque portaria de dia e de madrugada são lugares
  diferentes;
- avisos ao vivo por SSE, com releitura periódica como rede de segurança: se o
  aviso ao vivo cair — e cai, em rede de condomínio —, a tela fica certa alguns
  segundos depois em vez de mostrar uma fila velha.

**A tela nunca diz que o portão abriu quando ele não abriu.** Confirmar um caso
manda abrir, e o portão ainda pode recusar (fotocélula interrompida, por
exemplo). Nesse caso a tela mostra o motivo e diz para abrir manualmente.
Mentir aqui seria pior que falhar.

Negar exige motivo, e o campo avisa **antes** de clicar quando o motivo contém
uma placa — porque motivo é gravado em claro no histórico, e o servidor recusa.

Há um teste que lê o código-fonte da regra de acesso e falha se alguém
acrescentar um motivo novo sem escrever o texto que a portaria vai ler.

---

## 5. Painéis

**Do condomínio** (§12.2): painel inicial com os números do dia e o estado dos
equipamentos, unidades, moradores, veículos (aprovar, bloquear com motivo,
desativar), visitantes, histórico com filtros e exportação CSV, portões, acesso
à portaria, configuração e auditoria.

**Da plataforma** (§12.1): o §12.1 pede "perceber de relance se está tudo
funcionando", então a primeira tela é uma linha por condomínio com selo de
saúde, e o detalhe fica a um clique. Também: criar condomínio e quem
administra, gerar o token de instalação do servidor local, suspender e
auditoria da plataforma.

Três decisões:

- **O estado dos equipamentos não virou tabela.** Ele é o último evento de cada
  peça, e os eventos já estão guardados. Um estado paralelo criaria duas
  verdades, e a errada seria justamente a que o painel mostra.
- **O inventário vem do servidor local**, relatado na partida: câmera e
  controladora são configuração local, e só ele sabe o que está ligado nele.
- **Suspender um condomínio para a sincronização, não o portão.** Um condomínio
  inadimplente não pode ficar com os moradores presos na rua: o servidor local
  continua decidindo com o último pacote, que vai envelhecendo até o prazo de
  `diasMaximosSemSincronizar`. É o mesmo caminho de uma internet caída, que o
  sistema já trata. A conexão aberta cai na hora da suspensão.

**Histórico completo (§12.2).** Cada registro guarda data, hora, placa, cor
e modelo lidos, sentido, tipo, resultado, motivo da negativa, **câmera**,
**estado do portão no instante da decisão** e o id do evento. Os dois últimos
vêm do servidor local, que é quem sabe: a câmera estava no evento desde a
Fase 4, e o estado do portão passou a viajar junto na Fase 6 — sem isso, o
painel mostraria o estado de AGORA, que não é o da passagem.

Esconder um botão no navegador nunca foi segurança: **quem decide o que cada
pessoa pode fazer é o servidor**, a cada pedido. A navegação por papéis é
conveniência.

---

## 6. Aplicativo do morador

Entregue como **web instalável** (PWA), não como aplicativo de loja. Diferença
do plano da Fase 1, e a razão é concreta: o §12.4 pede conta, veículos,
liberação de visitante, histórico, avisos e botão de emergência — nada disso
exige recurso nativo. Assim o morador abre por um link, instala na tela inicial
se quiser, e a correção chega sem esperar revisão de loja.

O que **falta** em relação a um aplicativo nativo é o aviso por push do
sistema operacional. O registro de aparelho (`POST /eu/dispositivos`) já existe
e guarda o token do serviço de push; falta o envio, que é Fase 7.

Duas regras:

1. **O aplicativo não abre portão.** Nem existe botão: o §12.4 é explícito, e
   toda abertura passa pela autorização e fica registrada. Há um teste que
   varre os botões das telas do morador e falha se aparecer um "abrir".
2. **O morador só vê a própria unidade** — garantido no servidor, pelo perfil,
   em cada consulta.

O botão de emergência diz o que vai acontecer **antes** de ser apertado, exige
uma segunda confirmação (para não disparar no bolso) e deixa claro que não abre
o portão agora nem substitui ligar para o 192, 193 ou 190.

---

## 7. Notificações (§17)

A caixa de avisos já existia desde a Fase 3. A Fase 6 acrescenta:

- **preferências por pessoa**, num lugar só: a função que grava avisos filtra
  os destinatários;
- **o que não se desliga**: a preferência vale apenas para aviso de prioridade
  NORMAL. Emergência, indício de placa clonada e falha de equipamento são ALTA
  e chegam sempre. Oferecer um botão para silenciar isso seria oferecer um
  botão para silenciar a segurança do condomínio;
- **ausente = ligado**: ninguém deixa de ser avisado por não ter mexido na
  configuração;
- **"visitante perto de vencer"**, que não sai de um evento — o que aconteceu
  foi o relógio andar. Uma varredura roda de dez em dez minutos e avisa uma
  vez por liberação. Aviso que se repete a cada dez minutos é aviso que a
  pessoa desliga.

---

## 8. O que foi testado

| Onde | O que |
|---|---|
| `apps/local` | 43 testes: fila da portaria, sessões (bloqueio por pessoa, sessão que cai no fim do turno, senha trocada na nuvem) e a API da portaria por HTTP de verdade |
| `apps/portaria` | 29 testes: vocabulário da tela (inclusive a trava que falha quando a regra ganha motivo novo) e a tela com DOM — negar sem motivo, aviso de placa no motivo, e "o portão não abriu" |
| `apps/web` | 12 testes: duas etapas, códigos de recuperação que aparecem uma vez, senha da portaria gerada, configuração que só manda o que mudou |
| `apps/morador` | 11 testes: nenhum botão de abrir portão, veículo pendente, prazos limitados pelo condomínio, emergência com dupla confirmação, preferências |
| `scripts/e2e/verifica-fase6.ts` | 78 verificações com HTTP de verdade |

A verificação ponta a ponta é a que prova o que nenhum teste de unidade
prova: a gestão define a senha na **nuvem**, ela viaja no pacote assinado, o
porteiro entra na tela pelo **servidor local**, resolve um caso que a regra
mandou para uma pessoa, o portão **abre de verdade** e a decisão dele **volta à
nuvem** como operação manual, apontando para o acesso que estava resolvendo.

---

## 9. O que NÃO está entregue

1. ~~**Push nativo**~~ **Feito na Fase 7**, por Web Push (RFC 8291/8292), que é
   o caminho certo para um aplicativo web instalável — e com ele veio o
   trabalhador de serviço que faltava, que é o que torna o aplicativo
   instalável de verdade no Android. Empacotamento em loja continua fora.
2. **HTTPS na rede local da portaria.** Hoje a tela da portaria é HTTP na rede
   do condomínio (o cookie de sessão é `HttpOnly` e `SameSite=Strict`, mas sem
   `Secure`, que exigiria TLS). Resolver isso é instalação, não código: exige
   certificado no servidor do condomínio. Item de implantação (Fase 8).
3. ~~**Recuperação de senha por e-mail.**~~ **Feita na Fase 7**, com SMTP
   próprio e transporte de arquivo no desenvolvimento. Ver
   [docs/10 §3](10-fase7-seguranca.md).
4. **Planos, licenças e contratos** no painel da plataforma: o §25 deixa
   cobrança fora da v1; o que ficou é a suspensão, que é o que o produto
   precisa para operar.
5. ~~**Horário permitido para visitante.**~~ **Feito na Fase 7**:
   `horariosDeVisitante` na configuração do condomínio, aplicado na regra, só
   na ENTRADA (visitante que já está dentro sai a qualquer hora). Vazio é o
   padrão. Ver [docs/10 §3.1](10-fase7-seguranca.md).
6. **Teste com gente de verdade.** A tela da portaria foi feita para quem tem
   pouca familiaridade com tecnologia; se ela cumpre isso, só se descobre com
   um porteiro na frente dela. Fase 8.
