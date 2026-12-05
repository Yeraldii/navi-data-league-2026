"""
Selección de variables del Modelo B (ganador) — Data League 2026 · Reto 2 · Equipo Navi.

Misma receta que paquete_navi/envio_B_y_C.py (B): XGBoost con hiperparámetros Optuna, mezcla 50/50 en logit con la
tabla histórica, nivel real en validación. Lo ÚNICO que cambia es la lista de variables.

Validación (la de siempre en experimentos.md): entrenar con los meses previos y predecir el siguiente.
  may→jun y jul→ago = "normales" (objetivo);  jun→jul = shock de julio (control de robustez).
Métrica: MAE de la tasa por perfil (20 perfiles) con alfa 0.5 y nivel real.  Además Gini a nivel cliente.

Uso:  python seleccion.py --semillas 42,43,44 [--candidatos B46,TOP16,...] [--tag ronda1]
"""
import argparse
import sys
import time
import warnings
from pathlib import Path

import numpy as np
import pandas as pd
import xgboost as xgb
from scipy.cluster.hierarchy import fcluster, linkage
from scipy.spatial.distance import squareform
from sklearn.metrics import roc_auc_score

warnings.filterwarnings("ignore")
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

AQUI = Path(__file__).resolve().parent
RAIZ = AQUI.parent
SAL = AQUI / "salida"
SAL.mkdir(exist_ok=True)

P = {'w_julio': 0.06608691459110268, 'decay': 0.9622431980853209, 'learning_rate': 0.08795875458404717,
     'n_estimators': 1249, 'max_depth': 4, 'min_child_weight': 278.82647707854187, 'subsample': 0.9186802498950372,
     'colsample_bytree': 0.307476108578867, 'reg_alpha': 0.0010008700273333275, 'reg_lambda': 10.03835239431377,
     'gamma': 4.962368475537421, 'max_bin': 128}
V45 = ['PROM_INC_RCC_ULT60M', 'MTOUSO_TARJETA_RCC', 'NROENT_DIR_CONSUMO_RCC_3M', 'INGRESO', 'SALCAP_TOT_RCC', 'EDAD',
       'ANTIGUEDAD_SF', 'CONSUMO_DEUDA', 'MESES_VIG_CREORI_MIN', 'NRO_DESEMBOLSOS_ENT_ULT60M', 'MONTO_DESEMBOLSADO_ENT',
       'TICKET_INGRESO', 'ANTIGUEDAD_PRIMER_DESEM_ENT', 'TASA_MAXIMA_ACTUAL_ENT', 'CUOTAS_RESTANTES_APROX',
       'SALDO_CONVENIO_PROM_RCC_ULT12M', 'NROENT_TOT_RCC', 'AVANCE_MONTO_MAX', 'SALDO_BANCO_DEUDA', 'ESTADO_CIVIL',
       'NRO_MESES_ACTIVO_ENT_ULT60M', 'RATIOSALDO_RCC_3M', 'SALDO_CONSUMO_PROM_RCC_ULT3M', 'SALDO_STDDEV_ENT_ULT6M',
       'TASA_MAX_ENT', 'EMPAREJADO', 'PEOR_ATRASO_RCC', 'SALDO_CMAC_ENTRE_SALDOTOT_3M', 'DELTA_SALCAP_TOT_RCC',
       'DIST_SOW_BORDE', 'POS_SOW_CELDA', 'SALDO_COEF_VAR_ENT_ULTTOTAL', 'TIPO_VIVIENDA', 'GENERO_M',
       'PLAZO_MESES_MIN_ORI', 'NIVEL_EDUCATIVO', 'NRO_CREDITOS_ACTUAL_ENT', 'DELTA_NROENT_TOT_RCC', 'POS_AVANCE_CELDA',
       'DELTA_NRO_DESEMBOLSOS_ENT_ULT60M', 'FIN_CREDITO_3M', 'PEOR_CALIF_ORD', 'CAMBIO_PERFIL',
       'SALDO_COEF_VAR_ENT_ULT6M', 'NROENT_USO_TARJ_RCC']
B46 = V45 + ["T_PREV"]
PERFILES = [f"P{i:02d}" for i in range(1, 21)]

# Lista curada por familias de negocio (decidida antes de ver la validación; 19 variables)
CURADA = [
    # 1. Comportamiento reciente
    "T_PREV", "DELTA_NROENT_TOT_RCC",
    # 2. Apetito de crédito (historia)
    "PROM_INC_RCC_ULT60M", "NRO_DESEMBOLSOS_ENT_ULT60M", "MONTO_DESEMBOLSADO_ENT",
    # 3. Multibancarización y tarjetas
    "NROENT_DIR_CONSUMO_RCC_3M", "NROENT_USO_TARJ_RCC", "MTOUSO_TARJETA_RCC",
    # 4. Deuda y capacidad
    "SALCAP_TOT_RCC", "INGRESO", "SALDO_CONVENIO_PROM_RCC_ULT12M", "CONSUMO_DEUDA",
    # 5. Momento del crédito
    "CUOTAS_RESTANTES_APROX", "AVANCE_MONTO_MAX", "MESES_VIG_CREORI_MIN",
    # 6. Relación con el banco
    "NRO_MESES_ACTIVO_ENT_ULT60M", "ANTIGUEDAD_SF",
    # 7. Perfil y riesgo
    "EDAD", "PEOR_ATRASO_RCC",
]

