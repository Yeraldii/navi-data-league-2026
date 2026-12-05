# Archivos reales (opcionales)

La aplicación inicia con datos sintéticos claramente identificados mientras no exista
`data/perfiles.json`. No se incluye un modelo de demostración ni se simula su inferencia.

Para trabajar con datos reales, añadir el paquete completo:

- `perfiles.json`
- `clientes.json`
- `validacion.json`
- `modelo_meta.json`
- `base_por_perfil.json`
- `modelo_b.pkl` (sólo archivos confiables; joblib puede ejecutar código al cargar)
- `requirements.txt` con las versiones exactas del notebook.

`base_por_perfil.json` admite un objeto indexado por perfil o filas con `perfil`/`id`.
Los sliders y sus rangos se leen de los metadatos sin inventar variables.

Antes de cargar el modelo, instalar exactamente `data/requirements.txt`. Las dependencias
en `requirements-demo.txt` sólo sirven para la demo sin modelo; no afirman compatibilidad
con el notebook que aún no se adjuntó.

Cada compilación copia los JSON a `public/data/` para usarlos sin conexión tras 3 segundos.
Un paquete real incompleto o JSON inválido falla explícitamente, sin mezclar registros
reales con datos sintéticos.
