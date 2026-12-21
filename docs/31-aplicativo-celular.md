# Aplicativo de celular (Expo)

> O app do síndico, para Android e iPhone, feito com Expo (React Native).
> Fica em `apps/celular/`.
>
> Este documento tem os comandos prontos para **Windows**, para (a) abrir no
> Expo Go e (b) gerar e instalar o APK. Quem for programar nele, leia também o
> §6 e o §7: há duas armadilhas que custaram tempo e estão explicadas lá.

---

## 1. Para quem é, e por que o app é "simples demais"

Quem mais usa é o síndico — em geral pessoa mais velha, com pouca prática de
celular. Daí as regras que valem em **toda** tela, e que não são preferência de
quem programou:

| Regra | Onde ela mora no código |
|---|---|
| Texto nunca menor que 18; botão com 56 de altura | `src/ui/estilo.ts` — mudar lá muda o app inteiro |
| Botão da ação principal ocupa a largura da tela | `src/ui/Botao.tsx` |
| No máximo 4 abas, sempre com **ícone e texto** | `app/(abas)/_layout.tsx` |
| Nada em gesto escondido; onde há "puxar para atualizar", há botão **Atualizar** | `src/ui/Tela.tsx` |
| Português simples: "Carros esperando sua aprovação", "hoje às 14:30" | `src/formato/texto.ts` |
| Confirmação diz o que vai acontecer; botões com o nome da ação | `src/ui/Confirmacao.tsx` |
| Erro em palavras simples, com o que fazer; **nunca** código de erro | `src/api/erros.ts` |
| Todo botão tem rótulo para o leitor de tela | `src/ui/Botao.tsx`, `Cartao.tsx` |

O que é raro — configuração, auditoria, cadastro em massa, portões, moradores —
**não está no app**, de propósito. Cada tela diz isso numa linha, no rodapé.

---

## 2. O que o app faz (Etapa 1 — síndico)

Quatro abas: **Início**, **Carros**, **Visitantes**, **Avisos**.

| Tela | O que mostra | Ação principal |
|---|---|---|
| **Início** | Cartões grandes e tocáveis: carros esperando, avisos importantes, visitantes agora, e o movimento de hoje (entraram / saíram / barrados) | Tocar no cartão abre a aba |
| **Carros** | Pendentes com placa grande, cor, modelo e unidade; em cima, as regras de carro deste condomínio | **Aprovar** · Recusar |
| **Visitantes** | Quem está liberado e até quando; em cima, as regras de visitante | Cancelar a liberação |
| **Avisos** | A caixa de avisos, não lidos primeiro | Marcar como lido |
| **Quem passou** | Hoje e ontem, uma linha por passagem | — |
| **Emergência** | Acionar por tipo, e encerrar | Fica **fora** das abas: botão de pânico em barra fixa é tocado sem querer |
| **Minha conta** | Quem está conectado, o servidor, e sair | Sair |

**Nenhuma rota nova foi criada na API.** Tudo acima já existia para o painel e
para o app web do morador — ver [`29` APIs](29-api.md). `src/api/rotas.test.ts`
tranca isso: ele compara, uma a uma, as rotas que o app chama.

### As regras do condomínio aparecem na tela em que valem

O síndico não tem tela de configuração (ver [`30`](30-papeis-e-permissoes.md)).
Para ele não ficar sem saber o limite de carros nem o horário de visitante — o
que trava o atendimento ao morador —, cada regra é escrita na tela em que vale,
num cartão **sem botão nenhum**: `src/ui/Regras.tsx`, com as frases de
`src/regras.ts`, a partir de `GET /condominios/:id/posso`.

Duas decisões que não são detalhe:

- o cartão **não** é `Aviso`. `Aviso` tem `accessibilityRole="alert"`, e leitor
  de tela anuncia alerta interrompendo o que a pessoa está fazendo. Regra é
  informação calma;
- `src/regras.ts` é **cópia** de `apps/web/src/regras.ts`, porque o app está
  fora dos workspaces e não enxerga os pacotes da raiz. Os dois têm o mesmo
  teste, para falharem juntos quando as frases se separarem.

---

## 3. Entrar: o primeiro acesso num celular só

O segundo fator é **obrigatório** para síndico e não foi enfraquecido aqui: quem
decide é a API, que responde `CONFIGURAR_MFA` e não entrega token sem o código.

O problema do primeiro acesso é físico: **o QR code não serve**, porque o
aplicativo autenticador está no mesmo celular — não há segunda tela para apontar
a câmera. Então a tela oferece:

1. **"Abrir meu aplicativo autenticador"** — abre o autenticador já com a conta,
   pelo link `otpauth://` que a própria API devolve;
