"""
Data League 2026 · Reto 2 · Equipo Navi — Modelo B-19 (de los CSV crudos a la tasa por perfil)

B-19 = el modelo B que ganó el 1er puesto del ranking privado, con 19 variables agrupadas en 7 familias de negocio
(en lugar de 46). Validación temporal: rinde igual que B (ver README, sección "Comprobaciones").
El ingreso declarado NO entra al modelo (validación: quitarlo no cambia el error); el apalancamiento
(deuda / ingreso) se entrega por cliente como regla de crédito responsable, fuera del modelo.

Uso:
    python modelo_b19.py --datos ./data --salida ./salida
    python modelo_b19.py --datos ./data --salida ./salida --sin-validacion          # solo la predicción
    python modelo_b19.py --datos ./otro_mes --salida ./salida_otro_mes --nivel 0.21  # otro mes, nivel indicado

Receta (fija; hiperparámetros encontrados con Optuna, prueba 236 del estudio original):
    · XGBoost por cliente con 19 variables; meses antiguos pesan menos (decay) y el mes atípico (julio 2025) casi nada.
    · Tasa por perfil = ESTRUCTURA × NIVEL.
        Estructura = 50% modelo (promedio de clientes del perfil) + 50% tabla histórica del perfil, en logit.
        Nivel = 19.9% si se predice octubre 2025 (corte 2025-09-30); en cualquier otro mes, PCC automático
                (promedio de las probabilidades del modelo), o el valor que se pase con --nivel.
"""
import argparse
import hashlib
import json
import platform
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
import sklearn
import xgboost as xgb
from sklearn.metrics import roc_auc_score

from preprocesamiento import PERFILES, preparar

# ---------------------------------------------------------------------------------------------------------------------
# Variables: 19 en 7 familias (sin ingreso declarado; ver README)
# ---------------------------------------------------------------------------------------------------------------------
FAMILIAS = {
    "1. Movimiento reciente": ["T_PREV", "DELTA_NROENT_TOT_RCC", "DELTA_SALCAP_TOT_RCC", "RATIOSALDO_RCC_3M"],
    "2. Apetito de crédito (historia)": ["PROM_INC_RCC_ULT60M", "NRO_DESEMBOLSOS_ENT_ULT60M", "MONTO_DESEMBOLSADO_ENT"],
    "3. Multibancarización y tarjetas": ["NROENT_DIR_CONSUMO_RCC_3M", "MTOUSO_TARJETA_RCC"],
    "4. Deuda": ["SALCAP_TOT_RCC", "CONSUMO_DEUDA", "SALDO_CONVENIO_PROM_RCC_ULT12M"],
    "5. Momento del crédito": ["CUOTAS_RESTANTES_APROX", "AVANCE_MONTO_MAX", "MESES_VIG_CREORI_MIN"],
    "6. Relación con el banco": ["NRO_MESES_ACTIVO_ENT_ULT60M", "DIST_SOW_BORDE"],
    "7. Perfil del cliente": ["EDAD", "ANTIGUEDAD_SF"],
}
DESCRIPCION = {
    "T_PREV": "Sacó un crédito en el sistema durante el mes del corte (1/0)",
    "DELTA_NROENT_TOT_RCC": "Cambio en el n.º de entidades con deuda vs. el mes anterior",
    "DELTA_SALCAP_TOT_RCC": "Cambio de la deuda total en el sistema vs. el mes anterior (S/)",
    "RATIOSALDO_RCC_3M": "Variación del saldo en el sistema en los últimos 3 meses",
    "PROM_INC_RCC_ULT60M": "Incremento promedio de deuda en el sistema, últimos 60 meses",
    "NRO_DESEMBOLSOS_ENT_ULT60M": "N.º de desembolsos en el banco, últimos 60 meses",
    "MONTO_DESEMBOLSADO_ENT": "Monto total desembolsado por el banco (S/)",
    "NROENT_DIR_CONSUMO_RCC_3M": "N.º de entidades con deuda de consumo, últimos 3 meses",
    "MTOUSO_TARJETA_RCC": "Monto usado de tarjetas de crédito en el sistema (S/)",
    "SALCAP_TOT_RCC": "Deuda total en el sistema financiero (S/)",
    "INGRESO": "Ingreso mensual declarado (S/)",
    "DEUDA_INGRESO": "Apalancamiento: deuda total en el sistema / ingreso mensual declarado",
    "CONSUMO_DEUDA": "Proporción de la deuda que es de consumo",
    "SALDO_CONVENIO_PROM_RCC_ULT12M": "Saldo promedio de créditos por convenio, últimos 12 meses (S/)",
    "CUOTAS_RESTANTES_APROX": "Cuotas que le faltan pagar del crédito vigente (aprox.)",
    "AVANCE_MONTO_MAX": "% del monto del crédito ya amortizado",
    "MESES_VIG_CREORI_MIN": "Meses de vigencia del crédito original",
    "NRO_MESES_ACTIVO_ENT_ULT60M": "Meses con crédito activo en el banco, últimos 60",
    "DIST_SOW_BORDE": "Cercanía a cambiar de columna (puntos de % de deuda al borde de su celda)",
    "EDAD": "Edad (años)",
    "ANTIGUEDAD_SF": "Antigüedad en el sistema financiero (meses)",
}
FEATS = [v for vs in FAMILIAS.values() for v in vs]
FAMILIA_DE = {v: f for f, vs in FAMILIAS.items() for v in vs}

