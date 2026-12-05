import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Bar, CartesianGrid, Cell, ComposedChart, LabelList, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, X } from 'lucide-react';
import type { Perfil } from '@workspace/api-client-react';
import { useRadarData } from '@/hooks/use-radar-data';
import { colors, COLUMNAS, FILAS } from '@/theme/tokens';
import { fmtInt } from '@/lib/format';
import { tasaGrupo } from '@/lib/negocio';
import { CORTE_A_DESEMBOLSO } from '@/lib/meses';
import { ACCION, esperanSacar, nivelesDe, tipoAccion, type TipoAccion } from '@/lib/plan';
import { useUmbrales } from '@/lib/umbrales';

const NAVY = colors.navy;
const GRIS = '#B9C0D8';
const COMPARADO = '#E3A72F';
const NIVEL = { alta: '#E0705F', media: '#EBC75A', baja: '#C3CAE6' } as const;
const ETIQUETA_ALERTA: Record<string, { label: string; bg: string; fg: string }> = {
  fuga: { label: 'Fuga', bg: '#FBE3DD', fg: '#C4513F' },
  oportunidad: { label: 'Oportunidad', bg: '#DFE8F7', fg: '#2F5DA8' },
  cambio_brusco: { label: 'Cambio brusco', bg: '#F6E9B2', fg: '#7A5B00' },
  baja_confianza: { label: 'Baja confianza', bg: '#ECEDF0', fg: '#4F5563' },
  ninguna: { label: 'Sin alerta', bg: '#ECEDF0', fg: '#4F5563' },
};
/** "De cada 100 clientes": las tasas se muestran como número de clientes de cada 100. */
const de100 = (x: number) => { const v = Math.round(x * 1000) / 10; return Number.isInteger(v) ? String(v) : v.toFixed(1); };
const ordinal = (n: number) => `${n}.º`;

interface Comparativo { variable: string; nombre: string; formato: 'por100' | 'num' | 'soles'; perfil: number; total: number }
const comparativoDe = (p: Perfil) => ((p as unknown as { comparativo?: Comparativo[] }).comparativo ?? []);
const fmtValor = (v: number, f: Comparativo['formato']) =>
  f === 'soles' ? 'S/ ' + fmtInt(Math.round(v / 100) * 100) : f === 'por100' ? String(Math.round(v)) : v.toFixed(1);

function Kpi({ titulo, valor, extra, pie, borde, oscuro }: { titulo: string; valor: React.ReactNode; extra?: React.ReactNode; pie: React.ReactNode; borde: string; oscuro?: boolean }) {
  return (
    <div className={'rounded-2xl border-t-4 p-4 shadow-[0_1px_2px_rgba(20,40,75,0.06)] ' + (oscuro ? 'bg-navy text-cream' : 'bg-white text-navy')} style={{ borderTopColor: borde }}>
      <div className={'text-[10.5px] font-semibold uppercase tracking-wider ' + (oscuro ? 'text-baby' : 'text-navy/70')}>{titulo}</div>
      <div className="mt-1.5 flex items-baseline gap-1.5"><span className="num text-[30px] font-semibold leading-none">{valor}</span>{extra}</div>
      <div className={'mt-1.5 text-[11.5px] leading-snug ' + (oscuro ? 'text-cream/80' : 'text-navy/70')}>{pie}</div>
    </div>
  );
}

function Tarjeta({ titulo, children, className = '' }: { titulo: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={'card-soft p-5 ' + className} aria-label={titulo}>
      <h2 className="text-[10.5px] font-semibold uppercase tracking-wider text-navy/70">{titulo}</h2>
      {children}
    </section>
  );
}