2. **"Copiar a chave"** — para colar à mão, se o botão acima não encontrar app.

Depois, os **códigos de recuperação aparecem uma única vez**, em tela cheia, com
aviso para anotar no papel.

A senha **não é guardada em lugar nenhum**. O que fica no aparelho é o token de
renovação, no `expo-secure-store` (Keystore no Android, Keychain no iOS). Ele
**gira a cada uso** — e é por isso que `src/api/cliente.test.ts` tem um teste só
para garantir que duas renovações em paralelo viram uma: duas seriam reuso, e
reuso derruba a família inteira de tokens, por desenho da API.

---

## 4. Abrir no Expo Go (Android e iPhone)

### 4.1. Descobrir o IP do seu PC

No celular, `localhost` aponta para o próprio celular. O app precisa do **IP do
seu PC na rede Wi-Fi**.

```powershell
Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' } | Select-Object IPAddress, InterfaceAlias
```

Pegue o da linha **Wi-Fi** — algo como `192.168.0.10`. Ignore os que começam com
`169.254`: são de interface sem rede.

> Alternativa curta: `ipconfig` e procurar "Endereço IPv4" sob o adaptador de
> rede sem fio.

### 4.2. Liberar a porta 4000 no Firewall do Windows

A API roda no PC; o celular precisa alcançá-la. Em **PowerShell como
administrador**:

```powershell
New-NetFirewallRule -DisplayName "SmartGate API (teste)" -Direction Inbound -LocalPort 4000 -Protocol TCP -Action Allow -Profile Private
```

`-Profile Private` é importante: libera só na rede marcada como privada (sua
casa), não em rede pública. **Depois do teste, remova a regra:**

```powershell
Remove-NetFirewallRule -DisplayName "SmartGate API (teste)"
```

Deixar porta aberta "porque um dia eu testo de novo" é como a maioria das redes
domésticas vira porta de entrada.

### 4.3. Subir a API e o app

Dois terminais.

**Terminal 1 — a API:**

```powershell
cd C:\Projetos\smartgate
node --env-file=.env apps\api\dist\main.js
```

**Terminal 2 — o aplicativo** (troque o IP pelo seu):

```powershell
cd C:\Projetos\smartgate\apps\celular
$env:EXPO_PUBLIC_API_URL = "http://192.168.0.10:4000"
npm start
```

Vai aparecer um QR code no terminal.

### 4.4. No celular

1. Instale o **Expo Go** pela Play Store (Android) ou App Store (iPhone).
2. **Android:** abra o Expo Go e use *Scan QR code*.
   **iPhone:** abra a **Câmera** do próprio iOS e aponte para o QR; ele oferece
   abrir no Expo Go.
3. O celular precisa estar **na mesma rede Wi-Fi** do PC.

> **O Expo Go das lojas só roda a versão atual do SDK** — hoje o **SDK 58**, que é
> a deste app. No iPhone isso não tem contorno: aparelho físico só abre a versão
> de loja. Se um dia o app parar de abrir no Expo Go, é isto: o SDK ficou para
> trás e precisa subir.

### 4.5. Quando não conectar

| O que aparece | Causa quase certa |
|---|---|
| O Expo Go não acha o projeto | Celular em outra rede (ou Wi-Fi do PC em "rede pública") |
| App abre, mas toda tela diz "Sem internet" | Firewall bloqueando a 4000, ou IP errado no `EXPO_PUBLIC_API_URL` |
| "O aplicativo não sabe o endereço do servidor" | `EXPO_PUBLIC_API_URL` não foi definido antes do `npm start` |

Para conferir se o celular alcança a API, abra no navegador **do celular**:
`http://SEU-IP:4000/saude` — tem de responder `{"ok":true}`.

---

## 5. Gerar e instalar o APK (EAS Build)

### 5.1. Uma vez só

```powershell
npm install -g eas-cli
eas login
cd C:\Projetos\smartgate\apps\celular
eas build:configure
```

### 5.2. Gerar

O perfil `teste` já está em `eas.json`. **Edite o `EXPO_PUBLIC_API_URL` dele para
o IP do seu PC** antes de gerar — o APK carrega o endereço embutido:

```powershell
cd C:\Projetos\smartgate\apps\celular
eas build --platform android --profile teste
```

A compilação acontece na nuvem do Expo e demora alguns minutos. No fim sai um
link para baixar o `.apk`.

### 5.3. Instalar no Android

Baixe o `.apk` pelo navegador do celular e toque no arquivo. O Android vai pedir
para permitir instalação de fontes desconhecidas — é esperado, para app que não
vem da loja.

### 5.4. O HTTP no APK — leia antes de ir para produção

