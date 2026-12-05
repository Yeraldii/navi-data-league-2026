"""Agente "Pregúntale al Radar": Gemini con function calling sobre los datos del Radar, con respaldo sin IA.

- La key se lee de GEMINI_API_KEY (en local, de un .env en la raíz, ignorado por git). Nunca va al frontend.
- Gemini sólo recibe lo que devuelven las herramientas: agregados por perfil e IDs anonimizados.
- Si no hay key, falta la librería, Gemini falla o se pasa de 20 s, se responde con datos locales (modo respaldo).
"""
from __future__ import annotations

import json
import logging
import math
import os
import re
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FuturesTimeout
from pathlib import Path
from typing import Any, Callable

log = logging.getLogger("uvicorn.error")
ROOT = Path(__file__).resolve().parents[3]
CARPETA = ROOT / "agent"
LIMITE_S = 40
MAX_RONDAS = 4
MES = {"may": "Jun", "jun": "Jul", "jul": "Ago", "ago": "Sep", "sep_est": "Oct"}   # corte → mes de desembolso
FILAS = ["<25%", "25–45%", "45–65%", "≥65%"]
COLUMNAS = ["0–25%", "25–50%", "50–75%", "75–<100%", "100%"]
ETIQUETA = {"fuga": "fuga", "oportunidad": "oportunidad", "cambio_brusco": "cambio brusco",
            "baja_confianza": "baja confianza", "ninguna": "sin alerta"}
_pool = ThreadPoolExecutor(max_workers=4)

# La key se busca en estos nombres (el primero que exista). Se limpia de espacios o saltos de línea pegados por error.
NOMBRES_KEY = ("GEMINI_API_KEY", "API_2", "GOOGLE_API_KEY")
# Si el modelo pedido no existe para esa key, se prueba el siguiente.
MODELOS_RESPALDO = ("gemini-flash-latest", "gemini-2.5-flash", "gemini-2.0-flash")
_modelo_ok: str | None = None
_ultimo_error: dict | None = None


def api_key() -> tuple[str, str | None]:
    for nombre in NOMBRES_KEY:
        valor = (os.environ.get(nombre) or "").strip().strip('"').strip("'")
        if valor:
            return valor, nombre
    return "", None


def _modelos() -> list[str]:
    pedidos = [os.environ.get("GEMINI_MODEL", "").strip(), _modelo_ok or ""]
    return list(dict.fromkeys(m for m in [*pedidos, *MODELOS_RESPALDO] if m))


def _sin_modelo(e: Exception) -> bool:
    t = str(e).lower()
    return "404" in t or "not_found" in t or "not found" in t or "is not supported" in t


def _limpio(e: Exception) -> str:
    """Mensaje de error sin la key, corto, para el log y el diagnóstico."""
    texto = f"{type(e).__name__}: {e}"
    key, _ = api_key()
    if key:
        texto = texto.replace(key, "***")
    return texto[:400]


def _anotar_error(e: Exception) -> str:
    global _ultimo_error
    detalle = _limpio(e)
    _ultimo_error = {"cuando": time.strftime("%Y-%m-%d %H:%M:%S"), "detalle": detalle}
    return detalle


def _generar(cliente, contents, config):
    """generate_content probando modelos alternativos si el pedido no existe para esta key."""
    global _modelo_ok
    ultimo: Exception | None = None
    for modelo in _modelos():
        try:
            resp = cliente.models.generate_content(model=modelo, contents=contents, config=config)
            _modelo_ok = modelo
            return resp
        except Exception as e:  # noqa: BLE001
            if not _sin_modelo(e):
                raise
            log.warning("Modelo %s no disponible (%s); pruebo el siguiente", modelo, _limpio(e))
            ultimo = e
    raise ultimo or RuntimeError("sin modelos disponibles")


