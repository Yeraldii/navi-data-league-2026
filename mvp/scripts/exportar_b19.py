"""
Exporta el Modelo B-19 (Data League 2026 · Reto 2 · equipo Navi) a los JSON que lee el Radar de demanda.

Uso (desde cualquier carpeta; requiere las versiones de entrega_b19/requirements.txt):
    python scripts/exportar_b19.py --entrega <ruta>/entrega_b19 --salida data

Lee:  <entrega>/data/*.csv (CSV crudos), <entrega>/salida/ (resultados oficiales de modelo_b19.py) y el código del
      modelo (modelo_b19.py, preprocesamiento.py).
Escribe en --salida: perfiles.json, clientes.json, validacion.json, base_por_perfil.json, modelo_meta.json,
      modelo_b.pkl, requirements.txt y LEEME_B19.md (con los supuestos).
Las tasas por perfil y la probabilidad por cliente son las OFICIALES de B-19 (10 semillas). El .pkl es un solo
XGBClassifier (semilla 42, misma receta) para el simulador. Todo es determinista (semillas fijas, CPU).
"""
from __future__ import annotations

import argparse
import json
import math
import pickle
import shutil
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ap = argparse.ArgumentParser()
ap.add_argument("--entrega", required=True, help="carpeta del modelo B-19 (con data/, salida/ y el código en la raíz o en src/)")
ap.add_argument("--salida", default="data")
ap.add_argument("--clientes-top", type=int, default=60, help="clientes de mayor probabilidad por perfil")
ap.add_argument("--clientes-azar", type=int, default=20, help="clientes al azar adicionales por perfil")
ap.add_argument("--semillas-validacion", type=int, default=3)
args = ap.parse_args()
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

ENTREGA = Path(args.entrega).resolve()
SALIDA = Path(args.salida).resolve()
SALIDA.mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(ENTREGA))
sys.path.insert(0, str(ENTREGA / "src"))  # repositorio de entrega: el código del modelo vive en src/
import modelo_b19 as M  # noqa: E402
from preprocesamiento import PERFILES, preparar  # noqa: E402

RNG = np.random.default_rng(42)
MES_CORTO = {"05": "may", "06": "jun", "07": "jul", "08": "ago", "09": "sep"}

# ---- Reglas de alertas: mismas que el frontend (lib/umbrales.ts, valores por defecto) ----
U = {"fuga_tasa": 0.18, "oportunidad_tasa": 0.18, "cambio_k": 2.0, "min_clientes": 500, "max_rango": 0.10}
ACCION = {"fuga": "Oferta de compra de deuda", "oportunidad": "Oferta de crédito preaprobado",
          "cambio_brusco": "Revisar la causa antes de la campaña", "baja_confianza": "Muestra pequeña de prueba",
          "ninguna": "Mantener seguimiento"}

# ---- Textos de negocio ----
NOMBRES = {
    "T_PREV": "Sacó un crédito el mes pasado (0 = no, 1 = sí)",
    "DELTA_NROENT_TOT_RCC": "Cambio en n.º de entidades (último mes)",
    "DELTA_SALCAP_TOT_RCC": "Cambio de su deuda total (último mes, S/)",
    "RATIOSALDO_RCC_3M": "Variación de su saldo (3 meses)",
    "PROM_INC_RCC_ULT60M": "Aumento promedio de su deuda (5 años, S/)",
    "NRO_DESEMBOLSOS_ENT_ULT60M": "Créditos recibidos en el banco (5 años)",
    "MONTO_DESEMBOLSADO_ENT": "Monto total prestado por el banco (S/)",
    "NROENT_DIR_CONSUMO_RCC_3M": "Entidades con crédito de consumo",
    "MTOUSO_TARJETA_RCC": "Uso de tarjetas de crédito (S/)",
    "SALCAP_TOT_RCC": "Deuda total en el sistema (S/)",
    "CONSUMO_DEUDA": "Peso del consumo en su deuda",
    "SALDO_CONVENIO_PROM_RCC_ULT12M": "Deuda por convenio (S/)",
    "CUOTAS_RESTANTES_APROX": "Cuotas que le faltan pagar",
    "AVANCE_MONTO_MAX": "Parte del préstamo ya pagada (%)",
    "MESES_VIG_CREORI_MIN": "Meses de vigencia del crédito",
    "NRO_MESES_ACTIVO_ENT_ULT60M": "Meses activo con el banco (5 años)",
    "DIST_SOW_BORDE": "Cercanía a cambiar de columna (pp)",
    "EDAD": "Edad",
    "ANTIGUEDAD_SF": "Antigüedad en el sistema (meses)",
}
SLIDERS = ["T_PREV", "NROENT_DIR_CONSUMO_RCC_3M", "MTOUSO_TARJETA_RCC", "SALCAP_TOT_RCC", "CUOTAS_RESTANTES_APROX",
           "AVANCE_MONTO_MAX", "NRO_DESEMBOLSOS_ENT_ULT60M"]