ap = argparse.ArgumentParser()
ap.add_argument("--semillas", default="42,43,44")
ap.add_argument("--candidatos", default=None, help="lista separada por comas; por defecto todos")
ap.add_argument("--tag", default="ronda1")
args = ap.parse_args()
SEMILLAS = [int(s) for s in args.semillas.split(",")]

df = pd.read_parquet(RAIZ / "paquete_navi" / "datos_procesados" / "procesado.parquet")
MESES = sorted(df.FECHA.unique())
ent = df[df.ES_TEST == 0]
meses_ent = sorted(ent.FECHA.unique())

# ---------------------------------------------------------------- ranking SHAP (modelo B completo) y redundancia
imp = pd.read_csv(RAIZ / "shap_perfiles" / "salida" / "importancia_global.csv", index_col=0).iloc[:, 0]
rank = list(imp.sort_values(ascending=False).index)
num = [c for c in B46 if pd.api.types.is_numeric_dtype(ent[c])]
muestra = ent.sample(60000, random_state=0)
rho = muestra[num].rank().corr().abs().fillna(0)
rho.round(3).to_csv(SAL / "correlacion_spearman.csv")
# grupos de variables redundantes (|rho| >= 0.7)
dist = 1 - rho.values
np.fill_diagonal(dist, 0)
grupos = fcluster(linkage(squareform(dist, checks=False), "average"), t=0.3, criterion="distance")
tab_grupos = pd.DataFrame({"variable": num, "grupo": grupos, "abs_shap": imp.reindex(num).values})
tab_grupos.sort_values(["grupo", "abs_shap"], ascending=[True, False]).to_csv(SAL / "grupos_redundancia.csv", index=False)


def dedup(k, umbral=0.7):
    sel = []
    for v in rank:
        if v in num and any(rho.loc[v, s] >= umbral for s in sel if s in num):
            continue
        sel.append(v)
        if len(sel) == k:
            break
    return sel


CANDIDATOS = {"B46": B46,
              "TOP14": rank[:14], "TOP16": rank[:16], "TOP18": rank[:18], "TOP20": rank[:20],
              "DEDUP14": dedup(14), "DEDUP16": dedup(16), "DEDUP18": dedup(18), "DEDUP20": dedup(20),
              "CURADA19": CURADA}
# Ronda 2 (tras ver ronda 1): DEDUP16 falla may→jun y CURADA19 falla el shock → combinar ejes fila (AVANCE, MESES_VIG)
# y columna (DIST_SOW_BORDE)
D16 = CANDIDATOS["DEDUP16"]
CANDIDATOS.update({
    "D16+AV": D16 + ["AVANCE_MONTO_MAX"],
    "D16+AV+MV": D16 + ["AVANCE_MONTO_MAX", "MESES_VIG_CREORI_MIN"],
    "D16+AV+MV+CD+ED": D16 + ["AVANCE_MONTO_MAX", "MESES_VIG_CREORI_MIN", "CONSUMO_DEUDA", "EDAD"],
    "CUR+SOW": CURADA + ["DIST_SOW_BORDE"],
    "CUR-ATR+SOW": [v for v in CURADA if v != "PEOR_ATRASO_RCC"] + ["DIST_SOW_BORDE"],
})
# Ronda INGRESO (2026-12-05): ¿ingreso en soles o apalancamiento (deuda total / ingreso)?
B20 = CANDIDATOS["D16+AV+MV+CD+ED"]
CANDIDATOS.update({
    "B20": B20,
    "B20_APAL": [("DEUDA_INGRESO" if v == "INGRESO" else v) for v in B20],
    "B20_SIN_ING": [v for v in B20 if v != "INGRESO"],
})
pd.Series({k: ", ".join(v) for k, v in CANDIDATOS.items()}).to_csv(SAL / "candidatos.csv", header=["variables"])
elegidos = list(CANDIDATOS) if args.candidatos is None else args.candidatos.split(",")


# ---------------------------------------------------------------- receta B
def logit(p):
    p = np.clip(np.asarray(p, float), 1e-6, 1 - 1e-6)
    return np.log(p / (1 - p))


def expit(x):
    return 1 / (1 + np.exp(-np.asarray(x, float)))