def estado() -> dict:
    """Diagnóstico del agente para /api/agente/estado: nunca devuelve la key."""
    key, nombre = api_key()
    out = {"key_encontrada": bool(key), "variable": nombre, "modelos": _modelos(), "modelo_en_uso": _modelo_ok,
           "ultimo_error": _ultimo_error}
    if not key:
        out["prueba"] = "sin key: crea el secret GEMINI_API_KEY y vuelve a publicar"
        return out
    try:
        from google import genai
        cliente = genai.Client(api_key=key)
        futuro = _pool.submit(_generar, cliente, "Responde solo: ok", None)
        resp = futuro.result(timeout=20)
        out["prueba"] = "ok"
        out["respuesta"] = (resp.text or "").strip()[:40]
        out["modelo_en_uso"] = _modelo_ok
    except Exception as e:  # noqa: BLE001
        out["prueba"] = "falló"
        out["detalle"] = _anotar_error(e)
    return out


def cargar_env() -> None:
    """Lee ROOT/.env (KEY=valor) sin pisar variables ya definidas. Sin dependencias."""
    ruta = ROOT / ".env"
    if not ruta.is_file():
        return
    for linea in ruta.read_text(encoding="utf-8").splitlines():
        linea = linea.strip()
        if linea and not linea.startswith("#") and "=" in linea:
            k, v = linea.split("=", 1)
            os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def pct(x: float | None) -> str:
    return "—" if x is None else f"{x * 100:.1f}%".replace(".0%", "%")


def pp(x: float) -> str:
    return f"{x * 100:+.1f} pp"


