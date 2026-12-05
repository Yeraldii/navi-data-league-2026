"""
Data League 2026 · Reto 2 · Equipo Navi — Preprocesamiento auditado (compartido por modelo_final.py y optuna_hiperparametros.py)

Va de los CSV crudos a una tabla lista para el modelo. No usa el TARGET para limpiar ni imputar (sin fuga).
Cada decisión está documentada con el experimento que la respalda (ver README.md, sección "Auditoría de datos").
"""
import re
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor

PERFILES = [f"P{i:02d}" for i in range(1, 21)]
SEMILLA_IMPUTACION = 42


# ---------------------------------------------------------------------------------------------------------------------
# 1. Carga y perfiles
# ---------------------------------------------------------------------------------------------------------------------
def cargar(datos: Path, muestra: float | None = None) -> pd.DataFrame:
    """Une entrenamiento (meses con TARGET) y prueba (mes a predecir, sin TARGET)."""
    datos = Path(datos)
    ent = pd.read_csv(datos / "entrenamiento.csv")
    pru = pd.read_csv(datos / "prueba.csv")
    if "TARGET" in pru.columns:          # por si la prueba trae TARGET: no se usa para entrenar
        pru = pru.drop(columns="TARGET")
    df = pd.concat([ent.assign(ES_TEST=0), pru.assign(ES_TEST=1)], ignore_index=True)
    df = df.rename(columns={"ANTIGÜEDAD_SF": "ANTIGUEDAD_SF"})
    df["FECHA"] = df["FECHA"].astype(str).str[:10]
    if muestra:
        df = df.groupby("FECHA", group_keys=False).apply(
            lambda g: g.sample(frac=muestra, random_state=SEMILLA_IMPUTACION)).reset_index(drop=True)
    meses = sorted(df["FECHA"].unique())
    df["MES_IDX"] = df["FECHA"].map({m: i for i, m in enumerate(meses)})
    return df


def asignar_perfil(df: pd.DataFrame, datos: Path) -> pd.DataFrame:
    """Perfil = fila (avance en cuotas) × columna (% de la deuda en el banco). Reglas verificadas al 100% (E01).
    Si existe mapa_perfiles_reto2.csv, se verifica contra él; si no existe, se usan solo las reglas."""
    a, s = df["AVANCE_CUO_TOT"], df["SOW_ENT"]
    fila = np.select([a < 25, a < 45, a < 65, a >= 65], [0, 1, 2, 3], -1)
    col = np.select([s < 25, s < 50, s < 75, s < 100, s >= 100], [0, 1, 2, 3, 4], -1)
    fila = np.where(a.isna() & (col == 4), 1, fila)
    df["FILA"], df["COL"] = fila, col
    df["ID_PERFIL"] = ["P%02d" % (f * 5 + c + 1) for f, c in zip(fila, col)]
    mapa_path = Path(datos) / "mapa_perfiles_reto2.csv"
    if mapa_path.exists():
        mapa = pd.read_csv(mapa_path).set_index("ID_REGISTRO")["ID_PERFIL"]
        t = df[df.ES_TEST == 1]
        oficial = t["ID_REGISTRO"].map(mapa)
        comparables = oficial.notna()
        coincide = (oficial[comparables] == t.loc[comparables, "ID_PERFIL"]).mean()
        print(f"Perfiles verificados contra el mapa oficial: {coincide:.2%} de coincidencia")
        assert coincide == 1.0, "Las reglas de perfil no coinciden con el mapa oficial"
    else:
        print("Sin mapa oficial: perfiles asignados solo con las reglas.")
    return df


