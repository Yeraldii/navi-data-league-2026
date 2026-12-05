import { useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Check, Plus } from 'lucide-react';
import type { Perfil } from '@workspace/api-client-react';
import { Slider } from '@/components/ui/slider';
import { useClientesDerivados } from '@/hooks/use-datasets';
import { useRadarData } from '@/hooks/use-radar-data';
import { fmtInt, fmtPct } from '@/lib/format';
import { descargarCsv } from '@/lib/negocio';
import { accionesBase, aprobarAccion, escenario, esperanSacar, GRUPO_CONTROL, nivelesDe, setSupuestos, usePlan, type Accion } from '@/lib/plan';
import { PRIORIDAD_LABEL, prioridadDe, useUmbrales } from '@/lib/umbrales';

const NIVEL_COLOR = { alta: '#E0705F', media: '#EBC75A', baja: '#C3CAE6' };

function Estado({ aprobada }: { aprobada: boolean }) {
  return aprobada
    ? <span className="rounded-full bg-[#DFE8F7] px-2.5 py-0.5 text-[10.5px] font-semibold text-[#2F5DA8]">Aprobada</span>
    : <span className="rounded-full bg-baby px-2.5 py-0.5 text-[10.5px] font-semibold text-navy">Borrador</span>;
}

function Supuesto({ label, valor, texto, min, max, step, onChange }: { label: string; valor: number; texto: string; min: number; max: number; step: number; onChange: (v: number) => void }) {
  return (
    <div>
      <div className="flex items-baseline justify-between text-[12px]"><span className="font-medium text-navy">{label}</span><span className="num font-semibold text-navy">{texto}</span></div>
      <Slider className="mt-2 [&_.bg-primary]:bg-navy [&_.bg-primary\/20]:bg-line" min={min} max={max} step={step} value={[valor]} aria-label={label} onValueChange={([v]) => onChange(v)} />
    </div>
  );
}