# =====================================================================================================================
# Herramientas (sobre el dataset ya cargado por el backend)
# =====================================================================================================================
class Herramientas:
    def __init__(self, dataset: dict, simular: Callable[[str, dict], dict]):
        self.d = dataset
        self._simular = simular

    # ---- utilidades ----
    def _perfil(self, pid: str) -> dict | None:
        pid = (pid or "").strip().upper()
        if re.fullmatch(r"P\d", pid):
            pid = f"P0{pid[1]}"
        return next((p for p in self.d["perfiles"] if p["id"] == pid), None)

    def _nombre(self, var: str) -> str:
        return self.d["modelo_meta"].get("nombres", {}).get(var, var)

    def _serie(self, p: dict) -> list[dict]:
        h = p.get("historico") or {}
        return [{"x": MES[k], "y": round(h[k], 4)} for k in MES if isinstance(h.get(k), (int, float))]

    def _resumen(self, p: dict) -> dict:
        return {"perfil": p["id"], "fila_avance_pago": FILAS[p["fila"]] if 0 <= p["fila"] < 4 else p["fila"],
                "columna_deuda_en_banco": COLUMNAS[p["columna"]] if 0 <= p["columna"] < 5 else p["columna"],
                "tasa_octubre": round(p["tasa_estimada"], 4), "rango": [round(x, 4) for x in p["rango"]],
                "clientes": p["n_clientes"], "alerta": ETIQUETA.get(p["alerta"], p["alerta"]),
                "accion": p.get("accion") or "", "bandera_riesgo": p.get("bandera_riesgo", False)}

    # ---- herramientas expuestas a Gemini ----
    def listar_alertas(self) -> dict:
        ps = [p for p in self.d["perfiles"] if p["alerta"] != "ninguna"]
        ps.sort(key=lambda p: -p["n_clientes"] * p["tasa_estimada"])
        return {"criterio_orden": "impacto = clientes × tasa estimada",
                "perfiles": [{**self._resumen(p), "desembolsos_esperados": round(p["n_clientes"] * p["tasa_estimada"])}
                             for p in ps],
                "bandera_riesgo": [p["id"] for p in self.d["perfiles"] if p.get("bandera_riesgo")]}

    def ver_perfil(self, perfil_id: str) -> dict:
        p = self._perfil(perfil_id)
        if p is None:
            return {"error": f"No existe el perfil {perfil_id}. Los perfiles van de P01 a P20."}
        return {**self._resumen(p), "historico_desembolsos": self._serie(p),
                "nota_historico": "Jun–Sep reales (mes de desembolso); Oct estimado",
                "por_que": p.get("drivers", []), "flujos_desde_agosto": p.get("flujos", [])[:5]}

    def comparar_perfiles(self, a: str, b: str) -> dict:
        pa, pb = self._perfil(a), self._perfil(b)
        if pa is None or pb is None:
            return {"error": "Perfil no encontrado. Usa IDs de P01 a P20."}
        base, rangos = self.d.get("base_por_perfil", {}), self.d["modelo_meta"].get("rangos", {})
        ba, bb = base.get(pa["id"], {}), base.get(pb["id"], {})
        difs = []
        for var in set(ba) & set(bb):
            va, vb = ba[var], bb[var]
            if not isinstance(va, (int, float)) or not isinstance(vb, (int, float)):
                continue
            r = rangos.get(var)
            escala = (r[1] - r[0]) if r and r[1] > r[0] else max(abs(va), abs(vb), 1e-9)
            difs.append((abs(va - vb) / escala, var, va, vb))
        difs.sort(reverse=True)
        return {"a": self._resumen(pa), "b": self._resumen(pb),
                "diferencia_tasa_pp": round((pa["tasa_estimada"] - pb["tasa_estimada"]) * 100, 2),
                "mayores_diferencias_cliente_tipico": [
                    {"variable": self._nombre(v), pa["id"]: round(x, 2), pb["id"]: round(y, 2)} for _, v, x, y in difs[:3]]}

    def simular(self, perfil_id: str, cambios: list[dict] | None = None) -> dict:
        p = self._perfil(perfil_id)
        if p is None:
            return {"error": f"No existe el perfil {perfil_id}."}
        meta = self.d["modelo_meta"]
        por_nombre = {self._nombre(s).lower(): s for s in meta.get("sliders", [])}
        dic = {}
        for c in cambios or []:
            var = str(c.get("variable", ""))
            var = var if var in meta.get("sliders", []) else por_nombre.get(var.lower(), var)
            dic[var] = float(c.get("valor"))
        try:
            r = self._simular(p["id"], dic)
        except Exception as e:  # HTTPException del backend (rango, sin modelo...)
            return {"error": getattr(e, "detail", None) or str(e),
                    "variables_editables": {s: {"nombre": self._nombre(s), "rango": meta["rangos"].get(s)}
                                            for s in meta.get("sliders", [])}}
        return {"perfil": p["id"], "cambios": {self._nombre(k): v for k, v in dic.items()},
                "probabilidad_base": round(r["base_prob"], 4), "probabilidad_simulada": round(r["prob"], 4),
                "cambio_pp": round((r["prob"] - r["base_prob"]) * 100, 2),
                "nota": "Escenario del modelo sobre el cliente típico del perfil, no un efecto garantizado."}

    def ver_cliente(self, cliente_id: str) -> dict:
        cid = (cliente_id or "").strip().upper()
        c = next((c for c in self.d["clientes"] if c["id"].upper() in (cid, cid.replace("C", "C-", 1))), None)
        if c is None:
            return {"error": f"No encontré el cliente {cliente_id}."}
        # Sin trayectoria en soles: sólo la ficha resumida y anonimizada.
        return {"cliente": c["id"], "perfil": c["perfil"], "prob_octubre": round(c["prob_octubre"], 4),
                "rango": [round(x, 4) for x in c["rango"]], "razones": c.get("razones", []),
                "alerta_del_perfil": ETIQUETA.get(c["alerta"], c["alerta"]), "accion": c.get("accion"),
                "bandera_riesgo": c.get("bandera_riesgo"), "nivel_contacto": c.get("nivel_contacto"),
                "fin_estimado_credito": c.get("fin_estimado_credito"),
                "confianza_seguimiento": c.get("confianza_seguimiento"), "proyeccion_si_desembolsa": c.get("proyeccion")}

    def resumen_validacion(self) -> dict:
        v = self.d["validacion"]
        items = sorted(v.get("perfiles", []), key=lambda x: -x.get("error", 0))
        return {"descripcion": v.get("descripcion") or "Backtest: corte julio → desembolsos de septiembre",
                "error_medio_por_perfil_pp": round(v.get("error_medio_global", 0) * 100, 2),
                "perfiles_con_mayor_error": [{"perfil": x["id"], "error_pp": round(x["error"] * 100, 2)} for x in items[:3]],
                "nota": "Julio fue un mes atípico: el nivel del mes se ajusta y las cifras se dan con rango."}

    # ---- despacho ----
    def ejecutar(self, nombre: str, args: dict) -> dict:
        f = {"listar_alertas": self.listar_alertas, "ver_perfil": self.ver_perfil,
             "comparar_perfiles": self.comparar_perfiles, "simular": self.simular,
             "ver_cliente": self.ver_cliente, "resumen_validacion": self.resumen_validacion}.get(nombre)
        if f is None:
            return {"error": f"Herramienta desconocida: {nombre}"}
        try:
            return f(**(args or {}))
        except TypeError as e:
            return {"error": f"Argumentos inválidos: {e}"}

    def grafico(self, nombre: str, args: dict, res: dict) -> dict | None:
        if "error" in res:
            return None
        if nombre == "ver_perfil":
            return {"tipo": "linea", "series": [{"nombre": res["perfil"], "puntos": res["historico_desembolsos"]}]}
        if nombre == "comparar_perfiles":
            pa, pb = self._perfil(args.get("a", "")), self._perfil(args.get("b", ""))
            return {"tipo": "linea", "series": [{"nombre": p["id"], "puntos": self._serie(p)} for p in (pa, pb)]}
        if nombre == "listar_alertas":
            top = res["perfiles"][:6]
            return {"tipo": "barras", "series": [{"nombre": "Tasa oct", "puntos": [{"x": p["perfil"], "y": p["tasa_octubre"]} for p in top]}]}
        if nombre == "simular":
            return {"tipo": "barras", "series": [{"nombre": res["perfil"], "puntos": [
                {"x": "Base", "y": res["probabilidad_base"]}, {"x": "Simulado", "y": res["probabilidad_simulada"]}]}]}
        return None


