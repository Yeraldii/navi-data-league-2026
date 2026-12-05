import { useSyncExternalStore } from 'react';
import type { Perfil } from '@workspace/api-client-react';
import type { Umbrales } from '@/lib/umbrales';

/** Conteos por perfil sobre todos los clientes del corte (vienen de perfiles.json → niveles / clientes_riesgo). */
export interface Niveles { alta: number; media: number; baja: number; riesgo: number; alta_riesgo: number }

export function nivelesDe(p: Perfil): Niveles {
  const n = (p as unknown as { niveles?: Partial<Niveles> }).niveles ?? {};
  const riesgo = (p as unknown as { clientes_riesgo?: number }).clientes_riesgo;
  return { alta: n.alta ?? 0, media: n.media ?? 0, baja: n.baja ?? 0, riesgo: n.riesgo ?? riesgo ?? 0, alta_riesgo: n.alta_riesgo ?? 0 };
}
export const clientesRiesgo = (p: Perfil) => nivelesDe(p).riesgo;
export const esperanSacar = (p: Perfil, tasa = p.tasa_estimada) => p.n_clientes * tasa;

/** Tipo de acción comercial según la alerta del perfil. Una oportunidad cerca del umbral (< umbral + 3 pp) va a
 *  contacto selectivo en vez de preaprobado: demanda alta, pero no tanto como para ofrecer un preaprobado. */
export type TipoAccion = 'retener' | 'preaprobar' | 'selectivo' | 'revisar' | 'prueba';
export const MARGEN_PREAPROBADO = 0.03;

export function tipoAccion(p: Perfil, u: Umbrales, tasa = p.tasa_estimada): TipoAccion | null {
  if (p.alerta === 'fuga') return 'retener';
  if (p.alerta === 'oportunidad') return tasa >= u.oportunidad_tasa + MARGEN_PREAPROBADO ? 'preaprobar' : 'selectivo';
  if (p.alerta === 'cambio_brusco') return 'revisar';
  if (p.alerta === 'baja_confianza') return 'prueba';
  return null;
}

export const ACCION: Record<TipoAccion, { nombre: string; corta: string; oferta: string; canal: string }> = {
  retener: { nombre: 'Retener demanda de fuga', corta: 'Compra de deuda', oferta: 'Oferta de compra de deuda', canal: 'ejecutivo y app' },
  preaprobar: { nombre: 'Preaprobar oportunidades', corta: 'Crédito preaprobado', oferta: 'Crédito preaprobado', canal: 'app y correo' },
  selectivo: { nombre: 'Contacto selectivo', corta: 'Contacto selectivo', oferta: 'Seguimiento', canal: 'correo' },
  revisar: { nombre: 'Revisar cambio brusco', corta: 'Revisar antes de contactar', oferta: 'Revisión de la causa', canal: 'analista' },
  prueba: { nombre: 'Muestra de prueba', corta: 'Muestra de prueba', oferta: 'Contacto a una muestra pequeña', canal: 'correo' },
};

// ---------------------------------------------------------------------------------------------------------------
// Acciones del plan: las 3 base se derivan de las alertas vigentes; las creadas desde Alertas se guardan.
// ---------------------------------------------------------------------------------------------------------------
export type EstadoAccion = 'borrador' | 'aprobada';
export interface Accion { id: string; tipo: TipoAccion | 'mixta'; nombre: string; oferta: string; canal: string; perfiles: string[]; propia?: boolean }
export interface Supuestos { contactados: number; mejora: number; ticket: number }
interface EstadoPlan { estados: Record<string, EstadoAccion>; propias: Accion[]; supuestos: Supuestos }

export const SUPUESTOS_DEFECTO: Supuestos = { contactados: 0.7, mejora: 0.15, ticket: 8000 };
export const GRUPO_CONTROL = 0.1;
const CLAVE = 'radar.plan.v1';
const listeners = new Set<() => void>();
let estado: EstadoPlan = leer();

function leer(): EstadoPlan {
  const base: EstadoPlan = { estados: {}, propias: [], supuestos: SUPUESTOS_DEFECTO };
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(CLAVE) : null;
    const v = raw ? (JSON.parse(raw) as Partial<EstadoPlan>) : {};
    return { estados: v.estados ?? {}, propias: Array.isArray(v.propias) ? v.propias : [], supuestos: { ...SUPUESTOS_DEFECTO, ...(v.supuestos ?? {}) } };
  } catch { return base; }
}
function guardar(nuevo: EstadoPlan) {
  estado = nuevo;
  try { localStorage.setItem(CLAVE, JSON.stringify(estado)); } catch { /* modo privado: sólo en memoria */ }
  listeners.forEach((l) => l());
}
export function usePlan(): EstadoPlan {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => estado, () => estado);
}
export const aprobarAccion = (id: string) => guardar({ ...estado, estados: { ...estado.estados, [id]: 'aprobada' } });
export const setSupuestos = (s: Partial<Supuestos>) => guardar({ ...estado, supuestos: { ...estado.supuestos, ...s } });

export function accionesBase(perfiles: Perfil[], u: Umbrales): Accion[] {
  return (['retener', 'preaprobar', 'selectivo'] as const)
    .map((t) => ({ id: t, tipo: t, ...ACCION[t], perfiles: perfiles.filter((p) => tipoAccion(p, u) === t).map((p) => p.id).sort() }))
    .filter((a) => a.perfiles.length > 0);
}

/** Desde Alertas: si la selección coincide con una acción base, se usa esa; si no, se crea una propia. */
export function crearAccion(seleccion: Perfil[], u: Umbrales, base: Accion[]): string {
  const ids = seleccion.map((p) => p.id).sort();
  const igual = base.find((a) => a.perfiles.join() === ids.join());
  if (igual) return igual.id;
  const tipos = Array.from(new Set(seleccion.map((p) => tipoAccion(p, u)).filter(Boolean))) as TipoAccion[];
  const t = tipos.length === 1 ? tipos[0] : null;
  const accion: Accion = {
    id: 'a' + Date.now().toString(36), tipo: t ?? 'mixta', propia: true, perfiles: ids,
    nombre: t ? `${ACCION[t].nombre} · ${ids.join(', ')}` : `Acción combinada · ${ids.join(', ')}`,
    oferta: t ? ACCION[t].oferta : 'Oferta según la alerta de cada perfil', canal: t ? ACCION[t].canal : 'ejecutivo',
  };
  guardar({ ...estado, propias: [...estado.propias, accion] });
  return accion.id;
}

/** Escenario con los supuestos: control fijo del 10%, contactados sobre el resto, mejora sobre los contactados. */
export function escenario(objetivoNeto: number, s: Supuestos) {
  const control = Math.round(objetivoNeto * GRUPO_CONTROL);
  const contactados = Math.round((objetivoNeto - control) * s.contactados);
  const exito = contactados * s.mejora;
  return { control, contactados, exito: Math.round(exito), cartera: exito * s.ticket };
}
