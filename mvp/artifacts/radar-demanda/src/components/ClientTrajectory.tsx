import { Line, LineChart, ResponsiveContainer, YAxis } from 'recharts';
import type { Cliente } from '@workspace/api-client-react';
import { colors } from '@/theme/tokens';

const MESES = ['may', 'jun', 'jul', 'ago', 'sep'];
const CORAL = '#E0705F';
type Punto = Record<string, unknown>;

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/** Acepta proporciones (0–1) o porcentajes (0–100). */
const pct = (v: number | null, todos: (number | null)[]) => {
  if (v == null) return '—';
  const frac = todos.every((x) => x == null || Math.abs(x) <= 1);
  return Math.round(frac ? v * 100 : v) + '%';
};
/** Soles compactos: S/ 41 mil, S/ 5,100. */
const soles = (v: number | null) => {
  if (v == null) return '—';
  if (Math.abs(v) >= 10000) return 'S/ ' + Math.round(v / 1000) + ' mil';
  return 'S/ ' + new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(v);
};

const SERIES: { k: string; label: string; fmt: (v: number | null, all: (number | null)[]) => string }[] = [
  { k: 'avance_pago', label: 'Avance de pago', fmt: pct },
  { k: 'pct_deuda_banco', label: '% deuda en este banco', fmt: pct },
  { k: 'deuda_sistema', label: 'Deuda en el sistema', fmt: soles },
  { k: 'n_entidades', label: 'N.º de entidades', fmt: (v) => (v == null ? '—' : String(Math.round(v))) },
  // Uso de tarjetas puede venir como % de la línea (≤ 100) o como monto en soles.
  { k: 'uso_tarjetas', label: 'Uso de tarjetas', fmt: (v, all) => (all.every((x) => x == null || Math.abs(x) <= 100) ? pct(v, all) : soles(v)) },
];

export function ClientTrajectory({ cliente }: { cliente: Cliente }) {
  const t = (cliente.trayectoria ?? []) as Punto[];
  if (t.length === 0) {
    return <div className="grid h-full min-h-[200px] place-items-center rounded-2xl bg-cream text-[13px] text-ink-soft" data-testid="text-sin-trayectoria">Trayectoria no disponible</div>;
  }
  const meses = t.map((p, i) => String(p.mes ?? MESES[i] ?? i + 1));
  const cols = `112px repeat(${t.length}, minmax(0, 1fr))`;
  return (
    <div data-testid="trayectoria">
      <div className="grid gap-x-1.5 gap-y-1.5" style={{ gridTemplateColumns: cols }}>
        <div />
        {meses.map((m) => <div key={m} className="text-center text-[11px] text-navy/70">{m}</div>)}
        <div />
        {t.map((p, i) => {
          // Resalta los meses en que el cliente cambió de perfil (y el mes anterior al cambio).
          const cambio = (i > 0 && p.perfil !== t[i - 1].perfil) || (i < t.length - 1 && p.perfil !== t[i + 1].perfil);
          return (
            <div key={i} className={'mx-auto rounded-full px-2.5 py-1 text-center text-[11px] font-semibold text-navy ' + (cambio ? 'bg-baby' : 'bg-[#EFEADB]')}
              title={cambio ? 'Cambio de perfil' : undefined}>{String(p.perfil ?? '—')}</div>
          );
        })}
      </div>
      <div className="mt-5 space-y-3">
        {SERIES.map(({ k, label, fmt }) => {
          const vals = t.map((p) => n(p[k]));
          if (vals.every((v) => v == null)) return null;
          const first = vals.find((v) => v != null) ?? null;
          const last = [...vals].reverse().find((v) => v != null) ?? null;
          const baja = k === 'pct_deuda_banco' && first != null && last != null && last < first;
          const color = baja ? CORAL : colors.navy2;
          return (
            <div key={k} className="grid grid-cols-[112px_minmax(0,1fr)_64px] items-center gap-2">
              <span className="text-[12px] font-medium leading-tight text-navy">{label}</span>
              <div className="h-8">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={vals.map((v, i) => ({ i, v }))} margin={{ top: 4, right: 4, bottom: 4, left: 4 }}>
                    <YAxis hide domain={['dataMin', 'dataMax']} />
                    <Line dataKey="v" type="monotone" stroke={color} strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <span className="num text-right text-[12px] font-semibold" style={{ color: baja ? CORAL : colors.navy2 }}>{fmt(last, vals)}</span>
            </div>
          );
        })}
      </div>
      <div className="mt-4 grid items-center gap-x-1.5 border-t border-line pt-3.5" style={{ gridTemplateColumns: cols }}>
        <span className="text-[12px] font-medium leading-tight text-navy">Desembolsó ese mes</span>
        {t.map((p, i) => (
          <span key={i} className="text-center text-[14px]" aria-label={p.desembolso ? 'Sí' : 'No'}>
            {p.desembolso ? <span className="font-semibold text-[#3F9A6B]">✓</span> : <span className="text-ink-soft/70">–</span>}
          </span>
        ))}
      </div>
    </div>
  );
}
