import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { useSearchParams } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { CorteBadge } from '@/components/PageHeader';
import { AlertPanel } from '@/components/AlertPanel';
import { MatrixView } from '@/components/MatrixView';
import { NucleusScene, type ViewMode } from '@/components/NucleusScene';
import { hasWebGL, tasaGlobal, useRadarData, useReducedMotion } from '@/hooks/use-radar-data';
import { MonthTimeline } from '@/components/MonthTimeline';
import { mesesDisponibles, OCTUBRE, tasaGlobalMes, tasaMes } from '@/lib/meses';

function Toggle({ mode, setMode }: { mode: ViewMode; setMode: (m: ViewMode) => void }) {
  const opts: { v: ViewMode; l: string }[] = [{ v: 'nucleo', l: 'Núcleo 3D' }, { v: 'matriz', l: 'Matriz 4×5' }];
  return (
    <div role="tablist" aria-label="Vista" className="relative flex rounded-full border border-line bg-white p-1">
      {opts.map((o) => (
        <button key={o.v} role="tab" aria-selected={mode === o.v} type="button" onClick={() => setMode(o.v)}
          data-testid={'button-vista-' + o.v}
          className={'relative z-10 rounded-full px-4 py-2.5 text-[12.5px] lg:py-1.5 font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-navy-2/40 ' + (mode === o.v ? 'text-cream' : 'text-navy/70 hover:text-navy')}>
          {mode === o.v && <motion.span layoutId="pill" className="absolute inset-0 -z-10 rounded-full bg-navy" transition={{ type: 'spring', stiffness: 400, damping: 34 }} />}
          {o.l}
        </button>
      ))}
    </div>
  );
}

