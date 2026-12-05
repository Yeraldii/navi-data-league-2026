import { CartesianGrid, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from 'recharts';
import { Info } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { useValidacion } from '@/hooks/use-datasets';
import { useRadarData } from '@/hooks/use-radar-data';
import { colors, COLUMNAS, FILAS } from '@/theme/tokens';
import { fmtPct } from '@/lib/format';

const ppTxt = (x: number) => (Math.round(x * 10000) / 100).toFixed(2).replace(/\.?0+$/, '') + ' pp';

export default function Validacion() {
  const { data, isLoading } = useValidacion();
  const { perfiles } = useRadarData();
  const v = data?.data;
  const items = (v?.perfiles ?? []) as { id: string; real: number; estimado: number; error: number }[];
  const maxErr = Math.max(0.0001, ...items.map((x) => x.error));
  const celda = (fila: number, col: number) => {
    const p = perfiles?.find((x) => x.fila === fila && x.columna === col);
    const id = p?.id ?? 'P' + String(fila * 5 + col + 1).padStart(2, '0');
    return { id, item: items.find((x) => x.id === id) };
  };
  const calib = ((v?.calibracion ?? []) as { estimado: number; real: number }[]).filter((p) => Number.isFinite(p.estimado) && Number.isFinite(p.real));
  const lim = Math.min(1, Math.ceil((Math.max(0.05, ...calib.flatMap((p) => [p.estimado, p.real])) * 1.05) / 0.05) * 0.05);
  const ticks = Array.from({ length: 5 }, (_, i) => Math.round((lim * i) / 4 * 1000) / 1000);
  const descripcion = typeof (v as { descripcion?: unknown } | undefined)?.descripcion === 'string' ? (v as unknown as { descripcion: string }).descripcion : null;

  return (
    <div className="min-h-[100dvh] px-10 pb-10 pt-8">
      <PageHeader title="Validación" subtitle="¿Por qué confiar en las cifras?" />
      {isLoading || !v ? <div className="skeleton mt-6 h-28" /> : (
        <>
          <section className="card-soft mt-6 p-6" data-testid="card-frase-validacion">
            <p className="max-w-[880px] text-[19px] font-medium leading-snug text-navy">
              {descripcion ?? 'Probamos el método prediciendo los desembolsos de septiembre con lo que se sabía a fines de agosto'}: error medio de{' '}
              <span className="num font-semibold" data-testid="text-error-medio">{ppTxt(v.error_medio_global)}</span> por perfil.
            </p>
            <p className="mt-2 text-[12px] text-ink-soft">Backtest sin mirar el futuro: se entrena con los meses previos y se compara con lo que realmente pasó.</p>
          </section>

          <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <section className="card-soft p-6" aria-label="Error por perfil">
              <h2 className="text-[15px] font-semibold text-navy">Error por perfil · estimado vs. real</h2>
              <div className="mt-4 grid grid-cols-[72px_repeat(5,minmax(0,1fr))] gap-1.5">
                <div />
                {COLUMNAS.map((c) => <div key={c} className="text-center text-[10.5px] text-ink-soft">{c}</div>)}
                {FILAS.map((f, fi) => (
                  <div key={f} className="contents">
                    <div className="flex items-center text-[10.5px] text-ink-soft">{f}</div>
                    {COLUMNAS.map((_, ci) => {
                      const { id, item } = celda(fi, ci);
                      const t = item ? item.error / maxErr : 0;
                      return (
                        <div key={ci} className="rounded-xl border border-line p-2 text-center" data-testid={'celda-error-' + id}
                          style={{ background: item ? `rgba(20, 40, 75, ${0.05 + t * 0.5})` : undefined, color: t > 0.6 ? '#FBF7EA' : colors.navy }}
                          title={item ? `${id}: estimado ${fmtPct(item.estimado)} · real ${fmtPct(item.real)}` : id}>
                          <div className="text-[10.5px] font-semibold opacity-80">{id}</div>
                          <div className="num text-[14px] font-semibold">{item ? ppTxt(item.error) : '—'}</div>
                          {item && <div className="text-[9.5px] opacity-75">{fmtPct(item.estimado)} vs {fmtPct(item.real)}</div>}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
              <p className="mt-3 text-[11px] text-ink-soft">Más oscuro = mayor error. Filas: avance de pago · columnas: % de la deuda en este banco.</p>
            </section>

            <section className="card-soft p-6" aria-label="Calibración">
              <h2 className="text-[15px] font-semibold text-navy">Calibración</h2>
              <p className="mt-0.5 text-[11.5px] text-ink-soft">Si los puntos caen sobre la diagonal, lo estimado coincide con lo real.</p>
              {calib.length === 0 ? <p className="mt-6 text-[12.5px] text-ink-soft">Sin curva de calibración publicada.</p> : (
                <div className="mt-3 h-[280px]" data-testid="chart-calibracion">
                  <ResponsiveContainer width="100%" height="100%">
                    <ScatterChart margin={{ top: 8, right: 12, bottom: 16, left: 0 }}>
                      <CartesianGrid stroke={colors.line} strokeDasharray="3 3" />
                      <XAxis type="number" dataKey="estimado" name="Estimado" domain={[0, lim]} ticks={ticks} tickFormatter={(x: number) => Math.round(x * 100) + '%'} tick={{ fontSize: 11, fill: colors.inkSoft }}
                        label={{ value: 'Estimado', position: 'insideBottom', offset: -8, fontSize: 11, fill: colors.inkSoft }} />
                      <YAxis type="number" dataKey="real" name="Real" domain={[0, lim]} ticks={ticks} tickFormatter={(x: number) => Math.round(x * 100) + '%'} tick={{ fontSize: 11, fill: colors.inkSoft }} width={44} />
                      <ReferenceLine segment={[{ x: 0, y: 0 }, { x: lim, y: lim }]} stroke={colors.inkSoft} strokeDasharray="4 4" />
                      <Tooltip formatter={(x: unknown) => fmtPct(x as number)} contentStyle={{ borderRadius: 12, border: '1px solid ' + colors.line, fontSize: 12 }} />
                      <Scatter data={calib} fill={colors.navy} isAnimationActive={false} />
                    </ScatterChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>
          </div>

          <section className="mt-6 flex gap-3 rounded-2xl border border-line bg-white/60 p-4 text-[12px] leading-relaxed text-navy/80" aria-label="Límites" data-testid="card-limites">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-navy" />
            <p><b className="text-navy">Límites, en simple.</b> El nivel general de cada mes es volátil (julio fue un mes atípico), así que la tasa de octubre se ajusta al nivel esperado del mes. El seguimiento de un mismo cliente entre meses es aproximado, porque los datos no traen un identificador fijo. Por eso las cifras de octubre se presentan siempre con su rango.</p>
          </section>
        </>
      )}
    </div>
  );
}
