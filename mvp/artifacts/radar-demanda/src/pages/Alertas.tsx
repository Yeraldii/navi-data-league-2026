import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Check, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import type { Perfil, PerfilAlerta } from '@workspace/api-client-react';
import { Slider } from '@/components/ui/slider';
import { useRadarData } from '@/hooks/use-radar-data';
import { fmtInt, fmtPct } from '@/lib/format';
import { ACCION, accionesBase, clientesRiesgo, crearAccion, esperanSacar, tipoAccion } from '@/lib/plan';
import { esFuga, esOportunidad, restablecerUmbrales, setUmbrales, useUmbrales, type Umbrales } from '@/lib/umbrales';

const CORTES = ['may', 'jun', 'jul', 'ago', 'sep'] as const;
type Corte = (typeof CORTES)[number];
const FUGA = '#E0705F';
const OPORTUNIDAD = '#2F5DA8';
const TIPO: Record<Exclude<PerfilAlerta, 'ninguna'>, { label: string; bg: string; fg: string; barra: string }> = {
  fuga: { label: 'Fuga', bg: '#FBE3DD', fg: '#C4513F', barra: FUGA },
  oportunidad: { label: 'Oportunidad', bg: '#DFE8F7', fg: OPORTUNIDAD, barra: OPORTUNIDAD },
  cambio_brusco: { label: 'Cambio brusco', bg: '#F6E9B2', fg: '#7A5B00', barra: '#C9A227' },
  baja_confianza: { label: 'Baja confianza', bg: '#ECEDF0', fg: '#4F5563', barra: '#9AA0AC' },
};

interface Fila { p: Perfil; alerta: Exclude<PerfilAlerta, 'ninguna'>; tasa: number; esperan: number; riesgo: number; estado: 'Sigue' | 'Nueva' | '—'; accion: string }

/** En cortes pasados sólo aplican las reglas comerciales (fuga / oportunidad) sobre la tasa real del corte. */
function alertaEnCorte(p: Perfil, corte: Corte, u: Umbrales): { alerta: PerfilAlerta; tasa: number } | null {
  if (corte === 'sep') return { alerta: p.alerta, tasa: p.tasa_estimada };
  const tasa = p.historico?.[corte];
  if (typeof tasa !== 'number') return null;
  const q = { ...p, tasa_estimada: tasa };
  return { alerta: esFuga(q, u) ? 'fuga' : esOportunidad(q, u) ? 'oportunidad' : 'ninguna', tasa };
}

function Control({ label, valor, min, max, step, fmt, onChange }: { label: string; valor: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <div>
      <div className="flex items-baseline justify-between text-[11.5px]"><span className="text-ink-soft">{label}</span><span className="num font-semibold text-navy">{fmt(valor)}</span></div>
      <Slider className="mt-2 [&_.bg-primary]:bg-navy [&_.bg-primary\/20]:bg-line" min={min} max={max} step={step} value={[valor]} aria-label={label} onValueChange={([v]) => onChange(v)} />
    </div>
  );
}

function PanelUmbrales({ u, onClose }: { u: Umbrales; onClose: () => void }) {
  const cambiar = (c: Partial<Umbrales>) => setUmbrales({ ...c, activo: true });
  const pp = (x: number) => Math.round(x * 1000) / 10 + ' pp';
  return (
    <div className="absolute right-0 top-11 z-30 w-[320px] rounded-2xl border border-line bg-white p-4 shadow-xl max-lg:fixed max-lg:inset-x-3 max-lg:top-[4.25rem] max-lg:max-h-[calc(100dvh-9rem)] max-lg:w-auto max-lg:overflow-y-auto" data-testid="panel-umbrales">
      <div className="flex items-center justify-between">
        <h2 className="text-[13px] font-semibold text-navy">Umbrales de las alertas</h2>
        <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-full p-1 hover:bg-cream max-lg:-m-1.5 max-lg:p-2.5"><X className="h-3.5 w-3.5" /></button>
      </div>
      <p className="mt-1 text-[11px] text-ink-soft">Al moverlos se recalculan las alertas y cambian de color las burbujas del inicio.</p>
      <div className="mt-3 space-y-3">
        <Control label="Fuga · tasa mínima (deuda mayormente fuera)" valor={u.fuga_tasa} min={0.05} max={0.4} step={0.005} fmt={fmtPct} onChange={(v) => cambiar({ fuga_tasa: v })} />
        <Control label="Oportunidad · tasa mínima (deuda mayormente aquí)" valor={u.oportunidad_tasa} min={0.05} max={0.4} step={0.005} fmt={fmtPct} onChange={(v) => cambiar({ oportunidad_tasa: v })} />
        <Control label="Cambio brusco · desviaciones (k)" valor={u.cambio_k} min={0.5} max={4} step={0.25} fmt={(v) => v.toFixed(2).replace(/\.?0+$/, '')} onChange={(v) => cambiar({ cambio_k: v })} />
        <Control label="Baja confianza · mínimo de clientes" valor={u.confianza_min_clientes} min={100} max={5000} step={100} fmt={fmtInt} onChange={(v) => cambiar({ confianza_min_clientes: v })} />
        <Control label="Baja confianza · rango máximo" valor={u.confianza_max_rango} min={0.02} max={0.2} step={0.005} fmt={pp} onChange={(v) => cambiar({ confianza_max_rango: v })} />
      </div>
      {u.activo && (
        <button type="button" onClick={restablecerUmbrales} className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-[11.5px] text-navy hover:bg-cream" data-testid="button-restablecer-umbrales">
          <RotateCcw className="h-3 w-3" /> Restablecer
        </button>
      )}
    </div>
  );
}

