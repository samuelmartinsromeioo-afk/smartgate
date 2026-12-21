# Manual do síndico e da administração

> Você é quem decide quem entra. O sistema executa; a decisão é sua, e fica
> registrada com o seu nome.

O painel fica no endereço que a administração passou. Entre com e-mail e senha.
**A sua conta exige verificação em duas etapas** — na primeira entrada o sistema
pede para configurar um aplicativo autenticador (Google Authenticator, Authy,
1Password, Microsoft Authenticator; qualquer um serve).

> Guarde os **códigos de recuperação** que aparecem uma única vez ao configurar.
> São eles que salvam você se perder o celular. Ninguém, nem nós, consegue
> recuperá-los depois.

---

## 1. O painel, em uma olhada

| Aba | Para quê |
|---|---|
| **Painel** | Como está o condomínio agora: passagens de hoje, o que está esperando aprovação, câmeras e servidores com problema |
| **Unidades** | Blocos e apartamentos, e quantos carros cada um pode ter |
| **Moradores** | Quem mora em cada unidade |
| **Veículos** | Os carros, e quais estão ativos, bloqueados ou esperando você |
| **Visitantes** | Quem está liberado agora |
| **Histórico** | Toda passagem, com motivo |
| **Auditoria** | Quem mexeu em quê, e quando |
| **Portões** | Os portões instalados, só para consulta. Quem cadastra é a equipe de instalação, conforme o contrato: para incluir ou mudar um portão, fale com o suporte |
| **Portaria** | A senha de cada porteiro |

São nove abas. **Não há aba de Configuração** — veja a seção seguinte. O estado
de câmeras, controladoras e servidor da guarita aparece dentro do **Painel**.

---

## As regras do condomínio não ficam com você

As regras — de que confiança o portão abre sozinho, se visitante pode entrar,
quantos carros cabem por apartamento, se o carro do morador precisa da sua
aprovação — são da administração do sistema. **Não há tela de configuração no
seu painel.**

Para mudar qualquer uma, mande um e-mail à administração dizendo **o que deve
mudar e por quê** (ata de assembleia, decisão do conselho). A alteração é feita
por lá e fica registrada com a origem do pedido. Quando sair, você recebe um
aviso no aplicativo.

Mas você **não precisa perguntar para saber** qual é a regra: cada uma aparece
escrita na tela em que ela vale, num quadro "As regras deste condomínio".

| Onde | O que está escrito lá |
|---|---|
| **Veículos** | Quantos carros cada apartamento pode ter; se há apartamento com limite diferente; se o carro do morador espera a sua aprovação |
| **Unidades** | O limite de cada apartamento, um a um, na coluna **Carros**. "(exceção)" quer dizer que aquele apartamento tem um limite próprio, diferente do resto |
| **Visitantes** | Por quantos dias o morador pode liberar; quantas liberações cabem por apartamento; quantas vagas de visitante o condomínio tem; em que horários visitante entra |
| **Moradores** | Se quem abre o link do convite já vira morador na hora ou fica esperando você |

Isso cobre a pergunta que mais chega ao síndico: **"liberei o visitante e mesmo
assim ele não entrou"**. As duas causas são regra do condomínio e estão na tela
de Visitantes:

- **as vagas de visitante acabaram** — o próximo visitante não é barrado, é
  mandado para a portaria, e o porteiro decide;
- **está fora do horário permitido** — aí o portão nega mesmo. Quem já está
  dentro continua conseguindo sair a qualquer hora.

O que você não pode é **mudar**. Para isso, o e-mail.

Isso não é desconfiança de você. A configuração decide **quando o portão abre
sozinho**, e deixar essa decisão com quem o condomínio elege cria dois
problemas: abre espaço para fraude difícil de provar, e deixa o síndico exposto
a pressão de morador pedindo para afrouxar a regra. Com a mudança fora das suas
mãos, você pode dizer "não é comigo" — e é verdade.

Continua sendo seu: aprovar morador e carro, liberar e cancelar visitante,
acionar emergência, definir senha da portaria, ver histórico e auditoria.


## Moradores que se cadastram sozinhos

O morador baixa o aplicativo, cria a conta e digita o **código do condomínio**
para pedir entrada. **Nada acontece até você aprovar**: enquanto o pedido está
esperando, ele não cadastra carro, não libera visitante e não vê histórico.

### O código

Em **Moradores** (no aplicativo ou no painel) você vê o código, no formato
`ABCD-2345`. Ponha no mural ou mande no grupo. No painel do computador sai
também o **QR code**, para imprimir.

Duas coisas que você controla:

- **Gerar um código novo**: o anterior deixa de valer **na hora**. Use se o
  código tiver saído do grupo do condomínio.
- **Fechar os pedidos**: ninguém se cadastra, mesmo com o código certo, e o
  código continua o mesmo. Use quando a temporada de mudanças acabar.

> O código não aparece na auditoria, de propósito: ele é um segredo de acesso, e
> a auditoria é lida por mais gente do que quem pode usá-lo.

### Decidir um pedido

A tela mostra nome, e-mail, apartamento escolhido, se a pessoa se declarou
titular ou morando junto, e há quanto tempo pediu.

- **Aprovar** cria o morador e dá o acesso na mesma hora. Se a pessoa errou o
  apartamento — o erro mais comum —, **corrija antes de aprovar** em vez de
  recusar: há um botão para aprovar em outro apartamento.
- **Recusar** pede um motivo curto, e **a pessoa lê exatamente o que você
  escrever**. Escreva o que ela precisa corrigir ("este apartamento não é o seu,
  confira o número"), não "negado".

Quem foi recusado pode pedir de novo depois de corrigir.

### Quantos carros cada apartamento pode ter

**Está escrito em Veículos**, no alto da tela, e apartamento por apartamento na
coluna **Carros** da aba Unidades. O padrão é **sem limite**. Quem muda é a
administração, a pedido seu por e-mail.

Contam os carros ativos **e** os que estão esperando sua aprovação — senão
bastaria pedir dez de uma vez. O apartamento com duas vagas recebe uma
**exceção**, em vez de o condomínio inteiro subir de limite; é a linha marcada
"(exceção)" em Unidades.

> Ligar o limite **não apaga carro nenhum**. Um apartamento que já tem 3 carros
> num condomínio que passou a permitir 1 continua com os 3: ele só não cadastra
> mais. Tirar carro é decisão sua, caso a caso.

Quando um morador disser que não consegue cadastrar o carro: abra **Unidades**,
procure o apartamento dele e veja a coluna Carros. O número que está lá é o que
a API vai cobrar.


## 2. Cadastrar quem mora

**Primeiro a unidade, depois o morador, depois o carro.** Nessa ordem, porque
cada um depende do anterior.

1. **Unidades** → Nova → bloco e número. Em condomínio de casas, deixe o bloco
   vazio.
2. **Moradores** → Novo → e-mail, nome e a unidade.
   - Se a pessoa ainda não tem conta, o sistema cria e mostra uma **senha
     inicial, uma vez só**. Passe para ela e peça que troque.
   - **Titular** ou **dependente**: o titular é quem responde pela unidade.
3. **Veículos** → Novo → placa, cor e a unidade.
   - Cadastrado por você, nasce **ativo**.
   - Cadastrado pelo morador no aplicativo, nasce **pendente** e espera a sua
     aprovação — é a aba Painel que te avisa.

> **A cor importa.** O sistema compara a cor lida com a cadastrada. Cor errada no
> cadastro faz o carro do morador cair na portaria todo dia. Se não tiver
> certeza, olhe o carro.

### Tirar alguém

| Situação | O que usar | O que acontece |
|---|---|---|
| Morador viajou, volta | **Desativar** o veículo | Para de abrir; o cadastro fica |
| Carro em manutenção | **Bloquear** com prazo | Volta sozinho no fim do prazo |
| Morador mudou de apartamento | **Transferir** o veículo | Muda a unidade, mantém o histórico |
| Morador saiu do condomínio | **Remover** o veículo e desativar o morador | A placa fica livre para outro cadastro |

**Nunca apague para "limpar".** O histórico é imutável de propósito: é ele que
responde "quem entrou naquele dia".

---

## 3. Aprovar veículo

Quando um morador cadastra um carro pelo aplicativo, ele aparece como
**pendente** e **não abre nada** até você aprovar.

Antes de aprovar, confira três coisas:

1. A placa confere com o documento do carro?
2. A unidade é mesmo a daquela pessoa?
3. Já não existe essa placa em outra unidade?

O sistema recusa a mesma placa ativa em duas unidades do mesmo condomínio. Se
der conflito, é mudança de dono ou cadastro errado — resolva antes.

> Se o condomínio preferir, dá para ligar **aprovação automática** — aí o carro
> do morador entra liberado sem passar por você. É pedido por e-mail, como toda
> regra, e a tela de Veículos diz qual das duas está valendo hoje. Pense bem:
> ela tira a sua conferência do caminho.

---

## 4. Visitantes

O morador libera pelo aplicativo. Você vê, cancela e encurta.

As regras de visitante aparecem **no alto da própria tela de Visitantes**. Mudar
qualquer uma é pedido por e-mail; o que está lá é só para você saber o que está
valendo hoje:

| Item | O que é |
|---|---|
| Aceita visitante de carro | Liga/desliga tudo |
| Vagas de visitante | Quantos podem estar dentro ao mesmo tempo. Com as vagas cheias, o próximo **vai para a portaria** — não é negado |
| Visitantes simultâneos por unidade | Quantas liberações abertas cada unidade pode ter |
| Prazo máximo | O maior prazo que o morador pode dar |
| Horários permitidos | Em que faixa visitante pode **entrar**. Fora dela o portão **nega** |

> **Horário vale só para entrar.** Quem já está dentro sai a qualquer hora — o
> portão não prende ninguém lá dentro. Vazio quer dizer "qualquer horário", que é
> o padrão.

Se um morador libera muitos visitantes em pouco tempo, você recebe um alerta.
Pode ser mudança ou festa — ou a conta dele na mão de outra pessoa.

---

## 5. A senha da portaria

**Portaria → Usuários.** Cada porteiro tem uma senha **separada da senha da
conta dele**.

Por que separada: o computador da guarita é a máquina mais exposta do
condomínio, e o servidor local guarda o hash dessa senha para funcionar sem
internet. Se fosse a senha da conta, o pior caso chegaria à nuvem, onde se mexe
em cadastro. Assim, o pior caso fica na portaria — e dá para revogar sem mexer
na conta da pessoa.

- **Definir senha:** você escolhe ou deixa o sistema gerar uma legível. Ela
  aparece **uma vez**.
- **Revogar:** o porteiro perde o acesso à tela na hora. Porteiro demitido é
  revogar **no mesmo dia**.

Só você (ou a administração) define essa senha. Nem o porteiro, nem o morador.

---

## 6. Emergência

Morador ou você podem acionar. Durante a janela (20 minutos, configurável),
veículo de emergência entra.

**Viatura chegando sem emergência acionada não abre** — gera alerta e vai para a
portaria. É de propósito: aparência de viatura não é autorização.

Se uma unidade aciona muitas vezes no mês, você é avisado. Pode ser saúde
mesmo; pode ser abuso. Quem decide é você.

---

## 7. Histórico e auditoria

**Histórico** = passagens. Data, hora, placa, cor lida, entrada/saída, tipo,
resultado, motivo, câmera e estado do portão. Exportável em CSV — e **a
exportação fica registrada na auditoria**, porque é dado pessoal saindo do
sistema.

**Auditoria** = quem mexeu em quê. Quem aprovou aquele veículo, quem trocou a
configuração, quem revogou a senha de quem. Só inserção: ninguém apaga, nem eu,
nem você.

---

## 8. Equipamentos

No **Painel**, mostra o que a guarita relatou: câmeras, controladoras, servidor
local, última sincronização. Não é aba separada.

Você recebe aviso de prioridade alta quando:

- uma câmera para de responder;
- o portão entra em falha;
- o servidor local fica sem disco ou sem contato;
- o relógio do servidor fica suspeito;
- aparece indício de placa clonada;
- há muitas entradas recusadas em série.

**Esses avisos não se desligam.** Os outros, o morador e você escolhem receber
ou não.

---

## 9. Alertas de segurança

O sistema avisa quando percebe padrão estranho: muitas entradas recusadas,
placa bloqueada aparecendo no portão, muitas permissões concedidas de uma vez,
muitas tentativas de login erradas, visitantes demais numa unidade.

**Ele avisa e não bloqueia.** Bloqueio automático errado tranca morador do lado
de fora às 23h. Quem decide é você.

---

## 10. Quando alguma coisa dá errado

| Situação | O que fazer |
|---|---|
| Carro de morador cai na portaria todo dia | Confira a **cor** no cadastro. É a causa mais comum |
| Morador diz que o aplicativo não abre | Confira se ele está ativo em Moradores e se o veículo está ATIVO |
| Porteiro não entra na tela | Veja se a senha foi revogada. Defina outra |
| O painel mostra equipamento sem resposta | Ligue para o suporte. **O portão continua abrindo pela portaria** |
| Suspeita de placa clonada | Não libere. Puxe o histórico daquela placa e chame o suporte |
| Morador esqueceu a senha | Ele mesmo pede em "Esqueci minha senha". Você não precisa fazer nada |

---

## O que você NUNCA precisa fazer

- Entrar no servidor da guarita
- Mexer em arquivo de configuração
- Saber a senha de algum morador (ninguém sabe, nem nós)
- Apagar histórico (não é possível, e é assim que tem de ser)