function pasos(t: TipoAccion | null, alta: number): React.ReactNode[] {
  if (t === 'retener') return [<><b>Oferta de compra de deuda</b> a clientes de probabilidad alta ({fmtInt(alta)}).</>, 'Contacto personalizado, no masivo.', 'Evaluar riesgo antes de ofrecer.'];
  if (t === 'preaprobar') return [<><b>Crédito preaprobado</b> a clientes de probabilidad alta ({fmtInt(alta)}).</>, 'Primero app y correo; luego llamada a quien responda.', 'Sujeto a evaluación de capacidad de pago.'];
  if (t === 'selectivo') return [<><b>Contacto selectivo</b> a clientes de probabilidad alta ({fmtInt(alta)}).</>, 'Canal de bajo costo (correo o app).', 'Medir la respuesta antes de ampliar.'];
  if (t === 'revisar') return [<><b>Revisar la causa</b> del cambio antes de la campaña.</>, 'No contactar hasta entender el movimiento.', 'Volver a mirar en el próximo corte.'];
  if (t === 'prueba') return [<><b>Muestra de prueba</b> pequeña: pocos clientes o cifra incierta.</>, 'Contacto de bajo costo.', 'Decidir con lo que responda la muestra.'];
  return [<><b>Mantener seguimiento</b>: demanda dentro de lo normal.</>, 'Sin campaña específica este mes.', 'Revisar en el próximo corte.'];
}