DECLARACIONES = [
    {"name": "listar_alertas", "description": "Perfiles con alerta (fuga, oportunidad, cambio brusco, baja confianza) ordenados por impacto, y perfiles con bandera de riesgo.",
     "parameters": {"type": "object", "properties": {}}},
    {"name": "ver_perfil", "description": "Tasa estimada de octubre, rango, n.º de clientes, histórico de desembolsos (Jun–Sep reales, Oct estimado), razones, alerta y acción de un perfil.",
     "parameters": {"type": "object", "properties": {"perfil_id": {"type": "string", "description": "P01 a P20"}}, "required": ["perfil_id"]}},
    {"name": "comparar_perfiles", "description": "Compara dos perfiles lado a lado y da las 3 mayores diferencias de su cliente típico.",
     "parameters": {"type": "object", "properties": {"a": {"type": "string"}, "b": {"type": "string"}}, "required": ["a", "b"]}},
    {"name": "simular", "description": "Escenario del modelo: cambia variables del cliente típico de un perfil y devuelve la probabilidad de desembolso base y simulada.",
     "parameters": {"type": "object", "properties": {
         "perfil_id": {"type": "string"},
         "cambios": {"type": "array", "items": {"type": "object", "properties": {
             "variable": {"type": "string", "description": "código de la variable editable"},
             "valor": {"type": "number"}}, "required": ["variable", "valor"]}}},
         "required": ["perfil_id", "cambios"]}},
    {"name": "ver_cliente", "description": "Ficha resumida de un cliente anonimizado (probabilidad, razones, acción, prioridad, bandera).",
     "parameters": {"type": "object", "properties": {"cliente_id": {"type": "string"}}, "required": ["cliente_id"]}},
    {"name": "resumen_validacion", "description": "Error del backtest (predecir los desembolsos de septiembre con datos hasta agosto) y perfiles con mayor error.",
     "parameters": {"type": "object", "properties": {}}},
]


def _firma(nombre: str, args: dict) -> str:
    vals = [str(v) if not isinstance(v, (list, dict)) else json.dumps(v, ensure_ascii=False) for v in (args or {}).values()]
    return f"{nombre}({', '.join(vals)})"


def _perfiles_en(texto: str) -> list[str]:
    vistos = []
    for m in re.findall(r"\bP(\d{1,2})\b", texto.upper()):
        pid = f"P{int(m):02d}"
        if 1 <= int(m) <= 20 and pid not in vistos:
            vistos.append(pid)
    return vistos


