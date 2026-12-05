import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import type { Perfil } from '@workspace/api-client-react';
import { AlertBadge } from './AlertBadge';
import { fmtInt, fmtPct } from '@/lib/format';

/** `vista`: mes histórico mostrado en el núcleo (tasa real de ese mes; las alertas sólo aplican a octubre). */
export function ProfileCard({ perfil, onEnter, onLeave, vista }: { perfil: Perfil; onEnter?: () => void; onLeave?: () => void; vista?: { label: string; valor: number | null } }) {
  return (
    <div onMouseEnter={onEnter} onMouseLeave={onLeave} role="dialog" aria-label={'Perfil ' + perfil.id}
      className="card-soft w-[248px] p-4" data-testid={'card-hover-' + perfil.id}>
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-semibold text-navy">{perfil.id}</span>
        {vista ? <span className="text-[11px] text-ink-soft">Vista histórica</span> : <AlertBadge alerta={perfil.alerta} />}
      </div>
      <div className="mt-3 flex items-baseline gap-2">
        <span className="num text-[34px] font-semibold leading-none text-navy">{vista ? (vista.valor == null ? '—' : fmtPct(vista.valor)) : fmtPct(perfil.tasa_estimada)}</span>
        <span className="text-[11px] text-ink-soft">{vista ? 'tasa real · ' + vista.label : 'tasa estimada'}</span>
      </div>
      <div className="mt-1.5 text-[11.5px] text-ink-soft">
        {vista ? 'Oct estimado ' + fmtPct(perfil.tasa_estimada) : 'Rango ' + fmtPct(perfil.rango[0] ?? 0) + ' – ' + fmtPct(perfil.rango[1] ?? 0)} · {fmtInt(perfil.n_clientes)} clientes
      </div>
      {perfil.drivers[0] && <p className="mt-3 border-t border-line pt-3 text-[12px] leading-snug text-navy/80">{perfil.drivers[0]}</p>}
      <Link to={'/perfil/' + perfil.id} data-testid={'link-ver-perfil-' + perfil.id}
        className="mt-3 inline-flex items-center gap-1 text-[12.5px] font-semibold text-navy-2 hover:underline">
        Ver perfil <ArrowRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}
