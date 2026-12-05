# NAVI · Equipo Navi · Data League 2026 · Reto 2

**Perfiles con mayor demanda de crédito de consumo**

Un banco quiere saber en qué perfiles de clientes enfocar su campaña de crédito de consumo de octubre de 2025. Los
clientes se agrupan en 20 perfiles, que salen de cruzar dos cosas: cuánto llevan pagado de su crédito actual (4 filas)
y qué parte de su deuda total tienen en este banco (5 columnas). Para cada perfil estimamos **qué proporción de
clientes recibirá al menos un desembolso de crédito de consumo en octubre, en cualquier entidad financiera**.

| | Dónde |
|---|---|
| **Modelo** (reproduce el envío de Kaggle) | [`src/`](src), con los pasos abajo |
| **MVP publicado** | https://radar-demanda.replit.app. Funciona en computadora y en celular |
| **Código del MVP** | [`mvp/`](mvp) |
| **Presentación final** | [`presentacion/index.html`](presentacion/index.html) |
| **Video demo (4 min)** | [`presentacion/navi_demo_4min_v2.mp4`](presentacion/navi_demo_4min_v2.mp4) |

**Presentación final:** [`presentacion/index.html`](presentacion/index.html), con el video demo de 4 minutos en [`presentacion/navi_demo_4min_v2.mp4`](presentacion/navi_demo_4min_v2.mp4). Descarga la carpeta, abre `index.html` en el navegador, pulsa F para pantalla completa y usa las flechas para avanzar.

---

## Métrica

**MAE privado 0.004168 · MAE público 0.008216**: el que reproduce este código.

| Envío en Kaggle | MAE privado | MAE público |
|---|---|---|
| **B-19 · este repositorio** (`resultados/envio_B19_nivel19.9.csv`) | **0.004168** | **0.008216** |
| Envío elegido al cierre: modelo B, 46 variables (1.er puesto del ranking privado) | 0.004308 | 0.008466 |

B-19 es el mismo modelo del envío ganador, simplificado de 46 a **19 variables explicables** con la misma receta y los
mismos hiperparámetros. Lo subimos a Kaggle después del cierre para tener su métrica exacta, y mejoró en las dos
tablas.

**El código es reproducible bit a bit.** `python src/modelo_b19.py --datos ./data --salida ./salida` genera
exactamente el archivo que se subió a Kaggle, con la huella `2950b50eb0ef3761`. Mismo archivo, misma métrica: 0.004168.

---

## Cómo correrlo, paso a paso

Funciona en cualquier computadora con CPU. Probado en Windows con Python 3.13.

**1. Clona el repositorio y entra a la carpeta**

```bash
git clone https://github.com/Yeraldii/navi-data-league-2026.git
cd navi-data-league-2026
```

**2. Crea un entorno e instala las librerías** (versiones exactas en `requirements.txt`)

```bash
python -m venv venv
venv\Scripts\activate          # en Linux o Mac: source venv/bin/activate
pip install -r requirements.txt
```

**3. Pon los datos de la competencia en `data/`**

```
data/
├── entrenamiento.csv            obligatorio · cortes de mayo a agosto de 2025, con TARGET
├── prueba.csv                   obligatorio · corte de septiembre de 2025, sin TARGET
├── mapa_perfiles_reto2.csv      opcional · para verificar los perfiles
└── plantilla_envio_reto2.csv    opcional · para verificar el formato
```

**4. Corre el modelo**

```bash
python src/modelo_b19.py --datos ./data --salida ./salida
```

Tarda unos 5 minutos. Primero valida el modelo prediciendo meses pasados y luego predice octubre.

**5. Revisa el resultado**

- El envío queda en `salida/envio_B19_nivel19.9.csv`: 20 filas con `ID_PERFIL,TASA_ESTIMADA`.
- Al final la consola imprime la **huella** del envío. Debe ser `2950b50eb0ef3761`, que es la misma del archivo en
  `resultados/`. Si coincide, el resultado es idéntico al nuestro.

