# Vistoria do condomínio — roteiro e ficha

> Primeiro passo da Fase 8. Esta ficha é preenchida **no local**, antes de
> comprar qualquer coisa e antes de prometer prazo. Ela existe porque o que
> decide o sucesso da instalação não é o software: é a altura do poste, a
> distância do cabo e o que a central do portão aceita como comando.

Imprima, leve uma prancheta, preencha a caneta. O que não for medido aqui vira
retrabalho depois.

| | |
|---|---|
| Condomínio | |
| Endereço | |
| Data da vistoria | |
| Quem foi | |
| Contato no local (nome e telefone) | |
| Síndico / administradora | |

---

## 1. O portão, antes de tudo

A parte mais cara de errar. **Se a central do automatizador não aceitar um
comando externo, não há instalação** — e isso se descobre aqui, não no dia da
montagem.

| Pergunta | Resposta |
|---|---|
| Quantos portões de veículo? | |
| Entrada e saída são o mesmo portão? | ( ) sim ( ) não |
| Marca e modelo do automatizador | |
| Tem manual no local? | ( ) sim ( ) não ( ) achei o modelo na internet |
| **A central aceita botoeira / comando externo?** | ( ) sim ( ) não ( ) não sei |
| Onde ficam os bornes de comando | |
| Já existe interfone, controle ou tag abrindo o portão? | |
| Quem instalou e mantém o portão (nome e telefone) | |
| Tem chave de emergência / destrave manual? | ( ) sim ( ) não |
| O portão fecha sozinho depois de abrir? | ( ) sim ( ) não ( ) quanto tempo: |

**Sensores que já existem:**

| Sensor | Existe? | Onde | Tipo |
|---|---|---|---|
| Fotocélula | ( ) sim ( ) não | | |
| Borda de segurança | ( ) sim ( ) não | | |
| Fim de curso aberto | ( ) sim ( ) não | | |
| Fim de curso fechado | ( ) sim ( ) não | | |
| Laço indutivo / presença | ( ) sim ( ) não | | |

> Sem fim de curso, o software **nunca** registra o portão como aberto — ele
> fica em "comando enviado" e a portaria vê isso. Funciona, mas o condomínio
> perde a confirmação de movimento. Vale cotar a instalação dos dois.

**Foto obrigatória:** central do automatizador aberta, com os bornes visíveis.

---

## 2. Onde a câmera vai olhar

Uma câmera LPR não é uma câmera de segurança apontada para o carro. O que ela
precisa é de um ângulo em que a placa fique **grande, reta e iluminada**.

| Por portão | Entrada | Saída |
|---|---|---|
| Distância do ponto de leitura à câmera (m) | | |
| Altura possível de instalação (m) | | |
| Ângulo horizontal em relação ao carro (graus) | | |
| O carro para antes de passar? | ( ) sim ( ) não | ( ) sim ( ) não |
| Velocidade típica de passagem (km/h) | | |
| Tem poste / parede / braço para fixar? | | |
| Tem sol batendo de frente em algum horário? | ( ) sim, às ___h | |
| Tem iluminação à noite? | ( ) sim ( ) não | |
| Tem lombada, curva ou subida no ponto? | | |

**Regra prática:** a placa precisa ocupar pelo menos **100 pixels de largura**
na imagem. Com uma câmera de 2 MP e lente de 8 mm, isso dá até uns 7 metros.
Mais longe que isso, pede lente maior — e lente maior reduz o campo, o que
exige alinhamento mais fino. Anote a distância com fita métrica, não a olho.

**Fotos obrigatórias:** o ponto de instalação visto de onde o carro chega, e o
carro visto de onde a câmera vai ficar.

---

## 3. Energia

| Pergunta | Resposta |
|---|---|
| Tem tomada na guarita? Quantas? | |
| A guarita tem aterramento? | ( ) sim ( ) não ( ) não sei |
| Já existe nobreak? Marca/modelo | |
| O portão tem nobreak próprio? | ( ) sim ( ) não |
| Quando falta luz, o portão abre? | ( ) sim, no braço ( ) sim, nobreak ( ) não abre |
| Distância da guarita até cada portão (m) | |
| Tem eletroduto / infraestrutura de cabo até lá? | ( ) sim ( ) não ( ) parcial |

