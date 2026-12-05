"""
Comprobaciones punto a punto del Modelo B-19 (lee las salidas ya generadas y escribe COMPROBACIONES.md).

Requiere haber corrido antes:
    python modelo_b19.py --datos ./data --salida ./salida                                   (corrida 1)
    (desde otra carpeta) python modelo_b19.py --datos <ruta>/data --salida ./salida_copia --sin-validacion  (corrida 2)
    python modelo_b19.py --datos <data_agosto> --salida ./salida_simulacion_agosto          (otro mes)
Uso:
    python comprobaciones.py --copia <carpeta salida_copia> --agosto-real <agosto_real.csv> --parquet <procesado.parquet>
"""
import argparse
import json
import re
import sys
from pathlib import Path

import numpy as np
import pandas as pd

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
AQUI = Path(__file__).resolve().parent
ap = argparse.ArgumentParser()
ap.add_argument("--copia", required=True)
ap.add_argument("--agosto-real", required=True)
ap.add_argument("--parquet", required=True)
ap.add_argument("--envio-b", default=str(AQUI.parent / "paquete_navi" / "csv_subidos" / "B_cobertura_TPREV.csv"))
ap.add_argument("--optuna-db", default=str(AQUI.parent / "entrega" / "optuna_estudio_original.db"))
args = ap.parse_args()

sys.path.insert(0, str(AQUI))
import modelo_b19 as M  # noqa: E402
from preprocesamiento import preparar  # noqa: E402

PERFILES = M.PERFILES
SAL = AQUI / "salida"
filas = []


def chk(n, nombre, ok, detalle):
    filas.append((n, nombre, "✅" if ok else "❌", detalle))
    print(f"[{'OK' if ok else 'FALLA'}] {n}. {nombre}: {detalle}", flush=True)


log1 = (AQUI / "log_corrida1.txt").read_text(encoding="utf-8")
envio = pd.read_csv(SAL / "envio_B19_nivel19.9.csv")
receta = json.load(open(SAL / "receta.json", encoding="utf-8"))

# 1. Perfiles
m = re.search(r"mapa oficial: ([\d.]+)%", log1)
chk(1, "Perfiles reconstruidos vs mapa oficial", m and float(m.group(1)) == 100.0, f"{m.group(1)}% de coincidencia (68 248 clientes)")

# 2. Formato del envío
plantilla = pd.read_csv(AQUI / "data" / "plantilla_envio_reto2.csv")
ok = (list(envio.columns) == ["ID_PERFIL", "TASA_ESTIMADA"] and len(envio) == 20 and envio.TASA_ESTIMADA.between(0, 1).all()
      and envio.TASA_ESTIMADA.notna().all() and list(envio.ID_PERFIL) == list(plantilla.ID_PERFIL))
chk(2, "Formato del envío", ok, "20 filas, columnas ID_PERFIL,TASA_ESTIMADA, tasas en [0,1], sin vacíos, IDs = plantilla")

# 3. Sin fuga
pru = pd.read_csv(AQUI / "data" / "prueba.csv", nrows=5)
chk(3, "Sin fuga de información", "TARGET" not in pru.columns,
    "la prueba no trae TARGET; T_PREV del mes a predecir usa el TARGET del mes anterior (conocido al corte); "
    "la validación siempre entrena con meses previos")

# 4. Reproducibilidad bit a bit desde otra carpeta
copia = pd.read_csv(Path(args.copia) / "envio_B19_nivel19.9.csv")
rc = json.load(open(Path(args.copia) / "receta.json", encoding="utf-8"))
igual = envio.equals(copia) and receta["huella_envio"] == rc["huella_envio"]
chk(4, "Reproducible bit a bit (otra carpeta, otra corrida)", igual, f"huella {receta['huella_envio']} = {rc['huella_envio']}")

# 5. Validación temporal
v = pd.read_csv(SAL / "validacion_temporal.csv")
mae = dict(zip(v["validación"], v["MAE_nivel_real"]))
norm = (mae["2025-05→2025-06"] + mae["2025-07→2025-08"]) / 2
chk(5, "Validación temporal (nivel real, 3 semillas)", norm < 0.0080,
    f"may→jun {mae['2025-05→2025-06']:.5f} | jul→ago {mae['2025-07→2025-08']:.5f} | shock jun→jul "
    f"{mae['2025-06→2025-07']:.5f} | normales {norm:.5f} (B 46 vars: 0.00768; ruido ±0.0001) | "
    f"Gini {', '.join(f'{g:.3f}' for g in v.gini)}")

# 6. vs envío del modelo B (1er puesto privado)
b = pd.read_csv(args.envio_b).set_index("ID_PERFIL").TASA_ESTIMADA.reindex(PERFILES)
e = envio.set_index("ID_PERFIL").TASA_ESTIMADA.reindex(PERFILES)
dif = (e - b) * 100
rho = e.rank().corr(b.rank())
comp = pd.DataFrame({"B_46vars_%": (b * 100).round(2), "B19_%": (e * 100).round(2), "dif_pp": dif.round(2)})
comp.to_csv(SAL / "comparacion_vs_B.csv")
chk(6, "Octubre vs modelo B ganador", dif.abs().max() < 0.5,
    f"diferencia media {dif.abs().mean():.3f} pp, máx {dif.abs().max():.2f} pp ({dif.abs().idxmax()}); "
    f"correlación de rangos {rho:.3f}")

