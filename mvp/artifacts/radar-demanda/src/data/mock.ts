import type { Cliente, ModeloMeta, Perfil, PerfilAlerta, Validacion } from '@workspace/api-client-react';

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALERTAS: Record<string, PerfilAlerta> = {
  P01: 'fuga', P16: 'fuga', P11: 'fuga', P07: 'oportunidad', P12: 'oportunidad', P18: 'oportunidad',
  P03: 'cambio_brusco', P14: 'cambio_brusco', P05: 'baja_confianza', P20: 'baja_confianza',
};
const ACCION: Record<PerfilAlerta, string> = {
  fuga: 'Oferta de compra de deuda',
  oportunidad: 'Preaprobado con tasa preferente',
  cambio_brusco: 'Llamada de seguimiento',
  baja_confianza: 'Revisar con el equipo de riesgos',
  ninguna: 'Mantener comunicación habitual',
};
const DRIVERS = [
  'Su deuda en el sistema creció en los últimos meses',
  'Usa 3 o más entidades',
  'Está cerca de terminar su crédito',
  'Mayor uso de tarjetas de crédito',
  'Concentra su deuda en este banco',
  'Buen historial de pagos',
];

export function mockPerfiles(): Perfil[] {
  const r = rng(2025);
  const out: Perfil[] = [];
  for (let i = 0; i < 20; i++) {
    const id = 'P' + String(i + 1).padStart(2, '0');
    const fila = Math.floor(i / 5);
    const columna = i % 5;
    let tasa = 0.06 + fila * 0.045 + r() * 0.06 - columna * 0.008;
    if (id === 'P16') tasa = 0.27;
    if (id === 'P01') tasa = 0.214;
    tasa = Math.round(tasa * 1000) / 1000;
    const half = 0.015 + r() * 0.04 + (ALERTAS[id] === 'baja_confianza' ? 0.05 : 0);
    const n = id === 'P16' ? 4820 : Math.round(900 + r() * 5200);
    const months = ['may', 'jun', 'jul', 'ago', 'sep'];
    const historico: Record<string, number> = {};
    months.forEach((m, k) => { historico[m] = Math.max(0.01, Math.round((tasa + (r() - 0.55) * 0.05 - (4 - k) * 0.004) * 1000) / 1000); });
    const alerta = ALERTAS[id] ?? 'ninguna';
    const d0 = Math.floor(r() * DRIVERS.length);
    const drivers = id === 'P16' ? DRIVERS.slice(0, 3) : [0, 1, 2].map((k) => DRIVERS[(d0 + k * 2) % DRIVERS.length]);
    const flujos = [] as { hacia: string; clientes: number }[];
    if (columna < 4 && r() > 0.35) flujos.push({ hacia: 'P' + String(i + 2).padStart(2, '0'), clientes: Math.round(40 + r() * 300) });
    if (fila < 3 && r() > 0.45) flujos.push({ hacia: 'P' + String(i + 6).padStart(2, '0'), clientes: Math.round(30 + r() * 220) });
    if (id === 'P16') flujos.push({ hacia: 'P11', clientes: 320 });
    out.push({
      id, fila, columna, tasa_estimada: tasa,
      rango: [Math.max(0, Math.round((tasa - half) * 1000) / 1000), Math.round((tasa + half) * 1000) / 1000],
      n_clientes: n, historico, alerta,
      bandera_riesgo: id === 'P01' || id === 'P16',
      drivers, accion: ACCION[alerta], flujos,
    });
  }
  return out;
}

export function mockMeta(): ModeloMeta {
  return { features: [], sliders: [], rangos: {}, nombres: {}, datos_ejemplo: true, modelo_disponible: false };
}

// ---- Parte 2/3: ejemplos para clientes, validación y cliente típico (sólo si no hay API ni public/data) ----
const MESES = ['may', 'jun', 'jul', 'ago', 'sep'];

export function mockBase(): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (let i = 0; i < 20; i++) {
    const fila = Math.floor(i / 5), col = i % 5;
    out['P' + String(i + 1).padStart(2, '0')] = {
      avance_pago: [15, 35, 55, 78][fila], pct_deuda_banco: [12, 37, 62, 87, 100][col],
      deuda_sistema: 15000 + i * 1750, n_entidades: Math.max(1, 4 - col), uso_tarjetas: 25 + (i * 7) % 60,
    };
  }
  return out;
}

export function mockClientes(perfiles: Perfil[]): Cliente[] {
  const base = mockBase();
  return perfiles.flatMap((p, i) => [0, 1, 2].map((n) => {
    const b = base[p.id];
    return {
      id: 'CLI-' + String(i * 3 + n + 1).padStart(5, '0'), perfil: p.id,
      prob_octubre: Math.round((p.tasa_estimada + (n - 1) * 0.015) * 1000) / 1000, rango: p.rango,
      razones: p.drivers.slice(0, 3), alerta: p.alerta, bandera_riesgo: p.bandera_riesgo,
      confianza_seguimiento: ['alta', 'media', 'baja'][n], meses_seguidos: 5 - n,
      fin_estimado_credito: p.fila === 3 ? 'Noviembre 2025' : null, accion: p.accion, nivel_contacto: n + 1,
      trayectoria: MESES.map((mes, j) => ({ mes, perfil: p.id, avance_pago: Math.max(0, b.avance_pago - (4 - j) * 5),
        pct_deuda_banco: b.pct_deuda_banco, deuda_sistema: b.deuda_sistema - (4 - j) * 600, n_entidades: b.n_entidades,
        uso_tarjetas: b.uso_tarjetas, desembolso: j === 1 && n === 0 })),
      proyeccion: {
        fuera: { perfil: 'P' + String(Math.max(0, p.columna - 1) + 1).padStart(2, '0'), prob: p.tasa_estimada * 0.6 },
        banco: { perfil: 'P' + String(Math.min(4, p.columna + 1) + 1).padStart(2, '0'), prob: p.tasa_estimada * 0.4 },
        no_desembolsa: { prob: 1 - p.tasa_estimada },
      },
    } as Cliente;
  }));
}

export function mockValidacion(perfiles: Perfil[]): Validacion {
  const items = perfiles.map((p, i) => {
    const real = p.historico.ago ?? p.tasa_estimada;
    const estimado = Math.round((real + ((i % 5) - 2) * 0.006) * 1000) / 1000;
    return { id: p.id, real, estimado, error: Math.abs(estimado - real) };
  });
  return {
    perfiles: items,
    error_medio_global: items.reduce((s, x) => s + x.error, 0) / Math.max(1, items.length),
    calibracion: [0.1, 0.15, 0.2, 0.25, 0.3].map((e) => ({ estimado: e, real: e - 0.006 })),
  };
}