# =====================================================================================================================
# Respaldo sin IA: respuestas armadas con los datos locales
# =====================================================================================================================
SUGERIDAS = ["¿Qué 3 perfiles priorizo este mes?", "¿Por qué P16 está en fuga?", "Compáralo con P11",
             "Dame el briefing del lunes para el gerente", "¿Qué tan confiables son las cifras?"]


def _txt_perfil(h: Herramientas, pid: str) -> tuple[str, list[str], dict | None]:
    r = h.ver_perfil(pid)
    if "error" in r:
        return r["error"], [], None
    por = "; ".join(r["por_que"][:3]) or "sin razones publicadas"
    txt = (f"{r['perfil']} (avance {r['fila_avance_pago']}, {r['columna_deuda_en_banco']} de la deuda aquí): "
           f"{pct(r['tasa_octubre'])} de sus {r['clientes']:,} clientes tomaría un crédito en octubre "
           f"(entre {pct(r['rango'][0])} y {pct(r['rango'][1])}). Alerta: {r['alerta']}.\n"
           f"Por qué: {por}.\nAcción: {r['accion'] or '—'}."
           + ("\nTiene bandera de riesgo: ofrecer solo con evaluación de capacidad de pago." if r["bandera_riesgo"] else ""))
    return txt, [_firma("ver_perfil", {"perfil_id": r["perfil"]})], h.grafico("ver_perfil", {}, r)


def respuestas_guardadas(dataset: dict) -> list[dict]:
    """Las 5 preguntas sugeridas con su respuesta armada con datos locales (sin IA)."""
    h = Herramientas(dataset, lambda *_: (_ for _ in ()).throw(RuntimeError("sin modelo")))
    al = h.listar_alertas()
    top = [p for p in al["perfiles"] if p["alerta"] in ("fuga", "oportunidad")][:3] or al["perfiles"][:3]
    lineas = [f"• {p['perfil']}: {pct(p['tasa_octubre'])} · {p['clientes']:,} clientes · {p['alerta']} → {p['accion']}" for p in top]
    r1 = ("Priorizaría estos 3 por impacto (clientes × tasa):\n" + "\n".join(lineas) +
          "\nAntes de ofrecer, evaluar capacidad de pago" + (f"; con bandera de riesgo: {', '.join(p['perfil'] for p in top if p['bandera_riesgo'])}." if any(p["bandera_riesgo"] for p in top) else "."))
    pid2 = "P16" if h._perfil("P16") else dataset["perfiles"][0]["id"]
    t2, f2, g2 = _txt_perfil(h, pid2)
    pa, pb = ("P16", "P11") if h._perfil("P11") else (dataset["perfiles"][0]["id"], dataset["perfiles"][1]["id"])
    c = h.comparar_perfiles(pa, pb)
    difs = "; ".join(f"{d['variable']}: {d[pa]} vs {d[pb]}" for d in c.get("mayores_diferencias_cliente_tipico", []))
    t3 = (f"{pa}: {pct(c['a']['tasa_octubre'])} ({c['a']['alerta']}) vs {pb}: {pct(c['b']['tasa_octubre'])} ({c['b']['alerta']}), "
          f"diferencia de {c['diferencia_tasa_pp']:+.1f} pp.\nMayores diferencias del cliente típico: {difs or '—'}.")
    perfiles = dataset["perfiles"]
    total = sum(p["n_clientes"] for p in perfiles) or 1
    glob = sum(p["n_clientes"] * p["tasa_estimada"] for p in perfiles) / total
    n_f = sum(p["alerta"] == "fuga" for p in perfiles)
    n_o = sum(p["alerta"] == "oportunidad" for p in perfiles)
    v = h.resumen_validacion()
    t4 = (f"• Octubre: {pct(glob)} de {total:,} clientes tomaría un crédito (≈{round(glob * total):,} desembolsos).\n"
          f"• {n_f} perfiles en fuga (defender con compra de deuda) y {n_o} en oportunidad (preaprobados).\n"
          f"• Primero: {', '.join(p['perfil'] for p in top)}. Bandera de riesgo en {', '.join(al['bandera_riesgo']) or 'ninguno'}: solo con evaluación.\n"
          f"• Confianza: en el backtest el error medio fue {v['error_medio_por_perfil_pp']} pp por perfil.")
    t5 = (f"{v['descripcion']}: error medio de {v['error_medio_por_perfil_pp']} pp por perfil.\n"
          f"Mayor error en {', '.join(x['perfil'] for x in v['perfiles_con_mayor_error'])}. {v['nota']}")
    return [
        {"pregunta": SUGERIDAS[0], "texto": r1, "fuentes": ["listar_alertas()"], "grafico": h.grafico("listar_alertas", {}, al)},
        {"pregunta": SUGERIDAS[1], "texto": t2, "fuentes": f2, "grafico": g2},
        {"pregunta": SUGERIDAS[2], "texto": t3, "fuentes": [_firma("comparar_perfiles", {"a": pa, "b": pb})],
         "grafico": h.grafico("comparar_perfiles", {"a": pa, "b": pb}, c)},
        {"pregunta": SUGERIDAS[3], "texto": t4, "fuentes": ["listar_alertas()", "resumen_validacion()"], "grafico": None},
        {"pregunta": SUGERIDAS[4], "texto": t5, "fuentes": ["resumen_validacion()"], "grafico": None},
    ]


