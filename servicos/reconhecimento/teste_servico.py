"""Testes do serviço de segunda leitura.

Divididos em dois: os que valem sem modelo nenhum (as travas de segurança e as
regras de confiança) e o de fumaça, que sobe o serviço de verdade e manda uma
imagem sintética pelo HTTP. O de fumaça é pulado quando os modelos não estão
baixados — o CI do repositório não baixa peso de modelo.

    python -m unittest teste_servico -v
"""

from __future__ import annotations

import json
import os
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

from servico import (
    Configuracao,
    ErroDoPedido,
    buscar_imagem,
    confianca_do_pior_caractere,
    melhor_leitura,
    servir,
)


class Caixa:
    def __init__(self, x1, y1, x2, y2):
        self.x1, self.y1, self.x2, self.y2 = x1, y1, x2, y2


class Deteccao:
    def __init__(self, confianca, caixa):
        self.confidence = confianca
        self.bounding_box = caixa


class Ocr:
    def __init__(self, texto, confianca):
        self.text = texto
        self.confidence = confianca


class Resultado:
    def __init__(self, deteccao, ocr):
        self.detection = deteccao
        self.ocr = ocr


def resultado(texto, conf_ocr, conf_det=0.9, caixa=(0, 0, 100, 40)):
    return Resultado(Deteccao(conf_det, Caixa(*caixa)), Ocr(texto, conf_ocr) if texto is not None else None)


class TesteConfianca(unittest.TestCase):
    def test_pior_caractere_manda(self):
        self.assertAlmostEqual(confianca_do_pior_caractere([0.99, 0.72, 0.98]), 0.72)

    def test_numero_sozinho_tambem_serve(self):
        self.assertAlmostEqual(confianca_do_pior_caractere(0.8), 0.8)

    def test_sem_caractere_nenhum_e_zero(self):
        self.assertEqual(confianca_do_pior_caractere([]), 0.0)

    def test_confianca_e_o_elo_mais_fraco(self):
        placa, conf = melhor_leitura([resultado("ABC1D23", [0.99, 0.99], conf_det=0.41)])
        self.assertEqual(placa, "ABC1D23")
        self.assertAlmostEqual(conf, 0.41, places=3)

    def test_detector_seguro_com_caractere_ruim(self):
        _, conf = melhor_leitura([resultado("ABC1D23", [0.99, 0.33], conf_det=0.95)])
        self.assertAlmostEqual(conf, 0.33, places=3)


class TesteMelhorLeitura(unittest.TestCase):
    def test_vale_a_placa_do_veiculo_mais_perto(self):
        longe = resultado("XYZ9A88", [0.99], caixa=(0, 0, 40, 15))
        perto = resultado("ABC1D23", [0.99], caixa=(0, 0, 200, 70))
        self.assertEqual(melhor_leitura([longe, perto])[0], "ABC1D23")

    def test_sem_ocr_nao_ha_leitura(self):
        self.assertEqual(melhor_leitura([resultado(None, None)]), (None, 0.0))

    def test_texto_vazio_nao_e_leitura(self):
        self.assertEqual(melhor_leitura([resultado("", [0.99])]), (None, 0.0))

    def test_tira_separadores_e_sobe_para_maiuscula(self):
        self.assertEqual(melhor_leitura([resultado("abc-1d23", [0.99])])[0], "ABC1D23")

    def test_lista_vazia(self):
        self.assertEqual(melhor_leitura([]), (None, 0.0))


class TesteDeOndeAImagemVem(unittest.TestCase):
    def setUp(self):
        self.pasta = tempfile.TemporaryDirectory()
        raiz = Path(self.pasta.name)
        (raiz / "boa.jpg").write_bytes(b"conteudo")
        self.fora = raiz.parent / "fora.jpg"
        self.fora.write_bytes(b"segredo")
        self.cfg = Configuracao({"RECONHECIMENTO_PASTA": str(raiz), "RECONHECIMENTO_CAMERAS": "192.168.1.50"})

    def tearDown(self):
        self.fora.unlink(missing_ok=True)
        self.pasta.cleanup()

    def test_le_arquivo_da_pasta_autorizada(self):
        self.assertEqual(buscar_imagem("boa.jpg", self.cfg), b"conteudo")

    def test_recusa_subir_de_pasta(self):
        with self.assertRaises(ErroDoPedido) as e:
            buscar_imagem("../fora.jpg", self.cfg)
        self.assertEqual(e.exception.codigo, 403)

    def test_recusa_caminho_absoluto_de_fora(self):
        with self.assertRaises(ErroDoPedido) as e:
            buscar_imagem(str(self.fora), self.cfg)
        self.assertEqual(e.exception.codigo, 403)

    def test_arquivo_que_nao_existe(self):
        with self.assertRaises(ErroDoPedido) as e:
            buscar_imagem("nada.jpg", self.cfg)
        self.assertEqual(e.exception.codigo, 400)

    def test_recusa_camera_fora_da_lista(self):
        with self.assertRaises(ErroDoPedido) as e:
            buscar_imagem("http://10.0.0.9/snap.jpg", self.cfg)
        self.assertEqual(e.exception.codigo, 403)

    def test_recusa_esquema_estranho(self):
        with self.assertRaises(ErroDoPedido) as e:
            buscar_imagem("file:///etc/passwd", self.cfg)
        self.assertEqual(e.exception.codigo, 400)

    def test_referencia_longa_demais(self):
        with self.assertRaises(ErroDoPedido):
            buscar_imagem("a" * 501, self.cfg)