function Kpi({ titulo, children, pie, tono }: { titulo: string; children: React.ReactNode; pie: React.ReactNode; tono: 'navy' | 'blanco' | 'amarillo' }) {
  const cls = tono === 'navy' ? 'bg-navy text-cream' : tono === 'amarillo' ? 'bg-baby/70 text-navy' : 'bg-white text-navy';
  return (
    <div className={'min-w-0 rounded-2xl p-4 shadow-[0_1px_0_rgba(20,40,75,0.04)] max-sm:p-3.5 ' + cls}>
      <div className={'text-[10.5px] font-semibold uppercase tracking-wider ' + (tono === 'navy' ? 'text-baby' : 'text-navy/70')}>{titulo}</div>
      <div className="mt-1.5 flex min-w-0 items-baseline gap-2 max-sm:flex-wrap max-sm:gap-x-1.5">{children}</div>
      <div className={'mt-1 text-[11.5px] ' + (tono === 'navy' ? 'text-cream/75' : 'text-navy/70')}>{pie}</div>
    </div>
  );
}

const listaTexto = (ids: string[]) => (ids.length <= 1 ? ids.join('') : ids.slice(0, -1).join(', ') + ' y ' + ids[ids.length - 1]);

export default function Alertas() {
  const { perfiles, meta, isLoading } = useRadarData();
  const u = useUmbrales();
  const navigate = useNavigate();
  const [corte, setCorte] = useState<Corte>('sep');
  const [filtro, setFiltro] = useState<'todas' | 'fuga' | 'oportunidad' | 'cambio_brusco' | 'baja_confianza' | 'riesgo'>('todas');
  const [verUmbrales, setVerUmbrales] = useState(false);
  const esOct = corte === 'sep';

  const filas = useMemo<Fila[]>(() => {
    const ps = perfiles ?? [];
    const i = CORTES.indexOf(corte);
    return ps.flatMap((p) => {
      const a = alertaEnCorte(p, corte, u);
      if (!a || a.alerta === 'ninguna') return [];
      const prev = i > 0 ? alertaEnCorte(p, CORTES[i - 1], u) : null;
      const t = tipoAccion({ ...p, alerta: a.alerta }, u, a.tasa);
      return [{
        p, alerta: a.alerta, tasa: a.tasa, esperan: esperanSacar(p, a.tasa), riesgo: clientesRiesgo(p),
        estado: prev ? (prev.alerta === a.alerta ? 'Sigue' : 'Nueva') : '—', accion: t ? ACCION[t].corta : '—',
      } satisfies Fila];
    }).sort((x, y) => y.esperan - x.esperan);
  }, [perfiles, corte, u]);

  const [sel, setSel] = useState<Set<string>>(new Set());
  // Por defecto quedan marcados los perfiles en fuga (la acción más urgente), como en el diseño.
  useEffect(() => { setSel(new Set(filas.filter((f) => f.alerta === 'fuga').map((f) => f.p.id))); }, [filas]);

  const de = (a: string) => filas.filter((f) => f.alerta === a);
  const suma = (fs: Fila[], k: 'esperan' | 'riesgo') => fs.reduce((s, f) => s + f[k], 0);
  const fuga = de('fuga'), opp = de('oportunidad');
  const topFuga = fuga.slice(0, 3);
  const totalFuga = suma(fuga, 'esperan');
  const totalClientes = (meta as { clientes_total?: number } | undefined)?.clientes_total ?? (perfiles ?? []).reduce((s, p) => s + p.n_clientes, 0);
  const riesgoTotal = (meta as { clientes_riesgo_total?: number } | undefined)?.clientes_riesgo_total ?? (perfiles ?? []).reduce((s, p) => s + clientesRiesgo(p), 0);
  const riesgoAlerta = suma(filas, 'riesgo');
  const maxEsperan = Math.max(1, ...filas.map((f) => f.esperan));
  const visibles = filas.filter((f) => filtro === 'todas' ? true : filtro === 'riesgo' ? f.p.bandera_riesgo : f.alerta === filtro);
  const chips: { k: typeof filtro; label: string }[] = [
    { k: 'todas', label: `Todas · ${filas.length}` },
    { k: 'fuga', label: `Fuga · ${fuga.length}` },
    { k: 'oportunidad', label: `Oportunidad · ${opp.length}` },
    ...(de('cambio_brusco').length ? [{ k: 'cambio_brusco' as const, label: `Cambio brusco · ${de('cambio_brusco').length}` }] : []),
    ...(de('baja_confianza').length ? [{ k: 'baja_confianza' as const, label: `Baja confianza · ${de('baja_confianza').length}` }] : []),
    { k: 'riesgo', label: `Con riesgo · ${fmtInt(riesgoAlerta)}` },
  ];

  const elegidas = filas.filter((f) => sel.has(f.p.id));
  const tiposSel = Array.from(new Set(elegidas.map((f) => tipoAccion({ ...f.p, alerta: f.alerta }, u, f.tasa))));
  const unico = tiposSel.length === 1 ? tiposSel[0] : null;
  const esperanSel = suma(elegidas, 'esperan');
  const alertaSel = elegidas.length && elegidas.every((f) => f.alerta === elegidas[0].alerta) ? elegidas[0].alerta : null;

  const alternar = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  function crear() {
    if (!perfiles || !elegidas.length) return;
    const id = crearAccion(elegidas.map((f) => f.p), u, accionesBase(perfiles, u));
    navigate('/plan?accion=' + id);
  }

  return (
    <div className="flex min-h-[100dvh] flex-col px-4 pb-8 pt-4 lg:px-8 lg:pb-24 lg:pt-7">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-[12px] text-ink-soft">{esOct ? 'Estimación para octubre 2025' : `Corte ${corte} 2025 · desembolsos reales del mes siguiente`}</p>
          <h1 className="text-[24px] font-semibold tracking-tight text-navy lg:text-[28px]" data-testid="text-page-title">Alertas por impacto</h1>
          <p className="mt-0.5 text-[13.5px] text-navy" data-testid="text-titular-alertas">
            {topFuga.length && totalFuga > 0
              ? <><b>{listaTexto(topFuga.map((f) => f.p.id))}</b> {topFuga.length > 1 ? 'concentran' : 'concentra'} el {Math.round((suma(topFuga, 'esperan') / totalFuga) * 100)}% de la demanda en fuga.</>
              : 'Ningún perfil en fuga con estos umbrales.'}
          </p>
        </div>
        <div className="relative flex items-center gap-2 max-lg:flex-wrap">
          <span className="mr-1 text-[10.5px] font-semibold uppercase tracking-wider text-ink-soft">Corte</span>
          {CORTES.map((c) => (
            <button key={c} type="button" onClick={() => setCorte(c)} aria-pressed={corte === c} data-testid={'button-corte-' + c}
              className={'rounded-full px-3.5 py-2.5 text-[12px] font-medium lg:py-1.5 ' + (corte === c ? 'bg-navy text-cream' : 'border border-line bg-white text-navy hover:bg-cream')}>{c}</button>
          ))}
          <button type="button" onClick={() => setVerUmbrales((v) => !v)} aria-label="Ajustar umbrales" title="Ajustar umbrales" data-testid="button-umbrales"
            className={'ml-1 grid h-10 w-10 place-items-center lg:h-8 lg:w-8 rounded-full border border-line ' + (u.activo ? 'bg-baby text-navy' : 'bg-white text-navy hover:bg-cream')}>
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </button>
          {verUmbrales && <PanelUmbrales u={u} onClose={() => setVerUmbrales(false)} />}
        </div>
      </header>

      <section className="mt-5 grid grid-cols-2 gap-4 max-md:gap-3 xl:grid-cols-4" aria-label="Resumen">
        <Kpi tono="navy" titulo="Esperan sacar crédito" pie={`clientes en ${filas.length} perfiles en alerta`}>
          <span className="num text-[28px] font-semibold leading-none sm:text-[34px]" data-testid="kpi-esperan">{fmtInt(suma(filas, 'esperan'))}</span>
        </Kpi>
        <Kpi tono="blanco" titulo="Fuga" pie={`${fmtInt(totalFuga)} esperan sacar`}>
          <span className="num text-[28px] font-semibold leading-none sm:text-[34px]" style={{ color: FUGA }}>{fuga.length}</span><span className="text-[14px] font-medium">perfiles</span>
        </Kpi>
        <Kpi tono="blanco" titulo="Oportunidad" pie={`${fmtInt(suma(opp, 'esperan'))} esperan sacar`}>
          <span className="num text-[28px] font-semibold leading-none sm:text-[34px]" style={{ color: OPORTUNIDAD }}>{opp.length}</span><span className="text-[14px] font-medium">perfiles</span>
        </Kpi>
        <Kpi tono="amarillo" titulo="Riesgo de apalancamiento" pie={<><b>{fmtInt(riesgoAlerta)}</b> están en estos {filas.length} perfiles</>}>
          <span className="num text-[28px] font-semibold leading-none sm:text-[34px]" data-testid="kpi-riesgo">{fmtInt(riesgoTotal)}</span>
          <span className="text-[13px] font-medium">{fmtPct(riesgoTotal / Math.max(1, totalClientes))}</span>
        </Kpi>
      </section>

      <div className="-mx-4 mt-5 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0 lg:pb-0" role="group" aria-label="Filtrar alertas">
        {chips.map((c) => (
          <button key={c.k} type="button" onClick={() => setFiltro(c.k)} aria-pressed={filtro === c.k} data-testid={'chip-filtro-' + c.k}
            className={'shrink-0 whitespace-nowrap rounded-full px-3.5 py-2.5 text-[12px] font-medium lg:py-1.5 ' + (filtro === c.k ? 'bg-navy text-cream' : 'border border-line bg-white text-navy hover:bg-cream')}>{c.label}</button>
        ))}
      </div>

      <section className="mt-4 flex flex-1 flex-col overflow-hidden rounded-2xl border border-line bg-white" aria-label="Perfiles en alerta">
        <div className="overflow-x-auto max-lg:hidden">
          <table className="w-full min-w-[880px] text-[12.5px]">
            <thead>
              <tr className="bg-navy text-left text-[10.5px] font-semibold uppercase tracking-wider text-cream">
                <th className="w-12 py-3 pl-5" aria-label="Seleccionar" />
                <th className="py-3">Perfil</th><th className="py-3">Tipo</th><th className="py-3">Estado</th><th className="py-3">Tasa</th>
                <th className="py-3">Esperan sacar</th><th className="py-3">Con riesgo</th><th className="py-3 pr-5">Acción sugerida</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr><td colSpan={8} className="p-5"><div className="skeleton h-24" /></td></tr>
              ) : visibles.length === 0 ? (
                <tr><td colSpan={8} className="p-8 text-center text-ink-soft">Ningún perfil con esta alerta.</td></tr>
              ) : visibles.map((f) => {
                const on = sel.has(f.p.id), m = TIPO[f.alerta];
                return (
                  <tr key={f.p.id} className={'border-b border-line/70 last:border-0 ' + (on ? 'bg-baby/35' : 'hover:bg-cream/60')} data-testid={'fila-alerta-' + f.p.id}>
                    <td className="py-2.5 pl-5">
                      <button type="button" role="checkbox" aria-checked={on} aria-label={'Seleccionar ' + f.p.id} disabled={!esOct}
                        onClick={() => alternar(f.p.id)}
                        className={'grid h-4 w-4 place-items-center rounded-[4px] border ' + (on ? 'border-navy bg-navy text-baby' : 'border-navy/30 bg-white')}>
                        {on && <Check className="h-3 w-3" strokeWidth={3} />}
                      </button>
                    </td>
                    <td className="py-2.5"><Link to={'/perfil/' + f.p.id} className="rounded-full bg-baby px-2.5 py-0.5 text-[11px] font-semibold text-navy hover:underline">{f.p.id}</Link></td>
                    <td className="py-2.5"><span className="rounded-full px-2.5 py-0.5 text-[11px] font-medium" style={{ background: m.bg, color: m.fg }}>{m.label}</span></td>
                    <td className="py-2.5">{f.estado === 'Nueva'
                      ? <span className="rounded-full bg-navy px-2 py-0.5 text-[10.5px] font-semibold text-baby">Nueva</span>
                      : <span className="text-ink-soft">{f.estado}</span>}</td>
                    <td className="num py-2.5 font-semibold text-navy">{fmtPct(f.tasa)}</td>
                    <td className="py-2.5">
                      <div className="flex items-center gap-2.5">
                        <div className="h-1.5 rounded-full" style={{ width: Math.max(6, (f.esperan / maxEsperan) * 150), background: m.barra }} />
                        <span className="num font-semibold text-navy">{fmtInt(f.esperan)}</span>
                      </div>
                    </td>
                    <td className="num py-2.5 text-navy">{esOct ? fmtInt(f.riesgo) : '—'}</td>
                    <td className="py-2.5 pr-5 text-navy">{f.accion}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {/* Celular y tablet: una tarjeta por perfil en lugar de la tabla. */}
        <ul className="divide-y divide-line/70 lg:hidden" data-testid="tarjetas-alertas">
          {isLoading ? (
            <li className="p-4"><div className="skeleton h-24" /></li>
          ) : visibles.length === 0 ? (
            <li className="p-8 text-center text-[12.5px] text-ink-soft">Ningún perfil con esta alerta.</li>
          ) : visibles.map((f) => {
            const on = sel.has(f.p.id), m = TIPO[f.alerta];
            return (
              <li key={f.p.id} className={'flex gap-2 py-3 pl-2 pr-4 ' + (on ? 'bg-baby/35' : '')} data-testid={'tarjeta-alerta-' + f.p.id}>
                <button type="button" role="checkbox" aria-checked={on} aria-label={'Seleccionar ' + f.p.id} disabled={!esOct}
                  onClick={() => alternar(f.p.id)} className="grid h-10 w-10 shrink-0 place-items-center disabled:opacity-50">
                  <span className={'grid h-5 w-5 place-items-center rounded-[5px] border ' + (on ? 'border-navy bg-navy text-baby' : 'border-navy/30 bg-white')}>
                    {on && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                  </span>
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5 pt-2">
                    <Link to={'/perfil/' + f.p.id} className="rounded-full bg-baby px-2.5 py-0.5 text-[11.5px] font-semibold text-navy">{f.p.id}</Link>
                    <span className="rounded-full px-2.5 py-0.5 text-[11px] font-medium" style={{ background: m.bg, color: m.fg }}>{m.label}</span>
                    {f.estado === 'Nueva' && <span className="rounded-full bg-navy px-2 py-0.5 text-[10.5px] font-semibold text-baby">Nueva</span>}
                    <span className="ml-auto text-right"><span className="num text-[15px] font-semibold text-navy">{fmtPct(f.tasa)}</span><span className="block text-[10px] uppercase tracking-wider text-ink-soft">tasa</span></span>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-3 text-[11px] text-ink-soft">
                    <div>
                      Esperan sacar
                      <div className="mt-0.5 flex items-center gap-2">
                        <span className="num text-[13px] font-semibold text-navy">{fmtInt(f.esperan)}</span>
                        <span className="h-1.5 min-w-0 rounded-full" style={{ width: `${Math.max(6, (f.esperan / maxEsperan) * 100)}%`, maxWidth: 70, background: m.barra }} />
                      </div>
                    </div>
                    <div>Con riesgo<div className="num mt-0.5 text-[13px] font-semibold text-navy">{esOct ? fmtInt(f.riesgo) : '—'}</div></div>
                  </div>
                  <div className="mt-1.5 text-[12px] text-navy"><span className="text-ink-soft">Acción: </span>{f.accion}</div>
                </div>
              </li>
            );
          })}
        </ul>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-3 bg-navy px-5 py-3.5 text-[12.5px] text-cream" data-testid="barra-nueva-accion">
          {!esOct ? (
            <span className="text-cream/80">Vista histórica del corte de {corte}. Las acciones se crean sobre la estimación de octubre (corte sep).</span>
          ) : elegidas.length === 0 ? (
            <span className="text-cream/80">Marca perfiles en la tabla para crear una acción.</span>
          ) : (
            <span>
              <b>Nueva acción: {unico ? ACCION[unico].corta : 'combinada'}</b>
              {' · '}{elegidas.length} {elegidas.length === 1 ? 'perfil' : 'perfiles'}{alertaSel ? ` en ${TIPO[alertaSel].label.toLowerCase()}` : ''}
              {' · '}{fmtInt(esperanSel)} clientes que se espera que saquen crédito{alertaSel === 'fuga' ? ' en otro banco' : ''}
            </span>
          )}
          <button type="button" onClick={crear} disabled={!esOct || elegidas.length === 0} data-testid="button-crear-accion"
            className="rounded-full bg-[#F2C94C] px-5 py-2 text-[12.5px] font-semibold text-navy hover:brightness-105 disabled:opacity-40 max-sm:w-full max-sm:py-2.5">
            Crear acción con {elegidas.length} {elegidas.length === 1 ? 'perfil' : 'perfiles'}
          </button>
        </div>
      </section>
    </div>
  );
}
