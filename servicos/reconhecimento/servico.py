"""Serviço de SEGUNDA leitura de placa do SmartGate.

Por que ele é um processo separado, em outra linguagem: a leitura da câmera é
a leitura principal, e esta é a segunda opinião — as duas precisam concordar
para o portão abrir sozinho (docs/01 §3). Se este serviço cair, o condomínio
continua funcionando: passa a faltar a segunda leitura, e a regra já trata
isso como dúvida, mandando o caso para a portaria.

Contrato (o mesmo de packages/drivers/src/motor/contrato.ts):

    POST /ler   {"imagem": "<url ou caminho>", "placaDaCamera": "ABC1D23"}
    200         {"placa": "ABC1D23", "confianca": 0.93, "cor": null,
                 "categoria": null, "motor": "fast-alpr-0.4.0/..."}
    200         {"placa": null, "confianca": 0.0, ...}   nada encontrado
    GET  /saude {"ok": true, "motor": "...", "lidas": 12, "modelo_pronto": true}

Decisões que valem reler antes de mexer:

1. `placaDaCamera` NUNCA entra na resposta. Ela vem só para o log, para dar
   para medir depois quanto as duas leituras concordam. Um serviço que
   devolvesse a placa da câmera de volta estaria fabricando concordância.

2. A confiança é a do ELO MAIS FRACO: o menor valor entre a confiança do
   detector (é uma placa?) e a do caractere pior lido. É a mesma regra do
   `packages/reconhecimento`: uma placa vale o seu pior caractere.

3. A imagem só pode vir de onde foi autorizado: um caminho dentro da pasta
   configurada, ou uma câmera cuja máquina está na lista. Sem isso, qualquer
   um que falasse com este serviço o usaria para ler arquivo do servidor ou
   para bater em endereço da rede interna.

4. Nada de placa é gravado em log por padrão. Com RECONHECIMENTO_LOG_PLACA=1,
   o operador assume registrar placa em claro no arquivo de log do serviço.

Variáveis de ambiente:
    RECONHECIMENTO_PORTA        padrão 8099
    RECONHECIMENTO_ENDERECO     padrão 127.0.0.1 (localhost; só mude com rede fechada)
    RECONHECIMENTO_TOKEN        se definido, exigido em `authorization: Bearer`
    RECONHECIMENTO_PASTA        pasta de onde caminhos podem ser lidos
    RECONHECIMENTO_CAMERAS      máquinas liberadas para buscar imagem, separadas por vírgula
    RECONHECIMENTO_DETECTOR     modelo do detector (padrão yolo-v9-t-384-license-plate-end2end)
    RECONHECIMENTO_OCR          modelo do OCR (padrão cct-xs-v2-global-model)
    RECONHECIMENTO_LOG_PLACA    1 para registrar as placas lidas no log
"""

from __future__ import annotations

import hmac
import ipaddress
import json
import logging
import os
import socket
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

LIMITE_DO_CORPO = 4 * 1024
LIMITE_DA_IMAGEM = 8 * 1024 * 1024
PRAZO_DA_IMAGEM_S = 2.0
VERSAO = "0.1.0"

log = logging.getLogger("reconhecimento")


class ErroDoPedido(Exception):
    """Pedido recusado: a mensagem vai para quem chamou."""

    def __init__(self, codigo: int, mensagem: str) -> None:
        super().__init__(mensagem)
        self.codigo = codigo


# --- configuração -----------------------------------------------------------


class Configuracao:
    def __init__(self, ambiente: dict[str, str] | None = None) -> None:
        a = os.environ if ambiente is None else ambiente
        self.porta = int(a.get("RECONHECIMENTO_PORTA", "8099"))
        self.endereco = a.get("RECONHECIMENTO_ENDERECO", "127.0.0.1")
        self.token = a.get("RECONHECIMENTO_TOKEN", "")
        base = Path(a.get("RECONHECIMENTO_PASTA", str(Path(__file__).parent / "imagens")))
        self.pasta = base.resolve()
        self.cameras = {
            c.strip().lower() for c in a.get("RECONHECIMENTO_CAMERAS", "").split(",") if c.strip()
        }
        self.detector = a.get("RECONHECIMENTO_DETECTOR", "yolo-v9-t-384-license-plate-end2end")
        self.ocr = a.get("RECONHECIMENTO_OCR", "cct-xs-v2-global-model")
        self.log_placa = a.get("RECONHECIMENTO_LOG_PLACA", "") == "1"
        self.motor = f"fast-alpr/{self.detector}+{self.ocr}"


# --- de onde a imagem pode vir ----------------------------------------------


def _endereco_privado(maquina: str) -> bool:
    """A máquina resolve para um IP de rede interna?"""
    try:
        infos = socket.getaddrinfo(maquina, None)
    except socket.gaierror:
        return False
    for info in infos:
        try:
            ip = ipaddress.ip_address(info[4][0])
        except ValueError:
            continue
        if ip.is_private or ip.is_loopback:
            return True
    return False