**Opciones útiles**

| Opción | Para qué |
|---|---|
| `--sin-validacion` | Solo la predicción, en unos 3 minutos |
| `--muestra 0.1` | Prueba rápida con el 10% de los datos, para ver que todo corre (no da el envío oficial) |
| `--nivel 0.21` | Fija la tasa general del mes a predecir, si se conoce |

**Con datos de otro mes.** Pon en `entrenamiento.csv` los meses que tienen TARGET y en `prueba.csv` el mes a predecir.
El nivel general del mes se estima solo. Lo probamos prediciendo agosto con mayo a julio: el MAE fue 0.0054, contra
0.0988 si se repite el mes anterior ([`resultados/simulacion_agosto/`](resultados/simulacion_agosto)).

---

## Qué hay en cada carpeta

```
navi-data-league-2026/
├── data/              vacía · aquí van entrenamiento.csv y prueba.csv
├── notebooks/         análisis y pruebas que nos llevaron al modelo
├── src/               preparación, modelo y predicción
├── models/            nota sobre los modelos entrenados
├── resultados/        lo que da el código con los datos oficiales, para comparar
├── mvp/               la web de NAVI: frontend, backend y sus datos
├── presentacion/      el pitch final animado y el video demo de 4 minutos
├── requirements.txt   librerías y versiones exactas
└── README.md          este archivo
```

### `data/`

Vacía a propósito: los datos son de la competencia y no se redistribuyen. Ahí van `entrenamiento.csv` y
`prueba.csv` (paso 3).

### `src/`: preparación, modelo y predicción

| Archivo | Qué hace |
|---|---|
| `preprocesamiento.py` | Lee los CSV crudos, limpia, construye las variables y reconstruye el perfil de cada cliente (coincide al 100% con el mapa oficial) |
| `modelo_b19.py` | Entrena el modelo, lo valida mes a mes, predice octubre y guarda el envío y los análisis |
| `comprobaciones.py` | Genera el informe de las 10 comprobaciones ([`resultados/COMPROBACIONES.md`](resultados/COMPROBACIONES.md)). Necesita archivos intermedios de nuestro laboratorio, así que aquí queda como evidencia de cómo se hizo |

### `notebooks/`: análisis y pruebas

Son nuestro laboratorio. Se corrieron en Kaggle, en cadena (cada uno usa lo que guardó el anterior), y además de
`requirements.txt` usan lightgbm y optuna. Quedan guardados con sus resultados para leerlos tal cual.
**No hacen falta para reproducir el envío:** eso lo hace solo `src/modelo_b19.py`.

| Notebook | Qué encontramos |
|---|---|
| `01_eda.ipynb` | Exploración: estructura de los datos, lectura del diccionario, reconstrucción de los 20 perfiles y tasas por mes |
| `02_validacion_y_lineas_base.ipynb` | Validación temporal (entrenar con meses pasados y predecir el siguiente) y líneas base: repetir el último mes, promedio histórico, tendencia |
| `03_preprocesamiento.ipynb` | Limpieza y construcción de variables desde los CSV crudos |
| `04_optuna_hiperparametros.ipynb` | Búsqueda de hiperparámetros con Optuna: 300 pruebas, la ganadora fue la n.º 236. El estudio completo está en `04_optuna_estudio_original.db` |
| `05_seleccion_variables/` | Cómo pasamos de 46 a 19 variables: 21 listas probadas en dos juegos de semillas (script y registros de cada ronda) |

### `models/`

No guardamos el modelo entrenado porque el envío promedia 10 semillas y se reentrena en unos 5 minutos con
`src/modelo_b19.py`. Los hiperparámetros y las variables exactas quedan registrados en
[`resultados/receta.json`](resultados/receta.json).

### `mvp/`: la web de NAVI

El código del MVP que está publicado en https://radar-demanda.replit.app:

