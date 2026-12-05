import { Link, useNavigate, useParams } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { AlertBadge } from '@/components/AlertBadge';
import { ClientTrajectory } from '@/components/ClientTrajectory';
import { JumpProjection } from '@/components/JumpProjection';
import { useClientesDerivados } from '@/hooks/use-datasets';
import { useRadarData } from '@/hooks/use-radar-data';
import { BarraProb } from '@/pages/Clientes';

const CONFIANZA: Record<string, string> = { alta: 'Alta', media: 'Media', baja: 'Baja' };
const Etiqueta = ({ children }: { children: string }) => <h2 className="text-[10.5px] font-semibold uppercase tracking-[0.08em] text-navy/70">{children}</h2>;

export default function ClienteFicha() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { clientes, isLoading } = useClientesDerivados();
  const { perfiles } = useRadarData();
  const c = clientes.find((x) => x.id === id);
  const meses = typeof (c as { meses_seguidos?: unknown } | undefined)?.meses_seguidos === 'number' ? (c as { meses_seguidos: number }).meses_seguidos : null;
  const pct = c ? Math.round(c.prob_octubre * 100) : 0;

  return (
    <div className="min-h-[100dvh] px-4 pb-8 pt-4 lg:px-10 lg:pt-7">
      <nav className="flex items-center gap-1.5 text-[12px] text-ink-soft" aria-label="Migas">
        <Link to="/clientes" data-testid="link-volver-clientes" className="hover:text-navy">Clientes</Link>
        <ChevronRight className="h-3 w-3" /><span className="font-semibold text-navy">{id}</span>
      </nav>
      {isLoading ? (
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-[420px]" />)}</div>
      ) : !c ? (
        <div className="mt-16 text-center"><p className="text-[18px] font-semibold text-navy">Cliente no encontrado</p><p className="mt-1 text-[13px] text-ink-soft">No existe el cliente {id} en este corte.</p></div>
      ) : (
        <>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-[24px] font-semibold tracking-tight text-navy" data-testid="text-cliente-id">Cliente {c.id}</h1>
              {c.alerta !== 'ninguna' && <AlertBadge alerta={c.alerta} />}
              <Link to={'/perfil/' + c.perfil} className="rounded-full bg-baby px-2.5 py-0.5 text-[11px] font-semibold text-navy hover:brightness-95">Perfil {c.perfil}</Link>
            </div>
            <button type="button" onClick={() => navigate('/plan?perfil=' + c.perfil)} data-testid="button-cliente-plan"
              className="rounded-xl bg-navy px-4 py-2.5 text-[12.5px] font-semibold text-cream hover:bg-navy-2">Llevar al plan de acción</button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)_minmax(0,0.95fr)]">
            <section className="card-soft flex flex-col p-5 lg:p-6" aria-label="Resumen">
              <Etiqueta>Resumen</Etiqueta>
              <div className="mt-2 text-[12px] text-navy/80">Probabilidad de desembolso en octubre</div>
              <div className="num mt-1 leading-none text-navy" data-testid="text-cliente-prob">
                <span className="text-[56px] font-bold">{pct}</span><span className="text-[28px] font-semibold">%</span>
              </div>
              <div className="mt-2 text-[11.5px] text-ink-soft">rango {Math.round((c.rango[0] ?? 0) * 100)}%–{Math.round((c.rango[1] ?? 0) * 100)}%</div>
              <div className="mt-2"><BarraProb p={c.prob_octubre} ancho="w-full" /></div>

              <div className="mt-5"><Etiqueta>Por qué</Etiqueta></div>
              {c.razones.length ? (
                <ul className="mt-2.5 space-y-2 text-[12.5px] text-navy">
                  {c.razones.slice(0, 3).map((r) => <li key={r} className="flex gap-2.5"><span className="mt-[5px] h-2 w-2 shrink-0 rounded-full bg-navy-2" />{r}</li>)}
                </ul>
              ) : <p className="mt-2 text-[12.5px] text-ink-soft">Sin razones publicadas.</p>}

              <div className="mt-5 grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-[#FBF3DC] p-3">
                  <div className="text-[10.5px] text-ink-soft">Fin estimado del crédito</div>
                  <div className="mt-0.5 text-[12.5px] font-semibold text-navy">{c.fin_estimado_credito ?? '—'}</div>
                </div>
                <div className="rounded-xl bg-[#FBF3DC] p-3">
                  <div className="text-[10.5px] text-ink-soft">Confianza del seguimiento</div>
                  <div className="mt-0.5 text-[12.5px] font-semibold text-navy">{CONFIANZA[c.confianza_seguimiento] ?? c.confianza_seguimiento}{meses != null && ` · ${meses} de 5 meses`}</div>
                </div>
              </div>
              {c.bandera_riesgo && <div className="mt-3 rounded-xl bg-baby px-3 py-2.5 text-[11.5px] text-navy">Bandera de riesgo · ofrecer solo con evaluación</div>}

              <div className="mt-auto pt-6">
                <div className="rounded-xl bg-navy px-4 py-3 text-cream">
                  <div className="text-[10.5px] text-cream/70">Acción sugerida</div>
                  <div className="mt-0.5 text-[15px] font-semibold" data-testid="text-cliente-accion">{c.accion}</div>
                </div>
              </div>
            </section>

            <section className="card-soft min-w-0 p-5 max-lg:overflow-x-auto lg:p-6" aria-label="Trayectoria">
              <Etiqueta>Trayectoria mayo → septiembre</Etiqueta>
              <div className="mt-4"><ClientTrajectory cliente={c} /></div>
            </section>

            <section className="card-soft flex min-w-0 flex-col p-5 lg:p-6" aria-label="Proyección">
              <Etiqueta>¿A qué perfil saltará en octubre?</Etiqueta>
              {(c.trayectoria ?? []).length === 0
                ? <div className="mt-4 grid min-h-[200px] place-items-center rounded-2xl bg-cream text-center text-[12.5px] text-ink-soft">Sin trayectoria no se proyecta el salto.</div>
                : <JumpProjection cliente={c} perfiles={perfiles} />}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
