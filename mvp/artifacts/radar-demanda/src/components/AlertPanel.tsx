import type { Perfil } from '@workspace/api-client-react';
import { ShieldAlert } from 'lucide-react';
import { alertMeta } from '@/theme/tokens';
import { fmtInt } from '@/lib/format';

function joinIds(ids: string[]) {
  if (ids.length <= 1) return ids.join('');
  return ids.slice(0, -1).join(', ') + ' y ' + ids[ids.length - 1];
}

export function AlertPanel({ perfiles, selectedId, onSelect }: { perfiles: Perfil[]; selectedId: string | null; onSelect: (id: string | null) => void }) {
  const items = perfiles.filter((p) => p.alerta !== 'ninguna').sort((a, b) => b.n_clientes * b.tasa_estimada - a.n_clientes * a.tasa_estimada);
  const riesgo = perfiles.filter((p) => p.bandera_riesgo).map((p) => p.id).sort();
  const nFuga = perfiles.filter((p) => p.alerta === 'fuga').length;
  const nOpp = perfiles.filter((p) => p.alerta === 'oportunidad').length;
  return (
    <section className="card-soft flex h-full min-h-0 flex-col p-5" aria-label="Alertas">
      <div className="flex items-baseline justify-between">
        <h2 className="text-[15px] font-semibold text-navy">Alertas</h2>
        <span className="text-[11px] text-ink-soft">por impacto</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5" data-testid="chips-alertas">
        <span className="rounded-full bg-[#FBE3DD] px-2.5 py-0.5 text-[11.5px] font-medium text-[#C4513F]" data-testid="chip-fuga">{nFuga} {nFuga === 1 ? 'alerta de fuga' : 'alertas de fuga'}</span>
        <span className="rounded-full bg-[#DFE8F7] px-2.5 py-0.5 text-[11.5px] font-medium text-[#2F5DA8]" data-testid="chip-oportunidad">{nOpp} {nOpp === 1 ? 'oportunidad' : 'oportunidades'}</span>
      </div>
      {items.length === 0 ? (
        <div className="grid flex-1 place-items-center text-center text-[12.5px] text-ink-soft">
          <div><div className="mx-auto mb-3 h-10 w-10 rounded-full bg-baby/60" />Sin alertas en este corte.</div>
        </div>
      ) : (
        <ul className="-mx-2 mt-3 flex-1 space-y-0.5 overflow-y-auto pr-1">
          {items.map((p) => {
            const m = alertMeta(p.alerta);
            const Icon = m.icon;
            const active = selectedId === p.id;
            return (
              <li key={p.id}>
                <button type="button" onClick={() => onSelect(active ? null : p.id)} aria-pressed={active}
                  data-testid={'button-alerta-' + p.id}
                  className={'flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-navy-2/40 ' + (active ? 'bg-baby/60' : 'hover:bg-cream')}>
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[11px] font-semibold"
                    style={{ background: m.color, color: p.alerta === 'baja_confianza' || p.alerta === 'cambio_brusco' ? '#14284B' : '#fff' }}>
                    {p.id}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5 text-[13px] font-medium text-navy">
                      <Icon className="h-3.5 w-3.5" style={{ color: m.color }} strokeWidth={2.2} />
                      {m.label} · {fmtInt(p.n_clientes)} clientes
                    </span>
                    <span className="block truncate text-[11.5px] text-ink-soft">{p.accion}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {riesgo.length > 0 && (
        <div className="mt-3 flex gap-2 rounded-xl bg-baby/45 p-3 text-[11.5px] leading-snug text-navy/85" data-testid="text-bandera-riesgo">
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>Bandera de riesgo en {joinIds(riesgo)} · ofrecer solo con evaluación</span>
        </div>
      )}
    </section>
  );
}
