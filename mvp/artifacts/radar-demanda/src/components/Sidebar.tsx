import { NavLink } from 'react-router-dom';
import { Bell, ClipboardList, Orbit, Users, WifiOff } from 'lucide-react';
import { useRadarData } from '@/hooks/use-radar-data';
import { Sati } from '@/components/Sati';

export const SECCIONES = [
  { to: '/', label: 'Perfiles', icon: Orbit, end: true },
  { to: '/alertas', label: 'Alertas', icon: Bell },
  { to: '/clientes', label: 'Clientes', icon: Users },
  { to: '/plan', label: 'Plan de acción', corto: 'Plan', icon: ClipboardList },
];

export function Logo() {
  return (
    <span className="relative grid h-9 w-9 place-items-center rounded-full bg-baby">
      <span className="h-3 w-3 rounded-full bg-navy" />
    </span>
  );
}

export function Sidebar() {
  const { datosEjemplo, offline, meta } = useRadarData();
  // Con datos reales parciales, el backend informa qué archivos se completaron con ejemplos.
  const archivosEjemplo = ((meta as { archivos_ejemplo?: unknown } | undefined)?.archivos_ejemplo ?? []) as string[];
  const parcial = archivosEjemplo.length > 0 && archivosEjemplo.length < 5;
  return (
    <>
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-[232px] lg:flex flex-col bg-navy px-4 py-6 text-cream print:hidden">
      {/* Marca: Sati (la mascota) como logo, centrada, con NAVI debajo. */}
      <div className="flex flex-col items-center px-2 text-center" data-testid="marca">
        <Sati tam={112} saludarAlMontar className="-mb-1" />
        <div className="text-[26px] font-bold leading-none tracking-[0.2em] text-cream" data-testid="text-marca">NAVI</div>
        <div className="mt-1.5 text-[11.5px] text-cream/60">demanda de crédito</div>
      </div>
      <nav className="mt-8 flex flex-col gap-1" aria-label="Secciones">
        {SECCIONES.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            data-testid={'link-nav-' + to.replace('/', '') }
            className={({ isActive }) =>
              'group flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-baby ' +
              (isActive ? 'bg-baby font-semibold text-navy' : 'text-cream/75 hover:bg-white/5 hover:text-cream')
            }
          >
            <Icon className="h-[17px] w-[17px]" strokeWidth={1.8} />
            {label}
          </NavLink>
        ))}
      </nav>
      <div className="mt-auto space-y-2 px-2 text-[11px] text-cream/55">
        {datosEjemplo && (
          <div data-testid="status-datos-ejemplo" title={parcial ? 'De ejemplo: ' + archivosEjemplo.join(', ') : undefined} className="inline-flex items-center gap-1.5 rounded-full border border-baby/30 px-2 py-0.5 text-baby/90">
            <span className="h-1.5 w-1.5 rounded-full bg-baby" /> {parcial ? `Datos de ejemplo · ${archivosEjemplo.length} de 5` : 'Datos de ejemplo'}
          </div>
        )}
        {offline && (
          <div data-testid="status-offline" className="flex items-center gap-1.5 text-cream/45">
            <WifiOff className="h-3 w-3" /> Sin conexión · datos locales
          </div>
        )}
      </div>
    </aside>
    <MobileNav datosEjemplo={datosEjemplo} offline={offline} />
    </>
  );
}

/** Móvil y tablet (< lg): barra superior con la marca y barra inferior con las 4 secciones. */
function MobileNav({ datosEjemplo, offline }: { datosEjemplo: boolean; offline: boolean }) {
  return (
    <>
      <header className="fixed inset-x-0 top-0 z-30 flex h-14 min-w-0 items-center gap-2.5 overflow-hidden bg-navy px-4 text-cream lg:hidden print:hidden" data-testid="barra-movil">
        <Logo />
        <div className="leading-tight">
          <div className="text-[15px] font-semibold tracking-wide">NAVI</div>
          <div className="text-[11px] text-cream/60">demanda de crédito</div>
        </div>
        <div className="ml-auto flex items-center gap-2 text-[10.5px]">
          {datosEjemplo && <span className="inline-flex items-center gap-1 rounded-full border border-baby/30 px-2 py-0.5 text-baby/90"><span className="h-1.5 w-1.5 rounded-full bg-baby" /> Ejemplo</span>}
          {offline && <WifiOff className="h-3.5 w-3.5 text-cream/50" aria-label="Sin conexión" />}
        </div>
      </header>
      <nav aria-label="Secciones" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-white/10 bg-navy pb-[env(safe-area-inset-bottom)] text-cream lg:hidden print:hidden">
        {SECCIONES.map(({ to, label, corto, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} aria-label={label} data-testid={'link-nav-movil-' + to.replace('/', '')}
            className={({ isActive }) =>
              'flex h-14 min-w-0 flex-col items-center justify-center gap-0.5 whitespace-nowrap text-[11px] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-baby ' +
              (isActive ? 'font-semibold text-baby' : 'text-cream/70')
            }>
            <Icon className="h-[19px] w-[19px]" strokeWidth={1.8} />
            {corto ?? label}
          </NavLink>
        ))}
      </nav>
    </>
  );
}
