"""Compila localmente a versão Web com sincronização na nuvem (Firebase Spark) em firebase-cloud/public/index.html."""

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEMPLATE_PATH = ROOT / "scripts" / "template_cloud.html"
OUT_HTML = ROOT / "firebase-cloud" / "public" / "index.html"


def build() -> None:
    template = TEMPLATE_PATH.read_text(encoding="utf-8")

    if "__BOOKS_JSON__" not in template:
        raise RuntimeError("Placeholder __BOOKS_JSON__ não encontrado em scripts/template_cloud.html")

    OUT_HTML.parent.mkdir(parents=True, exist_ok=True)
    html = template.replace("__BOOKS_JSON__", "[]", 1)
    OUT_HTML.write_text(html, encoding="utf-8")

    print(f"Build Cloud (Firebase Spark) concluído: {OUT_HTML}")
    print(f"Tamanho: {len(html):,} bytes")


if __name__ == "__main__":
    build()