- **Frontend:** React, Vite y Tailwind, en `mvp/artifacts/radar-demanda/`.
- **Backend:** FastAPI, en `mvp/artifacts/api-server/`.
- **Agente:** usa Gemini y, si no hay conexión, responde con respuestas guardadas.

Los datos que muestra salen de este mismo modelo: `mvp/scripts/exportar_b19.py` convierte la carpeta `salida/` en los
archivos de `mvp/data/`. Cómo correrlo y cómo regenerar sus datos está en [`mvp/README.md`](mvp/README.md).

### `resultados/`

La salida de la corrida oficial, para comparar con la tuya:

- `envio_B19_nivel19.9.csv`: la tasa estimada por perfil.
- `validacion_temporal.csv`: MAE y Gini de cada mes de validación.
- `importancia_familias.csv`, `importancia_variables.csv` y `shap_por_perfil_familia.csv`: qué pesa y por qué.
- `estabilidad_psi.csv`: si las variables cambiaron de un mes a otro.
- `receta.json`: variables, hiperparámetros, versiones y huella.
- `comparacion_vs_envio_kaggle.csv`: B-19 frente al envío elegido.
- `COMPROBACIONES.md`: las 10 comprobaciones.
- `simulacion_agosto/`: la prueba con otro mes.

---

## Cómo funciona el modelo

**Tasa por perfil = estructura × nivel**

1. **Un modelo por cliente.** Un XGBoost con 19 variables da a cada cliente su probabilidad de sacar un crédito el mes
   siguiente. Los meses más antiguos pesan menos, y julio de 2025, que fue un mes atípico, casi no pesa.
2. **La estructura.** Para cada perfil mezclamos, en escala logit, mitad el promedio de sus clientes según el modelo y
   mitad su historia. Eso dice qué perfiles están por encima o por debajo del promedio.
3. **El nivel.** Ajustamos todo a la tasa general del mes: 19.9% para octubre de 2025. En cualquier otro mes se estima
   sola con las probabilidades del modelo.

**Las 19 variables, en 7 familias** (peso según SHAP)

| Familia | Qué mira |
|---|---|
| Movimiento reciente (28%) | Si sacó crédito en el mes del corte y cómo cambiaron sus entidades y su deuda |
| Multibancarización y tarjetas (18%) | Con cuántas entidades tiene deuda de consumo y cuánto usa de sus tarjetas |
| Apetito de crédito (18%) | Cuánto creció su deuda en 5 años y cuántos créditos sacó con el banco |
| Momento del crédito (12%) | Cuántas cuotas le faltan y cuánto lleva pagado |
| Deuda (10%) | Deuda total en el sistema y qué parte es de consumo |
| Relación con el banco (9%) | Meses activo con el banco y qué tan cerca está de cambiar de perfil |
| Perfil del cliente (6%) | Edad y antigüedad en el sistema financiero |

**Lo que no entra:** género, estado civil, nivel educativo, tipo de vivienda ni ingreso declarado. El apalancamiento
(deuda ÷ ingreso) lo usamos aparte, como **regla de crédito responsable**: el modelo dice quién *quiere* crédito, y la
regla dice a quién *conviene* ofrecérselo. La alerta se activa si la deuda supera 24 ingresos mensuales.

**Reproducibilidad.** Semillas fijas, solo CPU, versiones exactas en `requirements.txt`, sin rutas fijas de ninguna
computadora y nada que dependa de las fechas de este concurso: el mes atípico y el nivel se detectan o se pasan como
parámetro.

---

## Validación

Para medir el modelo honestamente, lo entrenamos con meses pasados y le pedimos predecir el mes siguiente, igual que en
la vida real.

| Entrena con | Predice | MAE por perfil |
|---|---|---|
| mayo | junio | 0.0105 |
| mayo y junio | julio (mes atípico) | 0.0184 |
| mayo a julio | agosto | 0.0049 |

En el mes más parecido a octubre (agosto), el modelo se equivoca en promedio medio punto porcentual por perfil.
