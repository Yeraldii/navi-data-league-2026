import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import type { MesVista } from '@/lib/meses';

const PASO_MS = 1300;

/** Línea de meses de desembolso (reales + octubre estimado) con reproducción. */
export function MonthTimeline({ meses, value, onChange }: { meses: MesVista[]; value: string; onChange: (k: string) => void }) {
  const [playing, setPlaying] = useState(false);
  const idx = Math.max(0, meses.findIndex((m) => m.key === value));
  const idxRef = useRef(idx);
  idxRef.current = idx;

  useEffect(() => {
    if (!playing) return;
    const t = window.setInterval(() => {
      const next = idxRef.current + 1;
      if (next >= meses.length) { setPlaying(false); return; }
      onChange(meses[next].key);
      if (next === meses.length - 1) setPlaying(false);
    }, PASO_MS);
    return () => window.clearInterval(t);
  }, [playing, meses, onChange]);

  const toggle = () => {
    if (playing) { setPlaying(false); return; }
    if (idx >= meses.length - 1) onChange(meses[0].key); // reinicia desde el primer mes real
    setPlaying(true);
  };

  if (meses.length < 2) return null;
  return (
    <div className="mx-auto flex w-full min-w-0 max-w-[560px] items-center gap-2 lg:gap-3" data-testid="timeline-meses">
      <button type="button" onClick={toggle} aria-label={playing ? 'Pausar' : 'Reproducir meses'} data-testid="button-play-meses"
        className="grid h-10 w-10 shrink-0 lg:h-8 lg:w-8 place-items-center rounded-full bg-navy text-cream focus:outline-none focus-visible:ring-2 focus-visible:ring-navy-2/40">
        {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="ml-0.5 h-3.5 w-3.5" />}
      </button>
      <div className="relative flex min-w-0 flex-1 items-center justify-between" role="radiogroup" aria-label="Mes de desembolso">
        <div aria-hidden className="absolute left-3 right-3 top-[9px] h-px bg-line" />
        <div aria-hidden className="absolute left-3 top-[9px] h-px bg-navy/40 transition-all duration-500"
          style={{ width: `calc(${(idx / (meses.length - 1)) * 100}% - ${(idx / (meses.length - 1)) * 24}px)` }} />
        {meses.map((m, i) => {
          const activo = i === idx;
          return (
            <button key={m.key} type="button" role="radio" aria-checked={activo} onClick={() => { setPlaying(false); onChange(m.key); }}
              data-testid={'button-mes-' + m.key}
              className="relative z-10 flex w-11 flex-col lg:w-12 items-center gap-1 focus:outline-none focus-visible:[&>span:first-child]:ring-2 focus-visible:[&>span:first-child]:ring-navy-2/40">
              <span className={'block rounded-full transition-all ' + (activo ? 'h-[18px] w-[18px] border-[5px] border-baby bg-navy' : i < idx ? 'mt-[4px] h-2.5 w-2.5 bg-navy/50' : 'mt-[4px] h-2.5 w-2.5 border border-navy/30 bg-cream') + (m.real || activo ? '' : ' border-dashed')} />
              <span className={'text-[11.5px] ' + (activo ? 'font-semibold text-navy' : 'text-ink-soft')}>{m.corto}</span>
              <span className="text-[9.5px] uppercase tracking-wide text-ink-soft/80">{m.real ? 'real' : 'estimado'}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
