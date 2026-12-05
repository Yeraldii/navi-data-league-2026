"""FastAPI: un único proceso para la API y el frontend compilado."""
from __future__ import annotations

import json
import logging
import math
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

from radar import agent
from radar.datos import cargar_dataset, carpeta_datos
from radar.example_data import ROOT

log = logging.getLogger("uvicorn.error")
agent.cargar_env()   # .env local (GEMINI_API_KEY); en Replit se usan los Secrets
DATA = carpeta_datos()
DIST = ROOT / "artifacts/radar-demanda/dist/public"
dataset: dict[str, Any] = {}
model: Any = None
model_problem: str | None = None
example = True
archivos_ejemplo: list[str] = []
base_probs: dict[str, float] = {}


def _ruta_modelo() -> Path | None:
    """modelo_b.json (formato portable de XGBoost, no ejecuta código al cargar) o, si no está, modelo_b.pkl
    (nombre de la especificación; también modelo_B.pkl, como lo guarda el notebook)."""
    nombres = ("modelo_b.json", "modelo_b.pkl", "modelo_B.pkl")
    return next((DATA / n for n in nombres if (DATA / n).is_file()), None)


class _BoosterBinario:
    """Booster de XGBoost cargado desde JSON, con la interfaz que usa el simulador (sin scikit-learn)."""
    classes_ = [0, 1]

    def __init__(self, ruta: Path):
        import xgboost as xgb
        self._xgb = xgb
        self._booster = xgb.Booster(model_file=str(ruta))
        self.feature_names_in_ = list(self._booster.feature_names or [])

    def predict_proba(self, frame):
        p = self._booster.predict(self._xgb.DMatrix(frame))
        return [[1 - float(x), float(x)] for x in p]


def _cargar_modelo(ruta: Path):
    if ruta.suffix == ".json":
        return _BoosterBinario(ruta)
    import joblib
    obj = joblib.load(ruta)
    return obj["modelo"] if isinstance(obj, dict) and "modelo" in obj else obj   # paquete {"modelo": ...}


@asynccontextmanager
async def lifespan(app: FastAPI):
    global dataset, model, example, model_problem, archivos_ejemplo
    # Archivo por archivo: el que falte o sea inválido se reemplaza por su ejemplo y se informa.
    dataset, archivos_ejemplo = cargar_dataset(DATA)
    example = bool(archivos_ejemplo)
    ruta = _ruta_modelo()
    # Sólo cargar archivos de modelo confiables, proporcionados por el propietario, y sólo con metadatos reales.
    if ruta is not None and "modelo_meta" not in archivos_ejemplo:
        try:
            model = _cargar_modelo(ruta)
            if not callable(getattr(model, "predict_proba", None)):
                raise ValueError("El modelo no expone predict_proba.")
            expected = list(dataset["modelo_meta"]["features"])
            if hasattr(model, "feature_names_in_") and list(model.feature_names_in_) != expected:
                raise ValueError("El orden de features no coincide con el modelo.")
            log.info("Modelo cargado una vez al iniciar: %s", ruta.name)
        except Exception:
            model = None
            model_problem = "No se pudo cargar el modelo. Verifique data/requirements.txt y las features."
            log.exception("Error al cargar %s", ruta.name)
    yield


app = FastAPI(title="Radar de demanda", lifespan=lifespan, docs_url="/api/docs",
              openapi_url="/api/openapi.json", redoc_url=None)


@app.get("/api/healthz")
def health():
    return {"status": "ok", "datos_ejemplo": example, "archivos_ejemplo": archivos_ejemplo,
            "modelo_disponible": model is not None}


@app.get("/api/perfiles")
def perfiles():
    return dataset["perfiles"]


@app.get("/api/clientes")
def clientes():
    return dataset["clientes"]


@app.get("/api/clientes/{client_id}")
def cliente(client_id: str):
    result = next((c for c in dataset["clientes"] if c["id"] == client_id), None)
    if result is None:
        raise HTTPException(404, "Cliente no encontrado")
    return result


@app.get("/api/validacion")
def validacion():
    return dataset["validacion"]


@app.get("/api/meta")
def meta():
    return {**dataset["modelo_meta"], "datos_ejemplo": example, "archivos_ejemplo": archivos_ejemplo,
            "modelo_disponible": model is not None}


@app.get("/api/base_por_perfil")
def base_por_perfil():
    """Cliente típico (mediana de cada variable) por perfil: valores de partida del simulador."""
    return dataset["base_por_perfil"]


class SimulacionInput(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)
    perfil: str = Field(pattern=r"^P\d{2}$")
    cambios: dict[str, float]


def _logit(p: float) -> float:
    p = min(max(p, 1e-6), 1 - 1e-6)
    return math.log(p / (1 - p))


def _expit(x: float) -> float:
    return 1 / (1 + math.exp(-x))