# ---------------------------------------------------------------------------------------------------------------------
# 2. Enlace entre meses (no hay ID de cliente)
# ---------------------------------------------------------------------------------------------------------------------
def claves_enlace(df: pd.DataFrame) -> pd.DataFrame:
    """KEY = demografía + ingreso + plazo + antigüedad inicial en el sistema; enlaza ~84% de clientes entre meses
    consecutivos (E01). KEY2 = lo mismo sin INGRESO (para recuperar el ingreso de quien no lo declaró un mes).
    Se arma ANTES de limpiar para que la limpieza no rompa la clave."""
    clave = ["GENERO", "ESTADO_CIVIL", "NIVEL_EDUCATIVO", "TIPO_VIVIENDA", "INGRESO", "PLAZO_MESES_MIN_ORI"]
    ant0 = (df["ANTIGUEDAD_SF"] - df["MES_IDX"]).astype(str)
    df["KEY"] = df[clave].astype(str).agg("|".join, axis=1) + "|" + ant0
    df["KEY_DUP"] = df.duplicated(["FECHA", "KEY"], keep=False)
    df["KEY2"] = df[[c for c in clave if c != "INGRESO"]].astype(str).agg("|".join, axis=1) + "|" + ant0
    df["KEY2_DUP"] = df.duplicated(["FECHA", "KEY2"], keep=False)
    print(f"Claves únicas dentro de su mes: {(~df.KEY_DUP).mean():.1%}")
    return df


# ---------------------------------------------------------------------------------------------------------------------
# 3. Limpieza auditada
# ---------------------------------------------------------------------------------------------------------------------
def dividir(a, b):
    return a / b.where(b > 0)


NO_NEGATIVAS = ["MESES_PENDIENTES_MAX", "NRO_CUO_PAG_MIN", "MESES_VIG_CREORI_MIN", "ANTIGUEDAD_PRIMER_DESEM_ENT",
                "NRO_MESES_ACTIVO_ENT_ULT60M", "ANTIGUEDAD_SF", "MONTO_DESEMBOLSADO_ENT", "TASA_MIN_ENT", "TASA_MAX_ENT",
                "PLAZO_PROM_MESES_ENT", "TICKET_PROMEDIO_DESEM_ENT_ULTTOTAL", "NRO_DESEMBOLSOS_ENT_ULT60M",
                "NRO_PRODUCTOS_ENT_ULTTOTAL", "NRO_CREDITOS_ACTUAL_ENT", "SALDO_VIGENTE", "TASA_MAXIMA_ACTUAL_ENT",
                "NROENT_USO_TARJ_RCC", "NROENT_TOT_RCC", "SALCAP_TOT_RCC", "NROENT_DIR_CONSUMO_RCC_3M",
                "MTOUSO_TARJETA_RCC", "PEOR_ATRASO_RCC", "SALDO_CONVENIO_PROM_RCC_ULT12M", "SALDO_CONSUMO_PROM_RCC_ULT3M",
                "SALDO_STDDEV_ENT_ULT6M", "SALDO_STDDEV_ENT_ULT12M", "SALDO_STDDEV_ENT_ULT24M", "SALDO_STDDEV_ENT_ULT60M"]
COLS_ENT = ["ANTIGUEDAD_PRIMER_DESEM_ENT", "MONTO_DESEMBOLSADO_ENT", "TASA_MIN_ENT", "PLAZO_PROM_MESES_ENT", "TASA_MAX_ENT",
            "TICKET_PROMEDIO_DESEM_ENT_ULTTOTAL", "NRO_PRODUCTOS_ENT_ULTTOTAL"]


