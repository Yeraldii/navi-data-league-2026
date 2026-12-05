import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useGetMeta, useGetPerfiles, getGetMetaQueryKey, getGetPerfilesQueryKey, type ModeloMeta, type Perfil } from '@workspace/api-client-react';
import { mockMeta, mockPerfiles } from '@/data/mock';
import { aplicarUmbrales, useUmbrales } from '@/lib/umbrales';

export type DataSource = 'api' | 'local' | 'ejemplo';

async function loadLocal<T>(file: string, valid: (v: unknown) => boolean): Promise<T | null> {
  try {
    const res = await fetch(import.meta.env.BASE_URL + 'data/' + file, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return null;
    const json: unknown = await res.json();
    return valid(json) ? (json as T) : null;
  } catch {
    return null;
  }
}

export function useRadarData() {
  const [sigP] = useState(() => AbortSignal.timeout(3000));
  const [sigM] = useState(() => AbortSignal.timeout(3000));

  const api = useGetPerfiles({ query: { queryKey: getGetPerfilesQueryKey(), retry: false, staleTime: Infinity }, request: { signal: sigP } });
  const apiMeta = useGetMeta({ query: { queryKey: getGetMetaQueryKey(), retry: false, staleTime: Infinity }, request: { signal: sigM } });

  const apiOk = Array.isArray(api.data) && api.data.length > 0;
  const needFallback = api.isError || (api.isSuccess && !apiOk);

  const local = useQuery({
    queryKey: ['fallback', 'perfiles'],
    enabled: needFallback,
    staleTime: Infinity,
    queryFn: async () => {
      const l = await loadLocal<Perfil[]>('perfiles.json', (v) => Array.isArray(v) && v.length > 0);
      return l ? { perfiles: l, source: 'local' as DataSource } : { perfiles: mockPerfiles(), source: 'ejemplo' as DataSource };
    },
  });
  const localMeta = useQuery({
    queryKey: ['fallback', 'meta'],
    enabled: apiMeta.isError,
    staleTime: Infinity,
    queryFn: async () => (await loadLocal<ModeloMeta>('modelo_meta.json', (v) => !!v && typeof v === 'object')) ?? mockMeta(),
  });

  const crudos: Perfil[] | undefined = apiOk ? api.data : local.data?.perfiles;
  // Umbrales editables (sección Alertas): recalculan la alerta de cada perfil en vivo.
  const umbrales = useUmbrales();
  const perfiles = useMemo(() => (crudos ? aplicarUmbrales(crudos, umbrales) : undefined), [crudos, umbrales]);
  const source: DataSource | undefined = apiOk ? 'api' : local.data?.source;
  const meta: ModeloMeta | undefined = apiMeta.data ?? localMeta.data;
  const offline = api.isError || apiMeta.isError;
  const datosEjemplo = source === 'ejemplo' || !!meta?.datos_ejemplo;
  const isLoading = !perfiles && (api.isLoading || local.isLoading || needFallback);

  return { perfiles, meta, source, offline, datosEjemplo, isLoading };
}

export function tasaGlobal(perfiles: Perfil[]) {
  const n = perfiles.reduce((s, p) => s + p.n_clientes, 0);
  return n ? perfiles.reduce((s, p) => s + p.n_clientes * p.tasa_estimada, 0) / n : 0;
}

export function useReducedMotion() {
  const [r] = useState(() => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  return r;
}

export function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}