def desplazar(p, obj, pesos=None):
    lp = logit(p)
    w = np.ones(len(lp)) / len(lp) if pesos is None else np.asarray(pesos, float) / np.sum(pesos)
    a, b = -10.0, 10.0
    for _ in range(80):
        c = (a + b) / 2
        a, b = (c, b) if (w * expit(lp + c)).sum() < obj else (a, c)
    return expit(lp + (a + b) / 2)


def por_perfil(p, s):
    return pd.Series(np.asarray(p, float), index=s.index).groupby(s.values).mean().reindex(PERFILES)


def estructura_media(trn):
    r = trn.pivot_table(index="ID_PERFIL", columns="FECHA", values="TARGET", aggfunc="mean").reindex(PERFILES)
    g = trn.groupby("FECHA")["TARGET"].mean()[r.columns]
    return pd.Series((logit(r.values) - logit(g.values)[None, :]).mean(axis=1), index=PERFILES)


def combinar(est, n, nivel):
    return pd.Series(desplazar(expit(est.values), nivel, pesos=n.values), index=PERFILES)


def tasa_por_perfil(p, trn, obj, nivel, alfa=0.5):
    n = obj.ID_PERFIL.value_counts().reindex(PERFILES)
    modelo = por_perfil(desplazar(p, nivel), obj.ID_PERFIL)
    base = combinar(estructura_media(trn), n, nivel)
    mz = pd.Series(alfa * logit(modelo.values) + (1 - alfa) * logit(base.values), index=PERFILES)
    return combinar(mz, n, nivel)


def entrenar(trn, val, feats, seed, colsample=None):
    p = dict(P); wj, dc = p.pop("w_julio"), p.pop("decay")
    if colsample is not None:
        p["colsample_bytree"] = colsample
    w = dc ** (trn.MES_IDX.max() - trn.MES_IDX).values.astype(float)
    w = np.where(trn.FECHA.values == MESES[2], w * wj, w)
    m = xgb.XGBClassifier(**p, tree_method="hist", enable_categorical=True, random_state=seed, n_jobs=-1,
                          eval_metric="logloss")
    m.fit(trn[feats], trn.TARGET, sample_weight=w)
    return m.predict_proba(val[feats])[:, 1]


# ---------------------------------------------------------------- validación
archivo = SAL / f"resultados_{args.tag}.csv"
filas = pd.read_csv(archivo).to_dict("records") if archivo.exists() else []
hechos = {f["candidato"] for f in filas}
t0 = time.time()
print(f"Semillas {SEMILLAS} | candidatos {elegidos}", flush=True)
for nombre in elegidos:
    if nombre in hechos:
        continue
    base_nombre, _, cs = nombre.partition("@")   # "LISTA@0.7" = misma lista con colsample_bytree 0.7
    feats = CANDIDATOS[base_nombre]
    cs = float(cs) if cs else None
    fila = {"candidato": nombre, "n_vars": len(feats)}
    for i in range(1, len(meses_ent)):
        trn, val = ent[ent.FECHA.isin(meses_ent[:i])], ent[ent.FECHA == meses_ent[i]]
        p = expit(np.mean([logit(entrenar(trn, val, feats, s, cs)) for s in SEMILLAS], axis=0))
        real = val.groupby("ID_PERFIL")["TARGET"].mean().reindex(PERFILES)
        etiqueta = f"{meses_ent[i - 1][5:7]}→{meses_ent[i][5:7]}"
        fila[f"MAE_{etiqueta}"] = float((tasa_por_perfil(p, trn, val, val.TARGET.mean()) - real).abs().mean())
        fila[f"gini_{etiqueta}"] = 2 * roc_auc_score(val.TARGET, p) - 1
    fila["normales"] = (fila["MAE_05→06"] + fila["MAE_07→08"]) / 2
    fila["shock"] = fila["MAE_06→07"]
    fila["gini_prom"] = np.mean([fila[k] for k in fila if k.startswith("gini_")])
    filas.append(fila)
    pd.DataFrame(filas).to_csv(archivo, index=False)
    print(f"  {nombre:9s} ({len(feats):2d} vars): normales {fila['normales']:.5f} | may→jun {fila['MAE_05→06']:.5f} | "
          f"jul→ago {fila['MAE_07→08']:.5f} | shock {fila['shock']:.5f} | Gini {fila['gini_prom']:.4f} | "
          f"{round(time.time() - t0)} s", flush=True)

res = pd.DataFrame(filas)
if "B46" in set(res.candidato):
    base = res.set_index("candidato").loc["B46"]
    res["Δnormales_vs_B"] = res["normales"] - base["normales"]
    res["Δshock_vs_B"] = res["shock"] - base["shock"]
res.to_csv(archivo, index=False)
pd.set_option("display.width", 250)
print("\n", res.round(5).to_string(index=False))