SEMILLA = 42
PARAMS = {"w_julio": 0.06608691459110268, "decay": 0.9622431980853209, "learning_rate": 0.08795875458404717,
          "n_estimators": 1249, "max_depth": 4, "min_child_weight": 278.82647707854187, "subsample": 0.9186802498950372,
          "colsample_bytree": 0.70,   # B usaba 0.31 con 46 variables (~14 por árbol); aquí 0.70 (~13 por árbol)
          "reg_alpha": 0.0010008700273333275, "reg_lambda": 10.03835239431377, "gamma": 4.962368475537421,
          "max_bin": 128}
ALFA = 0.5
MES_ATIPICO = "2025-07"
CORTE_OCTUBRE = "2025-09-30"
NIVEL_OCTUBRE = 0.199
UMBRAL_APALANCAMIENTO = 24   # deuda total > 24 ingresos mensuales (percentil 90; ~2 años de ingreso) → alerta. SUPUESTO editable


# ---------------------------------------------------------------------------------------------------------------------
# Funciones
# ---------------------------------------------------------------------------------------------------------------------
def logit(p):
    p = np.clip(np.asarray(p, float), 1e-6, 1 - 1e-6)
    return np.log(p / (1 - p))


def expit(x):
    return 1 / (1 + np.exp(-np.asarray(x, float)))


def desplazar(p, objetivo, pesos=None):
    """Mueve las probabilidades en logit (conserva el orden) hasta que su promedio (ponderado) sea `objetivo`."""
    lp = logit(p)
    w = np.ones(len(lp)) / len(lp) if pesos is None else np.asarray(pesos, float) / np.sum(pesos)
    a, b = -10.0, 10.0
    for _ in range(80):
        c = (a + b) / 2
        a, b = (c, b) if (w * expit(lp + c)).sum() < objetivo else (a, c)
    return expit(lp + (a + b) / 2)


def por_perfil(p, perfiles):
    return pd.Series(np.asarray(p, float), index=perfiles.index).groupby(perfiles.values).mean().reindex(PERFILES)


def tabla_historica(trn):
    """Distancia promedio (logit) de cada perfil a la tasa general de cada mes de entrenamiento."""
    r = trn.pivot_table(index="ID_PERFIL", columns="FECHA", values="TARGET", aggfunc="mean").reindex(PERFILES)
    g = trn.groupby("FECHA")["TARGET"].mean()[r.columns]
    return pd.Series((logit(r.values) - logit(g.values)[None, :]).mean(axis=1), index=PERFILES)