export default function PlanAccion() {
  const { perfiles, meta } = useRadarData();
  const { clientes } = useClientesDerivados();
  const u = useUmbrales();
  const plan = usePlan();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const s = plan.supuestos;

  const acciones = useMemo<Accion[]>(() => [...accionesBase(perfiles ?? [], u), ...plan.propias], [perfiles, u, plan.propias]);
  const porId = useMemo(() => new Map((perfiles ?? []).map((p) => [p.id, p])), [perfiles]);
  const actual = acciones.find((a) => a.id === params.get('accion')) ?? acciones[0];
  const ps = (a: Accion) => a.perfiles.map((id) => porId.get(id)).filter(Boolean) as Perfil[];
  const resumen = (a: Accion) => { const l = ps(a); return { clientes: l.reduce((t, p) => t + p.n_clientes, 0), esperan: l.reduce((t, p) => t + esperanSacar(p), 0) }; };
  const aprobada = (a: Accion) => plan.estados[a.id] === 'aprobada';

  const filas = actual ? ps(actual).map((p) => { const n = nivelesDe(p); return { p, n, neto: n.alta - n.alta_riesgo }; }).sort((a, b) => a.p.id.localeCompare(b.p.id)) : [];
  const tot = filas.reduce((t, f) => ({ clientes: t.clientes + f.p.n_clientes, alta: t.alta + f.n.alta, media: t.media + f.n.media, baja: t.baja + f.n.baja, riesgo: t.riesgo + f.n.alta_riesgo, neto: t.neto + f.neto }),
    { clientes: 0, alta: 0, media: 0, baja: 0, riesgo: 0, neto: 0 });
  const esc = escenario(tot.neto, s);
  const impacto = acciones.reduce((t, a) => t + resumen(a).esperan, 0);
  const umbralApal = (meta as { umbral_apalancamiento?: number } | undefined)?.umbral_apalancamiento ?? 24;
  const retener = actual?.tipo === 'retener';
  const enPlan = actual ? new Set(actual.perfiles) : new Set<string>();
  const listaClientes = clientes.filter((c) => enPlan.has(c.perfil) && !c.bandera_riesgo).sort((a, b) => b.prob_octubre - a.prob_octubre);
  const paso = actual && aprobada(actual) ? 3 : 2;
  const pasos = [
    { t: 'Diseño', d: 'Perfiles, regla y objetivo definidos' },
    { t: 'Aprobación', d: paso > 2 ? 'Aprobado: listo para ejecutar' : 'Pendiente de aprobar el plan' },
    { t: 'Ejecución', d: 'Contactar a los clientes objetivo' },
    { t: 'Medición', d: 'Comparar con el grupo de control' },
  ];

  if (!actual) {
    return (
      <div className="min-h-[100dvh] px-4 pt-6 lg:px-8 lg:pt-8">
        <h1 className="text-[28px] font-semibold tracking-tight text-navy">Plan de acción</h1>
        <p className="mt-3 text-[13px] text-ink-soft">No hay perfiles en alerta con los umbrales actuales. <Link to="/alertas" className="text-navy underline">Ir a Alertas</Link></p>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] px-4 pb-8 pt-4 lg:px-8 lg:pb-24 lg:pt-6">
      <div className="text-[12px] text-ink-soft"><Link to="/plan" className="hover:underline">Plan de acción</Link> › <b className="text-navy">{actual.nombre}</b></div>
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-[24px] font-semibold tracking-tight text-navy lg:text-[28px]" data-testid="text-page-title">Plan de acción</h1>
        <button type="button" onClick={() => aprobarAccion(actual.id)} disabled={aprobada(actual)} data-testid="button-aprobar-plan"
          className="rounded-xl bg-navy px-4 py-2.5 text-[12.5px] font-semibold text-cream hover:bg-navy-2 disabled:opacity-50">
          {aprobada(actual) ? 'Plan aprobado' : 'Aprobar plan'}
        </button>
      </header>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[260px_minmax(0,1fr)_minmax(0,300px)]">
        {/* Acciones */}
        <aside className="card-soft flex flex-col gap-3 p-4" aria-label="Acciones">
          <h2 className="text-[10.5px] font-semibold uppercase tracking-wider text-navy/70">Acciones</h2>
          {acciones.map((a) => {
            const r = resumen(a), on = a.id === actual.id;
            return (
              <button key={a.id} type="button" onClick={() => setParams({ accion: a.id }, { replace: true })} data-testid={'card-accion-' + a.id}
                className={'rounded-2xl border p-3.5 text-left transition-colors ' + (on ? 'border-[#EBC75A] bg-baby/40 ring-1 ring-[#EBC75A]' : 'border-line bg-white hover:bg-cream/60')}>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[13px] font-semibold leading-tight text-navy">{a.nombre.split(' · ')[0]}</span>
                  <Estado aprobada={aprobada(a)} />
                </div>
                <div className="mt-1 text-[11px] text-ink-soft">{a.oferta} · {a.perfiles.join(', ')}</div>
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  <div><div className="text-[10.5px] text-ink-soft">Clientes</div><div className="num text-[17px] font-semibold text-navy">{fmtInt(r.clientes)}</div></div>
                  <div><div className="text-[10.5px] text-ink-soft">Esperan sacar</div><div className="num text-[17px] font-semibold text-navy">{fmtInt(r.esperan)}</div></div>
                </div>
                <div className="mt-2 text-[11px] text-ink-soft">Canal: <b className="text-navy">{a.canal}</b></div>
              </button>
            );
          })}
          <div className="rounded-2xl bg-navy p-4 text-cream">
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-baby">Impacto del plan</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="num text-[30px] font-semibold leading-none" data-testid="text-impacto-plan">{fmtInt(impacto)}</span>
              <span className="text-[11px] leading-tight text-cream/80">esperan sacar crédito en {acciones.length} {acciones.length === 1 ? 'acción' : 'acciones'}</span>
            </div>
          </div>
          <button type="button" onClick={() => navigate('/alertas')} data-testid="button-nueva-accion"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-white px-3 py-2.5 text-[12px] font-medium text-navy hover:bg-cream">
            <Plus className="h-3.5 w-3.5" /> Nueva acción desde alertas
          </button>
        </aside>

        {/* Clientes objetivo + seguimiento */}
        <div className="flex min-w-0 flex-col gap-4">
          <section className="card-soft p-5" aria-label="Clientes objetivo">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-[10.5px] font-semibold uppercase tracking-wider text-navy/70">Clientes objetivo · {actual.nombre.split(' · ')[0]}</h2>
              <span className="shrink-0 text-[11px] text-ink-soft">{fmtInt(tot.clientes)} clientes en {filas.length} perfiles</span>
            </div>
            <div className="mt-3 flex h-2.5 overflow-hidden rounded-full" aria-hidden>
              {(['alta', 'media', 'baja'] as const).map((k) => <div key={k} style={{ width: `${(tot[k] / Math.max(1, tot.clientes)) * 100}%`, background: NIVEL_COLOR[k] }} />)}
            </div>
            <div className="mt-1.5 flex justify-between text-[11px] text-ink-soft">
              {(['alta', 'media', 'baja'] as const).map((k) => (
                <span key={k} className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full" style={{ background: NIVEL_COLOR[k] }} />{k[0].toUpperCase() + k.slice(1)} <b className="num text-navy">{fmtInt(tot[k])}</b></span>
              ))}
            </div>
            <div className="mt-4 overflow-x-auto max-lg:-mx-1 max-lg:px-1">
            <table className="w-full text-[12.5px] max-lg:min-w-[440px]">
              <thead>
                <tr className="text-left text-[10.5px] font-semibold uppercase tracking-wider text-navy/70">
                  <th className="pb-2">Perfil</th><th className="pb-2">Clientes</th><th className="pb-2">Prob. alta</th><th className="pb-2">Bandera de riesgo</th><th className="pb-2">Objetivo neto</th>
                </tr>
              </thead>
              <tbody>
                {filas.map(({ p, n, neto }) => (
                  <tr key={p.id} className="border-t border-line/70" data-testid={'fila-plan-' + p.id}>
                    <td className="py-2.5"><Link to={'/perfil/' + p.id} className="rounded-full bg-baby px-2.5 py-0.5 text-[11px] font-semibold text-navy hover:underline">{p.id}</Link></td>
                    <td className="num py-2.5 text-navy">{fmtInt(p.n_clientes)}</td>
                    <td className="num py-2.5 text-navy">{fmtInt(n.alta)}</td>
                    <td className="num py-2.5 text-[#C4513F]">− {fmtInt(n.alta_riesgo)}</td>
                    <td className="num py-2.5 font-semibold text-navy">{fmtInt(neto)}</td>
                  </tr>
                ))}
                <tr className="bg-baby/40 font-semibold text-navy">
                  <td className="rounded-l-xl py-2.5 pl-2">Total</td><td className="num py-2.5">{fmtInt(tot.clientes)}</td><td className="num py-2.5">{fmtInt(tot.alta)}</td>
                  <td className="num py-2.5 text-[#C4513F]">− {fmtInt(tot.riesgo)}</td><td className="num rounded-r-xl py-2.5">{fmtInt(tot.neto)}</td>
                </tr>
              </tbody>
            </table>
            </div>
            <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
              <p className="max-w-[300px] text-[11px] text-ink-soft">Bandera de riesgo: deuda mayor a {umbralApal} ingresos mensuales. Se ofrece con evaluación. Objetivo neto = probabilidad alta (≥ 30%) sin bandera.</p>
              <div className="flex gap-2">
                <button type="button" disabled={!listaClientes.length} data-testid="button-exportar-lista"
                  onClick={() => descargarCsv(`plan_${actual.id}.csv`, listaClientes.map((c) => ({ id_cliente: c.id, perfil: c.perfil, prob_octubre: Math.round(c.prob_octubre * 1000) / 1000, accion: actual.oferta, prioridad: PRIORIDAD_LABEL[prioridadDe(c.nivel_contacto)] })))}
                  className="rounded-xl border border-navy/70 bg-white px-3.5 py-2 text-[12px] font-semibold text-navy hover:bg-cream disabled:opacity-40">Exportar lista<br /><span className="font-normal">(IDs anónimos)</span></button>
                <button type="button" onClick={() => navigate('/clientes?perfil=' + actual.perfiles.join(','))} data-testid="button-ver-clientes"
                  className="rounded-xl border border-navy/70 bg-white px-3.5 py-2 text-[12px] font-semibold text-navy hover:bg-cream">Ver<br />clientes</button>
              </div>
            </div>
          </section>

          <section className="card-soft p-5" aria-label="Seguimiento">
            <div className="flex items-center justify-between">
              <h2 className="text-[10.5px] font-semibold uppercase tracking-wider text-navy/70">Seguimiento</h2>
              <span className="rounded-full bg-baby px-2.5 py-0.5 text-[10.5px] font-semibold text-navy">Estado: {aprobada(actual) ? 'aprobado' : 'borrador'}</span>
            </div>
            <ol className="mt-4 grid grid-cols-2 gap-3 gap-y-4 sm:grid-cols-4 sm:gap-y-3">
              {pasos.map((x, i) => {
                const n = i + 1, hecho = n < paso, ahora = n === paso;
                return (
                  <li key={x.t} className="relative">
                    {i < 3 && <span className="absolute left-8 right-0 top-3.5 h-px bg-line max-sm:hidden" aria-hidden />}
                    <span className={'relative grid h-7 w-7 place-items-center rounded-full text-[12px] font-semibold ' + (hecho ? 'bg-[#3F9A6B] text-white' : ahora ? 'bg-[#EBC75A] text-navy' : 'bg-cream text-navy/60 ring-1 ring-line')}>
                      {hecho ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : n}
                    </span>
                    <div className="mt-2 text-[12.5px] font-semibold text-navy">{x.t}</div>
                    <div className="text-[11px] leading-snug text-ink-soft">{x.d}</div>
                  </li>
                );
              })}
            </ol>
            <div className="mt-4 grid grid-cols-1 gap-3 rounded-xl bg-cream sm:grid-cols-2 px-3.5 py-2.5 text-[11.5px] text-navy">
              <span>Grupo de control: <b>{Math.round(GRUPO_CONTROL * 100)}% sin contacto</b></span>
              <span className="text-ink-soft">Responsable y fechas: se asignan al aprobar</span>
            </div>
          </section>
        </div>

        {/* Supuestos y escenario */}
        <aside className="card-soft flex flex-col p-5" aria-label="Supuestos editables">
          <div className="flex items-center justify-between">
            <h2 className="text-[10.5px] font-semibold uppercase tracking-wider text-navy/70">Supuestos editables</h2>
            <span className="rounded-full bg-baby px-2.5 py-0.5 text-[10.5px] font-semibold text-navy">Los defines tú</span>
          </div>
          <div className="mt-4 space-y-5">
            <Supuesto label="Contactados (sin contar el control)" valor={s.contactados} texto={fmtPct(s.contactados)} min={0.1} max={1} step={0.05} onChange={(v) => setSupuestos({ contactados: v })} />
            <Supuesto label={retener ? 'Mejora esperada (de los contactados)' : 'Conversión esperada (de los contactados)'} valor={s.mejora} texto={fmtPct(s.mejora)} min={0.01} max={0.5} step={0.01} onChange={(v) => setSupuestos({ mejora: v })} />
            <Supuesto label="Ticket promedio" valor={s.ticket} texto={'S/ ' + fmtInt(s.ticket)} min={1000} max={30000} step={500} onChange={(v) => setSupuestos({ ticket: v })} />
            <div className="flex items-baseline justify-between gap-3 text-[12px]"><span className="text-navy">Umbral de apalancamiento</span><b className="shrink-0 whitespace-nowrap text-navy">{umbralApal} ingresos mensuales</b></div>
          </div>
          <div className="relative mt-6 overflow-hidden rounded-2xl bg-navy p-4 text-cream lg:mt-auto" data-testid="card-escenario">
            <span className="absolute -right-6 -top-6 h-20 w-20 rounded-full bg-[#EBC75A]" aria-hidden />
            <div className="relative text-[10.5px] font-semibold uppercase tracking-wider text-cream/90">Escenario con tus supuestos</div>
            <div className="relative mt-2 grid grid-cols-3 gap-2 text-[11px] text-cream/80">
              <div>Contactados<div className="num text-[18px] font-semibold text-cream">{fmtInt(esc.contactados)}</div></div>
              <div>{retener ? 'Retenidos' : 'Créditos'}<div className="num text-[18px] font-semibold text-cream">{fmtInt(esc.exito)}</div></div>
              <div>Control (sin contacto)<div className="num text-[18px] font-semibold text-cream">{fmtInt(esc.control)}</div></div>
            </div>
            <div className="relative mt-3 text-[11px] text-cream/80">{retener ? 'Cartera retenida' : 'Cartera colocada'}</div>
            <div className="num relative text-[30px] font-semibold leading-tight" data-testid="text-cartera">S/ {fmtInt(esc.cartera)}</div>
            <p className="relative mt-1 text-[10.5px] text-cream/75">Escenario, no predicción. Es monto de créditos, no ganancia del banco.</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
