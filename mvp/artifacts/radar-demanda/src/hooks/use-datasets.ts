import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Cliente, Validacion } from '@workspace/api-client-react';
import { mockBase, mockClientes, mockPerfiles, mockValidacion } from '@/data/mock';
import { useRadarData, type DataSource } from './use-radar-data';
import { derivarCliente, useUmbrales } from '@/lib/umbrales';

/** Fila base (cliente típico) por perfil: variable → valor. */
export type BaseRow = Record<string, number | null>;
export type BasePorPerfil = Record<string, BaseRow>;

interface Loaded<T> { data: T; source: DataSource }

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

/**
 * API → JSON local de public/data (si la API falla o tarda > 3 s) → datos de ejemplo.
 * Nunca lanza: la pantalla siempre recibe algo que mostrar.
 */
async function cargar<T>(api: string, file: string, valid: (v: unknown) => boolean, mock: () => T, normalizar: (v: unknown) => T): Promise<Loaded<T>> {
  try {
    const v = await getJson(import.meta.env.BASE_URL + 'api/' + api);
    if (valid(v)) return { data: normalizar(v), source: 'api' };
  } catch { /* sigue con el respaldo local */ }
  try {
    const v = await getJson(import.meta.env.BASE_URL + 'data/' + file);
    if (valid(v)) return { data: normalizar(v), source: 'local' };
  } catch { /* sigue con el generador */ }
  return { data: mock(), source: 'ejemplo' };
}

const arr = (v: unknown) => (Array.isArray(v) ? v : []);
const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

export function normalizarCliente(raw: unknown): Cliente {
  const c = (raw ?? {}) as Record<string, unknown>;
  const prob = num(c.prob_octubre);
  const rango = arr(c.rango).filter((x) => typeof x === 'number') as number[];
  return {
    ...(c as object),
    id: String(c.id ?? ''),
    perfil: String(c.perfil ?? ''),
    prob_octubre: prob,
    rango: rango.length >= 2 ? rango : [prob, prob],
    razones: arr(c.razones).map(String),
    alerta: typeof c.alerta === 'string' ? c.alerta : 'ninguna',
    bandera_riesgo: !!c.bandera_riesgo,
    confianza_seguimiento: typeof c.confianza_seguimiento === 'string' ? c.confianza_seguimiento : 'baja',
    fin_estimado_credito: typeof c.fin_estimado_credito === 'string' ? c.fin_estimado_credito : null,
    accion: typeof c.accion === 'string' ? c.accion : '',
    nivel_contacto: num(c.nivel_contacto, 1),
    trayectoria: arr(c.trayectoria) as Cliente['trayectoria'],
    proyeccion: (c.proyeccion && typeof c.proyeccion === 'object' ? c.proyeccion : {}) as Cliente['proyeccion'],
  } as Cliente;
}

export function useClientes() {
  return useQuery({
    queryKey: ['datos', 'clientes'],
    staleTime: Infinity,
    queryFn: () => cargar<Cliente[]>('clientes', 'clientes.json', Array.isArray, () => mockClientes(mockPerfiles()),
      (v) => arr(v).map(normalizarCliente).filter((c) => c.id)),
  });
}

export function normalizarValidacion(raw: unknown): Validacion {
  const v = (raw ?? {}) as Record<string, unknown>;
  const perfiles = arr(v.perfiles).map((p) => {
    const r = (p ?? {}) as Record<string, unknown>;
    const real = num(r.real ?? r.observado);
    const estimado = num(r.estimado ?? r.pred ?? r.prediccion);
    return { ...r, id: String(r.id ?? r.perfil ?? ''), real, estimado, error: num(r.error, Math.abs(estimado - real)) };
  });
  const calibracion = arr(v.calibracion).map((p) => {
    const r = (p ?? {}) as Record<string, unknown>;
    return { ...r, estimado: num(r.estimado ?? r.pred ?? r.prediccion), real: num(r.real ?? r.observado) };
  });
  const media = perfiles.length ? perfiles.reduce((s, p) => s + p.error, 0) / perfiles.length : 0;
  return { ...(v as object), perfiles, calibracion, error_medio_global: num(v.error_medio_global, media) } as Validacion;
}

export function useValidacion() {
  return useQuery({
    queryKey: ['datos', 'validacion'],
    staleTime: Infinity,
    queryFn: () => cargar<Validacion>('validacion', 'validacion.json', (v) => !!v && typeof v === 'object', () => mockValidacion(mockPerfiles()), normalizarValidacion),
  });
}

/** base_por_perfil admite un objeto indexado por perfil o filas con perfil/id. */
export function normalizarBase(raw: unknown): BasePorPerfil {
  const out: BasePorPerfil = {};
  const rows: [string, unknown][] = Array.isArray(raw)
    ? raw.map((r) => [String((r as Record<string, unknown>)?.perfil ?? (r as Record<string, unknown>)?.id ?? ''), r])
    : Object.entries((raw ?? {}) as Record<string, unknown>);
  for (const [id, row] of rows) {
    if (!id || !row || typeof row !== 'object') continue;
    const clean: BaseRow = {};
    for (const [k, val] of Object.entries(row as Record<string, unknown>)) {
      if (k === 'perfil' || k === 'id') continue;
      clean[k] = typeof val === 'number' && Number.isFinite(val) ? val : null;
    }
    out[id] = clean;
  }
  return out;
}

export function useBasePorPerfil() {
  return useQuery({
    queryKey: ['datos', 'base'],
    staleTime: Infinity,
    queryFn: () => cargar<BasePorPerfil>('base_por_perfil', 'base_por_perfil.json', (v) => !!v && typeof v === 'object', mockBase, normalizarBase),
  });
}

/** Clientes con alerta y acción derivadas de la regla de su perfil (ver lib/umbrales). */
export function useClientesDerivados() {
  const q = useClientes();
  const { perfiles } = useRadarData();
  const u = useUmbrales();
  const data = useMemo(() => {
    const porId = new Map((perfiles ?? []).map((p) => [p.id, p]));
    return (q.data?.data ?? []).map((c) => derivarCliente(c, porId, u));
  }, [q.data, perfiles, u]);
  return { clientes: data, source: q.data?.source, isLoading: q.isLoading || !perfiles };
}
