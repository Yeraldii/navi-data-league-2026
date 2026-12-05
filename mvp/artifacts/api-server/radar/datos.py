"""Carga de data/ archivo por archivo, con respaldo de ejemplo y normalización tolerante.

Lo usan el backend (al iniciar) y la compilación (export a public/data), así ambos sirven lo mismo.
- Si un archivo falta o no es JSON válido, se usa su versión de ejemplo y se marca en `ejemplo`.
- Campos vacíos o ausentes se completan con valores neutros (trayectoria y flujos vacíos,
  drivers con nombres técnicos tal cual, rango = tasa, etc.).
"""
from __future__ import annotations

import json
import logging
import math
import os
from pathlib import Path
from typing import Any

log = logging.getLogger("uvicorn.error")
ROOT = Path(__file__).resolve().parents[3]
NOMBRES = ["perfiles", "clientes", "validacion", "modelo_meta", "base_por_perfil"]
ALERTAS = {"fuga", "cambio_brusco", "oportunidad", "baja_confianza", "ninguna"}


def carpeta_datos() -> Path:
    """data/ en la raíz del proyecto (RADAR_DATA_DIR permite apuntar a otra carpeta)."""
    return Path(os.environ.get("RADAR_DATA_DIR") or ROOT / "data")


def _num(v: Any, d: float | None = 0.0) -> float | None:
    try:
        f = float(v)
        return f if math.isfinite(f) else d
    except (TypeError, ValueError):
        return d


def _lista(v: Any) -> list:
    return v if isinstance(v, list) else []


