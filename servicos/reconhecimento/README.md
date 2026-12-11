# Serviço de segunda leitura

A leitura principal de placa é a da própria câmera. Este serviço é a **segunda
opinião**: as duas têm que concordar para o portão abrir sozinho
(`exigirDuasLeituras`, docs/01 §3). Se ele cair, o condomínio continua
funcionando — passa a faltar a segunda leitura, e a regra já trata isso como
dúvida, mandando o caso para a portaria.

É um processo separado, em Python, de propósito: assim ele pode cair, ser
reiniciado ou trocado sem tocar no servidor local, e o contrato entre os dois é
HTTP (`packages/drivers/src/motor/contrato.ts`).

## O que ele usa

| Peça | Licença | O que faz |
|---|---|---|
| [fast-alpr](https://github.com/ankandrew/fast-alpr) 0.4.0 | MIT | junta o detector e o OCR |
| [open-image-models](https://github.com/ankandrew/open-image-models) | MIT | detector de placa (YOLOv9, ONNX) |
| [fast-plate-ocr](https://github.com/ankandrew/fast-plate-ocr) | MIT | leitura dos caracteres (ONNX) |
| onnxruntime | MIT | roda os modelos na CPU |
| opencv-python-headless | Apache 2.0 | decodifica a imagem |

Licenças conferidas em 2026-12-10 pelos metadados dos pacotes instalados.
Nenhuma exige pagamento, nenhuma impede uso comercial e nenhuma obriga abrir o
nosso código. Os **pesos** dos modelos são baixados na primeira execução, do
repositório dos próprios projetos, para `~/.cache/open-image-models` e
`~/.cache/fast-plate-ocr` (cerca de 11 MB no total); eles não ficam no git.

## Instalar

```bash
cd servicos/reconhecimento
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt   # Linux: .venv/bin/python
```

## Rodar

```bash
export RECONHECIMENTO_TOKEN="o mesmo valor do .env do servidor local"
export RECONHECIMENTO_PASTA=/var/lib/smartgate/imagens
export RECONHECIMENTO_CAMERAS=192.168.1.50,192.168.1.51
.venv/bin/python servico.py
```

Na primeira execução ele baixa os modelos (uns 4 s de carregamento depois
disso). Uma leitura leva cerca de **15 ms** numa CPU comum.

### Variáveis de ambiente

| Variável | Padrão | Para quê |
|---|---|---|
| `RECONHECIMENTO_PORTA` | 8099 | porta |
| `RECONHECIMENTO_ENDERECO` | 127.0.0.1 | só mude com a rede fechada |
| `RECONHECIMENTO_TOKEN` | vazio | exigido em `authorization: Bearer` quando definido |
| `RECONHECIMENTO_PASTA` | `./imagens` | única pasta de onde caminhos podem ser lidos |
| `RECONHECIMENTO_CAMERAS` | vazio | máquinas de onde imagem pode ser buscada |
| `RECONHECIMENTO_DETECTOR` | `yolo-v9-t-384-license-plate-end2end` | modelo do detector |
| `RECONHECIMENTO_OCR` | `cct-xs-v2-global-model` | modelo do OCR |
| `RECONHECIMENTO_LOG_PLACA` | vazio | `1` grava as placas lidas no log (decisão de quem opera) |

## Contrato

```
POST /ler    {"imagem": "<caminho ou url>", "placaDaCamera": "ABC1D23"}
200          {"placa": "ABC1D23", "confianca": 0.93, "cor": null,
              "categoria": null, "motor": "fast-alpr/..."}
200          {"placa": null, "confianca": 0.0, ...}          nada encontrado
401          token ausente ou errado
403          imagem fora da pasta ou câmera fora da lista
GET  /saude  {"ok": true, "motor": "...", "lidas": 12, "modelo_pronto": true}
```

Três decisões que não são detalhe:

1. **`placaDaCamera` nunca volta na resposta.** Ela vem só para o log, para dar
   para medir depois o quanto as duas leituras concordam. Um serviço que
   devolvesse a placa da câmera estaria fabricando concordância, e a segunda
   opinião deixaria de existir.
2. **A confiança é a do elo mais fraco:** o menor valor entre a confiança do
   detector (*isto é uma placa?*) e a do caractere pior lido. É a mesma regra do
   `packages/reconhecimento` — uma placa vale o seu pior caractere.
3. **Cor e tipo de veículo voltam `null`,** porque estes modelos leem placa e
   nada mais. Dizer `null` é o certo: a decisão trata ausência como ausência,
   em vez de receber um palpite.

## Testes

```bash
.venv/bin/python -m unittest teste_servico -v
```

São 23 testes. Os 18 primeiros não precisam de modelo nenhum — cobrem as travas
(de onde a imagem pode vir, token, limites de tamanho) e as regras de
confiança, e é por isso que eles rodam no CI do repositório sem baixar peso de
modelo. Os 5 últimos sobem o serviço de verdade e leem uma **placa sintética**
gerada por `gerar_imagem_de_teste.py`, pelo HTTP, com os modelos ONNX; são
pulados quando os modelos não estão no cache.

### O que esse teste prova e o que não prova

Prova que a cadeia inteira funciona: detectar a placa na imagem, ler os sete
caracteres, aplicar a regra do elo mais fraco e devolver no contrato. Na imagem
sintética, o OCR lê `ABC1D23` com confiança por caractere acima de 0,999, e o
detector fica em torno de 0,42 — então a confiança final sai perto de 0,42, que
cai na faixa média e **vai para a portaria**. Isso é o comportamento certo: uma
placa desenhada não é uma foto, e o sistema não finge certeza que não tem.

Não prova a taxa de acerto com a câmera comprada, em chuva, à noite ou com
placa suja. Isso é medição no local, com imagem real, e é parte do teste de
bancada (Fase 5) e da homologação (Fase 7).
