import { useNavigate } from 'react-router-dom';
import type { Perfil } from '@workspace/api-client-react';
import { alertMeta, COLUMNAS, FILAS } from '@/theme/tokens';
import { fmtPct } from '@/lib/format';

/** DOM matrix: used when WebGL is unavailable. */
export function MatrixView({ perfiles, selectedId, onSelect, valores = null }: { perfiles: Perfil[]; selectedId: string | null; onSelect: (id: string | null) => void; valores?: Record<string, number | null> | null }) {
  const navigate = useNavigate();
  const maxN = Math.max(...perfiles.map((p) => p.n_clientes), 1);
  return (
    <div className="flex h-full flex-col justify-center px-6 py-6">
      <div className="mb-2 pl-[88px] text-center text-[11px] text-ink-soft">% de la deuda del cliente en este banco</div>
      <div className="grid grid-cols-[88px_repeat(5,1fr)] gap-y-2">
        <div />
        {COLUMNAS.map((c) => <div key={c} className="text-center text-[11px] text-ink-soft">{c}</div>)}
        {FILAS.map((f, fi) => (
          <div key={f} className="contents">
            <div className="flex items-center text-[11px] text-ink-soft">{f}</div>
            {COLUMNAS.map((_, ci) => {
              const p = perfiles.find((x) => x.fila === fi && x.columna === ci);
              if (!p) return <div key={ci} />;
              const m = alertMeta(p.alerta);
              const v = valores ? valores[p.id] ?? null : p.tasa_estimada;
              const size = 34 + 30 * Math.sqrt(p.n_clientes / maxN);
              const halo = size + 14 + ((p.rango[1] ?? 0) - (p.rango[0] ?? 0)) * 220;
              return (
                <button key={ci} type="button" data-testid={'button-matriz-' + p.id}
                  onClick={() => navigate('/perfil/' + p.id)} onFocus={() => onSelect(p.id)}
                  aria-label={p.id + ', ' + m.label + ', tasa ' + (v == null ? 'sin dato' : fmtPct(v))}
                  className="group flex flex-col items-center gap-1 rounded-xl py-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-navy-2/40">
                  <span className="relative grid h-[76px] w-[76px] place-items-center">
                    <span className="absolute rounded-full blur-md" style={{ width: halo, height: halo, background: m.color, opacity: 0.25 }} />
                    <span className={'relative rounded-full transition-transform group-hover:scale-110 ' + (selectedId === p.id ? 'ring-2 ring-navy ring-offset-2 ring-offset-white' : '')}
                      style={{ width: size, height: size, background: m.color }} />
                  </span>
                  <span className="text-[11.5px] font-medium text-navy">{p.id} · {v == null ? '—' : fmtPct(v)}</span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className="mt-3 text-center text-[11px] text-ink-soft">Filas: avance de pago del crédito</div>
    </div>
  );
}
