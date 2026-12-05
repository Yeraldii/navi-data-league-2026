# Datos reales del Radar · Modelo B-19

Generados con `python scripts/exportar_b19.py --entrega <ruta>/entrega_b19 --salida data`.

| Archivo | Origen |
|---|---|
| perfiles.json | Tasa oficial de B-19 (envío nivel 19.9%), clientes de septiembre, histórico real por corte (may–ago), drivers = familias SHAP por perfil, flujos ago→sep por enlace de clientes |
| clientes.json | Muestra: 60 clientes de mayor probabilidad + 20 al azar por perfil (probabilidad oficial de B-19). IDs anonimizados C-00001… |
| validacion.json | Backtest por perfil corte julio → agosto (nivel real), calibración por deciles y los 3 folds oficiales |
| base_por_perfil.json | Mediana de las 19 variables por perfil en el corte de septiembre (cliente típico) |
| modelo_meta.json | Orden de las 19 variables, sliders, rangos (p1–p99) y nombres de negocio |
| modelo_b.json | El mismo modelo en formato portable de XGBoost: es el que carga el backend (xgboost ≥ 3.2, sin scikit-learn) |
| modelo_b.pkl | XGBClassifier B-19, semilla 42 (las tasas oficiales promedian 10 semillas) |
| requirements.txt | Versiones exactas para cargar el .pkl (`pip install -r data/requirements.txt`) |

## Supuestos (editables en el script)
- **Alertas:** reglas de la sección Alertas con los umbrales por defecto (tasa ≥ 18%, k = 2, ≥ 500 clientes, rango ≤ 10 pp).
- **Rango por perfil:** ± el mayor entre el error típico del método en ese perfil (backtests may→jun y jul→ago) y el ruido binomial (1.96·√(p(1−p)/n)).
- **Bandera de riesgo:** alerta oficial de B-19 (deuda total > 24 ingresos mensuales); perfil con bandera si su proporción es ≥ 1.5 × la del total. `niveles` cuenta a todos los clientes de septiembre por probabilidad (alta ≥ 30%, media ≥ 15%).
- **Trayectoria:** el cliente se sigue entre meses por su clave de enlace (≈84% de enlace; no hay ID de cliente). "Desembolsó ese mes" = TARGET del corte anterior.
- **Proyección del salto:** un desembolso reinicia el avance (<25%); se reparte entre "otra entidad" y "este banco" según el % de su deuda que hoy está en el banco.
- **Prioridad de contacto:** nivel 1 si probabilidad ≥ 30%, nivel 2 si ≥ 15%, nivel 3 si menor.
