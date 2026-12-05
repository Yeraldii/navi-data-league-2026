# Radar de demanda

Herramienta interna para explorar la demanda de crédito de consumo de octubre de
2025 por perfiles de clientes, sin utilizar marcas de bancos reales.

## Alcance acordado

La primera entrega incluye únicamente los endpoints FastAPI, la barra lateral
con seis secciones y la pantalla de Perfiles (núcleo 3D, matriz y alertas).
Las demás pantallas permanecen en «Próximamente». No avanzar a partes 2 y 3 sin
que el usuario proporcione esas instrucciones.

El usuario pidió no agregar librerías ajenas al stack especificado, no reescribir
lo que funciona y terminar después de compilar y arrancar la entrega.

## Ejecutar

- Workflow `artifacts/radar-demanda: web`: compila Vite y ejecuta FastAPI.
- `pnpm run typecheck`: comprobación de TypeScript.
- El servicio recibe `PORT` y `BASE_PATH` del workflow.
- Producción ejecuta un único proceso Python/uvicorn, que sirve `/api` y
  `artifacts/radar-demanda/dist/public`; no requiere Express ni una base de datos.
- El artefacto API inicial conserva su carpeta como código backend, pero no un
  proceso separado. El workflow del sandbox sólo corresponde al lienzo.

## Datos y modelo

Ver `data/README.md`. Los JSON, el `.pkl` y las versiones del notebook no fueron
adjuntados. La demo usa ejemplos sintéticos identificados, no un modelo ficticio.
`POST /api/simular` devuelve 503 si falta el modelo.

`requirements-demo.txt` contiene sólo las dependencias fijadas para ejecutar esta
demo. Al recibir el modelo real, instalar las versiones exactas de
`data/requirements.txt`, nunca asumir que las de la demo son compatibles.

## Código

- `artifacts/radar-demanda/src`: frontend React, componentes, páginas y tokens.
- `artifacts/api-server/radar`: endpoints Python y generador de ejemplos.
- `lib/api-spec/openapi.yaml`: contrato. Regenerar con
  `pnpm --filter @workspace/api-spec run codegen` al cambiarlo.
- La compilación exporta los JSON a `public/data` para el modo sin conexión.
- Datos reales incompletos deben fallar explícitamente; no mezclarlos con ejemplos.

## Interfaz

Toda la interfaz está en español. Tipografía Inter, fondo crema, azul marino y
amarillo bebé según el documento del usuario. Se respeta movimiento reducido y
se dispone de matriz HTML cuando no hay WebGL.
