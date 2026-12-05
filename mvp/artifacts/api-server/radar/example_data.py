"""Datos sintéticos deterministas. Nunca representan clientes de un banco."""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
MONTHS = ["may", "jun", "jul", "ago", "sep"]
FEATURES = ["avance_pago", "pct_deuda_banco", "deuda_sistema", "n_entidades", "uso_tarjetas"]


def generate() -> dict:
    alerts = [
        "fuga", "ninguna", "oportunidad", "ninguna", "baja_confianza",
        "fuga", "cambio_brusco", "oportunidad", "ninguna", "ninguna",
        "fuga", "oportunidad", "ninguna", "cambio_brusco", "baja_confianza",
        "fuga", "oportunidad", "oportunidad", "ninguna", "cambio_brusco",
    ]
    rates = [.32, .184, .29, .147, .12, .305, .233, .31, .192, .164,
             .283, .342, .221, .257, .172, .27, .358, .31, .245, .204]
    counts = [5240, 4180, 3860, 3120, 2460, 4960, 3580, 4520, 2980, 2640,
              4180, 5310, 3680, 2870, 2180, 4820, 5640, 4270, 3150, 2790]
    actions = {
        "fuga": "Oferta de compra de deuda",
        "oportunidad": "Oferta de crédito preaprobado",
        "cambio_brusco": "Contactar y revisar necesidades",
        "baja_confianza": "Actualizar información del cliente",
        "ninguna": "Mantener seguimiento",
    }
    perfiles, clientes, bases = [], [], {}
    for i in range(20):
        pid = f"P{i + 1:02d}"
        row, col = divmod(i, 5)
        rate, alert = rates[i], alerts[i]
        spread = .07 if alert == "baja_confianza" else .04
        drivers = (
            ["Su deuda en el sistema creció en los últimos meses",
             "Usa 3 o más entidades", "Está cerca de terminar su crédito"]
            if alert == "fuga" else
            ["Avance sostenido en el pago de su crédito",
             "Mayor capacidad para una nueva cuota",
             "Mantiene un comportamiento de pago estable"]
        )
        perfil = {
            "id": pid, "fila": row, "columna": col, "tasa_estimada": rate,
            "rango": [round(max(0, rate - spread), 3), round(min(1, rate + spread), 3)],
            "n_clientes": counts[i],
            "historico": {m: round(rate - .045 + j * .009 + ((i + j) % 3 - 1) * .008, 3)
                          for j, m in enumerate(MONTHS)},
            "alerta": alert, "bandera_riesgo": pid in ("P01", "P16"),
            "drivers": drivers, "accion": actions[alert],
            "flujos": ([{"hacia": f"P{i + 2:02d}", "clientes": 90 + (i * 37) % 290}]
                       if col < 4 else []),
        }
        perfil["historico"]["sep_est"] = rate
        perfiles.append(perfil)
        base = {"avance_pago": [15, 35, 55, 78][row],
                "pct_deuda_banco": [12, 37, 62, 87, 100][col],
                "deuda_sistema": 15000 + i * 1750, "n_entidades": max(1, 4 - col),
                "uso_tarjetas": 25 + (i * 7) % 60}
        bases[pid] = base
        for n in range(3):
            trajectory = [
                {"mes": month, "perfil": pid,
                 "avance_pago": max(0, base["avance_pago"] - (4 - j) * 5),
                 "pct_deuda_banco": base["pct_deuda_banco"],
                 "deuda_sistema": base["deuda_sistema"] - (4 - j) * 600,
                 "n_entidades": base["n_entidades"], "uso_tarjetas": base["uso_tarjetas"],
                 "desembolso": j == 1 and n == 0}
                for j, month in enumerate(MONTHS)
            ]
            clientes.append({
                "id": f"CLI-{i * 3 + n + 1:05d}", "perfil": pid,
                "prob_octubre": round(rate + (n - 1) * .015, 3),
                "rango": perfil["rango"], "razones": drivers, "alerta": alert,
                "bandera_riesgo": perfil["bandera_riesgo"],
                "confianza_seguimiento": ["alta", "media", "baja"][n],
                "meses_seguidos": 5 - n,
                "fin_estimado_credito": "Noviembre 2025" if row == 3 else None,
                "accion": actions[alert], "nivel_contacto": n + 1,
                "trayectoria": trajectory,
                "proyeccion": {
                    # Un desembolso nuevo reinicia el avance (<25%, fila 0); fuera baja el % de deuda aquí.
                    "fuera": {"perfil": f"P{max(0, col - 1) + 1:02d}", "prob": round(rate * .6, 4)},
                    "banco": {"perfil": f"P{min(4, col + 1) + 1:02d}", "prob": round(rate * .4, 4)},
                    "no_desembolsa": {"prob": round(1 - rate, 4)},
                },
            })
    validation = [
        {"id": p["id"], "real": p["historico"]["ago"],
         "estimado": round(p["historico"]["ago"] + ((i % 5) - 2) * .006, 3),
         "error": round(abs(((i % 5) - 2) * .006), 3)}
        for i, p in enumerate(perfiles)
    ]
    return {
        "perfiles": perfiles, "clientes": clientes, "base_por_perfil": bases,
        "validacion": {"perfiles": validation,
                       "error_medio_global": round(sum(p["error"] for p in validation) / 20, 4),
                       "calibracion": [{"estimado": round(p / 10, 1), "real": round(p / 10 - .006, 3)}
                                       for p in range(1, 10)]},
        "modelo_meta": {
            "features": FEATURES, "sliders": FEATURES,
            "rangos": {"avance_pago": [0, 100], "pct_deuda_banco": [0, 100],
                       "deuda_sistema": [0, 200000], "n_entidades": [1, 8],
                       "uso_tarjetas": [0, 100]},
            "nombres": {"avance_pago": "Avance de pago", "pct_deuda_banco": "% de deuda en este banco",
                        "deuda_sistema": "Deuda en el sistema (S/)", "n_entidades": "Número de entidades",
                        "uso_tarjetas": "Uso de tarjetas"},
            "datos_ejemplo": True, "modelo_disponible": False,
        },
    }


def export_public() -> None:
    """Exporta a public/data lo mismo que sirve el backend: cada archivo real de data/ o, si falta, su ejemplo."""
    try:  # como paquete o como script suelto (pnpm run build ejecuta este archivo directamente)
        from radar.agent import exportar_guardadas
        from radar.datos import cargar_dataset, carpeta_datos
    except ImportError:
        from agent import exportar_guardadas
        from datos import cargar_dataset, carpeta_datos

    source = carpeta_datos()
    destination = ROOT / "artifacts/radar-demanda/public/data"
    destination.mkdir(parents=True, exist_ok=True)
    payload, de_ejemplo = cargar_dataset(source)
    modelo = any((source / n).is_file() for n in ("modelo_b.pkl", "modelo_B.pkl"))
    for name, value in payload.items():
        if name == "modelo_meta":
            value = {**value, "datos_ejemplo": bool(de_ejemplo), "archivos_ejemplo": de_ejemplo,
                     "modelo_disponible": modelo and "modelo_meta" not in de_ejemplo}
        (destination / f"{name}.json").write_text(
            json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8", newline="\n")
    # Respaldo del agente sin IA: el backend lo arma en vivo; el frontend lo usa si el backend no responde.
    exportar_guardadas(payload, [destination / "respuestas_guardadas.json", ROOT / "agent/respuestas_guardadas.json"])


if __name__ == "__main__":
    export_public()
