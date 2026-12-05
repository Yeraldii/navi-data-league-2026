# NAVI · MVP

**Data League 2026 · Reto 2 · Equipo Navi**

**Publicado en:** https://radar-demanda.replit.app. Funciona en computadora y en celular.

NAVI ayuda a un banco a anticipar **quién va a pedir un crédito de consumo el próximo mes**, en este banco o en otro, y
a decidir qué hacer con cada grupo de clientes: retener a los que están por irse a la competencia, ofrecer crédito a
los que lo van a pedir y cuidar a los que ya deben demasiado. Todo lo que muestra sale del modelo B-19, que está en la
raíz de este repositorio ([`../README.md`](../README.md)).

| | Qué es | Dónde está |
|---|---|---|
| **Frontend** | React + Vite + Tailwind: perfiles en 3D, alertas, plan de acción, clientes y el agente | [`artifacts/radar-demanda/`](artifacts/radar-demanda) |
| **Backend** | FastAPI: sirve los datos, el simulador y el agente | [`artifacts/api-server/`](artifacts/api-server) |
| **Datos del MVP** | Lo que muestra la web, generado desde la salida del modelo | [`data/`](data) |
| **Video demo** | Recorrido de 4 minutos por NAVI | [`../presentacion/navi_demo_4min_v2.mp4`](../presentacion/navi_demo_4min_v2.mp4) |
| **Presentación** | Pitch final animado. Abrir `index.html` en el navegador y pulsar F | [`../presentacion/index.html`](../presentacion/index.html) |

## Video demo (4 min)

[![Ver el video demo de NAVI](docs/video/portada.jpg)](../presentacion/navi_demo_4min_v2.mp4)

Haz clic en la imagen o en [`../presentacion/navi_demo_4min_v2.mp4`](../presentacion/navi_demo_4min_v2.mp4): GitHub lo abre y se reproduce en el navegador. También se puede descargar con el botón de descarga de esa página.

## Del modelo a la web

Los archivos de [`data/`](data) salen del modelo. Para regenerarlos, corre esto desde la raíz del repositorio, con
los CSV en `data/`:

```bash
python src/modelo_b19.py --datos ./data --salida ./salida            # 1. el modelo
python mvp/scripts/exportar_b19.py --entrega . --salida mvp/data     # 2. los datos de la web
```

El paso 2 toma las tasas por perfil, las probabilidades por cliente y el SHAP de `salida/`. Arma los 20 perfiles, una
muestra de 1,600 clientes con IDs propios (C-00001…), la validación y el modelo del simulador.

## La web, en corto

- **Perfiles:** los 20 perfiles como burbujas alrededor de un núcleo 3D, con una línea de tiempo para ver los meses
  reales (junio a septiembre) y la estimación de octubre. Al tocar un perfil se abre su tablero ejecutivo.
- **Alertas:** los perfiles en riesgo de fuga y las oportunidades, ordenados por cuántos clientes esperan sacar crédito.
- **Plan de acción:** acciones aprobadas, clientes objetivo y un escenario de cuánto se podría ganar.
- **Clientes:** la lista con la probabilidad de cada uno y su ficha.
- **Pregúntale al Radar:** un agente (Gemini) que responde con los datos del modelo. Si no hay conexión, contesta con
  respuestas guardadas.
- Se adapta sola a computadora y celular.

Stack: React + Vite + Tailwind en el frontend y FastAPI en el backend. Los datos que muestra salen del modelo B-19 y
viven en [`data/`](data). Se regeneran con `scripts/exportar_b19.py`.

### Correr la web

En Replit basta con el botón **Run**, y se publica con **Publish**. En una computadora (Node 24 con pnpm 10, Python 3.11
o superior):

```bash
pnpm install
pip install -r requirements-demo.txt
cd artifacts/radar-demanda
python ../api-server/radar/example_data.py                              # copia los datos para el frontend
PORT=8000 BASE_PATH=/ pnpm exec vite build --config vite.config.ts      # compila la web
cd ../..
PORT=8000 python artifacts/api-server/run.py                            # abre http://localhost:8000
```

El agente usa la variable de entorno `GEMINI_API_KEY`. Va en un archivo `.env` local (ver `.env.example`) o en los
Secrets de Replit, nunca en el código.