def limpiar(df: pd.DataFrame, imputar_sin_hist: bool = False, corregir_ceros: bool = False) -> pd.DataFrame:
    cols_originales = [c for c in df.columns if c not in ("ID_REGISTRO", "FECHA", "TARGET", "ES_TEST", "ID_PERFIL",
                                                           "MES_IDX", "FILA", "COL", "KEY", "KEY_DUP", "KEY2", "KEY2_DUP")]
    # 3.1 Vacíos con significado → marcas (columnas con el mismo patrón de vacíos = una sola marca)
    cols_nulo = [c for c in cols_originales if (re.search(r"_ENT(_|$)", c) or c == "INGRESO") and df[c].isna().any()]
    nulos, grupos = df[cols_nulo].isna(), {}
    for c in cols_nulo:
        grupos.setdefault(nulos[c].values.tobytes(), []).append(c)
    for miembros in grupos.values():
        nombre = "FLAG_NULO_" + ("SIN_HIST_ENT" if len(miembros) > 1 else miembros[0])
        df[nombre] = nulos[miembros[0]].astype(int)
    if "FLAG_NULO_SIN_HIST_ENT" not in df:
        df["FLAG_NULO_SIN_HIST_ENT"] = 0

    # 3.2 INGRESO vacío: valor real del mismo cliente en otro mes (el ingreso es fijo en el 96% de clientes; E25b/E25c)
    ref = df[df.INGRESO.notna() & ~df.KEY2_DUP].groupby("KEY2").INGRESO.median()
    relleno = df.loc[df.INGRESO.isna() & ~df.KEY2_DUP, "KEY2"].map(ref).dropna()
    df.loc[relleno.index, "INGRESO"] = relleno
    print(f"INGRESO rellenado con el dato real del mismo cliente: {len(relleno)} | quedan vacíos: {int(df.INGRESO.isna().sum())}")

    # 3.3 Calificación SBS ordinal, género, categóricas, plazo en meses, imposibles
    codigo = df["PEOR_CALIFICACION_RCC_ULT12M"].astype(str).str.split(".").str[0]
    df["PEOR_CALIF_ORD"] = pd.to_numeric(codigo, errors="coerce").where(lambda x: x <= 4)   # "8. SIN CALIFICACION" → vacío
    df = df.drop(columns="PEOR_CALIFICACION_RCC_ULT12M")
    df["GENERO_M"] = (df["GENERO"] == "M").astype(int)
    df = df.drop(columns="GENERO")
    for c in ["ESTADO_CIVIL", "TIPO_VIVIENDA", "NIVEL_EDUCATIVO"]:
        df[c] = df[c].astype("category")
    # PLAZO_MESES_MIN_ORI viene en DÍAS (modas 365/730/1095; /30.42 coincide con cuotas pagadas+pendientes; E26)
    df["PLAZO_MESES_MIN_ORI"] = (df["PLAZO_MESES_MIN_ORI"] / 30.42).where(df["PLAZO_MESES_MIN_ORI"] > 0)
    for c in NO_NEGATIVAS:
        df.loc[df[c] < 0, c] = np.nan
    df.loc[~df["EDAD"].between(18, 100), "EDAD"] = np.nan
    df.loc[df["INGRESO"] <= 0, "INGRESO"] = np.nan

    # 3.4 Cercanía al fin del crédito
    df["PCT_CUOTAS_RESTANTE"] = 100 - df["AVANCE_CUO_TOT"]
    df["CUOTAS_RESTANTES_APROX"] = dividir(df["NRO_CUO_PAG_MIN"] * (100 - df["AVANCE_CUO_TOT"]), df["AVANCE_CUO_TOT"])
    df["PCT_PLAZO_RESTANTE"] = dividir(df["MESES_PENDIENTES_MAX"], df["PLAZO_MESES_MIN_ORI"])
    df["FIN_CREDITO_3M"] = (df["MESES_PENDIENTES_MAX"] <= 3).astype(int)

    # 3.5 AVANCE_MONTO_MAX negativo (imposible, 0.09%): imputación por similitud con el mismo crédito (E24)
    neg = df["AVANCE_MONTO_MAX"] < 0
    df["FLAG_AVANCE_MONTO_NEG"] = neg.astype(int)
    x_imp = ["AVANCE_CUO_TOT", "NRO_CUO_PAG_MIN", "MESES_PENDIENTES_MAX", "MESES_VIG_CREORI_MIN", "PLAZO_MESES_MIN_ORI",
             "PCT_CUOTAS_RESTANTE", "CUOTAS_RESTANTES_APROX", "PCT_PLAZO_RESTANTE"]
    if neg.any():
        ok = ~neg & df["AVANCE_MONTO_MAX"].notna()
        imp = HistGradientBoostingRegressor(max_iter=300, learning_rate=0.05, random_state=SEMILLA_IMPUTACION)
        imp.fit(df.loc[ok, x_imp], df.loc[ok, "AVANCE_MONTO_MAX"])
        df.loc[neg, "AVANCE_MONTO_MAX"] = np.clip(imp.predict(df.loc[neg, x_imp]), 0, 100)
    print("AVANCE_MONTO_MAX negativos imputados:", int(neg.sum()))
    df["PCT_MONTO_RESTANTE"] = 100 - df["AVANCE_MONTO_MAX"]

    # 3.6 (opcional, E31/E33) Clientes sin historial en el banco: imputación por similitud. Validación: empate; desactivado.
    sin_hist = df["FLAG_NULO_SIN_HIST_ENT"] == 1
    if imputar_sin_hist and sin_hist.any():
        uno = ~sin_hist & (df["NRO_CREDITOS_ACTUAL_ENT"] == 1)
        x_ent = ["MESES_VIG_CREORI_MIN", "NRO_MESES_ACTIVO_ENT_ULT60M", "SALDO_VIGENTE", "TASA_MAXIMA_ACTUAL_ENT",
                 "PLAZO_MESES_MIN_ORI", "AVANCE_CUO_TOT", "NRO_CUO_PAG_MIN", "INGRESO", "SALCAP_TOT_RCC", "EDAD"]
        for c in COLS_ENT:
            ok = uno & df[c].notna()
            m = HistGradientBoostingRegressor(max_iter=300, learning_rate=0.05, random_state=0).fit(df.loc[ok, x_ent], df.loc[ok, c])
            df.loc[sin_hist, c] = m.predict(df.loc[sin_hist, x_ent])
        print("Clientes sin historial imputados por similitud:", int(sin_hist.sum()))

    # 3.7 (opcional, E38) Vacíos que en realidad son cero. Correcto según el negocio; validación: empate; desactivado.
    if corregir_ceros:
        m_des = df["NRO_DESEMBOLSOS_ENT_ULT60M"].isna() & ~sin_hist & (df["ANTIGUEDAD_PRIMER_DESEM_ENT"] >= 60)
        df.loc[m_des, "NRO_DESEMBOLSOS_ENT_ULT60M"] = 0
        m_inc = df["PROM_INC_RCC_ULT60M"].isna() & df["SALCAP_TOT_RCC"].notna()
        df.loc[m_inc, "PROM_INC_RCC_ULT60M"] = 0
        print(f"Vacíos → 0: NRO_DESEMBOLSOS_ENT_ULT60M {int(m_des.sum())} | PROM_INC_RCC_ULT60M {int(m_inc.sum())}")
    return df