def _norm(t: str) -> set[str]:
    t = unicodedata.normalize("NFD", t.lower())
    t = "".join(ch for ch in t if unicodedata.category(ch) != "Mn")
    return {w for w in re.findall(r"[a-z0-9]+", t) if len(w) > 2}


def respaldo(dataset: dict, pregunta: str, contexto: dict) -> dict:
    """Sin IA: si la pregunta nombra un perfil (o hay uno en pantalla y se pide "por qué"), se arma su ficha;
    si no, la respuesta guardada más parecida."""
    h = Herramientas(dataset, lambda *_: (_ for _ in ()).throw(RuntimeError("sin modelo")))
    guardadas = respuestas_guardadas(dataset)
    q = _norm(pregunta)
    mejor = max(guardadas, key=lambda g: len(q & _norm(g["pregunta"])) / (len(q | _norm(g["pregunta"])) or 1))
    nombrados = _perfiles_en(pregunta) or ([contexto["perfil"]] if contexto.get("perfil") else [])
    if nombrados and not ({"compara", "comparalo", "comparar", "briefing", "priorizo"} & q):
        texto, fuentes, graf = _txt_perfil(h, nombrados[0])
        out = {"texto": texto, "fuentes": fuentes, "grafico": graf}
    elif contexto.get("cliente") and ({"cliente", "guion", "llamada", "irse", "entidad"} & q):
        c = h.ver_cliente(contexto["cliente"])
        if "error" in c:
            out = {"texto": c["error"], "fuentes": [], "grafico": None}
        else:
            out = {"texto": (f"{c['cliente']} ({c['perfil']}): {pct(c['prob_octubre'])} de tomar un crédito en octubre. "
                             f"Razones: {'; '.join(c['razones'][:3])}.\nAcción: {c['accion']}.\n"
                             "Guion sugerido: «Hola, le saluda su ejecutivo. Vimos que podría interesarle revisar opciones "
                             "para su crédito; ¿le parece si le cuento en 2 minutos? Si prefiere, le escribo luego.»"
                             + ("\nTiene bandera de riesgo: evaluar capacidad de pago y no insistir." if c["bandera_riesgo"] else "")),
                   "fuentes": [_firma("ver_cliente", {"cliente_id": c["cliente"]})], "grafico": None}
    else:
        out = {k: mejor[k] for k in ("texto", "fuentes", "grafico")}
    return {**out, "datos": [], "modo": "respaldo", "perfiles": _perfiles_en(out["texto"])}


