import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { AlertBadge } from '@/components/AlertBadge';
import { useClientesDerivados } from '@/hooks/use-datasets';
import { fmtInt, fmtPct } from '@/lib/format';
import { colorProb, NIVEL_LABEL, nivelProb, type NivelProb } from '@/lib/negocio';
import { PRIORIDAD_LABEL, prioridadDe, type Prioridad } from '@/lib/umbrales';

const PAGINA = 50;
const PRIORIDAD_COLOR: Record<Prioridad, string> = { alta: '#14284B', media: '#E2B23A', baja: '#B9BCC4' };

/** Selector tipo píldora con la etiqueta dentro: "Perfil: todos". */
function Filtro({ label, todos, value, onChange, opciones, testId }: {
  label: string; todos: string; value: string; onChange: (v: string) => void; opciones: [string, string][]; testId: string;
}) {
  return (
    <label className="relative flex min-w-[148px] items-center max-sm:min-w-[calc(50%-6px)] max-sm:flex-1 rounded-xl border border-line bg-white shadow-[0_1px_2px_rgba(20,40,75,0.04)]">
      <span className="sr-only">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} data-testid={testId}
        className="w-full appearance-none bg-transparent py-2.5 pl-3.5 pr-9 text-[12.5px] font-medium text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-navy-2/40 rounded-xl">
        <option value="">{label}: {todos}</option>
        {opciones.map(([v, l]) => <option key={v} value={v}>{label}: {l}</option>)}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 h-3.5 w-3.5 text-navy/60" />
    </label>
  );
}

export function BarraProb({ p, ancho = 'w-[142px] max-lg:w-[84px]' }: { p: number; ancho?: string }) {
  return (
    <div className={'h-[7px] overflow-hidden rounded-full bg-[#EDE5CC] ' + ancho} role="presentation">
      <div className="h-full rounded-full" style={{ width: Math.min(100, Math.max(2, p * 100 * 2)) + '%', background: colorProb(p) }} />
    </div>
  );
}