def combinar(est, n, nivel):
    return pd.Series(desplazar(expit(est.values), nivel, pesos=n.values), index=PERFILES)


def tasa_por_perfil(p, trn, obj, nivel):
    n = obj.ID_PERFIL.value_counts().reindex(PERFILES).fillna(0)
    modelo = por_perfil(desplazar(p, nivel), obj.ID_PERFIL)
    base = combinar(tabla_historica(trn), n, nivel)
    mezcla = pd.Series(ALFA * logit(modelo.values) + (1 - ALFA) * logit(base.values), index=PERFILES)
    return combinar(mezcla, n, nivel)


def pesos_mes(trn):
    w = PARAMS["decay"] ** (trn.MES_IDX.max() - trn.MES_IDX).values.astype(float)
    return np.where(trn.FECHA.str[:7].values == MES_ATIPICO, w * PARAMS["w_julio"], w)


def ajustar(trn, semilla):
    p = {k: v for k, v in PARAMS.items() if k not in ("w_julio", "decay")}
    m = xgb.XGBClassifier(**p, tree_method="hist", device="cpu", enable_categorical=True, random_state=semilla,
                          n_jobs=-1, eval_metric="logloss")
    m.fit(trn[FEATS], trn.TARGET, sample_weight=pesos_mes(trn))
    return m


def predecir(trn, obj, semillas, devolver_modelos=False):
    """Promedio en logit de varias semillas (el resultado no depende del azar de una sola)."""
    modelos = [ajustar(trn, SEMILLA + s) for s in range(semillas)]
    p = expit(np.mean([logit(m.predict_proba(obj[FEATS])[:, 1]) for m in modelos], axis=0))
    return (p, modelos) if devolver_modelos else p


def psi(a, b, bins=10):
    """Population Stability Index de b respecto de a (deciles de a; los vacíos son una categoría aparte)."""
    a, b = pd.Series(a).astype(float), pd.Series(b).astype(float)
    cortes = np.unique(np.nanquantile(a, np.linspace(0, 1, bins + 1))) if a.notna().any() else np.array([0.0])
    cortes = np.concatenate([[-np.inf], cortes[1:-1], [np.inf]]) if len(cortes) > 2 else np.array([-np.inf, np.inf])
    fa = pd.cut(a, cortes).value_counts(normalize=True, sort=False).values * (1 - a.isna().mean())
    fb = pd.cut(b, cortes).value_counts(normalize=True, sort=False).values * (1 - b.isna().mean())
    fa, fb = np.clip(np.append(fa, a.isna().mean()), 1e-4, None), np.clip(np.append(fb, b.isna().mean()), 1e-4, None)
    return float(((fb - fa) * np.log(fb / fa)).sum())