def predict(row: dict) -> float:
    import pandas as pd
    columns = dataset["modelo_meta"]["features"]
    if any(key not in row for key in columns):
        raise HTTPException(503, "La fila base no contiene todas las features del modelo")
    # None (p. ej. distancia al borde en la columna 100%) → NaN; el modelo los trata como faltantes.
    frame = pd.DataFrame([[row[key] for key in columns]], columns=columns).astype(float)
    classes = list(getattr(model, "classes_", [0, 1]))
    if 1 not in classes:
        raise HTTPException(503, "El modelo no identifica la clase positiva de desembolso")
    value = float(model.predict_proba(frame)[0][classes.index(1)])
    if not math.isfinite(value) or not 0 <= value <= 1:
        raise HTTPException(503, "El modelo devolvió una probabilidad inválida")
    return value


@app.post("/api/simular")
def simular(body: SimulacionInput):
    profile = next((p for p in dataset["perfiles"] if p["id"] == body.perfil), None)
    if profile is None:
        raise HTTPException(404, "Perfil no encontrado")
    metadata = dataset["modelo_meta"]
    for name, value in body.cambios.items():
        if name not in metadata["sliders"]:
            raise HTTPException(422, f"Variable no editable: {name}")
        limits = metadata["rangos"].get(name)
        if limits is None or not limits[0] <= value <= limits[1]:
            raise HTTPException(422, f"Valor fuera del rango permitido: {name}")
    if model is None:
        raise HTTPException(503, model_problem or
                            "Modelo entrenado no disponible. No se generan predicciones ficticias.")
    bases = dataset["base_por_perfil"]
    base = (bases.get(body.perfil) if isinstance(bases, dict) else
            next((r for r in bases if r.get("perfil", r.get("id")) == body.perfil), None))
    if base is None:
        raise HTTPException(503, "Fila base no disponible para este perfil")
    try:
        if body.perfil not in base_probs:
            base_probs[body.perfil] = predict(base)
        bruta, bruta_base = predict({**base, **body.cambios}), base_probs[body.perfil]
        # Anclaje al nivel oficial del perfil (mismo desplazamiento en logit que usa B-19): el cliente típico
        # parte de la tasa publicada y los sliders mueven su probabilidad desde ahí.
        tasa = profile.get("tasa_estimada")
        if isinstance(tasa, (int, float)) and 0 < tasa < 1:
            ajustada = _expit(_logit(tasa) + _logit(bruta) - _logit(bruta_base))
            return {"prob": ajustada, "base_prob": float(tasa), "prob_modelo": bruta, "base_prob_modelo": bruta_base}
        return {"prob": bruta, "base_prob": bruta_base}
    except HTTPException:
        raise
    except Exception:
        log.exception("Error de inferencia")
        raise HTTPException(503, "No se pudo ejecutar el modelo con estas variables")


class MensajeChat(BaseModel):
    rol: str = Field(pattern=r"^(usuario|agente)$")
    texto: str = Field(max_length=4000)


class ChatInput(BaseModel):
    mensajes: list[MensajeChat] = Field(min_length=1, max_length=30)
    contexto: dict[str, Any] = Field(default_factory=dict)


@app.get("/api/agente/estado")
def agente_estado():
    """Diagnóstico del agente: si encontró la key (sin mostrarla), qué modelo usa y una prueba corta con Gemini."""
    return agent.estado()


@app.post("/api/chat")
def chat(body: ChatInput):
    """Pregúntale al Radar: Gemini con herramientas sobre los datos; si falla, respuesta guardada (modo respaldo)."""
    contexto = {k: (str(v)[:40] if v is not None else None) for k, v in body.contexto.items()
                if k in ("pantalla", "perfil", "cliente")}

    def simular_perfil(perfil: str, cambios: dict) -> dict:
        return simular(SimulacionInput(perfil=perfil, cambios=cambios))

    return agent.responder(dataset, simular_perfil, [m.model_dump() for m in body.mensajes], contexto)


# Montar después de la API: los endpoints desconocidos no deben devolver HTML.
@app.api_route("/api/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
def api_not_found(path: str):
    raise HTTPException(404, "Endpoint no encontrado")


if (DIST / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")
if (DIST / "data").is_dir():
    app.mount("/data", StaticFiles(directory=DIST / "data"), name="data")


@app.get("/{path:path}")
def frontend(path: str):
    candidate = (DIST / path).resolve()
    if candidate.is_relative_to(DIST.resolve()) and candidate.is_file():
        return FileResponse(candidate)
    if Path(path).suffix:
        raise HTTPException(404, "Archivo no encontrado")
    index = DIST / "index.html"
    if not index.is_file():
        raise HTTPException(503, "Frontend pendiente de compilar")
    return FileResponse(index, headers={"Cache-Control": "no-cache"})