# ---------------------------------------------------------------------------------------------------------------------
# 4. Variables
# ---------------------------------------------------------------------------------------------------------------------
def variables(df: pd.DataFrame) -> pd.DataFrame:
    # 4.1 Ratios de endeudamiento
    df["DEUDA_INGRESO"] = dividir(df["SALCAP_TOT_RCC"], df["INGRESO"])
    df["SALDO_BANCO_DEUDA"] = dividir(df["SALDO_VIGENTE"], df["SALCAP_TOT_RCC"])
    df["TARJETA_DEUDA"] = dividir(df["MTOUSO_TARJETA_RCC"], df["SALCAP_TOT_RCC"])
    df["TICKET_INGRESO"] = dividir(df["TICKET_PROMEDIO_DESEM_ENT_ULTTOTAL"], df["INGRESO"])
    df["CONSUMO_DEUDA"] = dividir(df["SALDO_CONSUMO_PROM_RCC_ULT3M"], df["SALCAP_TOT_RCC"])

    # 4.2 Enlace con el mes anterior: solo información PASADA (en el mes a predecir se usa el TARGET del mes previo,
    #     que ya es conocido al momento del corte) → sin fuga.
    meses = sorted(df["FECHA"].unique())
    vars_delta = ["NROENT_TOT_RCC", "SALCAP_TOT_RCC", "NRO_DESEMBOLSOS_ENT_ULT60M"]
    for c in ["EMPAREJADO", "T_PREV", "CAMBIO_PERFIL"] + [f"DELTA_{v}" for v in vars_delta]:
        df[c] = np.nan
    for mes_prev, mes in zip(meses[:-1], meses[1:]):
        previo = df.loc[(df.FECHA == mes_prev) & ~df.KEY_DUP, ["KEY", "TARGET", "ID_PERFIL"] + vars_delta]
        actual = df.loc[(df.FECHA == mes) & ~df.KEY_DUP, ["KEY"]].reset_index()
        par = actual.merge(previo, on="KEY", how="inner").set_index("index")
        df.loc[df.FECHA == mes, "EMPAREJADO"] = 0
        df.loc[par.index, "EMPAREJADO"] = 1
        df.loc[par.index, "T_PREV"] = par["TARGET"].values
        df.loc[par.index, "CAMBIO_PERFIL"] = (df.loc[par.index, "ID_PERFIL"].values != par["ID_PERFIL"].values).astype(int)
        for v in vars_delta:
            df.loc[par.index, f"DELTA_{v}"] = df.loc[par.index, v].values - par[v].values
    print("% enlazado con el mes anterior:", (df.groupby("FECHA")["EMPAREJADO"].mean() * 100).round(1).to_dict())

    # 4.3 Posición del cliente dentro de su celda del perfil
    bordes_a, bordes_s = np.array([0, 25, 45, 65, 100]), np.array([0, 25, 50, 75, 100])
    f = df["FILA"].clip(0, 3).values
    lo_a, hi_a = bordes_a[f], bordes_a[f + 1]
    df["POS_AVANCE_CELDA"] = (df["AVANCE_CUO_TOT"] - lo_a) / (hi_a - lo_a)
    df["DIST_AVANCE_BORDE"] = np.minimum(df["AVANCE_CUO_TOT"] - lo_a, hi_a - df["AVANCE_CUO_TOT"])
    c4 = df["COL"].values == 4
    cc = np.clip(df["COL"].values, 0, 3)
    lo_s, hi_s = bordes_s[cc], bordes_s[cc + 1]
    df["POS_SOW_CELDA"] = np.where(c4, np.nan, (df["SOW_ENT"] - lo_s) / (hi_s - lo_s))
    df["DIST_SOW_BORDE"] = np.where(c4, np.nan, np.minimum(df["SOW_ENT"] - lo_s, hi_s - df["SOW_ENT"]))

    # 4.4 Hallazgos de la auditoría de coherencia (E39). Se calculan para auditoría; no entran al modelo por defecto.
    df["ENT_CANCELADAS_3M"] = (df["NROENT_DIR_CONSUMO_RCC_3M"] - df["NROENT_TOT_RCC"]).clip(lower=0)
    df["ES_CONVENIO"] = ((df["NROENT_DIR_CONSUMO_RCC_3M"] == 0) & (df["SALDO_CONVENIO_PROM_RCC_ULT12M"] > 0)).astype(int)
    tope = df.groupby("FECHA")["ANTIGUEDAD_SF"].transform("max")          # tope del mes, calculado desde los datos
    df["SF_CENSURADO"] = (df["ANTIGUEDAD_SF"] >= tope).astype(int)
    df["DIF_ANTIG"] = df["ANTIGUEDAD_SF"] - df["ANTIGUEDAD_PRIMER_DESEM_ENT"]
    return df


VARS_AUDITORIA = ["ENT_CANCELADAS_3M", "ES_CONVENIO", "SF_CENSURADO", "DIF_ANTIG"]


def preparar(datos: Path, muestra: float | None = None, imputar_sin_hist: bool = False,
             corregir_ceros: bool = False) -> pd.DataFrame:
    """Pipeline completo: CSV crudos → tabla lista para el modelo."""
    df = cargar(datos, muestra)
    df = asignar_perfil(df, datos)
    df = claves_enlace(df)
    df = limpiar(df, imputar_sin_hist=imputar_sin_hist, corregir_ceros=corregir_ceros)
    df = variables(df)
    print("Tabla final:", df.shape, "| meses:", sorted(df.FECHA.unique()))
    return df
