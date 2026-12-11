"""Gera uma imagem sintética de placa, com cara de foto, para teste.

Não substitui foto de verdade: serve para provar que o serviço funciona de
ponta a ponta (detecta a placa, lê os caracteres, devolve a confiança) sem
depender de imagem de morador nenhum — §21 do prompt mestre, testes com dados
fictícios. A validação com a câmera comprada é parte do teste de bancada.

Uso:
    python gerar_imagem_de_teste.py ABC1D23 imagens/sintetica.jpg
"""

from __future__ import annotations

import sys
from pathlib import Path

import cv2
import numpy as np


def gerar(texto: str = "ABC1D23", semente: int = 7) -> np.ndarray:
    rng = np.random.default_rng(semente)

    # 1. A placa, em alta resolução: tarja azul do Mercosul e caracteres.
    pw, ph = 800, 260
    placa = np.full((ph, pw, 3), 246, dtype=np.uint8)
    cv2.rectangle(placa, (0, 0), (pw - 1, ph - 1), (30, 30, 30), 8)
    cv2.rectangle(placa, (8, 8), (pw - 9, 62), (150, 72, 20), -1)
    cv2.putText(placa, "BRASIL", (pw // 2 - 70, 50), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (250, 250, 250), 2, cv2.LINE_AA)
    cv2.putText(placa, texto, (52, 215), cv2.FONT_HERSHEY_DUPLEX, 3.6, (18, 18, 18), 9, cv2.LINE_AA)
    # Placa de rua não é lisa: sujeira e desgaste.
    placa = cv2.addWeighted(placa, 0.94, rng.integers(0, 60, placa.shape, dtype=np.uint8), 0.06, 0)

    # 2. A cena: capô escuro, para-choque e sombra.
    cena = np.full((720, 1280, 3), 58, dtype=np.uint8)
    cv2.rectangle(cena, (0, 0), (1280, 300), (72, 68, 64), -1)
    cv2.rectangle(cena, (90, 150), (1190, 700), (46, 48, 54), -1)
    cv2.rectangle(cena, (150, 200), (1130, 360), (26, 28, 34), -1)
    cv2.ellipse(cena, (640, 470), (520, 90), 0, 0, 360, (36, 38, 44), -1)

    # 3. Perspectiva: a câmera do portão olha de cima e de lado.
    destino = np.float32([[470, 420], [870, 436], [860, 560], [462, 548]])
    origem = np.float32([[0, 0], [pw, 0], [pw, ph], [0, ph]])
    matriz = cv2.getPerspectiveTransform(origem, destino)
    projetada = cv2.warpPerspective(placa, matriz, (1280, 720), borderMode=cv2.BORDER_TRANSPARENT)
    mascara = cv2.warpPerspective(np.full((ph, pw), 255, np.uint8), matriz, (1280, 720))
    cena[mascara > 0] = projetada[mascara > 0]

    # 4. Óptica: desfoque leve e grão de sensor.
    cena = cv2.GaussianBlur(cena, (3, 3), 0.8)
    return np.clip(cena.astype(np.int16) + rng.normal(0, 4, cena.shape), 0, 255).astype(np.uint8)


def gravar(caminho: str | Path, texto: str = "ABC1D23") -> Path:
    destino = Path(caminho)
    destino.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(destino), gerar(texto), [int(cv2.IMWRITE_JPEG_QUALITY), 80])
    return destino


if __name__ == "__main__":
    texto = sys.argv[1] if len(sys.argv) > 1 else "ABC1D23"
    saida = sys.argv[2] if len(sys.argv) > 2 else "imagens/sintetica.jpg"
    print("gravada", gravar(saida, texto))
