import { useSyncExternalStore } from 'react';
import type { Cliente, Perfil, PerfilAlerta } from '@workspace/api-client-react';

/** Umbrales editables de las alertas (sección Alertas). Se guardan en localStorage. */
export interface Umbrales {
  /** false = se usan las alertas publicadas por el modelo; true = se recalculan con estas reglas. */
  activo: boolean;
  fuga_tasa: number;          // tasa mínima para fuga (proporción)
  oportunidad_tasa: number;   // tasa mínima para oportunidad
  cambio_k: number;           // n.º de desviaciones de la banda histórica
  confianza_min_clientes: number;
  confianza_max_rango: number; // ancho máximo del rango (proporción, 0.10 = 10 pp)
}

export const UMBRALES_DEFECTO: Umbrales = {
  activo: false, fuga_tasa: 0.18, oportunidad_tasa: 0.18, cambio_k: 2, confianza_min_clientes: 500, confianza_max_rango: 0.1,
};

const CLAVE = 'radar.umbrales.v1';
const listeners = new Set<() => void>();
let actual: Umbrales = leer();

function leer(): Umbrales {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(CLAVE) : null;
    if (!raw) return UMBRALES_DEFECTO;
    const v = JSON.parse(raw) as Partial<Umbrales>;
    const out = { ...UMBRALES_DEFECTO };
    for (const k of Object.keys(out) as (keyof Umbrales)[]) {
      if (typeof v[k] === typeof out[k]) (out as Record<string, unknown>)[k] = v[k];
    }
    return out;
  } catch {
    return UMBRALES_DEFECTO;
  }
}

export function setUmbrales(cambios: Partial<Umbrales>) {
  actual = { ...actual, ...cambios };
  try { localStorage.setItem(CLAVE, JSON.stringify(actual)); } catch { /* modo privado: sólo en memoria */ }
  listeners.forEach((l) => l());
}

export function restablecerUmbrales() { setUmbrales(UMBRALES_DEFECTO); }

export function useUmbrales(): Umbrales {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => actual, () => actual);
}

// ---- Reglas (sección 7) ----
const COLS_FUGA = [0, 1];        // 0–25 % y 25–50 %: la mayoría de la deuda está fuera
const COLS_OPORTUNIDAD = [2, 3]; // 50–75 % y 75–<100 %: la mayoría de la deuda está aquí
const MESES_BANDA = ['may', 'jun', 'jul', 'ago'];

export const esFuga = (p: Perfil, u: Umbrales) => COLS_FUGA.includes(p.columna) && p.tasa_estimada >= u.fuga_tasa;
export const esOportunidad = (p: Perfil, u: Umbrales) => COLS_OPORTUNIDAD.includes(p.columna) && p.tasa_estimada >= u.oportunidad_tasa;

/** Banda histórica: media may–ago ± k·σ, con σ ampliada por el ruido de muestreo del tamaño del perfil. */
export function bandaHistorica(p: Perfil, k: number) {
  const xs = MESES_BANDA.map((m) => p.historico?.[m]).filter((v): v is number => typeof v === 'number');
  if (xs.length < 2) return null;
  const media = xs.reduce((s, x) => s + x, 0) / xs.length;
  const varHist = xs.reduce((s, x) => s + (x - media) ** 2, 0) / (xs.length - 1);
  const varMuestra = p.n_clientes > 0 ? (media * (1 - media)) / p.n_clientes : 0;
  const sd = Math.sqrt(varHist + varMuestra);
  return { media, min: media - k * sd, max: media + k * sd };
}
export function esCambioBrusco(p: Perfil, u: Umbrales) {
  const b = bandaHistorica(p, u.cambio_k);
  return !!b && (p.tasa_estimada < b.min || p.tasa_estimada > b.max);
}
export const esBajaConfianza = (p: Perfil, u: Umbrales) =>
  p.n_clientes < u.confianza_min_clientes || (p.rango[1] ?? p.tasa_estimada) - (p.rango[0] ?? p.tasa_estimada) > u.confianza_max_rango;

export const ORDEN_ALERTAS: Exclude<PerfilAlerta, 'ninguna'>[] = ['fuga', 'cambio_brusco', 'oportunidad', 'baja_confianza'];

/** Todas las alertas que cumple el perfil, en orden de prioridad. */
export function alertasDe(p: Perfil, u: Umbrales): Exclude<PerfilAlerta, 'ninguna'>[] {
  const ok = { fuga: esFuga(p, u), cambio_brusco: esCambioBrusco(p, u), oportunidad: esOportunidad(p, u), baja_confianza: esBajaConfianza(p, u) };
  return ORDEN_ALERTAS.filter((a) => ok[a]);
}

/** Alerta del perfil: la publicada por el modelo hasta que el usuario edita un umbral. */
export function alertaPerfil(p: Perfil, u: Umbrales): PerfilAlerta {
  return u.activo ? alertasDe(p, u)[0] ?? 'ninguna' : p.alerta;
}

export function aplicarUmbrales(perfiles: Perfil[], u: Umbrales): Perfil[] {
  if (!u.activo) return perfiles;
  return perfiles.map((p) => ({ ...p, alerta: alertaPerfil(p, u) }));
}

// ---- Clientes: alerta comercial derivada de la regla de su perfil; acción derivada de la alerta ----
export type AlertaCliente = 'fuga' | 'oportunidad' | 'ninguna';
export const ACCION_POR_ALERTA: Record<AlertaCliente, string> = {
  fuga: 'Oferta de compra de deuda',
  oportunidad: 'Crédito preaprobado',
  ninguna: 'Seguimiento',
};

export function alertaCliente(perfil: Perfil | undefined, u: Umbrales): AlertaCliente {
  if (!perfil) return 'ninguna';
  return esFuga(perfil, u) ? 'fuga' : esOportunidad(perfil, u) ? 'oportunidad' : 'ninguna';
}

/** Cliente con alerta y acción recalculadas a partir de su perfil. */
export function derivarCliente(c: Cliente, porId: Map<string, Perfil>, u: Umbrales): Cliente {
  const alerta = alertaCliente(porId.get(c.perfil), u);
  return { ...c, alerta, accion: ACCION_POR_ALERTA[alerta] };
}

/** Prioridad de contacto a partir del nivel (1 = primer contacto, 3 = no insistir). */
export type Prioridad = 'alta' | 'media' | 'baja';
export const prioridadDe = (nivel: number): Prioridad => (nivel <= 1 ? 'alta' : nivel === 2 ? 'media' : 'baja');
export const PRIORIDAD_LABEL: Record<Prioridad, string> = { alta: 'Alta', media: 'Media', baja: 'Baja' };
