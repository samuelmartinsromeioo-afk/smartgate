# Inventário de equipamentos

> §23, item 20. Uma ficha por condomínio, preenchida na instalação e atualizada
> a cada troca. Ela existe para a pergunta que sempre aparece às 2h da manhã:
> *"qual é o IP daquela câmera e quem instalou?"*
>
> O software já sabe parte disto — o servidor local relata o que está ligado nele
> e o painel mostra em **Equipamentos**. O que o software **não** sabe é número
> de série, nota fiscal, garantia e quem botou a mão. É isso que esta ficha
> guarda.

Copie este arquivo para cada condomínio (`inventario-<condominio>.md`) e
preencha.

---

## Identificação

| | |
|---|---|
| Condomínio | |
| Id do condomínio na plataforma | |
| Instalado em | |
| Instalado por | |
| Contato do suporte local | |

---

## Servidor local

| | |
|---|---|
| Marca e modelo | |
| Número de série | |
| Processador / RAM / disco | |
| Sistema operacional e versão | |
| IP fixo na rede administrativa | |
| Id do servidor na plataforma | |
| Onde fica (sala, rack, armário) | |
| Quem tem a chave | |
| Liga sozinho ao voltar a energia? | ( ) testado e sim ( ) não |
| Nobreak que o alimenta | |
| Nota fiscal / garantia até | |

---

## Câmeras

| Nome no `cameras.json` | Marca/modelo | Nº de série | IP | Portão | Sentido | Driver | Lente | Altura (m) | Distância (m) |
|---|---|---|---|---|---|---|---|---|---|
| cam-entrada | | | | | ENTRADA | | | | |
| cam-saida | | | | | SAIDA | | | | |

**Para cada câmera:**

| | cam-entrada | cam-saida |
|---|---|---|
| Variável do segredo (`segredoEm`) | | |
| Senha de administração **trocada** da de fábrica? | ( ) sim | ( ) sim |
| Firmware (versão e data) | | |
| Garantia até | | |

> **Senha de fábrica é proibida** (§14). Se a câmera ainda estiver com a senha do
> manual, troque antes de ligar a instalação — e anote onde a nova foi guardada
> (gerenciador de senhas, não neste arquivo).

---

## Controladora

| | |
|---|---|
| Marca e modelo | |
| Número de série | |
| IP | |
| Driver usado | ( ) rele-http ( ) controlid ( ) outro: |
| Driver verificado em bancada? | ( ) sim ( ) **não — rodando com `PERMITIR_CONTROLADORA_NAO_VERIFICADA=1`** |
| Variável do segredo | |
| Saída de relé por portão | |
| Entradas digitais usadas | |
| Firmware | |
| Garantia até | |

---

## Portões e automatizadores

| Portão | Marca/modelo do automatizador | Sentido | `portaoId` na plataforma | Abre pelo laço? |
|---|---|---|---|---|
| | | | | ( ) sim ( ) não |
| | | | | ( ) sim ( ) não |

**Sensores por portão:**

| Portão | Fim de curso aberto | Fim de curso fechado | Fotocélula | Borda | Laço |
|---|---|---|---|---|---|
| | ( ) | ( ) | ( ) | ( ) | ( ) |

| | |
|---|---|
| Chave de emergência: onde fica | |
| Quem instalou/mantém o portão (nome e telefone) | |
| Eletricista responsável pela ligação (nome e CREA/registro) | |

---

## Rede

| | |
|---|---|
| Roteador/firewall (marca, modelo, IP) | |
| Switch PoE (marca, modelo, IP) | |
| VLAN administrativa | |
| VLAN das câmeras | |
| VLAN da automação | |
| Operadora e plano de internet | |
| IP fixo? | ( ) sim ( ) não |
| Quem administra a rede | |

> As câmeras **não** podem alcançar as demais redes (§14). Anote aqui a regra de
> firewall que garante isso, e quem a configurou.

---

## Nobreaks

| Onde | Marca/modelo | Capacidade (VA) | Autonomia medida | Bateria trocada em |
|---|---|---|---|---|
| Guarita | | | | |
| Portão | | | | |

> **Autonomia medida**, não a do catálogo: desligue o disjuntor e cronometre.
> Bateria de nobreak morre em silêncio; anote a data da troca.

---

## Portaria

| | |
|---|---|
| Aparelho (marca, modelo) | |
| Navegador e versão | |
| Endereço configurado como página inicial | |
| Porteiros com senha de portaria | |

---

## Registro de trocas

| Data | O que trocou | Por quê | Quem fez | Nº de série novo |
|---|---|---|---|---|
| | | | | |

---

## Conferência periódica

Trimestral, junto com a [manutenção](19-manutencao.md):

- [ ] os IPs ainda batem
- [ ] os números de série batem com o que está instalado
- [ ] nenhuma câmera voltou para a senha de fábrica
- [ ] cada equipamento tem segredo próprio (o `diagnostico` avisa quando não)
- [ ] firmware conferido (e **não** atualizado sem janela e teste — §18)
- [ ] autonomia do nobreak medida de novo
