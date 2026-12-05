import type { Cliente, Perfil } from '@workspace/api-client-react';
import { colors } from '@/theme/tokens';

const ROJO = '#E0705F';
const VERDE = '#3F9A6B';
const X0 = 30, Y0 = 30, DX = 52, DY = 44, R = 8;

function celda(id: string | undefined, perfiles: Perfil[] | undefined): [number, number] | null {
  if (!id) return null;
  const p = perfiles?.find((x) => x.id === id);
  if (p) return [p.fila, p.columna];
  const m = /^P(\d{2})$/.exec(id);
  if (!m) return null;
  const i = Number(m[1]) - 1;
  return i >= 0 && i < 20 ? [Math.floor(i / 5), i % 5] : null;
}
const xy = ([f, c]: [number, number]) => [X0 + c * DX, Y0 + f * DY] as const;
const igual = (a: [number, number] | null, b: [number, number] | null) => !!a && !!b && a[0] === b[0] && a[1] === b[1];

/** Flecha curva punteada que sale del borde del punto origen y termina en el borde del destino. */
function Flecha({ desde, hasta, color, id, curva }: { desde: [number, number]; hasta: [number, number]; color: string; id: string; curva: number }) {
  const [x1, y1] = xy(desde), [x2, y2] = xy(hasta);
  const dx = x2 - x1, dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const cx = (x1 + x2) / 2 - (dy / len) * curva, cy = (y1 + y2) / 2 + (dx / len) * curva;
  const borde = (px: number, py: number, qx: number, qy: number, r: number) => {
    const d = Math.hypot(qx - px, qy - py) || 1;
    return [px + ((qx - px) / d) * r, py + ((qy - py) / d) * r] as const;
  };
  const [sx, sy] = borde(x1, y1, cx, cy, R + 4);
  const [tx, ty] = borde(x2, y2, cx, cy, R + 7);
  return (
    <>
      <defs><marker id={id} viewBox="0 0 10 10" refX="5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill={color} /></marker></defs>
      <path d={`M${sx},${sy} Q${cx},${cy} ${tx},${ty}`} fill="none" stroke={color} strokeWidth={2} strokeDasharray="4 4" markerEnd={`url(#${id})`} />
    </>
  );
}

const prob = (v: unknown) => {
  const p = (v as { prob?: unknown } | undefined)?.prob;
  return typeof p === 'number' ? p : null;
};
const destino = (v: unknown) => {
  const p = (v as { perfil?: unknown } | undefined)?.perfil;
  return typeof p === 'string' ? p : undefined;
};
const pct = (p: number | null) => (p == null ? '—' : Math.round(p * 100) + '%');

export function JumpProjection({ cliente, perfiles }: { cliente: Cliente; perfiles: Perfil[] | undefined }) {
  const pr = (cliente.proyeccion ?? {}) as Record<string, unknown>;
  const actual = celda(cliente.perfil, perfiles);
  const fuera = celda(destino(pr.fuera), perfiles);
  const banco = celda(destino(pr.banco), perfiles);
  const tarjetas = [
    { label: 'Desembolsa en otra entidad', p: prob(pr.fuera), bg: '#FBE3DD' },
    { label: 'Desembolsa en este banco', p: prob(pr.banco), bg: '#DCEFE3' },
    { label: 'No desembolsa', p: prob(pr.no_desembolsa), bg: '#EFE8DA' },
  ];
  const etiqueta = (c: [number, number] | null, texto: string | undefined, arriba: boolean) => {
    if (!c || !texto) return null;
    const [x, y] = xy(c);
    return <text x={x} y={arriba ? y - R - 6 : y + R + 13} textAnchor="middle" fontSize="9.5" fill={colors.navy} opacity={0.75}>{texto}</text>;
  };
  return (
    <div className="flex flex-1 flex-col" data-testid="proyeccion">
      <svg viewBox={`0 0 ${X0 * 2 + DX * 4} ${Y0 * 2 + DY * 3}`} className="mx-auto mt-2 w-full max-w-[290px]" role="img"
        aria-label={`Perfil actual ${cliente.perfil}; si desembolsa fuera pasa a ${destino(pr.fuera) ?? '—'}, si desembolsa aquí pasa a ${destino(pr.banco) ?? '—'}`}>
        {Array.from({ length: 20 }, (_, i) => {
          const c: [number, number] = [Math.floor(i / 5), i % 5];
          const [x, y] = xy(c);
          const stroke = igual(c, actual) ? colors.navy : igual(c, fuera) ? ROJO : igual(c, banco) ? VERDE : null;
          return <circle key={i} cx={x} cy={y} r={R} fill="#E7DDC0" stroke={stroke ?? 'none'} strokeWidth={stroke ? 3 : 0} />;
        })}
        {actual && fuera && !igual(fuera, actual) && <Flecha desde={actual} hasta={fuera} color={ROJO} id="flecha-roja" curva={-26} />}
        {actual && banco && !igual(banco, actual) && <Flecha desde={actual} hasta={banco} color={VERDE} id="flecha-verde" curva={14} />}
        {etiqueta(fuera, destino(pr.fuera), !!fuera && !!actual && fuera[0] <= actual[0])}
        {etiqueta(actual, cliente.perfil, false)}
        {!igual(banco, fuera) && etiqueta(banco, destino(pr.banco), !!banco && !!actual && banco[0] < actual[0])}
      </svg>
      <div className="mt-1 text-center text-[10.5px] text-ink-soft">Más deuda aquí → · Más avance de pago ↓</div>
      <div className="mt-4 space-y-2.5">
        {tarjetas.map((t) => (
          <div key={t.label} className="flex items-center justify-between rounded-xl px-3.5 py-3" style={{ background: t.bg }}>
            <span className="text-[12px] text-navy">{t.label}</span>
            <span className="num text-[13px] font-bold text-navy">{pct(t.p)}</span>
          </div>
        ))}
      </div>
      <p className="mt-auto pt-6 text-[11.5px] font-medium text-[#C2513F]">La flecha roja es la fuga que la campaña debe evitar.</p>
    </div>
  );
}
