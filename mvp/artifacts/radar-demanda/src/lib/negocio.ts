import type { Cliente, Perfil } from '@workspace/api-client-react';
import { COLUMNAS, FILAS } from '@/theme/tokens';
import { CORTE_A_DESEMBOLSO } from './meses';

export type NivelProb = 'alta' | 'media' | 'baja';

/** Niveles de probabilidad de desembolso (cortes fijos, legibles para el ejecutivo). */
export const CORTES_NIVEL = { alta: 0.3, media: 0.15 };
export const nivelProb = (p: number): NivelProb => (p >= CORTES_NIVEL.alta ? 'alta' : p >= CORTES_NIVEL.media ? 'media' : 'baja');
export const NIVEL_LABEL: Record<NivelProb, string> = { alta: 'Alta', media: 'Media', baja: 'Baja' };

export const tituloPerfil = (p: Perfil) =>
  `${p.id} · Avance ${FILAS[p.fila] ?? '—'} · ${COLUMNAS[p.columna] ?? '—'} de la deuda en el banco`;

/** Canal, ventana y prioridad sugeridos por tipo de alerta (playbook de la sección 9). */
export const PLAYBOOK: Record<string, { accion: string; canal: string; ventana: string; prioridad: number; guion: string }> = {
  fuga: {
    accion: 'Oferta de compra de deuda o consolidación con mejor tasa',
    canal: 'Llamada del ejecutivo', ventana: 'Esta semana', prioridad: 1,
    guion: 'Hola, le saluda su ejecutivo. Vimos que podría ordenar sus deudas en una sola cuota. ¿Le cuento en dos minutos cómo funciona? Si prefiere, le escribo luego.',
  },
  oportunidad: {
    accion: 'Ampliación o crédito preaprobado',
    canal: 'App y WhatsApp primero, luego llamada', ventana: 'Próximas 2 semanas', prioridad: 2,
    guion: 'Hola, tenemos una propuesta de crédito pensada para usted, sujeta a evaluación. ¿Le comparto los detalles por aquí? Si no es buen momento, no hay problema.',
  },
  cambio_brusco: {
    accion: 'Revisar la causa con el equipo antes de lanzar la campaña',
    canal: 'Revisión interna', ventana: 'Antes de lanzar', prioridad: 3,
    guion: 'Sin contacto todavía: confirmar con el equipo de riesgos y producto qué explica el cambio del perfil.',
  },
  baja_confianza: {
    accion: 'No decidir solo con el modelo; muestra pequeña de prueba',
    canal: 'Prueba controlada (muestra pequeña)', ventana: 'Piloto de 2 semanas', prioridad: 4,
    guion: 'Hola, queremos conocer mejor lo que necesita. ¿Le puedo hacer dos preguntas rápidas? Si prefiere, lo dejamos para otro momento.',
  },
  ninguna: {
    accion: 'Mantener comunicación habitual',
    canal: 'Comunicación pasiva (app, correo)', ventana: 'Ciclo normal', prioridad: 5,
    guion: 'Comunicación general de productos, sin llamada dirigida.',
  },
};

export const playbook = (alerta: string) => PLAYBOOK[alerta] ?? PLAYBOOK.ninguna;

/** Tasa ponderada por clientes de un grupo de perfiles. */
export function tasaGrupo(ps: Perfil[]) {
  const n = ps.reduce((s, p) => s + p.n_clientes, 0);
  return n ? ps.reduce((s, p) => s + p.tasa_estimada * p.n_clientes, 0) / n : 0;
}

export function vsFilaColumna(p: Perfil, todos: Perfil[]) {
  const fila = todos.filter((x) => x.fila === p.fila && x.id !== p.id);
  const col = todos.filter((x) => x.columna === p.columna && x.id !== p.id);
  return { fila: p.tasa_estimada - tasaGrupo(fila), columna: p.tasa_estimada - tasaGrupo(col) };
}

export const fmtPp = (x: number) => {
  const v = Math.round(x * 1000) / 10;
  return (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v).toFixed(Number.isInteger(v) ? 0 : 1) + ' pp';
};

/**
 * Serie para la tendencia del perfil, rotulada por mes de desembolso: los cortes may–ago de
 * `historico` son los desembolsos reales de jun–sep; oct es la estimación con su rango.
 */
export function serieHistorica(p: Perfil) {
  const pts: { mes: string; real?: number; est?: number; banda?: [number, number] }[] = Object.entries(CORTE_A_DESEMBOLSO)
    .filter(([k]) => typeof p.historico?.[k] === 'number')
    .map(([k, m]) => ({ mes: m.corto, real: p.historico[k] }));
  const last = pts[pts.length - 1];
  if (last) { last.est = last.real; last.banda = [last.real!, last.real!]; }
  pts.push({ mes: 'Oct', est: p.tasa_estimada, banda: [p.rango[0] ?? p.tasa_estimada, p.rango[1] ?? p.tasa_estimada] });
  return pts;
}

export function contarNiveles(clientes: Cliente[]) {
  const out: Record<NivelProb, number> = { alta: 0, media: 0, baja: 0 };
  for (const c of clientes) out[nivelProb(c.prob_octubre)]++;
  return out;
}

/** Driver en texto, aunque venga como objeto {texto|nombre, peso}. */
export function driverTexto(d: unknown): { texto: string; peso: number | null } {
  if (typeof d === 'string') return { texto: d, peso: null };
  const o = (d ?? {}) as Record<string, unknown>;
  const peso = typeof o.peso === 'number' ? o.peso : typeof o.shap === 'number' ? o.shap : null;
  return { texto: String(o.texto ?? o.nombre ?? o.variable ?? ''), peso };
}

export function descargarCsv(nombre: string, filas: Record<string, unknown>[]) {
  if (!filas.length) return;
  const cols = Object.keys(filas[0]);
  const esc = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const csv = '﻿' + [cols.join(','), ...filas.map((f) => cols.map((c) => esc(f[c])).join(','))].join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  a.click();
  URL.revokeObjectURL(url);
}

/** Color de la barra de probabilidad: escala de azul marino según el valor (sin coral). */
export function colorProb(p: number) {
  const t = Math.min(1, Math.max(0, p / 0.45));
  const a = [0xb7, 0xc3, 0xd9], b = [0x14, 0x28, 0x4b];
  const c = a.map((x, i) => Math.round(x + (b[i] - x) * t));
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}
