import { useEffect, useRef, useState } from 'react';
import type { Perfil } from '@workspace/api-client-react';

/**
 * `historico` viene indexado por mes de CORTE (may, jun, jul, ago): la tasa de un corte es la
 * proporción que desembolsó el MES SIGUIENTE. En pantalla se rotula por mes de desembolso.
 * Octubre (corte sep) es la estimación del modelo (`tasa_estimada`).
 */
export const CORTE_A_DESEMBOLSO: Record<string, { corto: string; largo: string }> = {
  may: { corto: 'Jun', largo: 'Junio' },
  jun: { corto: 'Jul', largo: 'Julio' },
  jul: { corto: 'Ago', largo: 'Agosto' },
  ago: { corto: 'Sep', largo: 'Septiembre' },
};

export interface MesVista { key: string; corto: string; largo: string; real: boolean }
export const OCTUBRE: MesVista = { key: 'oct', corto: 'Oct', largo: 'Octubre', real: false };

export function mesesDisponibles(perfiles: Perfil[] | undefined): MesVista[] {
  const reales = Object.keys(CORTE_A_DESEMBOLSO)
    .filter((k) => perfiles?.some((p) => typeof p.historico?.[k] === 'number'))
    .map((k) => ({ key: k, ...CORTE_A_DESEMBOLSO[k], real: true }));
  return [...reales, OCTUBRE];
}

export function tasaMes(p: Perfil, key: string): number | null {
  if (key === 'oct') return p.tasa_estimada;
  const v = p.historico?.[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Tasa global del mes ponderada por clientes (con el tamaño actual de cada perfil). */
export function tasaGlobalMes(perfiles: Perfil[], key: string) {
  let n = 0, s = 0;
  for (const p of perfiles) {
    const v = tasaMes(p, key);
    if (v == null) continue;
    n += p.n_clientes;
    s += p.n_clientes * v;
  }
  return n ? s / n : 0;
}

/** Interpola un número hacia su nuevo valor en `ms` (sin animación si reduced). */
export function useAnimatedNumber(value: number, ms = 600, reduced = false) {
  const [v, setV] = useState(value);
  const from = useRef(value);
  const cur = useRef(value);
  useEffect(() => {
    if (reduced) { cur.current = value; setV(value); return; }
    from.current = cur.current;
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      cur.current = from.current + (value - from.current) * e;
      setV(cur.current);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms, reduced]);
  return v;
}