> As câmeras são PoE: elas comem energia do switch, não de tomada no poste. O
> que precisa de tomada é o switch, o servidor e o roteador — tudo na guarita,
> tudo no nobreak.

---

## 4. Rede

| Pergunta | Resposta |
|---|---|
| Tem internet no condomínio? Operadora e plano | |
| Onde chega o modem/roteador | |
| O roteador atual suporta VLAN? Marca/modelo | |
| Quem administra a rede hoje | |
| Tem Wi-Fi na guarita? | ( ) sim ( ) não |
| IP fixo? | ( ) sim ( ) não |
| Velocidade medida no local (download/upload) | |

> O §14 pede segmentos separados: administrativa, câmeras, automação,
> moradores e serviços locais. Se o roteador do condomínio não faz VLAN, entra
> um roteador próprio no orçamento — **não se coloca câmera na mesma rede do
> Wi-Fi dos moradores.**

---

## 5. Guarita e portaria

| Pergunta | Resposta |
|---|---|
| Tem portaria 24 h? | ( ) sim ( ) não ( ) horário: |
| Quantos porteiros no total (todos os turnos) | |
| Tem computador ou tablet na guarita? | ( ) sim ( ) não |
| Se tem, qual navegador e que idade tem o aparelho | |
| Tem espaço e tomada para o servidor local | ( ) sim ( ) não |
| O lugar do servidor é ventilado? | ( ) sim ( ) não |
| A guarita tranca? Quem tem a chave | |

> O servidor local fica **trancado**. Ele guarda o cache de moradores e o hash
> da senha de portaria; quem tem acesso físico a ele tem acesso a isso.

---

## 6. O condomínio como organização

| Pergunta | Resposta |
|---|---|
| Quantas unidades | |
| Quantas têm carro | |
| Quantas vagas de visitante | |
| Média de visitantes por dia | |
| Já tem cadastro de moradores em algum lugar? Em que formato | |
| Quem vai aprovar veículo: síndico ou administradora | |
| Horário em que visitante pode entrar (ou "qualquer") | |
| Prazo máximo que o morador pode dar a um visitante | |
| Tem prestador/entregador entrando de carro? | ( ) sim ( ) não |

> Prestador e entregador **ficam fora da v1** (§25). Se o condomínio depende
> disso, diga agora: eles continuam entrando pela portaria, como hoje.

---

## 7. Conclusão da vistoria

| | |
|---|---|
| **É viável?** | ( ) sim ( ) sim, com ressalvas ( ) não |
| Ressalvas | |
| O que falta comprar além do padrão | |
| Serviço de terceiro necessário (eletricista, serralheiro, rede) | |
| Prazo estimado de instalação | |
| Risco principal | |

**Três motivos para dizer "não é viável" sem culpa:**

1. A central do automatizador não aceita comando externo e trocá-la não está no
   orçamento.
2. Não há ponto de câmera com ângulo e distância que deem placa legível, e não
   há como criar um.
3. Não há como separar a rede das câmeras da rede dos moradores.

Dizer não aqui custa uma visita. Dizer não depois custa a instalação inteira e
a confiança do condomínio.

---

## 8. Depois da vistoria

1. Monte o orçamento com o que esta ficha mostrou (base em
   [`03-equipamentos-e-infraestrutura.md`](03-equipamentos-e-infraestrutura.md)).
2. Leve o diagrama elétrico conceitual (`03` §2) ao **eletricista habilitado**
   que vai assinar a ligação na central. A ligação segue o manual do
   fabricante, não o nosso diagrama.
3. Registre os equipamentos aprovados em
   [`18-inventario-de-equipamentos.md`](18-inventario-de-equipamentos.md).
4. Agende a instalação com [`13-instalacao-servidor-local.md`](13-instalacao-servidor-local.md) na mão.
