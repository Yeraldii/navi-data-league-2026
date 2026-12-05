"""Genera el QR de NAVI: docs/qr_navi.png (~1000 px), docs/qr_navi.svg y docs/qr_navi.html.

No es parte de la app. Úsalo en un venv temporal aparte:
    python -m venv /tmp/qrvenv
    /tmp/qrvenv/bin/pip install "qrcode[pil]" opencv-python-headless
    /tmp/qrvenv/bin/python docs/generar_qr.py https://TU-LINK-PUBLICO
(en Windows: C:\\tmp\\qrvenv\\Scripts\\python.exe docs\\generar_qr.py https://...)

Al final decodifica el PNG con OpenCV y se detiene si no coincide con el link.
"""
import html
import sys
from pathlib import Path

import qrcode
import qrcode.image.svg
from qrcode.constants import ERROR_CORRECT_M

DOCS = Path(__file__).resolve().parent


def generar(url: str) -> None:
    def qr():
        q = qrcode.QRCode(error_correction=ERROR_CORRECT_M, border=4, box_size=10)
        q.add_data(url)
        q.make(fit=True)
        return q

    q = qr()
    n = q.modules_count + 2 * q.border          # módulos totales con margen blanco
    q.box_size = max(10, round(1000 / n))       # ~1000 px de lado
    img = q.make_image(fill_color="#14284B", back_color="white").convert("RGB")
    png = DOCS / "qr_navi.png"
    img.save(png)

    svg = qr().make_image(image_factory=qrcode.image.svg.SvgPathFillImage)
    svg.save(str(DOCS / "qr_navi.svg"))

    u = html.escape(url)
    (DOCS / "qr_navi.html").write_text(f"""<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><title>NAVI · QR</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  body{{margin:0;min-height:100vh;display:grid;place-items:center;background:#FBF7EA;font-family:Inter,system-ui,sans-serif;color:#14284B}}
  .c{{text-align:center;padding:40px}}
  h1{{font-size:40px;margin:0 0 8px}} p{{margin:0;font-size:18px;color:#5b6478}}
  img{{width:min(80vw,520px);margin:28px 0;background:#fff;padding:16px;border-radius:24px}}
  a{{color:#14284B;font-size:18px;word-break:break-all}}
  @media print{{body{{background:#fff}} img{{padding:0}}}}
</style></head><body><div class="c">
  <h1>Escanea para ver NAVI</h1><p>Demanda de crédito · Data League 2026</p>
  <img src="qr_navi.png" alt="Código QR hacia {u}">
  <div><a href="{u}">{u}</a></div>
</div></body></html>
""", encoding="utf-8")

    # Verificación: el PNG debe decodificar exactamente al link.
    import cv2
    leido, _, _ = cv2.QRCodeDetector().detectAndDecode(cv2.imread(str(png)))
    if leido != url:
        sys.exit(f"ERROR: el QR decodifica {leido!r}, se esperaba {url!r}")
    print(f"OK: {png.name} ({img.size[0]} px), qr_navi.svg y qr_navi.html → {url}")


if __name__ == "__main__":
    if len(sys.argv) != 2 or not sys.argv[1].startswith(("http://", "https://")):
        sys.exit("Uso: python docs/generar_qr.py https://link-publico")
    generar(sys.argv[1])