export default function Perfiles() {
  const { perfiles, isLoading } = useRadarData();
  const reduced = useReducedMotion();
  const [webgl] = useState(hasWebGL);
  const [mode, setMode] = useState<ViewMode>('nucleo');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [params] = useSearchParams();
  const [mesKey, setMesKey] = useState(() => params.get('mes') ?? OCTUBRE.key);
  const meses = useMemo(() => mesesDisponibles(perfiles), [perfiles]);
  const mes = meses.find((m) => m.key === mesKey) ?? OCTUBRE;
  const historico = mes.key !== OCTUBRE.key;
  // Tasa de cada perfil en el mes elegido (null en octubre: la escena usa los datos del modelo).
  const valores = useMemo(() => {
    if (!perfiles || !historico) return null;
    return Object.fromEntries(perfiles.map((p) => [p.id, tasaMes(p, mes.key)]));
  }, [perfiles, historico, mes.key]);

  const tasa = useMemo(() => (perfiles ? (historico ? tasaGlobalMes(perfiles, mes.key) : tasaGlobal(perfiles)) : 0), [perfiles, historico, mes.key]);

  return (
    <div className="flex flex-col px-4 pb-6 pt-4 lg:h-[100dvh] lg:min-h-[680px] lg:px-10 lg:pb-5 lg:pt-7">
      <header className="flex min-w-0 flex-col items-start gap-3 lg:flex-row lg:items-center lg:justify-between lg:gap-6">
        <div className="max-lg:w-full max-lg:min-w-0">
          <h1 className="text-[20px] font-semibold lg:text-[22px] tracking-tight text-navy" data-testid="text-page-title">Demanda de crédito · {mes.largo} 2025</h1>
          <p className="mt-0.5 text-[12.5px] text-ink-soft max-lg:break-words"><span className="lg:hidden">{(perfiles?.length ?? 20) + ' perfiles · ' + (historico ? `desembolsos reales de ${mes.largo.toLowerCase()}` : 'estimación del modelo')}</span><span className="hidden lg:inline">{(perfiles?.length ?? 20) + ' perfiles · ' + (historico ? `desembolsos reales de ${mes.largo.toLowerCase()}` : 'estimación del modelo') + ' · arrastra el núcleo para explorarlo'}</span></p>
        </div>
        <div className="flex items-center gap-2 max-lg:flex-wrap lg:gap-3"><CorteBadge /><Toggle mode={mode} setMode={setMode} /></div>
      </header>

      <div className="mt-4 grid min-h-0 flex-1 grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_330px]">
        <div className="flex flex-col lg:min-h-[480px]">
          <div className="relative h-[48svh] min-h-[300px] lg:h-auto lg:min-h-[auto] lg:flex-1">
            {isLoading || !perfiles ? (
              <div className="grid h-full place-items-center">
                <div className="relative h-72 w-72">
                  <div className="skeleton absolute inset-0 rounded-full opacity-60" />
                  <div className="absolute inset-[32%] rounded-full bg-navy/80" />
                </div>
              </div>
            ) : perfiles.length === 0 ? (
              <div className="grid h-full place-items-center text-center">
                <div>
                  <div className="mx-auto mb-4 h-14 w-14 rounded-full border border-dashed border-navy/30" />
                  <p className="text-[14px] font-medium text-navy">Aún no hay perfiles para este corte</p>
                  <button type="button" onClick={() => window.location.reload()} data-testid="button-reintentar"
                    className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-navy px-4 py-1.5 text-[12.5px] text-cream">
                    <RefreshCw className="h-3.5 w-3.5" /> Reintentar
                  </button>
                </div>
              </div>
            ) : webgl ? (
              <motion.div className="absolute inset-0" initial={reduced ? false : { opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}>
                <NucleusScene perfiles={perfiles} tasa={tasa} mode={mode} reduced={reduced} selectedId={historico ? null : selectedId} onSelect={setSelectedId} valores={valores} mes={mes} />
              </motion.div>
            ) : (
              <MatrixView perfiles={perfiles} selectedId={selectedId} onSelect={setSelectedId} valores={valores} />
            )}
          </div>
          {perfiles && perfiles.length > 0 && <div className="mt-3"><MonthTimeline meses={meses} value={mes.key} onChange={setMesKey} /></div>}
          <p className="mt-2 text-center text-[11.5px] text-ink-soft">
            {webgl
              ? mode === 'nucleo' ? <><span className="lg:hidden">Desliza para girar · toca una burbuja para ver el perfil</span><span className="hidden lg:inline">Arrastra para girar · clic en una burbuja para ver el perfil</span></> : 'Tamaño = clientes · halo = incertidumbre · líneas = clientes que cambiaron de perfil el último mes'
              : 'Vista simplificada · tu navegador no admite 3D'}
          </p>
        </div>
        <div className="min-h-0 lg:h-full lg:pb-[72px]">
          {perfiles ? (
            <div className="relative h-full">
              <div className={'h-full transition-opacity duration-500 ' + (historico ? 'pointer-events-none opacity-35' : '')} aria-hidden={historico}>
                <AlertPanel perfiles={perfiles} selectedId={selectedId} onSelect={setSelectedId} />
              </div>
              {historico && (
                <div className="absolute inset-0 grid place-items-center" data-testid="text-vista-historica">
                  <div className="rounded-2xl border border-line bg-white/95 px-5 py-4 text-center shadow-sm">
                    <div className="text-[14px] font-semibold text-navy">Vista histórica</div>
                    <div className="mt-1 text-[11.5px] text-ink-soft">Desembolsos reales de {mes.largo.toLowerCase()}.<br />Las alertas aplican a octubre.</div>
                    <button type="button" onClick={() => setMesKey(OCTUBRE.key)} className="pointer-events-auto mt-3 rounded-full bg-navy px-3.5 py-1.5 text-[11.5px] font-medium text-cream" data-testid="button-volver-octubre">Volver a octubre</button>
                  </div>
                </div>
              )}
            </div>
          ) : <div className="card-soft h-full space-y-3 p-5">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="skeleton h-11" />)}</div>}
        </div>
      </div>
    </div>
  );
}