export default function Clientes() {
  const { clientes, isLoading } = useClientesDerivados();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [limite, setLimite] = useState(PAGINA);
  const perfil = params.get('perfil') ?? '';
  const alerta = params.get('alerta') ?? '';
  const nivel = params.get('nivel') ?? '';
  const prioridad = params.get('prioridad') ?? '';
  const set = (k: string, v: string) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); setParams(n, { replace: true }); setLimite(PAGINA); };

  // ?perfil= admite varios perfiles separados por coma (lo usa "Ver clientes" del Plan de acción).
  const perfilesSel = perfil ? perfil.split(',') : [];
  const perfilesOpc = useMemo(() => {
    const ops = [...new Set(clientes.map((c) => c.perfil))].sort().map((p) => [p, p] as [string, string]);
    return perfil.includes(',') ? [[perfil, perfil.replace(/,/g, ', ')] as [string, string], ...ops] : ops;
  }, [clientes, perfil]);
  const filtrados = useMemo(() => {
    const t = q.trim().toLowerCase();
    return clientes
      .filter((c) => (!perfilesSel.length || perfilesSel.includes(c.perfil)) && (!alerta || c.alerta === alerta) && (!nivel || nivelProb(c.prob_octubre) === nivel)
        && (!prioridad || prioridadDe(c.nivel_contacto) === prioridad) && (!t || c.id.toLowerCase().includes(t)))
      .sort((a, b) => b.prob_octubre - a.prob_octubre);
  }, [clientes, q, perfil, alerta, nivel, prioridad]); // eslint-disable-line react-hooks/exhaustive-deps
  const visibles = filtrados.slice(0, limite);

  return (
    <div className="min-h-[100dvh] px-4 pb-8 pt-4 lg:px-10 lg:pb-10 lg:pt-8">
      <div className="text-[12px] text-ink-soft">Clientes</div>
      <header className="flex flex-col gap-1 lg:flex-row lg:items-end lg:justify-between lg:gap-6">
        <h1 className="text-[22px] lg:text-[26px] font-semibold tracking-tight text-navy" data-testid="text-page-title">Clientes del corte de septiembre</h1>
        <span className="pb-1 text-[11.5px] text-ink-soft">IDs anonimizados · sin datos personales</span>
      </header>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <input value={q} onChange={(e) => { setQ(e.target.value); setLimite(PAGINA); }} placeholder="Buscar por ID anonimizado" data-testid="input-buscar-cliente"
          aria-label="Buscar por ID anonimizado"
          className="min-w-[260px] flex-1 rounded-xl max-sm:min-w-0 max-sm:basis-full max-sm:text-[16px] border border-line bg-white px-3.5 py-2.5 text-[12.5px] text-navy shadow-[0_1px_2px_rgba(20,40,75,0.04)] placeholder:text-ink-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-navy-2/40" />
        <Filtro label="Perfil" todos="todos" value={perfil} onChange={(v) => set('perfil', v)} opciones={perfilesOpc} testId="select-perfil" />
        <Filtro label="Alerta" todos="todas" value={alerta} onChange={(v) => set('alerta', v)} opciones={[['fuga', 'fuga'], ['oportunidad', 'oportunidad'], ['ninguna', 'sin alerta']]} testId="select-alerta" />
        <Filtro label="Probabilidad" todos="todas" value={nivel} onChange={(v) => set('nivel', v)} opciones={(['alta', 'media', 'baja'] as NivelProb[]).map((n) => [n, NIVEL_LABEL[n].toLowerCase()])} testId="select-nivel" />
        <Filtro label="Prioridad" todos="todas" value={prioridad} onChange={(v) => set('prioridad', v)} opciones={(['alta', 'media', 'baja'] as Prioridad[]).map((n) => [n, PRIORIDAD_LABEL[n].toLowerCase()])} testId="select-prioridad" />
      </div>

      <section className="card-soft mt-4 overflow-hidden">
        {isLoading ? (
          <div className="space-y-2 p-5">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="skeleton h-9" />)}</div>
        ) : (
          <div className="overflow-x-auto">
          <table className="w-full text-left text-[12.5px] max-lg:min-w-[640px]">
            <thead className="bg-navy text-[10.5px] font-semibold uppercase tracking-[0.06em] text-cream">
              <tr>
                <th className="px-5 py-3.5">ID cliente</th><th className="px-3 py-3.5">Perfil</th>
                <th className="px-3 py-3.5">Probabilidad oct</th><th className="px-3 py-3.5">Alerta</th>
                <th className="px-3 py-3.5">Acción</th><th className="px-5 py-3.5">Prioridad</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/80">
              {visibles.length === 0 ? (
                <tr><td colSpan={6} className="p-12 text-center text-[13px] text-ink-soft">Ningún cliente coincide con estos filtros.</td></tr>
              ) : visibles.map((c) => {
                const pr = prioridadDe(c.nivel_contacto);
                return (
                  <tr key={c.id} onClick={() => navigate('/clientes/' + encodeURIComponent(c.id))} className="cursor-pointer hover:bg-cream/70" data-testid={'row-cliente-' + c.id}>
                    <td className="px-5 py-3 max-lg:whitespace-nowrap"><Link to={'/clientes/' + encodeURIComponent(c.id)} onClick={(e) => e.stopPropagation()} className="font-semibold text-navy hover:underline">{c.id}</Link></td>
                    <td className="px-3 py-3"><span className="rounded-full bg-baby px-2.5 py-0.5 text-[11px] font-semibold text-navy">{c.perfil}</span></td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-2.5"><BarraProb p={c.prob_octubre} /><span className="num w-10 text-[12.5px] font-semibold text-navy">{fmtPct(c.prob_octubre)}</span></div>
                    </td>
                    <td className="px-3 py-3">{c.alerta === 'ninguna' ? <span className="text-ink-soft">—</span> : <AlertBadge alerta={c.alerta} />}</td>
                    <td className="px-3 py-3 text-navy/85">{c.accion}</td>
                    <td className="px-5 py-3"><span className="inline-flex items-center gap-2 text-navy/85"><span className="h-2 w-2 rounded-full" style={{ background: PRIORIDAD_COLOR[pr] }} />{PRIORIDAD_LABEL[pr]}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        )}
        {!isLoading && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-3 text-[11.5px] text-ink-soft">
            <span data-testid="text-total-clientes">Mostrando {filtrados.length ? 1 : 0}–{fmtInt(visibles.length)} de {fmtInt(filtrados.length)} clientes</span>
            {limite < filtrados.length && (
              <button type="button" onClick={() => setLimite((l) => l + PAGINA)} data-testid="button-mas-clientes" className="rounded-full border border-line px-3.5 py-1 text-navy hover:bg-cream max-lg:py-2.5">Mostrar más</button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
