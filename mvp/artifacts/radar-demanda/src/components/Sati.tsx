import { useEffect, useRef, useState } from 'react';

/** Sati, la mascota 3D (plastilina) del equipo. Se carga a demanda desde public/mascota (three.js r128 propio,
 *  separado del three del núcleo) y se monta en un contenedor cuadrado. Sin WebGL, simplemente no aparece. */
interface SatiApi { saludar: () => void; destruir: () => void }
interface SatiGlobal { montar: (host: HTMLElement, op?: { onTap?: () => void; tam?: number }) => SatiApi }
declare global { interface Window { SatiMascota?: SatiGlobal; THREE?: unknown } }

let carga: Promise<SatiGlobal> | null = null;
function script(src: string) {
  return new Promise<void>((ok, mal) => {
    const s = document.createElement('script');
    s.src = src; s.async = false; s.onload = () => ok(); s.onerror = () => mal(new Error(src));
    document.head.appendChild(s);
  });
}
function cargarSati(): Promise<SatiGlobal> {
  if (window.SatiMascota) return Promise.resolve(window.SatiMascota);
  const base = import.meta.env.BASE_URL + 'mascota/';
  carga ??= (window.THREE ? Promise.resolve() : script(base + 'three.min.js'))
    .then(() => script(base + 'sati.js'))
    .then(() => { if (!window.SatiMascota) throw new Error('Sati no disponible'); return window.SatiMascota; });
  return carga;
}

export function Sati({ tam, onTap, saludarAlMontar = false, className }: { tam: number; onTap?: () => void; saludarAlMontar?: boolean; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const tap = useRef(onTap);
  tap.current = onTap;
  const [ok, setOk] = useState(true);

  useEffect(() => {
    let api: SatiApi | null = null, vivo = true;
    cargarSati().then((S) => {
      if (!vivo || !host.current) return;
      api = S.montar(host.current, { tam, onTap: () => tap.current?.() });
      if (saludarAlMontar) setTimeout(() => api?.saludar(), 400);
    }).catch(() => setOk(false));
    return () => { vivo = false; api?.destruir(); };
  }, [tam, saludarAlMontar]);

  if (!ok) return null;
  return <div ref={host} className={className} style={{ width: tam, height: tam }} aria-hidden data-testid="sati" />;
}
