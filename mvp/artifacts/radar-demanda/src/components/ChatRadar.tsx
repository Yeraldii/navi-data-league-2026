import { useEffect, useMemo, useRef, useState } from 'react';
import { matchPath, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Bar, BarChart, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowRight, Mic, Send, Sparkles, X } from 'lucide-react';
import { colors } from '@/theme/tokens';
import { fmtPct } from '@/lib/format';
import { Sati } from '@/components/Sati';

type Punto = { x: string; y: number };
type Grafico = { tipo: 'linea' | 'barras'; series: { nombre: string; puntos: Punto[] }[] } | null;
interface Respuesta { texto: string; fuentes?: string[]; grafico?: Grafico; modo?: 'ia' | 'respaldo'; perfiles?: string[]; motivo?: string }
interface Mensaje { rol: 'usuario' | 'agente'; texto: string; r?: Respuesta }
interface Guardada { pregunta: string; texto: string; fuentes: string[]; grafico: Grafico }

const SERIE_COLORES = [colors.navy, '#E0705F'];

/** Pantalla actual → contexto para el agente y preguntas sugeridas. */
function useContexto() {
  const { pathname } = useLocation();
  return useMemo(() => {
    const perfil = matchPath('/perfil/:id', pathname)?.params.id ?? null;
    const cliente = matchPath('/clientes/:id', pathname)?.params.id ?? null;
    if (perfil) return { pantalla: 'perfil', perfil, cliente: null, chips: ['¿Qué pasa si estos clientes suben a 4 entidades?', `Compáralo con ${perfil === 'P11' ? 'P16' : 'P11'}`] };
    if (cliente) return { pantalla: 'cliente', perfil: null, cliente, chips: ['Escríbeme un guion de llamada para este cliente', '¿Por qué podría irse a otra entidad?'] };
    if (pathname.startsWith('/plan')) return { pantalla: 'plan', perfil: null, cliente: null, chips: ['Dame el briefing del lunes para el gerente'] };
    if (pathname.startsWith('/alertas')) return { pantalla: 'alertas', perfil: null, cliente: null, chips: ['¿Qué 3 perfiles priorizo este mes?'] };
    if (pathname.startsWith('/clientes')) return { pantalla: 'clientes', perfil: null, cliente: null, chips: ['¿Qué 3 perfiles priorizo este mes?'] };
    return { pantalla: 'perfiles', perfil: null, cliente: null, chips: ['¿Qué 3 perfiles priorizo este mes?', '¿Por qué P16 está en fuga?'] };
  }, [pathname]);
}

/** Sin backend: respuesta guardada (public/data) más parecida a la pregunta. */
async function respaldoLocal(pregunta: string): Promise<Respuesta> {
  const norm = (t: string) => new Set(t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[a-z0-9]{3,}/g) ?? []);
  try {
    const res = await fetch(import.meta.env.BASE_URL + 'data/respuestas_guardadas.json', { signal: AbortSignal.timeout(3000) });
    const lista = (await res.json()) as Guardada[];
    const q = norm(pregunta);
    const score = (g: Guardada) => { const p = norm(g.pregunta); const inter = [...q].filter((w) => p.has(w)).length; return inter / (new Set([...q, ...p]).size || 1); };
    const mejor = lista.reduce((a, b) => (score(b) > score(a) ? b : a));
    return { texto: mejor.texto, fuentes: mejor.fuentes, grafico: mejor.grafico, modo: 'respaldo', perfiles: mejor.texto.match(/\bP\d{2}\b/g) ?? [] };
  } catch {
    return { texto: 'No pude conectarme con el Radar. Revisa la conexión e intenta de nuevo.', modo: 'respaldo' };
  }
}

