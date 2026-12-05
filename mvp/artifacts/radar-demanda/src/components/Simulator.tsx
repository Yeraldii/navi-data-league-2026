import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDown, ArrowUp, RotateCcw, WifiOff } from 'lucide-react';
import type { ModeloMeta } from '@workspace/api-client-react';
import { Slider } from '@/components/ui/slider';
import type { BaseRow } from '@/hooks/use-datasets';
import { fmtPct } from '@/lib/format';
import { fmtPp } from '@/lib/negocio';

interface Resultado { prob: number; base_prob: number }
type Estado =
  | { tipo: 'inicio' }
  | { tipo: 'cargando' }
  | { tipo: 'ok'; r: Resultado }
  | { tipo: 'sin_modelo'; msg: string }
  | { tipo: 'offline'; r: Resultado | null }
  | { tipo: 'error'; msg: string };

const fmtValor = (v: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: Math.abs(v) < 10 ? 2 : 0 }).format(v);

function paso(min: number, max: number) {
  const raw = (max - min) / 100;
  if (raw <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  return [1, 2, 5, 10].map((k) => k * p).find((s) => s >= raw) ?? raw;
}

const claveUltimo = (perfil: string) => 'radar.simulador.ultimo.' + perfil;

/** "¿Y si este cliente cambia?": mueve el cliente típico del perfil y pregunta al modelo real. */
export function Simulator({ perfil, meta, base }: { perfil: string; meta: ModeloMeta | undefined; base: BaseRow | undefined }) {
  const sliders = useMemo(() => (meta?.sliders ?? []).filter((s) => Array.isArray(meta?.rangos?.[s]) && meta!.rangos[s].length >= 2), [meta]);
  const inicial = useMemo(() => {
    const out: Record<string, number> = {};
    for (const s of sliders) {
      const [min, max] = meta!.rangos[s];
      const b = base?.[s];
      out[s] = typeof b === 'number' ? Math.min(max, Math.max(min, b)) : (min + max) / 2;
    }
    return out;
  }, [sliders, meta, base]);
  const [valores, setValores] = useState(inicial);
  const [estado, setEstado] = useState<Estado>({ tipo: 'inicio' });
  useEffect(() => { setValores(inicial); setEstado({ tipo: 'inicio' }); }, [inicial]);

  async function consultar(v: Record<string, number>) {
    const cambios: Record<string, number> = {};
    for (const s of sliders) if (v[s] !== inicial[s] || typeof base?.[s] !== 'number') cambios[s] = v[s];
    setEstado({ tipo: 'cargando' });
    try {
      const res = await fetch(import.meta.env.BASE_URL + 'api/simular', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ perfil, cambios }), signal: AbortSignal.timeout(3000),
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && typeof body.prob === 'number') {
        const r = { prob: body.prob, base_prob: body.base_prob };
        localStorage.setItem(claveUltimo(perfil), JSON.stringify(r));
        setEstado({ tipo: 'ok', r });
      } else if (res.status === 503) {
        setEstado({ tipo: 'sin_modelo', msg: typeof body.detail === 'string' ? body.detail : 'Modelo no disponible.' });
      } else {
        setEstado({ tipo: 'error', msg: typeof body.detail === 'string' ? body.detail : 'No se pudo simular.' });
      }
    } catch {
      let r: Resultado | null = null;
      try { r = JSON.parse(localStorage.getItem(claveUltimo(perfil)) ?? 'null'); } catch { r = null; }
      setEstado({ tipo: 'offline', r });
    }
  }

  const r = estado.tipo === 'ok' ? estado.r : estado.tipo === 'offline' ? estado.r : null;
  const delta = r ? r.prob - r.base_prob : 0;

  return (
    <section className="card-soft p-6" data-testid="card-simulador" aria-label="Simulador">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-[15px] font-semibold text-navy">¿Y si este cliente cambia?</h2>
          <p className="mt-0.5 text-[12px] text-ink-soft">Parte del cliente típico de {perfil}. Suelta un control para preguntar al modelo.</p>
        </div>
        <button type="button" onClick={() => { setValores(inicial); setEstado({ tipo: 'inicio' }); }} data-testid="button-sim-reset"
          className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-[11.5px] text-ink-soft hover:text-navy">
          <RotateCcw className="h-3 w-3" /> Cliente típico
        </button>
      </div>

      {sliders.length === 0 ? (
        <p className="mt-5 rounded-xl bg-baby/45 p-3 text-[12.5px] text-navy">El modelo no publicó variables editables (modelo_meta.json sin sliders).</p>
      ) : (
        <div className="mt-5 grid grid-cols-1 gap-x-8 gap-y-5 xl:grid-cols-[minmax(0,1fr)_220px]">
          <div className="space-y-4">
            {sliders.map((s) => {
              const [min, max] = meta!.rangos[s];
              const cambiado = valores[s] !== inicial[s];
              return (
                <div key={s}>
                  <div className="flex items-baseline justify-between text-[12px]">
                    <label className="text-navy/85">{meta?.nombres?.[s] ?? s}</label>
                    <span className={'num font-semibold ' + (cambiado ? 'text-navy' : 'text-ink-soft')}>
                      {fmtValor(valores[s])}{typeof base?.[s] !== 'number' && <span className="ml-1 font-normal text-ink-soft">(sin dato)</span>}
                    </span>
                  </div>
                  <Slider className="mt-2 [&_.bg-primary]:bg-navy [&_.bg-primary\/20]:bg-line" min={min} max={max} step={paso(min, max)}
                    value={[valores[s]]} aria-label={meta?.nombres?.[s] ?? s} data-testid={'slider-' + s}
                    onValueChange={([v]) => setValores((o) => ({ ...o, [s]: v }))}
                    onValueCommit={([v]) => consultar({ ...valores, [s]: v })} />
                </div>
              );
            })}
          </div>

          <div className="flex flex-col justify-center rounded-2xl bg-cream p-5 text-center" aria-live="polite">
            {estado.tipo === 'sin_modelo' || estado.tipo === 'error' ? (
              <p className="text-[12.5px] leading-snug text-navy/80" data-testid="text-sim-aviso">{estado.msg}</p>
            ) : r ? (
              <>
                <div className="text-[11px] text-ink-soft">Probabilidad nueva</div>
                <AnimatePresence mode="popLayout">
                  <motion.div key={r.prob} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
                    className="num mt-1 text-[40px] font-semibold leading-none text-navy" data-testid="text-sim-prob">{fmtPct(r.prob)}</motion.div>
                </AnimatePresence>
                <div className="mt-2 flex items-center justify-center gap-1 text-[13px] font-semibold"
                  style={{ color: delta > 0.0005 ? '#2F5DA8' : delta < -0.0005 ? '#E0705F' : '#7A7F8C' }}>
                  {delta > 0.0005 ? <ArrowUp className="h-4 w-4" /> : delta < -0.0005 ? <ArrowDown className="h-4 w-4" /> : null}
                  {fmtPp(delta)}
                </div>
                <div className="mt-1 text-[11px] text-ink-soft">base {fmtPct(r.base_prob)}</div>
                {estado.tipo === 'offline' && (
                  <div className="mt-3 inline-flex items-center justify-center gap-1 text-[11px] text-ink-soft" data-testid="text-sim-offline">
                    <WifiOff className="h-3 w-3" /> sin conexión, último resultado
                  </div>
                )}
              </>
            ) : estado.tipo === 'offline' ? (
              <p className="text-[12.5px] text-ink-soft" data-testid="text-sim-offline"><WifiOff className="mx-auto mb-2 h-4 w-4" />Sin conexión y sin resultados previos.</p>
            ) : estado.tipo === 'cargando' ? (
              <div className="mx-auto h-10 w-24 skeleton" />
            ) : (
              <p className="text-[12px] text-ink-soft">Mueve una variable para ver cómo cambia la probabilidad.</p>
            )}
          </div>
        </div>
      )}
      <p className="mt-4 text-[11px] text-ink-soft">Escenario del modelo, no un efecto garantizado.</p>
    </section>
  );
}