def _perfil(p: dict, i: int) -> dict:
    pid = str(p.get("id") or p.get("perfil") or f"P{i + 1:02d}")
    idx = int(pid[1:]) - 1 if pid[1:].isdigit() else i
    tasa = _num(p.get("tasa_estimada"))
    rango = [x for x in (_num(r, None) for r in _lista(p.get("rango"))) if x is not None]
    historico = {k: v for k, v in ((k, _num(v, None)) for k, v in (p.get("historico") or {}).items()) if v is not None}
    flujos = [{"hacia": str(f.get("hacia")), "clientes": int(_num(f.get("clientes")) or 0)}
              for f in _lista(p.get("flujos")) if isinstance(f, dict) and f.get("hacia")]
    drivers = [d if isinstance(d, str) else str(d.get("texto") or d.get("nombre") or d.get("variable") or "")
               for d in _lista(p.get("drivers")) if isinstance(d, (str, dict))]
    alerta = p.get("alerta") if p.get("alerta") in ALERTAS else "ninguna"
    return {**p, "id": pid,
            "fila": int(_num(p.get("fila"), idx // 5)), "columna": int(_num(p.get("columna"), idx % 5)),
            "tasa_estimada": tasa, "rango": rango[:2] if len(rango) >= 2 else [tasa, tasa],
            "n_clientes": int(_num(p.get("n_clientes")) or 0), "historico": historico, "alerta": alerta,
            "bandera_riesgo": bool(p.get("bandera_riesgo")), "drivers": [d for d in drivers if d],
            "accion": str(p.get("accion") or ""), "flujos": flujos}


def _cliente(c: dict) -> dict:
    prob = _num(c.get("prob_octubre"))
    rango = [x for x in (_num(r, None) for r in _lista(c.get("rango"))) if x is not None]
    conf = c.get("confianza_seguimiento")
    return {**c, "id": str(c.get("id") or ""), "perfil": str(c.get("perfil") or ""), "prob_octubre": prob,
            "rango": rango[:2] if len(rango) >= 2 else [prob, prob],
            "razones": [str(r) for r in _lista(c.get("razones"))],
            "alerta": c.get("alerta") if c.get("alerta") in ALERTAS else "ninguna",
            "bandera_riesgo": bool(c.get("bandera_riesgo")),
            "confianza_seguimiento": conf if conf in ("alta", "media", "baja") else "baja",
            "fin_estimado_credito": c.get("fin_estimado_credito") if isinstance(c.get("fin_estimado_credito"), str) else None,
            "accion": str(c.get("accion") or ""), "nivel_contacto": int(_num(c.get("nivel_contacto"), 1) or 1),
            "trayectoria": [t for t in _lista(c.get("trayectoria")) if isinstance(t, dict)],
            "proyeccion": c.get("proyeccion") if isinstance(c.get("proyeccion"), dict) else {}}


def _validacion(v: dict) -> dict:
    perfiles = []
    for p in _lista(v.get("perfiles")):
        if not isinstance(p, dict):
            continue
        real = _num(p.get("real", p.get("observado")))
        est = _num(p.get("estimado", p.get("pred", p.get("prediccion"))))
        perfiles.append({**p, "id": str(p.get("id") or p.get("perfil") or ""), "real": real, "estimado": est,
                         "error": _num(p.get("error"), abs(est - real))})
    calib = [{**c, "estimado": _num(c.get("estimado", c.get("pred", c.get("prediccion")))),
              "real": _num(c.get("real", c.get("observado")))}
             for c in _lista(v.get("calibracion")) if isinstance(c, dict)]
    media = sum(p["error"] for p in perfiles) / len(perfiles) if perfiles else 0.0
    return {**v, "perfiles": perfiles, "calibracion": calib, "error_medio_global": _num(v.get("error_medio_global"), media)}


def _meta(m: dict) -> dict:
    features = [str(f) for f in _lista(m.get("features"))]
    rangos = {str(k): [_num(r[0]), _num(r[1])] for k, r in (m.get("rangos") or {}).items()
              if isinstance(r, (list, tuple)) and len(r) >= 2}
    sliders = [str(s) for s in _lista(m.get("sliders")) if str(s) in rangos and (not features or str(s) in features)]
    nombres = {str(k): str(v) for k, v in (m.get("nombres") or {}).items()}
    return {**m, "features": features, "sliders": sliders, "rangos": rangos, "nombres": nombres}


def _base(b: Any) -> dict:
    filas = b.items() if isinstance(b, dict) else (
        (str(r.get("perfil") or r.get("id") or ""), r) for r in _lista(b) if isinstance(r, dict))
    return {pid: {k: _num(v, None) for k, v in fila.items() if k not in ("perfil", "id")}
            for pid, fila in filas if pid and isinstance(fila, dict)}


NORMALIZAR = {
    "perfiles": lambda v: [_perfil(p, i) for i, p in enumerate(_lista(v)) if isinstance(p, dict)],
    "clientes": lambda v: [c for c in (_cliente(c) for c in _lista(v) if isinstance(c, dict)) if c["id"]],
    "validacion": lambda v: _validacion(v if isinstance(v, dict) else {}),
    "modelo_meta": lambda v: _meta(v if isinstance(v, dict) else {}),
    "base_por_perfil": _base,
}
VALIDO = {"perfiles": lambda v: len(v) > 0, "clientes": lambda v: True, "validacion": lambda v: True,
          "modelo_meta": lambda v: len(v["features"]) > 0, "base_por_perfil": lambda v: len(v) > 0}


def cargar_dataset(carpeta: Path | None = None) -> tuple[dict, list[str]]:
    """Devuelve (dataset, archivos_de_ejemplo). Nunca lanza por datos faltantes o inválidos."""
    try:  # como paquete (backend) o como script suelto (compilación: python radar/example_data.py)
        from radar.example_data import generate
    except ImportError:
        from example_data import generate

    carpeta = carpeta or carpeta_datos()
    ejemplo_completo = generate()
    dataset, de_ejemplo = {}, []
    for nombre in NOMBRES:
        ruta = carpeta / f"{nombre}.json"
        valor = None
        if ruta.is_file():
            try:
                valor = NORMALIZAR[nombre](json.loads(ruta.read_text(encoding="utf-8")))
                if not VALIDO[nombre](valor):
                    log.warning("data/%s.json está vacío o incompleto: se usan datos de ejemplo.", nombre)
                    valor = None
            except Exception:  # JSON inválido o con estructura inesperada
                log.exception("No se pudo leer data/%s.json: se usan datos de ejemplo.", nombre)
                valor = None
        if valor is None:
            valor = NORMALIZAR[nombre](ejemplo_completo[nombre])
            de_ejemplo.append(nombre)
        dataset[nombre] = valor
    if de_ejemplo:
        log.warning("Radar usa datos de ejemplo para: %s", ", ".join(de_ejemplo))
    return dataset, de_ejemplo