function MiniGrafico({ g }: { g: NonNullable<Grafico> }) {
  const xs = Array.from(new Set(g.series.flatMap((s) => s.puntos.map((p) => p.x))));
  const filas = xs.map((x) => Object.fromEntries([['x', x], ...g.series.map((s) => [s.nombre, s.puntos.find((p) => p.x === x)?.y ?? null])]));
  const ejeY = <YAxis width={36} tick={{ fontSize: 10, fill: colors.inkSoft }} tickFormatter={(v: number) => Math.round(v * 100) + '%'} domain={g.tipo === 'barras' ? [0, 'auto'] : ['auto', 'auto']} />;
  const ejeX = <XAxis dataKey="x" tick={{ fontSize: 10, fill: colors.inkSoft }} tickLine={false} />;
  const tip = <Tooltip formatter={(v: unknown) => fmtPct(v as number)} contentStyle={{ borderRadius: 10, border: '1px solid ' + colors.line, fontSize: 11 }} />;
  return (
    <div className="mt-2 h-[120px] rounded-xl bg-cream/70 p-1.5" data-testid="chat-grafico">
      <ResponsiveContainer width="100%" height="100%">
        {g.tipo === 'barras' ? (
          <BarChart data={filas} margin={{ top: 6, right: 6, bottom: 0, left: 0 }}>{ejeX}{ejeY}{tip}
            {g.series.map((s, i) => <Bar key={s.nombre} dataKey={s.nombre} fill={SERIE_COLORES[i % 2]} radius={[4, 4, 0, 0]} isAnimationActive={false} />)}
          </BarChart>
        ) : (
          <LineChart data={filas} margin={{ top: 6, right: 6, bottom: 0, left: 0 }}>{ejeX}{ejeY}{tip}
            {g.series.map((s, i) => <Line key={s.nombre} dataKey={s.nombre} stroke={SERIE_COLORES[i % 2]} strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} connectNulls />)}
          </LineChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

type Reconocedor = { lang: string; interimResults: boolean; onresult: (e: { results: { 0: { transcript: string } }[] }) => void; onend: () => void; start: () => void; stop: () => void };
const SR = typeof window !== 'undefined'
  ? ((window as unknown as { SpeechRecognition?: new () => Reconocedor; webkitSpeechRecognition?: new () => Reconocedor }).SpeechRecognition
    ?? (window as unknown as { webkitSpeechRecognition?: new () => Reconocedor }).webkitSpeechRecognition)
  : undefined;

/** true por debajo de lg (1024 px): celular y tablet. */
function useCompacto() {
  const q = '(max-width: 1023px)';
  const [c, setC] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const mql = window.matchMedia(q);
    const on = () => setC(mql.matches);
    mql.addEventListener('change', on);
    return () => mql.removeEventListener('change', on);
  }, []);
  return c;
}

export function ChatRadar() {
  const compacto = useCompacto();
  const [abierto, setAbierto] = useState(false);
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [texto, setTexto] = useState('');
  const [pensando, setPensando] = useState(false);
  const [escuchando, setEscuchando] = useState(false);
  const ctx = useContexto();
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const fin = useRef<HTMLDivElement>(null);
  const rec = useRef<Reconocedor | null>(null);

  useEffect(() => { fin.current?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' }); }, [mensajes, pensando, reduced]);

  async function preguntar(q: string) {
    const pregunta = q.trim();
    if (!pregunta || pensando) return;
    const historial: Mensaje[] = [...mensajes, { rol: 'usuario', texto: pregunta }];
    setMensajes(historial);
    setTexto('');
    setPensando(true);
    let r: Respuesta;
    try {
      const res = await fetch(import.meta.env.BASE_URL + 'api/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mensajes: historial.map(({ rol, texto }) => ({ rol, texto })), contexto: { pantalla: ctx.pantalla, perfil: ctx.perfil, cliente: ctx.cliente } }),
        signal: AbortSignal.timeout(50000),
      });
      if (!res.ok) throw new Error(String(res.status));
      r = (await res.json()) as Respuesta;
    } catch {
      r = await respaldoLocal(pregunta);
    }
    setMensajes((m) => [...m, { rol: 'agente', texto: r.texto, r }]);
    setPensando(false);
  }

  function microfono() {
    if (!SR) return;
    if (escuchando) { rec.current?.stop(); return; }
    const r = new SR();
    r.lang = 'es-PE';
    r.interimResults = false;
    r.onresult = (e) => { const t = e.results[0]?.[0]?.transcript ?? ''; setTexto(t); if (t) void preguntar(t); };
    r.onend = () => setEscuchando(false);
    rec.current = r;
    setEscuchando(true);
    r.start();
  }

  return (
    <>
      {!abierto && (
        <div className="fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom))] right-3 z-40 flex items-center gap-1 lg:bottom-5 lg:right-5 lg:gap-1.5 print:hidden">
          {/* Sati: chiquita pero visible; tocarla saluda y abre el agente. */}
          <Sati tam={compacto ? 44 : 64} saludarAlMontar onTap={() => setTimeout(() => setAbierto(true), 450)} className="drop-shadow-md" />
          <button type="button" onClick={() => setAbierto(true)} aria-label="Pregúntale al Radar" data-testid="button-abrir-chat"
            className="flex items-center gap-2 rounded-full bg-navy text-[13px] font-medium text-cream shadow-lg transition-transform hover:scale-[1.03] max-lg:h-11 max-lg:w-11 max-lg:justify-center lg:px-4 lg:py-3">
            <Sparkles className="h-4 w-4 text-baby" /><span className="hidden lg:inline"> Pregúntale al Radar</span>
          </button>
        </div>
      )}
      <AnimatePresence>
        {abierto && (
          <motion.aside key="chat" role="dialog" aria-label="Pregúntale al Radar" data-testid="panel-chat"
            initial={reduced ? { opacity: 0 } : { x: 440 }} animate={reduced ? { opacity: 1 } : { x: 0 }} exit={reduced ? { opacity: 0 } : { x: 440 }}
            transition={{ type: 'tween', duration: 0.25 }}
            className="fixed inset-y-0 right-0 z-50 flex w-full max-w-full flex-col border-line bg-cream pb-[env(safe-area-inset-bottom)] shadow-2xl lg:w-[420px] lg:border-l">
            <header className="flex items-start justify-between border-b border-line px-5 py-4">
              <div>
                <h2 className="flex items-center gap-1 text-[16px] font-semibold text-navy"><Sati tam={40} className="-my-2 -ml-1" /> Pregúntale al Radar</h2>
                <p className="mt-0.5 pl-9 text-[12px] text-ink-soft">Responde con cifras del modelo</p>
              </div>
              <button type="button" onClick={() => setAbierto(false)} aria-label="Cerrar" className="rounded-full p-2.5 text-navy lg:p-1.5 hover:bg-white" data-testid="button-cerrar-chat"><X className="h-4 w-4" /></button>
            </header>

            <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
              {mensajes.length === 0 && <p className="text-[12.5px] text-ink-soft">Pregunta por perfiles, alertas, clientes o el plan. Toda cifra sale de las herramientas del Radar.</p>}
              {mensajes.map((m, i) => m.rol === 'usuario' ? (
                <div key={i} className="ml-auto max-w-[85%] whitespace-pre-line rounded-2xl rounded-br-md bg-navy px-3.5 py-2.5 text-[13px] text-cream">{m.texto}</div>
              ) : (
                <div key={i} className="max-w-[92%]" data-testid="chat-respuesta">
                  <div className="whitespace-pre-line rounded-2xl rounded-bl-md border border-line bg-white px-3.5 py-2.5 text-[13px] leading-relaxed text-navy">
                    {m.texto}
                    {m.r?.grafico && m.r.grafico.series?.length > 0 && <MiniGrafico g={m.r.grafico} />}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 pl-1 text-[11px] text-ink-soft">
                    {m.r?.modo === 'respaldo' && <span className="rounded-full bg-baby/70 px-2 py-0.5 text-navy" data-testid="tag-respaldo" title={m.r.motivo ? 'Motivo: ' + m.r.motivo : undefined}>respuesta guardada</span>}
                    {!!m.r?.fuentes?.length && <span data-testid="chat-fuente">Fuente: {m.r.fuentes.join(' · ')}</span>}
                  </div>
                  {!!m.r?.perfiles?.length && (
                    <button type="button" onClick={() => navigate('/perfil/' + m.r!.perfiles![0])} data-testid="button-ir-perfil"
                      className="mt-1.5 inline-flex items-center gap-1 pl-1 text-[12px] font-medium text-navy hover:underline">
                      Ir al perfil {m.r.perfiles[0]} <ArrowRight className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ))}
              {pensando && <div className="w-16 rounded-2xl border border-line bg-white px-3.5 py-2.5 text-[13px] text-ink-soft" aria-live="polite">···</div>}
              <div ref={fin} />
            </div>

            <div className="border-t border-line px-5 py-3">
              <div className="mb-2 flex flex-wrap gap-1.5">
                {ctx.chips.map((c) => (
                  <button key={c} type="button" onClick={() => void preguntar(c)} disabled={pensando} data-testid="chip-sugerida"
                    className="rounded-full border border-line bg-white px-3 py-2 text-[11.5px] text-navy hover:bg-baby/40 lg:py-1 disabled:opacity-50">{c}</button>
                ))}
              </div>
              <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void preguntar(texto); }}>
                <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escribe tu pregunta…" aria-label="Pregunta" data-testid="input-chat"
                  className="min-w-0 flex-1 rounded-full border border-line bg-white px-4 py-2.5 text-[16px] text-navy outline-none lg:py-2 lg:text-[13px] focus:border-navy/40" />
                {SR && (
                  <button type="button" onClick={microfono} aria-label="Preguntar por voz" data-testid="button-microfono"
                    className={'grid h-10 w-10 place-items-center rounded-full border border-line lg:h-9 lg:w-9 ' + (escuchando ? 'bg-baby text-navy' : 'bg-white text-navy hover:bg-cream')}><Mic className="h-4 w-4" /></button>
                )}
                <button type="submit" disabled={!texto.trim() || pensando} aria-label="Enviar" data-testid="button-enviar-chat"
                  className="grid h-10 w-10 place-items-center rounded-full bg-navy lg:h-9 lg:w-9 text-cream disabled:opacity-40"><Send className="h-4 w-4" /></button>
              </form>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>
    </>
  );
}