def imagem_de_caminho(caminho: str, cfg: Configuracao) -> bytes:
    """Lê um arquivo, desde que ele esteja DENTRO da pasta configurada."""
    alvo = Path(caminho)
    if not alvo.is_absolute():
        alvo = cfg.pasta / alvo
    try:
        alvo = alvo.resolve(strict=True)
    except OSError as e:
        raise ErroDoPedido(400, "imagem não encontrada") from e
    if cfg.pasta not in alvo.parents and alvo != cfg.pasta:
        raise ErroDoPedido(403, "a imagem está fora da pasta autorizada")
    if alvo.stat().st_size > LIMITE_DA_IMAGEM:
        raise ErroDoPedido(413, "imagem grande demais")
    return alvo.read_bytes()


def imagem_de_url(url: str, cfg: Configuracao) -> bytes:
    """Busca na câmera, desde que a máquina dela esteja na lista autorizada."""
    partes = urllib.parse.urlsplit(url)
    if partes.scheme not in ("http", "https"):
        raise ErroDoPedido(400, "só http e https são aceitos")
    maquina = (partes.hostname or "").lower()
    autorizada = maquina in cfg.cameras or f"{maquina}:{partes.port}" in cfg.cameras
    if not autorizada:
        raise ErroDoPedido(403, "esta máquina não está na lista de câmeras autorizadas")
    # A lista já limita o destino; a conferência de rede interna é só para o
    # log dizer o que está acontecendo quando alguém erra a configuração.
    if not _endereco_privado(maquina):
        log.warning("buscando imagem fora da rede interna: %s", maquina)
    pedido = urllib.request.Request(url, method="GET")
    try:
        with urllib.request.urlopen(pedido, timeout=PRAZO_DA_IMAGEM_S) as r:  # noqa: S310
            dados = r.read(LIMITE_DA_IMAGEM + 1)
    except (urllib.error.URLError, TimeoutError) as e:
        raise ErroDoPedido(502, "não foi possível buscar a imagem na câmera") from e
    if len(dados) > LIMITE_DA_IMAGEM:
        raise ErroDoPedido(413, "imagem grande demais")
    return dados


def buscar_imagem(referencia: str, cfg: Configuracao) -> bytes:
    if len(referencia) > 500:
        raise ErroDoPedido(400, "referência de imagem longa demais")
    if referencia.startswith(("http://", "https://")):
        return imagem_de_url(referencia, cfg)
    return imagem_de_caminho(referencia, cfg)


# --- o motor ----------------------------------------------------------------


class Motor:
    """Embrulha o fast-alpr. Uma inferência por vez: o modelo não é reentrante."""

    def __init__(self, cfg: Configuracao) -> None:
        self.cfg = cfg
        self._tranca = threading.Lock()
        self._alpr = None
        self.lidas = 0

    @property
    def pronto(self) -> bool:
        return self._alpr is not None

    def carregar(self) -> None:
        from fast_alpr import ALPR  # import tardio: o processo sobe rápido

        inicio = time.monotonic()
        self._alpr = ALPR(detector_model=self.cfg.detector, ocr_model=self.cfg.ocr)
        log.info("modelos carregados em %.1f s (%s)", time.monotonic() - inicio, self.cfg.motor)

    def ler(self, imagem: bytes) -> tuple[str | None, float]:
        import cv2
        import numpy as np

        quadro = cv2.imdecode(np.frombuffer(imagem, dtype=np.uint8), cv2.IMREAD_COLOR)
        if quadro is None:
            raise ErroDoPedido(400, "não foi possível decodificar a imagem")
        with self._tranca:
            if self._alpr is None:
                self.carregar()
            assert self._alpr is not None
            resultados = self._alpr.predict(quadro)
            self.lidas += 1
        return melhor_leitura(resultados)


def area(caixa) -> float:
    return max(0.0, caixa.x2 - caixa.x1) * max(0.0, caixa.y2 - caixa.y1)


def confianca_do_pior_caractere(confianca) -> float:
    """Uma placa vale o seu pior caractere (mesma regra do @sg/reconhecimento)."""
    if isinstance(confianca, (int, float)):
        return float(confianca)
    valores = [float(c) for c in confianca]
    return min(valores) if valores else 0.0


def melhor_leitura(resultados) -> tuple[str | None, float]:
    """A placa da MAIOR caixa: é o veículo mais perto do portão.

    Sem OCR na melhor caixa, a leitura não existe — e "não existe" é
    diferente de "confiança zero numa placa qualquer": devolver uma placa de
    outro veículo que apareceu no fundo seria pior que não devolver nada.
    """
    legiveis = [r for r in resultados if r.ocr is not None and r.ocr.text]
    if not legiveis:
        return None, 0.0
    melhor = max(legiveis, key=lambda r: area(r.detection.bounding_box))
    texto = "".join(ch for ch in melhor.ocr.text.upper() if ch.isalnum())
    if not texto:
        return None, 0.0
    confianca = min(
        float(melhor.detection.confidence),
        confianca_do_pior_caractere(melhor.ocr.confidence),
    )
    return texto, max(0.0, min(1.0, confianca))