def modelos_baixados() -> bool:
    casa = Path(os.path.expanduser("~"))
    return (casa / ".cache" / "open-image-models").exists() and (casa / ".cache" / "fast-plate-ocr").exists()


@unittest.skipUnless(modelos_baixados(), "modelos não baixados (rode o serviço uma vez)")
class TesteDeFumaca(unittest.TestCase):
    """Sobe o serviço de verdade e lê uma placa sintética pelo HTTP."""

    @classmethod
    def setUpClass(cls):
        from gerar_imagem_de_teste import gravar

        cls.pasta = tempfile.TemporaryDirectory()
        gravar(Path(cls.pasta.name) / "placa.jpg", "ABC1D23")
        cls.cfg = Configuracao(
            {"RECONHECIMENTO_PORTA": "0", "RECONHECIMENTO_PASTA": cls.pasta.name, "RECONHECIMENTO_TOKEN": "t" * 40}
        )
        cls.servidor = servir(cls.cfg)
        cls.porta = cls.servidor.server_address[1]
        cls.linha = threading.Thread(target=cls.servidor.serve_forever, daemon=True)
        cls.linha.start()

    @classmethod
    def tearDownClass(cls):
        cls.servidor.shutdown()
        cls.servidor.server_close()
        cls.pasta.cleanup()

    def pedir(self, corpo: dict, token: str | None = "t" * 40):
        cabecalhos = {"content-type": "application/json"}
        if token is not None:
            cabecalhos["authorization"] = f"Bearer {token}"
        pedido = urllib.request.Request(
            f"http://127.0.0.1:{self.porta}/ler",
            data=json.dumps(corpo).encode(),
            headers=cabecalhos,
            method="POST",
        )
        with urllib.request.urlopen(pedido, timeout=20) as r:
            return r.status, json.loads(r.read())

    def test_le_a_placa_da_imagem_sintetica(self):
        codigo, corpo = self.pedir({"imagem": "placa.jpg", "placaDaCamera": "ABC1D23"})
        self.assertEqual(codigo, 200)
        self.assertEqual(corpo["placa"], "ABC1D23")
        self.assertGreater(corpo["confianca"], 0.0)
        # O fast-alpr não lê cor nem tipo: ausência é dita como ausência.
        self.assertIsNone(corpo["cor"])
        self.assertIsNone(corpo["categoria"])

    def test_nao_devolve_a_placa_da_camera_quando_nao_acha_nada(self):
        """A prova de que a segunda opinião é independente."""
        from gerar_imagem_de_teste import gerar

        import cv2

        vazia = gerar()[0:200, 0:200]
        caminho = Path(self.pasta.name) / "vazia.jpg"
        cv2.imwrite(str(caminho), vazia)
        _, corpo = self.pedir({"imagem": "vazia.jpg", "placaDaCamera": "ABC1D23"})
        self.assertIsNone(corpo["placa"])
        self.assertEqual(corpo["confianca"], 0.0)

    def test_sem_token_recusa(self):
        with self.assertRaises(urllib.error.HTTPError) as e:
            self.pedir({"imagem": "placa.jpg"}, token=None)
        self.assertEqual(e.exception.code, 401)

    def test_token_errado_recusa(self):
        with self.assertRaises(urllib.error.HTTPError) as e:
            self.pedir({"imagem": "placa.jpg"}, token="x" * 40)
        self.assertEqual(e.exception.code, 401)

    def test_saude_responde(self):
        with urllib.request.urlopen(f"http://127.0.0.1:{self.porta}/saude", timeout=10) as r:
            corpo = json.loads(r.read())
        self.assertTrue(corpo["ok"])
        self.assertTrue(corpo["modelo_pronto"])

    def test_imagem_fora_da_pasta_recusada(self):
        with self.assertRaises(urllib.error.HTTPError) as e:
            self.pedir({"imagem": "../../etc/passwd"})
        self.assertIn(e.exception.code, (400, 403))


if __name__ == "__main__":
    unittest.main()
