# Comprobaciones punto a punto — Modelo B-19

| # | Comprobación | Resultado | Detalle |
|---|---|---|---|
| 1 | Perfiles reconstruidos vs mapa oficial | ✅ | 100.00% de coincidencia (68 248 clientes) |
| 2 | Formato del envío | ✅ | 20 filas, columnas ID_PERFIL,TASA_ESTIMADA, tasas en [0,1], sin vacíos, IDs = plantilla |
| 3 | Sin fuga de información | ✅ | la prueba no trae TARGET; T_PREV del mes a predecir usa el TARGET del mes anterior (conocido al corte); la validación siempre entrena con meses previos |
| 4 | Reproducible bit a bit (otra carpeta, otra corrida) | ✅ | huella 2950b50eb0ef3761 = 2950b50eb0ef3761 |
| 5 | Validación temporal (nivel real, 3 semillas) | ✅ | may→jun 0.01051 | jul→ago 0.00491 | shock jun→jul 0.01842 | normales 0.00771 (B 46 vars: 0.00768; ruido ±0.0001) | Gini 0.415, 0.471, 0.483 |
| 6 | Octubre vs modelo B ganador | ✅ | diferencia media 0.056 pp, máx 0.16 pp (P20); correlación de rangos 1.000 |
| 7 | Estabilidad (PSI ago→sep) | ✅ | PSI máximo de variables 0.006 (MESES_VIG_CREORI_MIN); PSI del puntaje 0.044 (< 0.10 = estable) |
| 8 | Otro mes: predecir agosto con may–jul (sin TARGET ni mapa, nivel automático) | ✅ | MAE B-19 0.0054 vs repetir julio 0.0988 vs promedio histórico 0.0251; nivel estimado 0.192 vs real 0.194 |
| 9 | Preprocesamiento desde CSV crudos = tabla del laboratorio | ✅ | 340,978 filas; 18/19 variables 100% idénticas; mínimo 99.91% (AVANCE_MONTO_MAX) |
| 10 | Hiperparámetros = mejor prueba de Optuna (estudio original) | ✅ | prueba 236 de 300; 11/11 iguales (colsample 0.31→0.70 a propósito) |