export default function PerfilDetalle() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { perfiles, meta, isLoading } = useRadarData();
  const u = useUmbrales();
  const [compId, setCompId] = useState<string>('');
  const p = perfiles?.find((x) => x.id === id);
  const comp = perfiles?.find((x) => x.id === compId && x.id !== id);

  const d = useMemo(() => {
    if (!p || !perfiles) return null;
    const total = perfiles.reduce((s, x) => s + x.n_clientes, 0) || 1;
    const glob = tasaGrupo(perfiles);
    const esperanTot = perfiles.reduce((s, x) => s + esperanSacar(x), 0) || 1;
    const porTasa = [...perfiles].sort((a, b) => b.tasa_estimada - a.tasa_estimada).findIndex((x) => x.id === p.id) + 1;
    const porVol = [...perfiles].sort((a, b) => esperanSacar(b) - esperanSacar(a)).findIndex((x) => x.id === p.id) + 1;
    const cortes = Object.keys(CORTE_A_DESEMBOLSO).filter((k) => typeof p.historico?.[k] === 'number');
    const globMes = (k: string) => {
      const ps = perfiles.filter((x) => typeof x.historico?.[k] === 'number');
      const n = ps.reduce((s, x) => s + x.n_clientes, 0);
      return n ? ps.reduce((s, x) => s + (x.historico![k] as number) * x.n_clientes, 0) / n : null;
    };
    // Mes atípico: el nivel general se sale > 25% del promedio de los demás meses (en estos datos, agosto).
    const globs = cortes.map((k) => globMes(k) ?? 0);
    const atipicoK = cortes.find((_, i) => { const otros = globs.filter((_, j) => j !== i); const m = otros.reduce((a, b) => a + b, 0) / (otros.length || 1); return globs[i] > m * 1.25; });
    const atipico = atipicoK ? CORTE_A_DESEMBOLSO[atipicoK].corto : null;
    const ultimo = cortes[cortes.length - 1];
    const serie = [
      ...cortes.map((k) => ({ x: CORTE_A_DESEMBOLSO[k].corto, k, p: p.historico![k] as number, t: globMes(k), c: comp && typeof comp.historico?.[k] === 'number' ? comp.historico[k] as number : null,
        banda: atipicoK === k ? 1 : null, pE: k === ultimo ? p.historico![k] as number : null, tE: k === ultimo ? globMes(k) : null, cE: k === ultimo && comp ? (comp.historico?.[k] as number) ?? null : null })),
      { x: 'Oct (est.)', k: 'oct', p: null, t: null, c: null, banda: null, pE: p.tasa_estimada, tE: glob, cE: comp ? comp.tasa_estimada : null },
    ];
    const fila = perfiles.filter((x) => x.fila === p.fila && x.id !== p.id);
    const col = perfiles.filter((x) => x.columna === p.columna && x.id !== p.id);
    const comparativo = comparativoDe(p)
      .filter((c) => Number.isFinite(c.perfil) && Number.isFinite(c.total) && c.total > 0)
      .map((c) => ({ ...c, peso: Math.abs(Math.log(Math.max(c.perfil, 1e-3) / c.total)) }))
      .sort((a, b) => b.peso - a.peso).slice(0, 3);
    return { total, glob, esperanTot, porTasa, porVol, serie, atipico, ultimo, fila, col, comparativo };
  }, [p, perfiles, comp]);

  if (isLoading) return <div className="px-8 pt-8"><div className="skeleton h-10 w-72" /><div className="skeleton mt-6 h-32" /></div>;
  if (!p || !d) {
    return (
      <div className="px-8 pt-8">
        <p className="text-[18px] font-semibold text-navy">Perfil no encontrado</p>
        <Link to="/" className="mt-2 inline-block text-[13px] text-navy underline">Volver a Perfiles</Link>
      </div>
    );
  }

  const n = nivelesDe(p);
  const tipo = tipoAccion(p, u);
  const alerta = ETIQUETA_ALERTA[p.alerta] ?? ETIQUETA_ALERTA.ninguna;
  const esperan = esperanSacar(p);
  const anterior = d.ultimo ? (p.historico?.[d.ultimo] as number) : null;
  const delta = anterior != null ? p.tasa_estimada - anterior : null;
  const mesAnterior = d.ultimo ? CORTE_A_DESEMBOLSO[d.ultimo].largo.toLowerCase() : '';
  const neto = n.alta - n.alta_riesgo;
  const umbralApal = (meta as { umbral_apalancamiento?: number } | undefined)?.umbral_apalancamiento ?? 24;
  const riesgoBanco = (() => {
    const m = meta as { clientes_riesgo_total?: number; clientes_total?: number } | undefined;
    return m?.clientes_riesgo_total && m.clientes_total ? m.clientes_riesgo_total / m.clientes_total : null;
  })();
  const donut = (['alta', 'media', 'baja'] as const).map((k) => ({ k, v: n[k] })).filter((x) => x.v > 0);
  const totalNiveles = n.alta + n.media + n.baja || p.n_clientes;
  const comparaBarras = [
    { label: p.id, v: p.tasa_estimada, color: NAVY },
    ...(comp ? [{ label: comp.id, v: comp.tasa_estimada, color: COMPARADO }] : []),
    { label: 'Mismo avance de pago', v: tasaGrupo(d.fila), color: '#EBC75A' },
    { label: 'Misma deuda fuera', v: tasaGrupo(d.col), color: '#7D93C9' },
    { label: 'Todos los perfiles', v: d.glob, color: GRIS },
  ];
  const maxBarra = Math.max(...comparaBarras.map((b) => b.v), 0.01);
  const diff100 = Math.round((p.tasa_estimada - d.glob) * 100);

  return (
    <div className="min-h-[100dvh] px-4 pb-24 pt-6 sm:px-8">
      <div className="text-[12px] text-ink-soft"><Link to="/" className="hover:underline">Perfiles</Link> › <b className="text-navy">{p.id}</b></div>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-navy sm:text-[28px]" data-testid="text-page-title">{p.id} · Tablero ejecutivo</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-navy/75">
            <span className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold" style={{ background: alerta.bg, color: alerta.fg }}>{alerta.label}</span>
            <span>Avance {FILAS[p.fila]} · {COLUMNAS[p.columna]} de la deuda en este banco</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <label className="relative">
            <span className="sr-only">Comparar con otro perfil</span>
            <select value={compId} onChange={(e) => setCompId(e.target.value)} data-testid="select-comparar"
              className="appearance-none rounded-xl border-2 border-navy bg-white py-2 pl-4 pr-8 text-[12.5px] font-semibold text-navy focus:outline-none">
              <option value="">Comparar</option>
              {(perfiles ?? []).filter((x) => x.id !== p.id).map((x) => <option key={x.id} value={x.id}>con {x.id}</option>)}
            </select>
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[10px] text-navy">▾</span>
          </label>
          {comp && (
            <button type="button" onClick={() => setCompId('')} className="inline-flex items-center gap-1 rounded-full bg-[#FBEFD2] px-2.5 py-1 text-[11.5px] font-medium text-navy" data-testid="button-quitar-comparacion">
              vs {comp.id} <X className="h-3 w-3" />
            </button>
          )}
          <button type="button" onClick={() => window.print()} data-testid="button-exportar-reporte"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#F2C94C] px-4 py-2.5 text-[12.5px] font-semibold text-navy hover:brightness-105">
            <Download className="h-3.5 w-3.5" /> Exportar reporte
          </button>
          <button type="button" onClick={() => navigate('/clientes?perfil=' + p.id)} data-testid="button-ver-clientes"
            className="rounded-xl bg-navy px-4 py-2.5 text-[12.5px] font-semibold text-cream hover:bg-navy-2">Ver clientes</button>
        </div>
      </header>

      {/* KPIs */}
      <section className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5" aria-label="Indicadores">
        <Kpi oscuro borde="#F2C94C" titulo="Tasa estimada · octubre" valor={de100(p.tasa_estimada) + '%'}
          pie={<>de cada 100 sacarían crédito · rango {de100(p.rango[0])}–{de100(p.rango[1])}%</>} />
        <Kpi borde={NAVY} titulo="Esperan sacar" valor={fmtInt(esperan)}
          pie={<>de {fmtInt(p.n_clientes)} clientes · {Math.round((esperan / d.esperanTot) * 100)}% de la demanda</>} />
        <Kpi borde="#EBC75A" titulo="Posición" valor={ordinal(d.porTasa)} extra={<span className="text-[13px] font-medium">de {perfiles?.length ?? 20}</span>}
          pie={<>por tasa · {ordinal(d.porVol)} por volumen</>} />
        <Kpi borde="#2F5DA8" titulo={`Frente a ${mesAnterior || 'el mes anterior'}`}
          valor={delta == null ? '—' : <span style={{ color: delta >= 0 ? '#3F9A6B' : '#C4513F' }}>{delta >= 0 ? '▲ +' : '▼ '}{(Math.round(delta * 1000) / 10).toFixed(1)}</span>}
          pie={anterior != null ? <>de cada 100 · {mesAnterior} fue {de100(anterior)}%</> : 'sin dato del mes anterior'} />
        <Kpi borde="#E0705F" titulo="Objetivo neto" valor={fmtInt(neto)}
          pie={<>prob. alta {fmtInt(n.alta)} menos {fmtInt(n.alta_riesgo)} con riesgo</>} />
      </section>

      {/* Evolución + donut */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Tarjeta titulo="Evolución · de cada 100 clientes">
          <div className="mt-3 h-[230px]" data-testid="chart-evolucion">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={d.serie} margin={{ top: 22, right: 26, bottom: 0, left: -12 }}>
                <CartesianGrid stroke={colors.line} vertical={false} />
                {/* Franja del mes atípico: una barra de alto completo en su eje propio (0–1). */}
                <YAxis yAxisId="banda" hide domain={[0, 1]} />
                {d.atipico && (
                  <Bar yAxisId="banda" dataKey="banda" barSize={76} fill="#F6E9B2" fillOpacity={0.8} isAnimationActive={false} legendType="none" name="banda">
                    <LabelList dataKey="banda" position="insideBottom" offset={8} formatter={(v: unknown) => (v ? `${d.atipico} atípico` : '')} style={{ fontSize: 10.5, fill: '#7A5B00', fontWeight: 600 }} />
                  </Bar>
                )}
                <XAxis dataKey="x" tick={{ fontSize: 11, fill: colors.inkSoft }} tickLine={false} axisLine={{ stroke: colors.line }} />
                <YAxis tickFormatter={(v: number) => Math.round(v * 100) + '%'} tick={{ fontSize: 11, fill: colors.inkSoft }} tickLine={false} axisLine={false} width={44} domain={[0, (max: number) => Math.ceil((max + 0.04) * 20) / 20]} />
                <Tooltip formatter={(v: unknown, name: string) => (name === 'banda' ? [null, null] : [de100(v as number) + ' de cada 100', name])}
                  contentStyle={{ borderRadius: 12, border: '1px solid ' + colors.line, fontSize: 12 }} />
                <Line name="Todos (aprox.)" dataKey="t" stroke={GRIS} strokeWidth={2} dot={{ r: 3, fill: GRIS }} isAnimationActive={false} connectNulls>
                  <LabelList dataKey="t" position="top" formatter={(v: unknown) => (typeof v === 'number' ? de100(v) : '')} style={{ fontSize: 10, fill: '#9AA3BD' }} />
                </Line>
                <Line name="Todos (est.)" dataKey="tE" stroke={GRIS} strokeWidth={2} strokeDasharray="4 4" dot={{ r: 3, fill: '#fff', stroke: GRIS }} isAnimationActive={false} connectNulls legendType="none" />
                {comp && <Line name={comp.id} dataKey="c" stroke={COMPARADO} strokeWidth={2} dot={{ r: 3, fill: COMPARADO }} isAnimationActive={false} connectNulls />}
                {comp && <Line name={comp.id + ' (est.)'} dataKey="cE" stroke={COMPARADO} strokeWidth={2} strokeDasharray="4 4" dot={{ r: 3, fill: '#fff', stroke: COMPARADO }} isAnimationActive={false} connectNulls />}
                <Line name={p.id} dataKey="p" stroke={NAVY} strokeWidth={2.5} dot={{ r: 4, fill: NAVY }} activeDot={{ r: 6 }} isAnimationActive={false} connectNulls>
                  <LabelList dataKey="p" position="top" formatter={(v: unknown) => (typeof v === 'number' ? de100(v) : '')} style={{ fontSize: 11, fill: NAVY, fontWeight: 600 }} />
                </Line>
                <Line name={p.id + ' (est.)'} dataKey="pE" stroke={NAVY} strokeWidth={2.5} strokeDasharray="4 4" dot={{ r: 4, fill: '#fff', stroke: NAVY, strokeWidth: 2 }} isAnimationActive={false} connectNulls>
                  <LabelList dataKey="pE" position="top" formatter={(v: unknown) => (typeof v === 'number' && v === p.tasa_estimada ? de100(v) : '')} style={{ fontSize: 11, fill: NAVY, fontWeight: 600 }} />
                </Line>
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-ink-soft">
            <span><span className="font-semibold text-navy">—</span> {p.id}</span>
            <span><span style={{ color: GRIS }} className="font-semibold">—</span> Todos (aprox.)</span>
            {comp && <span><span style={{ color: COMPARADO }} className="font-semibold">—</span> {comp.id}</span>}
            <span>· punteado = estimación · meses de desembolso</span>
          </p>
        </Tarjeta>

        <Tarjeta titulo="Clientes según probabilidad">
          <div className="relative mx-auto mt-2 h-[190px] w-[190px]" data-testid="chart-niveles">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={donut} dataKey="v" nameKey="k" innerRadius={62} outerRadius={88} paddingAngle={2} stroke="none" isAnimationActive={false}
                  onClick={(e: { k?: string }) => e?.k && navigate(`/clientes?perfil=${p.id}&nivel=${e.k}`)} className="cursor-pointer">
                  {donut.map((x) => <Cell key={x.k} fill={NIVEL[x.k]} />)}
                </Pie>
                <Tooltip formatter={(v: unknown, k: string) => [fmtInt(v as number) + ' clientes', 'Probabilidad ' + k]} contentStyle={{ borderRadius: 12, border: '1px solid ' + colors.line, fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
              <div><div className="num text-[26px] font-semibold leading-none text-navy">{fmtInt(totalNiveles)}</div><div className="text-[11px] text-ink-soft">clientes</div></div>
            </div>
          </div>
          <div className="mt-2 flex flex-wrap justify-center gap-x-3 gap-y-1 text-[11.5px] text-navy/75">
            {(['alta', 'media', 'baja'] as const).map((k) => (
              <Link key={k} to={`/clientes?perfil=${p.id}&nivel=${k}`} className="flex items-center gap-1 hover:underline" data-testid={'link-nivel-' + k}>
                <span className="h-2 w-2 rounded-full" style={{ background: NIVEL[k] }} />{k[0].toUpperCase() + k.slice(1)} <b className="num text-navy">{fmtInt(n[k])}</b>
              </Link>
            ))}
          </div>
          <p className="mt-2 text-center text-[10.5px] text-ink-soft">Alta ≥ 30% · media ≥ 15% · toca un tramo para ver esos clientes</p>
        </Tarjeta>
      </div>

      {/* Por qué · Cómo se compara · Qué hacer */}
      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Tarjeta titulo="Por qué · de cada 100 clientes">
          {d.comparativo.length === 0 ? (
            <ul className="mt-3 space-y-2 text-[12.5px] text-navy">{(p.drivers ?? []).slice(0, 3).map((t, i) => <li key={i}>• {String(t)}</li>)}</ul>
          ) : (
            <div className="mt-3 space-y-3.5">
              {d.comparativo.map((c) => {
                const vc = comp ? comparativoDe(comp).find((x) => x.variable === c.variable)?.perfil : undefined;
                const max = Math.max(c.perfil, c.total, vc ?? 0) || 1;
                return (
                  <div key={c.variable} className="grid grid-cols-[110px_minmax(0,1fr)_64px] items-center gap-x-3" title={`${c.nombre}: ${p.id} ${fmtValor(c.perfil, c.formato)} · todos ${fmtValor(c.total, c.formato)}`}>
                    <div className="row-span-3 text-[12.5px] font-semibold leading-tight text-navy">{c.nombre}</div>
                    <div className="h-2 rounded-full bg-[#EEF1F8]"><div className="h-2 rounded-full" style={{ width: `${(c.perfil / max) * 100}%`, background: NAVY }} /></div>
                    <div className="num text-right text-[13px] font-semibold text-navy">{fmtValor(c.perfil, c.formato)}</div>
                    {vc != null && <>
                      <div className="h-2 rounded-full bg-[#FBF1D9]"><div className="h-2 rounded-full" style={{ width: `${(vc / max) * 100}%`, background: COMPARADO }} /></div>
                      <div className="num text-right text-[11px] text-navy/70">{fmtValor(vc, c.formato)}</div>
                    </>}
                    <div className="h-2 rounded-full bg-[#F3EEDD]"><div className="h-2 rounded-full" style={{ width: `${(c.total / max) * 100}%`, background: GRIS }} /></div>
                    <div className="num text-right text-[11px] text-ink-soft">{fmtValor(c.total, c.formato)}</div>
                  </div>
                );
              })}
              <p className="text-[11px] text-ink-soft">Azul: {p.id}{comp ? ` · ámbar: ${comp.id}` : ''} · gris: todos</p>
            </div>
          )}
        </Tarjeta>

        <Tarjeta titulo="Cómo se compara">
          <div className="mt-3 space-y-2.5">
            {comparaBarras.map((b) => (
              <div key={b.label} className="grid grid-cols-[120px_minmax(0,1fr)_40px] items-center gap-3 text-[12.5px]">
                <span className="leading-tight text-navy">{b.label}</span>
                <div className="h-2 rounded-full bg-[#EEF1F8]"><div className="h-2 rounded-full" style={{ width: `${(b.v / maxBarra) * 100}%`, background: b.color }} /></div>
                <span className="num text-right font-semibold text-navy">{de100(b.v)}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[12.5px] font-semibold text-navy" data-testid="text-diferencia">
            {p.id} saca {Math.abs(diff100)} {Math.abs(diff100) === 1 ? 'crédito' : 'créditos'} {diff100 >= 0 ? 'más' : 'menos'} de cada 100
          </p>
        </Tarjeta>

        <section className="rounded-2xl bg-navy p-5 text-cream md:col-span-2 xl:col-span-1" aria-label="Qué hacer">
          <h2 className="text-[10.5px] font-semibold uppercase tracking-wider text-baby">Qué hacer{tipo ? ` · ${ACCION[tipo].nombre.toLowerCase()}` : ''}</h2>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-[13px] leading-snug">
            {pasos(tipo, n.alta).map((x, i) => <li key={i}>{x}</li>)}
          </ol>
          <div className="mt-4 rounded-xl bg-white/10 px-3.5 py-3 text-[12px] leading-snug text-cream/90">
            <b className="text-[#F2C94C]">Riesgo:</b> {fmtInt(n.riesgo)} clientes ({Math.round((n.riesgo / Math.max(1, p.n_clientes)) * 100)}%) deben más de {umbralApal} ingresos mensuales
            {riesgoBanco != null ? ` (banco: ${(riesgoBanco * 100).toFixed(1)}%)` : ''}. Ofrecer solo con evaluación.
          </div>
          <Link to={'/plan'} className="mt-3 inline-block text-[12px] font-semibold text-baby hover:underline print:hidden">Llevar al plan de acción →</Link>
        </section>
      </div>
    </div>
  );
}