# Por variable: (texto si el valor es alto, texto si es bajo) → razones del cliente.
TEXTO_VAR = {
    "T_PREV": ("Sacó un crédito el mes pasado: viene activo", "No sacó crédito el mes pasado"),
    "DELTA_NROENT_TOT_RCC": ("Sumó entidades el último mes", "Redujo sus entidades el último mes"),
    "DELTA_SALCAP_TOT_RCC": ("Su deuda subió el último mes", "Su deuda bajó el último mes"),
    "RATIOSALDO_RCC_3M": ("Su saldo en el sistema creció en 3 meses", "Su saldo en el sistema bajó en 3 meses"),
    "PROM_INC_RCC_ULT60M": ("Su deuda en el sistema creció en los últimos años", "Su deuda creció poco en los últimos años"),
    "NRO_DESEMBOLSOS_ENT_ULT60M": ("Ha pedido varios créditos en el banco", "Ha pedido pocos créditos en el banco"),
    "MONTO_DESEMBOLSADO_ENT": ("El banco ya le prestó montos altos", "El banco le ha prestado poco"),
    "NROENT_DIR_CONSUMO_RCC_3M": ("Usa varias entidades para crédito de consumo", "Usa pocas entidades"),
    "MTOUSO_TARJETA_RCC": ("Usa bastante su tarjeta de crédito", "Usa poco la tarjeta de crédito"),
    "SALCAP_TOT_RCC": ("Tiene deuda alta en el sistema", "Tiene poca deuda en el sistema"),
    "CONSUMO_DEUDA": ("Casi toda su deuda es de consumo", "Su deuda no es mayormente de consumo"),
    "SALDO_CONVENIO_PROM_RCC_ULT12M": ("Tiene deuda por convenio (planilla)", "Sin deuda por convenio"),
    "CUOTAS_RESTANTES_APROX": ("Le faltan muchas cuotas", "Está cerca de terminar su crédito"),
    "AVANCE_MONTO_MAX": ("Ya pagó buena parte de su préstamo", "Ha pagado poco de su préstamo"),
    "MESES_VIG_CREORI_MIN": ("Su crédito tiene varios meses de vigencia", "Su crédito es reciente"),
    "NRO_MESES_ACTIVO_ENT_ULT60M": ("Relación larga y activa con el banco", "Relación corta con el banco"),
    "DIST_SOW_BORDE": ("Lejos de cambiar de columna", "Cerca de cambiar de columna en la matriz"),
    "EDAD": ("Por su edad, suele pedir más crédito", "Por su edad, suele pedir menos crédito"),
    "ANTIGUEDAD_SF": ("Lleva muchos años en el sistema financiero", "Lleva poco tiempo en el sistema financiero"),
}
# Familias (SHAP por perfil): (texto si empuja hacia arriba, texto si empuja hacia abajo).
TEXTO_FAMILIA = {
    "1. Movimiento reciente": ("Vienen activos: más clientes sacaron crédito o subieron su deuda el último mes",
                               "Poco movimiento reciente en el sistema"),
    "2. Apetito de crédito (historia)": ("Historial de pedir crédito con frecuencia", "Piden crédito con poca frecuencia"),
    "3. Multibancarización y tarjetas": ("Usan varias entidades y más tarjeta de crédito",
                                         "Concentran su deuda en pocas entidades y usan poca tarjeta"),
    "4. Deuda": ("Tienen más deuda en el sistema", "Tienen menos deuda en el sistema"),
    "5. Momento del crédito": ("Están cerca de terminar su crédito", "Su crédito aún está lejos de terminar"),
    "6. Relación con el banco": ("Relación larga y activa con el banco", "Relación corta o poco activa con el banco"),
    "7. Perfil del cliente": ("Edad y antigüedad que suelen pedir más crédito", "Edad y antigüedad que suelen pedir menos crédito"),
}
MESES_ES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]