O Android **bloqueia `http://` em aplicativo instalado** desde o Android 9. Como
a API de desenvolvimento roda em `http` no IP do PC, o APK de teste precisa da
liberação, e ela está ligada **somente no perfil `teste`**:

```js
// apps/celular/app.config.js
const liberarHttp = perfil === 'teste';
```

O perfil `producao` nasce **sem** essa liberação, e é para continuar assim.

> **Produção exige HTTPS.** Não é formalidade: sem TLS, qualquer pessoa na mesma
> rede lê e altera o que o app manda — inclusive a senha do síndico. A API não
> termina TLS sozinha; isso é do proxy reverso à frente dela, e `TRUST_PROXY` já
> existe para quando ele estiver lá (ver [`10` §8](10-fase7-seguranca.md)).

Para conferir qual perfil gerou um APK, o app guarda isso em
`extra.perfilDaCompilacao`.

---

## 6. iPhone fora do Expo Go

Fica para depois, porque exige conta paga de desenvolvedor da Apple. **Nada no
código impede**: não há módulo nativo próprio, nem biblioteca só-Android. Quando
houver a conta, é acrescentar um perfil iOS ao `eas.json` e rodar
`eas build --platform ios`.

---

## 7. Duas armadilhas do monorepo (leia antes de mexer)

### 7.1. Por que o app está fora dos workspaces

`apps/celular` fica **dentro da pasta** do monorepo mas **fora dos workspaces**
(veja a lista em `package.json` da raiz). O motivo é concreto:

| | Monorepo | Expo SDK 58 |
|---|---|---|
| React | 19.3.1 | **19.3.0** (fixo) |
| TypeScript | 5.9 | **6.0** |

Hasteados no mesmo `node_modules`, um dos dois quebra. Por isso o app tem
`package.json` e `package-lock.json` próprios.

**Consequência que você vai ver:** `npx expo-doctor` reclama de React duplicado,
apontando o da raiz. É esperado e está sob controle:

- no **empacotamento**, `metro.config.js` barra o `node_modules` da raiz;
- no **APK**, o EAS compila a partir de `apps/celular`, e a pasta de cima não vai
  junto.

Se algum dia o app quebrar falando de **hooks**, suspeite disto primeiro.

### 7.2. O que NÃO fazer no metro.config.js

`disableHierarchicalLookup` parece a solução óbvia para prender as dependências
a esta pasta. **Não é:** ele também impede o Metro de achar dependência
*aninhada* — por exemplo `expo-router/node_modules/@expo/metro-runtime`, que não
foi hasteada — e o app **nem empacota**. Está testado e documentado no próprio
arquivo. O que se usa é `blockList` apontando para o `node_modules` da raiz.

### 7.3. `legacy-peer-deps` no `.npmrc`

O `expo-router` traz `react-dom` (alvo web) numa versão à frente do React que o
Expo fixa. Como este app não usa o alvo web, o conflito é inofensivo — mas sem o
`.npmrc` **qualquer `npm install` novo falha** com `ERESOLVE`. O motivo está
escrito dentro do arquivo.

---

## 8. Testes e `npm run ci`

```powershell
cd C:\Projetos\smartgate\apps\celular
npm run ci          # lint + typecheck + testes do app
```

São **48 testes** da lógica: formatação de data e placa, tradução de erro,
renovação de token e as rotas que o app chama.

**O `npm run ci` da raiz roda isto junto**, no fim:

```powershell
cd C:\Projetos\smartgate
npm run ci          # o monorepo inteiro + o aplicativo de celular
```

Quem faz a ponte é `scripts/ci-celular.mjs`, que instala as dependências do app
se faltarem. Foi escolha deliberada não deixar dois comandos separados: teste que
depende de alguém lembrar de rodar o segundo é teste que apodrece.

O que **não** tem teste é a renderização das telas: exigiria `jest-expo` e um
ambiente nativo de mentira, e não é onde moram os erros que doem.

---

## 9. Notificação push

**Não funciona no Expo Go do Android** — limitação do próprio Expo Go, não do
app. Por enquanto o síndico se informa pela aba **Avisos**, e a tela diz isso no
rodapé. O push entra depois do APK, aproveitando o que a Fase 7 já construiu
(VAPID e a fila de envio).

---

## 10. Etapa 2 — o morador

Ainda não foi feita, por decisão: a Etapa 1 precisa ser aprovada antes. Quando
for, entra **no mesmo app**, e quem entrar vê só o que é do seu papel — a base
disso já está em `src/papel.ts`.

O app web do morador (`apps/morador`) continua existindo e **não** vira base
disto: ele é Vite + React DOM e não roda no Expo Go. O que se reaproveita são
tipos e regras, nunca componente de navegador.