# ---------------------------------------------------------------------------------------------------------------------
# Programa
# ---------------------------------------------------------------------------------------------------------------------
def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description="Modelo B-19 · Data League 2026 · Reto 2 (equipo Navi)")
    ap.add_argument("--datos", default="./data", help="carpeta con entrenamiento.csv, prueba.csv (y opcionales "
                                                      "plantilla_envio_reto2.csv, mapa_perfiles_reto2.csv)")
    ap.add_argument("--salida", default="./salida")
    ap.add_argument("--semillas", type=int, default=10, help="semillas promediadas en la predicción final")
    ap.add_argument("--semillas-validacion", type=int, default=3)
    ap.add_argument("--sin-validacion", action="store_true")
    ap.add_argument("--nivel", type=float, default=None, help="tasa general del mes a predecir (ej. 0.20)")
    ap.add_argument("--muestra", type=float, default=None, help="fracción de filas para una prueba rápida (ej. 0.1)")
    args = ap.parse_args()

    t0 = time.time()
    np.random.seed(SEMILLA)
    datos, salida = Path(args.datos), Path(args.salida)
    salida.mkdir(parents=True, exist_ok=True)
    libs = {"python": platform.python_version(), "numpy": np.__version__, "pandas": pd.__version__,
            "xgboost": xgb.__version__, "scikit-learn": sklearn.__version__}
    print(f"Modelo B-19 | {len(FEATS)} variables en {len(FAMILIAS)} familias | CPU | librerías {libs}", flush=True)

    df = preparar(datos, muestra=args.muestra)
    faltan = [v for v in FEATS if v not in df.columns]
    assert not faltan, f"Faltan variables: {faltan}"
    ent, prueba = df[df.ES_TEST == 0], df[df.ES_TEST == 1]
    assert "TARGET" not in prueba.columns or prueba["TARGET"].isna().all(), "La prueba no debe traer TARGET"
    meses = sorted(ent.FECHA.unique())

    # 1) Validación temporal: entrena con los meses anteriores y predice el siguiente
    if not args.sin_validacion and len(meses) >= 2:
        filas = []
        for i in range(1, len(meses)):
            trn, val = ent[ent.FECHA.isin(meses[:i])], ent[ent.FECHA == meses[i]]
            p = predecir(trn, val, args.semillas_validacion)
            real = val.groupby("ID_PERFIL")["TARGET"].mean().reindex(PERFILES)
            f = {"validación": f"{meses[i - 1][:7]}→{meses[i][:7]}", "gini": 2 * roc_auc_score(val.TARGET, p) - 1,
                 "nivel_real": val.TARGET.mean(), "nivel_PCC": p.mean(),
                 "MAE_nivel_real": float((tasa_por_perfil(p, trn, val, val.TARGET.mean()) - real).abs().mean()),
                 "MAE_nivel_PCC": float((tasa_por_perfil(p, trn, val, p.mean()) - real).abs().mean())}
            filas.append(f)
            print(f"  validación {f['validación']}: MAE {f['MAE_nivel_real']:.5f} (nivel real) | "
                  f"{f['MAE_nivel_PCC']:.5f} (nivel PCC) | Gini {f['gini']:.3f} | {round(time.time() - t0)} s", flush=True)
        pd.DataFrame(filas).to_csv(salida / "validacion_temporal.csv", index=False)

    # 2) Predicción del mes objetivo
    p_obj, modelos = predecir(ent, prueba, args.semillas, devolver_modelos=True)
    corte = prueba.FECHA.iloc[0]
    nivel_pcc = float(p_obj.mean())
    if args.nivel is not None:
        nivel, fuente = args.nivel, "indicado con --nivel"
    elif corte == CORTE_OCTUBRE:
        nivel, fuente = NIVEL_OCTUBRE, "fijo de octubre 2025 (ver README)"
    else:
        nivel, fuente = nivel_pcc, "PCC automático"
    print(f"Corte de prueba {corte} | nivel PCC {nivel_pcc:.4f} | nivel usado {nivel:.4f} ({fuente})", flush=True)
    pred = tasa_por_perfil(p_obj, ent, prueba, nivel)

    plantilla = datos / "plantilla_envio_reto2.csv"
    ids = pd.read_csv(plantilla)["ID_PERFIL"] if plantilla.exists() else pd.Series(PERFILES, name="ID_PERFIL")
    envio = pd.DataFrame({"ID_PERFIL": ids, "TASA_ESTIMADA": ids.map(pred).round(6)})
    assert list(envio.columns) == ["ID_PERFIL", "TASA_ESTIMADA"] and len(envio) == 20
    assert envio.TASA_ESTIMADA.between(0, 1).all() and envio.TASA_ESTIMADA.notna().all()
    nombre = f"envio_B19_nivel{nivel * 100:.1f}.csv"
    envio.to_csv(salida / nombre, index=False)

    # 3) Probabilidad por cliente (para la lista priorizada / Reto 1)
    #    + apalancamiento (deuda total / ingreso declarado): NO entra al modelo; es la regla de crédito responsable.
    apal = prueba["DEUDA_INGRESO"]
    pd.DataFrame({"ID_REGISTRO": prueba.ID_REGISTRO.values, "ID_PERFIL": prueba.ID_PERFIL.values,
                  "PROBABILIDAD": desplazar(p_obj, nivel).round(6),
                  "APALANCAMIENTO": apal.round(2).values,
                  "ALERTA_SOBREENDEUDAMIENTO": (apal > UMBRAL_APALANCAMIENTO).astype(int).values})         .to_csv(salida / "probabilidad_por_cliente.csv", index=False)

    # 4) Explicación (SHAP exacto de árboles, 3 primeras semillas) y estabilidad (PSI)
    dmat = xgb.DMatrix(prueba[FEATS], enable_categorical=True)
    k = min(3, len(modelos))
    shap = sum(m.get_booster().predict(dmat, pred_contribs=True) for m in modelos[:k]) / k
    sh = pd.DataFrame(shap[:, :-1], columns=FEATS, index=prueba.index)
    imp = sh.abs().mean().sort_values(ascending=False)
    tabla_imp = pd.DataFrame({"familia": [FAMILIA_DE[v] for v in imp.index],
                              "descripcion": [DESCRIPCION.get(v, "") for v in imp.index],
                              "abs_shap": imp.values.round(4), "pct": (imp / imp.sum() * 100).values.round(1)},
                             index=imp.index)
    tabla_imp.to_csv(salida / "importancia_variables.csv")
    fam = tabla_imp.groupby("familia")["pct"].sum().sort_values(ascending=False)
    fam.to_csv(salida / "importancia_familias.csv")
    shf = pd.DataFrame({f: sh[vs].sum(axis=1) for f, vs in FAMILIAS.items()})
    (shf.groupby(prueba.ID_PERFIL.values).mean().reindex(PERFILES) - shf.mean()).round(3) \
        .to_csv(salida / "shap_por_perfil_familia.csv")

    ultimo = ent[ent.FECHA == meses[-1]]
    est = pd.DataFrame({"familia": [FAMILIA_DE[v] for v in FEATS],
                        f"PSI_{meses[-1][:7]}_vs_{corte[:7]}": [psi(ultimo[v], prueba[v]) for v in FEATS]}, index=FEATS)
    est["lectura"] = pd.cut(est.iloc[:, 1], [-1, 0.10, 0.25, np.inf], labels=["estable", "vigilar", "inestable"])
    est.round(4).to_csv(salida / "estabilidad_psi.csv")
    p_ult = expit(np.mean([logit(m.predict_proba(ultimo[FEATS])[:, 1]) for m in modelos], axis=0))
    psi_score = psi(p_ult, p_obj)

    huella = hashlib.sha256(envio.to_csv(index=False).encode()).hexdigest()[:16]
    json.dump({"modelo": "B-19", "familias": FAMILIAS, "params": PARAMS, "alfa": ALFA, "semillas": args.semillas,
               "nivel_usado": nivel, "fuente_nivel": fuente, "nivel_pcc": nivel_pcc, "corte": corte,
               "psi_score": psi_score, "huella_envio": huella, "librerias": libs},
              open(salida / "receta.json", "w", encoding="utf-8"), ensure_ascii=False, indent=2)

    n = prueba.ID_PERFIL.value_counts().reindex(PERFILES)
    print(pd.DataFrame({"tasa_estimada_%": (pred * 100).round(2), "clientes": n}).to_string())
    print("\nImportancia por familia (% del |SHAP|):\n" + "\n".join(f"  {k}: {v:.1f}%" for k, v in fam.items()))
    print(f"\nPSI máximo de variables: {est.iloc[:, 1].max():.3f} | PSI del puntaje: {psi_score:.3f}")
    print(f"Guardado: {salida / nombre} | huella {huella} | tiempo total {(time.time() - t0) / 60:.1f} min")


if __name__ == "__main__":
    main()