def limpio(v):
    """JSON sin NaN/inf y con tipos nativos."""
    if isinstance(v, dict):
        return {k: limpio(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [limpio(x) for x in v]
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, (float, np.floating)):
        return None if not math.isfinite(float(v)) else round(float(v), 6)
    if isinstance(v, np.bool_):
        return bool(v)
    return v


def guardar(nombre, obj):
    (SALIDA / nombre).write_text(json.dumps(limpio(obj), ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")
    print(f"  {nombre:24s} {(SALIDA / nombre).stat().st_size / 1024:8.1f} KB")


# =====================================================================================================================
print("1/6 Preprocesando los CSV crudos de", ENTREGA / "data")
df = preparar(ENTREGA / "data")
trn, pru = df[df.ES_TEST == 0].copy(), df[df.ES_TEST == 1].copy()
meses = sorted(trn.FECHA.unique())
oficial = pd.read_csv(ENTREGA / "salida" / "envio_B19_nivel19.9.csv").set_index("ID_PERFIL").TASA_ESTIMADA.reindex(PERFILES)
prob_cli = pd.read_csv(ENTREGA / "salida" / "probabilidad_por_cliente.csv").set_index("ID_REGISTRO")
shap_fam = pd.read_csv(ENTREGA / "salida" / "shap_por_perfil_familia.csv", index_col=0).reindex(PERFILES)
val_oficial = pd.read_csv(ENTREGA / "salida" / "validacion_temporal.csv")
n_oct = pru.ID_PERFIL.value_counts().reindex(PERFILES).fillna(0).astype(int)

# =====================================================================================================================
print("2/6 Backtest por perfil (entrenar hasta el corte de julio → predecir el corte de agosto)")
errores_fold = {}
calibracion = []
for i in range(1, len(meses)):
    if meses[i][5:7] == M.MES_ATIPICO[5:7]:
        continue                                  # el mes atípico no sirve para medir el error típico
    tr, va = trn[trn.FECHA < meses[i]], trn[trn.FECHA == meses[i]]
    p = M.predecir(tr, va, args.semillas_validacion)
    est = M.tasa_por_perfil(p, tr, va, va.TARGET.mean())
    real = va.groupby("ID_PERFIL").TARGET.mean().reindex(PERFILES)
    errores_fold[meses[i]] = pd.DataFrame({"estimado": est, "real": real})
    if i == len(meses) - 1:                       # último fold: calibración a nivel cliente (deciles)
        pa = M.desplazar(p, va.TARGET.mean())
        dec = pd.qcut(pd.Series(pa, index=va.index).rank(method="first"), 10, labels=False)
        cal = pd.DataFrame({"p": pa, "y": va.TARGET.values, "d": dec.values}).groupby("d").mean()
        calibracion = [{"estimado": float(r.p), "real": float(r.y)} for r in cal.itertuples()]
ultimo = errores_fold[meses[-1]]
err_tipico = pd.concat([(f.estimado - f.real).abs() for f in errores_fold.values()], axis=1).mean(axis=1)
print("  MAE por fold:", {k: round(float((f.estimado - f.real).abs().mean()), 5) for k, f in errores_fold.items()})

# =====================================================================================================================
print("3/6 Perfiles: tasa oficial, rango, histórico, drivers, alertas, bandera y flujos")
hist = trn.pivot_table(index="ID_PERFIL", columns="FECHA", values="TARGET", aggfunc="mean").reindex(PERFILES)

# Bandera de riesgo (cliente) = alerta oficial de B-19: deuda total > 24 ingresos mensuales (ALERTA_SOBREENDEUDAMIENTO).
# Perfil con bandera: su proporción de clientes así es ≥ 1.5 × la del total.
pru = pru.join(prob_cli[["PROBABILIDAD", "ALERTA_SOBREENDEUDAMIENTO"]], on="ID_REGISTRO")
pru["BANDERA"] = pru.ALERTA_SOBREENDEUDAMIENTO.fillna(0).astype(int) == 1
tasa_bandera = pru.groupby("ID_PERFIL").BANDERA.mean().reindex(PERFILES)
bandera_perfil = tasa_bandera >= 1.5 * pru.BANDERA.mean()
# Conteos por perfil sobre TODOS los clientes de septiembre (niveles: alta ≥ 30%, media ≥ 15%, baja < 15%).
pru["NIVEL"] = np.where(pru.PROBABILIDAD >= 0.30, "alta", np.where(pru.PROBABILIDAD >= 0.15, "media", "baja"))
conteos = {pid: {"alta": int((g.NIVEL == "alta").sum()), "media": int((g.NIVEL == "media").sum()),
                 "baja": int((g.NIVEL == "baja").sum()), "riesgo": int(g.BANDERA.sum()),
                 "alta_riesgo": int(((g.NIVEL == "alta") & g.BANDERA).sum())}
           for pid, g in pru.groupby("ID_PERFIL")}
# Perfil vs. todos (promedios sobre los clientes de septiembre) para el bloque "Por qué" del tablero del perfil.
COMPARA = {"T_PREV": ("Activo último mes", "por100"), "NROENT_TOT_RCC": ("Entidades con deuda", "num"),
           "MTOUSO_TARJETA_RCC": ("Uso de tarjetas", "soles"), "SALCAP_TOT_RCC": ("Deuda en el sistema", "soles"),
           "NROENT_DIR_CONSUMO_RCC_3M": ("Entidades de consumo", "num"), "CUOTAS_RESTANTES_APROX": ("Cuotas por pagar", "num"),
           "NRO_DESEMBOLSOS_ENT_ULT60M": ("Créditos con el banco (5 años)", "num")}
_cols = list(COMPARA)
_tot = pru[_cols].mean()
_porp = pru.groupby("ID_PERFIL")[_cols].mean()
_esc = {v: (100 if f == "por100" else 1) for v, (_, f) in COMPARA.items()}
comparativo = {pid: [{"variable": v, "nombre": n, "formato": f, "perfil": round(float(_porp.loc[pid, v]) * _esc[v], 2),
                      "total": round(float(_tot[v]) * _esc[v], 2)} for v, (n, f) in COMPARA.items()] for pid in _porp.index}

# Flujos: clientes enlazados (misma KEY) que estaban en otro perfil en agosto y pasaron a este en septiembre.
ago = df[(df.FECHA == meses[-1]) & ~df.KEY_DUP][["KEY", "ID_PERFIL"]]
sep = pru[~pru.KEY_DUP][["KEY", "ID_PERFIL"]]
mov = ago.merge(sep, on="KEY", suffixes=("_ago", "_sep"))
mov = mov[mov.ID_PERFIL_ago != mov.ID_PERFIL_sep].groupby(["ID_PERFIL_ago", "ID_PERFIL_sep"]).size()


def banda(h, n, k):
    xs = np.array([x for x in h if pd.notna(x)])
    media = xs.mean()
    sd = math.sqrt(xs.var(ddof=1) + media * (1 - media) / max(n, 1))
    return media - k * sd, media + k * sd


perfiles = []
for i, pid in enumerate(PERFILES):
    tasa, n = float(oficial[pid]), int(n_oct[pid])
    # Rango: el mayor entre el error típico del método en este perfil (backtests normales) y el ruido binomial.
    medio = max(float(err_tipico[pid]), 1.96 * math.sqrt(tasa * (1 - tasa) / max(n, 1)))
    rango = [max(0.0, tasa - medio), min(1.0, tasa + medio)]
    h = {MES_CORTO[c[5:7]]: float(hist.loc[pid, c]) for c in hist.columns}
    fila, col = i // 5, i % 5
    lo, hi = banda(list(h.values()), n, U["cambio_k"])
    reglas = {"fuga": col in (0, 1) and tasa >= U["fuga_tasa"], "cambio_brusco": not (lo <= tasa <= hi),
              "oportunidad": col in (2, 3) and tasa >= U["oportunidad_tasa"],
              "baja_confianza": n < U["min_clientes"] or rango[1] - rango[0] > U["max_rango"]}
    alerta = next((a for a in ["fuga", "cambio_brusco", "oportunidad", "baja_confianza"] if reglas[a]), "ninguna")
    s = shap_fam.loc[pid].sort_values(key=lambda x: -x.abs()).head(3)
    perfiles.append({
        "id": pid, "fila": fila, "columna": col, "tasa_estimada": tasa, "rango": rango, "n_clientes": n,
        "historico": {**h, "sep_est": tasa}, "alerta": alerta, "bandera_riesgo": bool(bandera_perfil[pid]),
        "clientes_riesgo": conteos[pid]["riesgo"], "niveles": conteos[pid], "comparativo": comparativo.get(pid, []),
        "drivers": [TEXTO_FAMILIA[f][0 if v > 0 else 1] for f, v in s.items()],
        "drivers_peso": [float(v) for v in s.values],           # efecto SHAP (logit) vs. el promedio, con signo
        "accion": ACCION[alerta],
        "flujos": [{"hacia": dst, "clientes": int(c)} for (src, dst), c in mov.items() if src == pid],
    })
por_id = {p["id"]: p for p in perfiles}
print("  alertas:", pd.Series([p["alerta"] for p in perfiles]).value_counts().to_dict(),
      "| bandera:", [p["id"] for p in perfiles if p["bandera_riesgo"]])

# =====================================================================================================================
print("4/6 Modelo para el simulador (semilla 42, receta B-19) y cliente típico por perfil")
modelo = M.ajustar(trn, M.SEMILLA)
with open(SALIDA / "modelo_b.pkl", "wb") as f:
    pickle.dump(modelo, f, protocol=4)                     # joblib.load también lee pickles estándar
modelo.save_model(SALIDA / "modelo_b.json")              # portable: lo carga xgboost 3.2 (Python 3.11 en Replit)
base = pru.groupby("ID_PERFIL")[M.FEATS].median().reindex(PERFILES)
base_por_perfil = {pid: {v: (None if pd.isna(base.loc[pid, v]) else float(base.loc[pid, v])) for v in M.FEATS} for pid in PERFILES}
rangos = {}
for v in SLIDERS:
    lo, hi = pru[v].quantile([0.01, 0.99]).astype(float)
    lo, hi = min(lo, float(base[v].min())), max(hi, float(base[v].max()))
    rangos[v] = [math.floor(lo * 100) / 100, math.ceil(hi * 100) / 100] if hi - lo < 10 else [math.floor(lo), math.ceil(hi)]
meta = {"features": M.FEATS, "sliders": SLIDERS, "rangos": rangos, "nombres": NOMBRES,
        "modelo": "B-19", "familias": M.FAMILIAS, "nivel_octubre": M.NIVEL_OCTUBRE, "corte": M.CORTE_OCTUBRE,
        "umbral_apalancamiento": M.UMBRAL_APALANCAMIENTO, "clientes_total": int(len(pru)),
        "clientes_riesgo_total": int(pru.BANDERA.sum())}

# =====================================================================================================================
print("5/6 Clientes: muestra por perfil con razones, trayectoria y proyección")
elegidos = []
for pid, g in pru.groupby("ID_PERFIL"):
    top = g.nlargest(args.clientes_top, "PROBABILIDAD")
    resto = g.drop(top.index)
    elegidos += list(top.index) + list(resto.sample(min(args.clientes_azar, len(resto)), random_state=42).index)
sel = pru.loc[elegidos].sort_values("PROBABILIDAD", ascending=False)

import xgboost as xgb  # noqa: E402
contrib = modelo.get_booster().predict(xgb.DMatrix(sel[M.FEATS]), pred_contribs=True)[:, :-1]
medianas = pru[M.FEATS].median()

# Trayectoria: se sigue al cliente hacia atrás por su KEY (enlace aproximado: no hay ID de cliente).
cols_t = ["KEY", "KEY_DUP", "ID_PERFIL", "AVANCE_CUO_TOT", "SOW_ENT", "SALCAP_TOT_RCC", "NROENT_TOT_RCC", "MTOUSO_TARJETA_RCC", "TARGET"]
orden_meses = sorted(df.FECHA.unique())          # may–ago + corte de septiembre (prueba)
por_mes = {m: df[(df.FECHA == m) & ~df.KEY_DUP][cols_t].drop_duplicates("KEY").set_index("KEY") for m in orden_meses}


def punto(fila, mes, desembolso):
    return {"mes": MES_CORTO[mes[5:7]], "perfil": fila.ID_PERFIL, "avance_pago": fila.AVANCE_CUO_TOT,
            "pct_deuda_banco": fila.SOW_ENT, "deuda_sistema": fila.SALCAP_TOT_RCC, "n_entidades": fila.NROENT_TOT_RCC,
            "uso_tarjetas": fila.MTOUSO_TARJETA_RCC, "desembolso": desembolso}


clientes = []
for j, (idx, r) in enumerate(sel.iterrows()):
    pid, prob = r.ID_PERFIL, float(r.PROBABILIDAD)
    tray = []
    if not r.KEY_DUP:
        previo = None
        for mes in reversed(orden_meses):                # sep, ago, jul, jun, may mientras siga enlazado
            if r.KEY not in por_mes[mes].index:
                break
            fila = por_mes[mes].loc[r.KEY]
            tray.append((mes, fila))
        tray = tray[::-1]
    puntos = []
    for k, (mes, fila) in enumerate(tray):
        # "Desembolsó ese mes" = TARGET del corte anterior (desembolso durante el mes de este corte).
        des = bool(tray[k - 1][1].TARGET == 1) if k > 0 and pd.notna(tray[k - 1][1].TARGET) else False
        puntos.append(punto(fila, mes, des))
    seguidos = len(puntos)
    c = pd.Series(contrib[j], index=M.FEATS).sort_values(ascending=False)
    razones = [TEXTO_VAR[v][0 if (pd.notna(r[v]) and r[v] >= medianas[v]) else 1] for v in c.index[:3] if c[v] > 0]
    cuotas = r.CUOTAS_RESTANTES_APROX
    fin = None
    if pd.notna(cuotas) and cuotas >= 0:
        m_fin = 9 + int(round(cuotas))                    # meses desde octubre 2025 (mes 9 en base 0)
        fin = f"{MESES_ES[m_fin % 12]} {2025 + m_fin // 12} · ~{int(round(cuotas))} meses"
    perfil = por_id[pid]
    sow = float(r.SOW_ENT) / 100 if pd.notna(r.SOW_ENT) else 0.5
    medio = (perfil["rango"][1] - perfil["rango"][0]) / 2
    col = perfil["columna"]
    clientes.append({
        "id": f"C-{j + 1:05d}", "perfil": pid, "prob_octubre": prob, "rango": [max(0, prob - medio), min(1, prob + medio)],
        "razones": razones or ["Comportamiento similar al promedio de su perfil"],
        "alerta": perfil["alerta"], "bandera_riesgo": bool(r.BANDERA),
        "confianza_seguimiento": "alta" if seguidos >= 5 else "media" if seguidos >= 3 else "baja",
        "meses_seguidos": seguidos, "fin_estimado_credito": fin, "accion": perfil["accion"],
        "nivel_contacto": 1 if prob >= 0.30 else 2 if prob >= 0.15 else 3,
        "trayectoria": puntos,
        # Supuesto: si desembolsa, el nuevo crédito se reparte según dónde tiene hoy su deuda (SOW). Un desembolso
        # reinicia el avance (<25%); fuera, baja su % de deuda aquí; en el banco, sube.
        "proyeccion": {"fuera": {"perfil": f"P{max(0, col - 1) + 1:02d}", "prob": prob * (1 - sow)},
                       "banco": {"perfil": f"P{min(4, col + 1) + 1:02d}", "prob": prob * sow},
                       "no_desembolsa": {"prob": 1 - prob}},
    })

# =====================================================================================================================
print("6/6 Validación y escritura")
validacion = {
    "descripcion": "Probamos el método prediciendo los desembolsos de septiembre con lo que se sabía a fines de agosto",
    "perfiles": [{"id": pid, "real": float(ultimo.real[pid]), "estimado": float(ultimo.estimado[pid]),
                  "error": float(abs(ultimo.estimado[pid] - ultimo.real[pid]))} for pid in PERFILES],
    "error_medio_global": float((ultimo.estimado - ultimo.real).abs().mean()),
    "calibracion": calibracion,
    "folds": val_oficial.to_dict(orient="records"),
    "nota": "Backtest corte julio → corte agosto con el nivel real del mes (B-19, %d semillas)." % args.semillas_validacion,
}
guardar("perfiles.json", perfiles)
guardar("clientes.json", clientes)
guardar("validacion.json", validacion)
guardar("base_por_perfil.json", base_por_perfil)
guardar("modelo_meta.json", meta)
shutil.copy(ENTREGA / "requirements.txt", SALIDA / "requirements.txt")
print(f"  {'modelo_b.pkl':24s} {(SALIDA / 'modelo_b.pkl').stat().st_size / 1024:8.1f} KB")

(SALIDA / "LEEME_B19.md").write_text(f"""# Datos reales del Radar · Modelo B-19

Generados con `python scripts/exportar_b19.py --entrega <ruta>/entrega_b19 --salida data`.

| Archivo | Origen |
|---|---|
| perfiles.json | Tasa oficial de B-19 (envío nivel 19.9%), clientes de septiembre, histórico real por corte (may–ago), drivers = familias SHAP por perfil, flujos ago→sep por enlace de clientes |
| clientes.json | Muestra: {args.clientes_top} clientes de mayor probabilidad + {args.clientes_azar} al azar por perfil (probabilidad oficial de B-19). IDs anonimizados C-00001… |
| validacion.json | Backtest por perfil corte julio → agosto (nivel real), calibración por deciles y los 3 folds oficiales |
| base_por_perfil.json | Mediana de las 19 variables por perfil en el corte de septiembre (cliente típico) |
| modelo_meta.json | Orden de las 19 variables, sliders, rangos (p1–p99) y nombres de negocio |
| modelo_b.json | El mismo modelo en formato portable de XGBoost: es el que carga el backend (xgboost ≥ 3.2, sin scikit-learn) |
| modelo_b.pkl | XGBClassifier B-19, semilla 42 (las tasas oficiales promedian 10 semillas) |
| requirements.txt | Versiones exactas para cargar el .pkl (`pip install -r data/requirements.txt`) |

## Supuestos (editables en el script)
- **Alertas:** reglas de la sección Alertas con los umbrales por defecto (tasa ≥ {U['fuga_tasa']:.0%}, k = {U['cambio_k']:g}, ≥ {U['min_clientes']} clientes, rango ≤ {U['max_rango'] * 100:.0f} pp).
- **Rango por perfil:** ± el mayor entre el error típico del método en ese perfil (backtests may→jun y jul→ago) y el ruido binomial (1.96·√(p(1−p)/n)).
- **Bandera de riesgo:** alerta oficial de B-19 (deuda total > 24 ingresos mensuales); perfil con bandera si su proporción es ≥ 1.5 × la del total. `niveles` cuenta a todos los clientes de septiembre por probabilidad (alta ≥ 30%, media ≥ 15%).
- **Trayectoria:** el cliente se sigue entre meses por su clave de enlace (≈84% de enlace; no hay ID de cliente). "Desembolsó ese mes" = TARGET del corte anterior.
- **Proyección del salto:** un desembolso reinicia el avance (<25%); se reparte entre "otra entidad" y "este banco" según el % de su deuda que hoy está en el banco.
- **Prioridad de contacto:** nivel 1 si probabilidad ≥ 30%, nivel 2 si ≥ 15%, nivel 3 si menor.
""", encoding="utf-8", newline="\n")
print("Listo →", SALIDA)