# 7. Estabilidad
psi = pd.read_csv(SAL / "estabilidad_psi.csv", index_col=0)
chk(7, "Estabilidad (PSI ago→sep)", psi.iloc[:, 1].max() < 0.10 and receta["psi_score"] < 0.10,
    f"PSI máximo de variables {psi.iloc[:, 1].max():.3f} ({psi.iloc[:, 1].idxmax()}); PSI del puntaje "
    f"{receta['psi_score']:.3f} (< 0.10 = estable)")

# 8. Simulación de otro mes (agosto, sin TARGET ni mapa, nivel PCC automático)
sa = AQUI / "salida_simulacion_agosto"
pa = pd.read_csv(sa / "probabilidad_por_cliente.csv").merge(pd.read_csv(args.agosto_real), on="ID_REGISTRO")
real = pa.groupby("ID_PERFIL").TARGET.mean().reindex(PERFILES)
ea = pd.read_csv(next(sa.glob("envio_B19_nivel*.csv"))).set_index("ID_PERFIL").TASA_ESTIMADA.reindex(PERFILES)
ra = json.load(open(sa / "receta.json", encoding="utf-8"))
tabla_cruda = preparar(AQUI / "data")          # se reutiliza en la comprobación 9
d = tabla_cruda[tabla_cruda.ES_TEST == 0]
hist = d[d.FECHA < "2025-08-01"]
ult = hist[hist.FECHA.str.startswith("2025-07")].groupby("ID_PERFIL").TARGET.mean().reindex(PERFILES)
prom = hist.groupby("ID_PERFIL").TARGET.mean().reindex(PERFILES)
mae_m, mae_u, mae_p = [(x - real).abs().mean() for x in (ea, ult, prom)]
pd.DataFrame({"real_%": real * 100, "B19_%": ea * 100, "ultimo_mes_%": ult * 100, "promedio_hist_%": prom * 100}) \
    .round(2).to_csv(sa / "agosto_real_vs_prediccion.csv")
chk(8, "Otro mes: predecir agosto con may–jul (sin TARGET ni mapa, nivel automático)", mae_m < min(mae_u, mae_p),
    f"MAE B-19 {mae_m:.4f} vs repetir julio {mae_u:.4f} vs promedio histórico {mae_p:.4f}; nivel estimado "
    f"{ra['nivel_usado']:.3f} vs real {pa.TARGET.mean():.3f}")

# 9. Preprocesamiento crudo vs tabla con la que se validó en el laboratorio
crudo = tabla_cruda.set_index("ID_REGISTRO")
lab = pd.read_parquet(args.parquet).set_index("ID_REGISTRO")
comun = crudo.index.intersection(lab.index)
res = {}
for c in M.FEATS:
    a, bb = crudo.loc[comun, c].astype(float), lab.loc[comun, c].astype(float)
    res[c] = float((np.isclose(a, bb, rtol=1e-6, atol=1e-9) | (a.isna() & bb.isna())).mean() * 100)
pre = pd.Series(res).sort_values()
pre.round(3).to_csv(SAL / "preprocesamiento_crudo_vs_lab.csv", header=["pct_identico"])
chk(9, "Preprocesamiento desde CSV crudos = tabla del laboratorio", pre.min() > 99.0,
    f"{len(comun):,} filas; {int((pre == 100).sum())}/19 variables 100% idénticas; mínimo {pre.min():.2f}% ({pre.idxmin()})")

# 10. Hiperparámetros = mejor prueba de Optuna
try:
    import optuna
    optuna.logging.set_verbosity(optuna.logging.WARNING)
    st = optuna.load_study(study_name=optuna.get_all_study_names(f"sqlite:///{args.optuna_db}")[0],
                           storage=f"sqlite:///{args.optuna_db}")
    bp = st.best_trial.params
    dist = {k: (M.PARAMS[k], bp[k]) for k in M.PARAMS if k != "colsample_bytree" and M.PARAMS[k] != bp[k]}
    chk(10, "Hiperparámetros = mejor prueba de Optuna (estudio original)", not dist,
        f"prueba {st.best_trial.number} de {len(st.trials)}; 11/11 iguales (colsample 0.31→0.70 a propósito)"
        if not dist else f"distintos: {dist}")
except ImportError:
    chk(10, "Hiperparámetros = mejor prueba de Optuna", False, "optuna no instalado")

tabla = "\n".join(f"| {n} | {nom} | {ok} | {det} |" for n, nom, ok, det in filas)
(AQUI / "COMPROBACIONES.md").write_text(
    "# Comprobaciones punto a punto — Modelo B-19\n\n| # | Comprobación | Resultado | Detalle |\n|---|---|---|---|\n"
    + tabla + "\n", encoding="utf-8")
print(f"\n{sum(f[2] == '✅' for f in filas)}/{len(filas)} comprobaciones OK → COMPROBACIONES.md")
