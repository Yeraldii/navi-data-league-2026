import { useSearchParams } from 'react-router-dom';
import { PageHeader } from '@/components/PageHeader';
import { Simulator } from '@/components/Simulator';
import { useBasePorPerfil } from '@/hooks/use-datasets';
import { useRadarData } from '@/hooks/use-radar-data';
import { alertMeta } from '@/theme/tokens';
import { fmtPct } from '@/lib/format';

/** Sección "Simulador" de la barra lateral: el mismo simulador de Perfil con selector de perfil. */
export default function SimuladorPagina() {
  const { perfiles, meta } = useRadarData();
  const base = useBasePorPerfil();
  const [params, setParams] = useSearchParams();
  const ordenados = [...(perfiles ?? [])].sort((a, b) => a.id.localeCompare(b.id));
  const id = params.get('perfil') ?? ordenados[0]?.id ?? 'P01';
  return (
    <div className="min-h-[100dvh] px-10 pb-10 pt-8">
      <PageHeader title="Simulador" subtitle="Elige un perfil y mueve a su cliente típico" />
      <div className="mt-6 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Perfil">
        {ordenados.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={p.id === id} onClick={() => setParams({ perfil: p.id }, { replace: true })}
            data-testid={'radio-sim-perfil-' + p.id}
            className={'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-medium transition-colors ' + (p.id === id ? 'border-navy bg-navy text-cream' : 'border-line bg-white text-navy hover:bg-cream')}>
            <span className="h-2 w-2 rounded-full" style={{ background: alertMeta(p.alerta).color }} />{p.id} · {fmtPct(p.tasa_estimada)}
          </button>
        ))}
      </div>
      <div className="mt-6 max-w-[920px]"><Simulator perfil={id} meta={meta} base={base.data?.data[id]} /></div>
    </div>
  );
}