# --- HTTP -------------------------------------------------------------------


class Manipulador(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = f"smartgate-reconhecimento/{VERSAO}"
    # Preenchidos por `servir`.
    cfg: Configuracao
    motor: Motor

    def log_message(self, formato: str, *args) -> None:  # noqa: A002
        log.info("%s %s", self.address_string(), formato % args)

    def _responder(self, codigo: int, corpo: dict) -> None:
        dados = json.dumps(corpo, ensure_ascii=False).encode("utf-8")
        self.send_response(codigo)
        self.send_header("content-type", "application/json; charset=utf-8")
        self.send_header("content-length", str(len(dados)))
        self.end_headers()
        self.wfile.write(dados)

    def _conferir_token(self) -> None:
        if not self.cfg.token:
            return
        enviado = self.headers.get("authorization", "")
        esperado = f"Bearer {self.cfg.token}"
        if not hmac.compare_digest(enviado, esperado):
            raise ErroDoPedido(401, "token inválido")

    def do_GET(self) -> None:  # noqa: N802
        if self.path.split("?")[0] != "/saude":
            self._responder(404, {"erro": "caminho desconhecido"})
            return
        self._responder(
            200,
            {
                "ok": True,
                "motor": self.cfg.motor,
                "versao": VERSAO,
                "lidas": self.motor.lidas,
                "modelo_pronto": self.motor.pronto,
            },
        )

    def do_POST(self) -> None:  # noqa: N802
        try:
            if self.path.split("?")[0] != "/ler":
                raise ErroDoPedido(404, "caminho desconhecido")
            self._conferir_token()
            tamanho = int(self.headers.get("content-length") or 0)
            if tamanho <= 0 or tamanho > LIMITE_DO_CORPO:
                raise ErroDoPedido(413, "corpo ausente ou grande demais")
            try:
                pedido = json.loads(self.rfile.read(tamanho))
            except (json.JSONDecodeError, UnicodeDecodeError) as e:
                raise ErroDoPedido(400, "corpo não é JSON") from e
            if not isinstance(pedido, dict):
                raise ErroDoPedido(400, "corpo tem que ser um objeto")
            referencia = pedido.get("imagem")
            if not isinstance(referencia, str) or not referencia:
                raise ErroDoPedido(400, "informe a imagem")

            # Só para o log: NUNCA volta na resposta nem influencia a leitura.
            da_camera = pedido.get("placaDaCamera")
            imagem = buscar_imagem(referencia, self.cfg)
            inicio = time.monotonic()
            placa, confianca = self.motor.ler(imagem)
            ms = (time.monotonic() - inicio) * 1000
            if self.cfg.log_placa:
                log.info("lida %s (%.2f) em %.0f ms; câmera dizia %s", placa, confianca, ms, da_camera)
            else:
                log.info(
                    "leitura %s (%.2f) em %.0f ms; confere com a câmera: %s",
                    "com placa" if placa else "sem placa",
                    confianca,
                    ms,
                    "sim" if placa is not None and placa == da_camera else "não",
                )
            self._responder(
                200,
                {
                    "placa": placa,
                    "confianca": round(confianca, 4),
                    # O fast-alpr lê placa, não cor nem tipo de veículo. Dizer
                    # `null` é o certo: a decisão trata ausência como ausência.
                    "cor": None,
                    "categoria": None,
                    "motor": self.cfg.motor,
                },
            )
        except ErroDoPedido as e:
            self._responder(e.codigo, {"erro": str(e)})
        except Exception:  # noqa: BLE001
            log.exception("falha ao ler a imagem")
            self._responder(500, {"erro": "falha interna ao ler a imagem"})


def servir(cfg: Configuracao | None = None, carregar_ja: bool = True) -> ThreadingHTTPServer:
    cfg = cfg or Configuracao()
    motor = Motor(cfg)
    if carregar_ja:
        motor.carregar()

    class Pedido(Manipulador):
        pass

    Pedido.cfg = cfg
    Pedido.motor = motor
    servidor = ThreadingHTTPServer((cfg.endereco, cfg.porta), Pedido)
    log.info("ouvindo em http://%s:%d (pasta de imagens: %s)", cfg.endereco, cfg.porta, cfg.pasta)
    if not cfg.token:
        log.warning("sem RECONHECIMENTO_TOKEN: só use assim em localhost")
    if not cfg.cameras:
        log.info("sem RECONHECIMENTO_CAMERAS: só imagens de arquivo serão lidas")
    return servidor


def principal() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    servidor = servir()
    try:
        servidor.serve_forever()
    except KeyboardInterrupt:
        log.info("encerrando")
    finally:
        servidor.shutdown()


if __name__ == "__main__":
    principal()