# =====================================================================================================================
# Gemini
# =====================================================================================================================
def _instrucciones(dataset: dict) -> str:
    base = (CARPETA / "instrucciones.md").read_text(encoding="utf-8") if (CARPETA / "instrucciones.md").is_file() else ""
    meta = dataset["modelo_meta"]
    vars_ = "\n".join(f"- {s}: {meta.get('nombres', {}).get(s, s)} (rango {meta['rangos'].get(s)})" for s in meta.get("sliders", []))
    return base + ("\n\nVariables editables en `simular` (usa el código):\n" + vars_ if vars_ else "")


def _conversar(dataset: dict, h: Herramientas, mensajes: list[dict], contexto: dict, limite: float) -> dict:
    from google import genai
    from google.genai import types

    cliente = genai.Client(api_key=api_key()[0])
    ctx = f"[Pantalla: {contexto.get('pantalla') or '—'}; perfil en pantalla: {contexto.get('perfil') or '—'}; cliente en pantalla: {contexto.get('cliente') or '—'}]"
    contents = []
    for i, m in enumerate(mensajes[-10:]):
        texto = str(m.get("texto", ""))[:2000]
        if i == len(mensajes[-10:]) - 1:
            texto = f"{ctx}\n{texto}"
        contents.append(types.Content(role="user" if m.get("rol") == "usuario" else "model", parts=[types.Part(text=texto)]))
    config = types.GenerateContentConfig(
        system_instruction=_instrucciones(dataset), temperature=0.3,
        tools=[types.Tool(function_declarations=[types.FunctionDeclaration(**d) for d in DECLARACIONES])],
        automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True))
    fuentes, datos, grafico = [], [], None
    for ronda in range(MAX_RONDAS + 1):
        if time.monotonic() > limite:
            raise TimeoutError
        resp = _generar(cliente, contents, config)
        llamadas = resp.function_calls or []
        if not llamadas or ronda == MAX_RONDAS:
            texto = (resp.text or "").strip() or "No tengo una respuesta con los datos disponibles."
            return {"texto": texto, "fuentes": fuentes, "datos": datos, "grafico": grafico, "modo": "ia",
                    "perfiles": _perfiles_en(texto)}
        contents.append(resp.candidates[0].content)
        partes = []
        for fc in llamadas:
            args = dict(fc.args or {})
            res = h.ejecutar(fc.name, args)
            fuentes.append(_firma(fc.name, args))
            datos.append({"herramienta": fc.name, "resultado": res})
            grafico = h.grafico(fc.name, args, res) or grafico
            partes.append(types.Part.from_function_response(name=fc.name, response={"resultado": res}))
        contents.append(types.Content(role="user", parts=partes))
    raise RuntimeError("sin respuesta")


def responder(dataset: dict, simular: Callable[[str, dict], dict], mensajes: list[dict], contexto: dict) -> dict:
    pregunta = next((str(m.get("texto", "")) for m in reversed(mensajes) if m.get("rol") == "usuario"), "")
    if not api_key()[0]:
        return {**respaldo(dataset, pregunta, contexto), "motivo": "sin key"}
    h = Herramientas(dataset, simular)
    limite = time.monotonic() + LIMITE_S
    futuro = _pool.submit(_conversar, dataset, h, mensajes, contexto, limite)
    try:
        return futuro.result(timeout=LIMITE_S)
    except (FuturesTimeout, TimeoutError):
        log.warning("Gemini superó %s s", LIMITE_S)
        _anotar_error(TimeoutError(f"Gemini superó {LIMITE_S} s"))
        return {**respaldo(dataset, pregunta, contexto), "motivo": f"Gemini tardó más de {LIMITE_S} s"}
    except Exception as e:  # noqa: BLE001
        detalle = _anotar_error(e)
        log.error("Falló la llamada a Gemini: se usa la respuesta guardada · %s", detalle)
        return {**respaldo(dataset, pregunta, contexto), "motivo": detalle}


def exportar_guardadas(dataset: dict, destinos: list[Path]) -> None:
    datos = respuestas_guardadas(dataset)
    for d in destinos:
        d.parent.mkdir(parents=True, exist_ok=True)
        d.write_text(json.dumps(datos, ensure_ascii=False, indent=2, default=lambda x: None if isinstance(x, float) and not math.isfinite(x) else x),
                     encoding="utf-8", newline="\n")
