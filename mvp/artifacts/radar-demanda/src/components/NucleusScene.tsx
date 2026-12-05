import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Billboard, Html, Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { Perfil } from '@workspace/api-client-react';
import { alertMeta, colors, COLUMNAS, FILAS } from '@/theme/tokens';
import { fmtPct } from '@/lib/format';
import { OCTUBRE, useAnimatedNumber, type MesVista } from '@/lib/meses';
import { ProfileCard } from './ProfileCard';

export type ViewMode = 'nucleo' | 'matriz';

const STAGGER = 0.012;
const DUR = 0.68;
const SPHERE_R = 2.4;   // burbujas un poco más afuera para dar aire al núcleo agrandado
const NUCLEO = 1.3;     // núcleo ~30% más grande (mismo material y colores)
const CAM_SPHERE = new THREE.Vector3(0.6, 1.1, 8.6);
const CAM_FLAT = new THREE.Vector3(0, 0, 8.6);
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const gridPos = (fila: number, col: number) => new THREE.Vector3((col - 2) * 1.3, (1.5 - fila) * 1.2 - 0.1, 0);
const MES_MS = 600;
/** Tamaño relativo a octubre: el área sigue a la tasa del mes (octubre = tamaño por clientes). */
const sizeFactor = (valor: number | null, oct: number) => (valor == null || oct <= 0 ? 1 : Math.min(1.45, Math.max(0.6, Math.sqrt(valor / oct))));

interface Item { p: Perfil; i: number; sphere: THREE.Vector3; grid: THREE.Vector3; r: number; halo: number; color: string }

type ControlsRef = ComponentRef<typeof OrbitControls>;

interface SceneProps {
  items: Item[];
  valores: Record<string, number | null> | null;
  mode: ViewMode;
  reduced: boolean;
  hoveredId: string | null;
  selectedId: string | null;
  tasa: number;
  onHover: (id: string | null, pos?: { x: number; y: number }) => void;
  onPick: (id: string) => void;
  zoomRef: React.MutableRefObject<THREE.Vector3 | null>;
  onFlat: (flat: boolean) => void;
  /** Lienzo angosto (celular o laptop de 1024 px): matriz más compacta. */
  angosto: boolean;
}

function Bubble({ it, progress, total, hovered, selected, onHover, onPick, valor, reduced, angosto }: {
  it: Item; progress: React.MutableRefObject<number>; total: number; hovered: boolean; selected: boolean; angosto: boolean;
  onHover: SceneProps['onHover']; onPick: (id: string, pos: THREE.Vector3) => void; valor: number | null; reduced: boolean;
}) {
  const g = useRef<THREE.Group>(null);
  const label = useRef<HTMLDivElement>(null);
  const txt = useRef<HTMLSpanElement>(null);
  const { camera, size } = useThree();
  const tmp = useMemo(() => new THREE.Vector3(), []);
  // Transición de mes: tamaño y porcentaje interpolados en MES_MS.
  const cur = useRef({ v: valor ?? it.p.tasa_estimada, s: sizeFactor(valor, it.p.tasa_estimada), hs: 1, text: '' });
  const anim = useRef({ fromV: cur.current.v, toV: cur.current.v, fromS: cur.current.s, toS: cur.current.s, t0: 0, sinDato: valor == null });
  useEffect(() => {
    anim.current = { fromV: cur.current.v, toV: valor ?? cur.current.v, fromS: cur.current.s,
      toS: sizeFactor(valor, it.p.tasa_estimada), t0: performance.now(), sinDato: valor == null };
  }, [valor, it.p.tasa_estimada]);
  useFrame((_, dt) => {
    if (!g.current) return;
    const local = ease(clamp01((progress.current * total - it.i * STAGGER) / DUR));
    g.current.position.lerpVectors(it.sphere, it.grid, local);
    const a = anim.current;
    const k = reduced ? 1 : ease(clamp01((performance.now() - a.t0) / MES_MS));
    cur.current.v = a.fromV + (a.toV - a.fromV) * k;
    cur.current.s = a.fromS + (a.toS - a.fromS) * k;
    cur.current.hs = THREE.MathUtils.damp(cur.current.hs, hovered || selected ? 1.1 : 1, 12, dt);
    // Lienzo angosto: en la matriz las burbujas se achican y la etiqueta va en dos líneas para que no se encimen.
    const compacto = angosto;
    g.current.scale.setScalar(cur.current.hs * cur.current.s * (compacto ? 1 - 0.3 * local : 1));
    const text = it.p.id + (compacto && local > 0.5 ? '\n' : ' · ') + (a.sinDato && k >= 1 ? '—' : fmtPct(cur.current.v));
    if (txt.current && text !== cur.current.text) { txt.current.textContent = text; cur.current.text = text; }
    if (label.current) {
      g.current.getWorldPosition(tmp);
      const front = tmp.clone().normalize().dot(camera.position.clone().normalize());
      const op = Math.max(local, clamp01((front - 0.25) * 2.5));
      label.current.style.opacity = String(op);
      const dos = compacto && local > 0.5;
      label.current.style.whiteSpace = dos ? 'pre' : '';
      label.current.style.textAlign = dos ? 'center' : '';
      label.current.style.fontSize = dos ? '10px' : '';
      label.current.style.lineHeight = dos ? '1.15' : '';
    }
  });
  const project = () => {
    const v = new THREE.Vector3();
    g.current!.getWorldPosition(v);
    v.project(camera);
    return { x: ((v.x + 1) / 2) * size.width, y: ((1 - v.y) / 2) * size.height };
  };
  return (
    <group ref={g}>
      <mesh
        onPointerOver={(e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); document.body.style.cursor = 'pointer'; onHover(it.p.id, project()); }}
        onPointerOut={() => { document.body.style.cursor = ''; onHover(null); }}
        onClick={(e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); if (e.delta > 5) return; const v = new THREE.Vector3(); g.current!.getWorldPosition(v); onPick(it.p.id, v); }}
      >
        <sphereGeometry args={[it.r, 40, 40]} />
        <meshPhysicalMaterial color={it.color} roughness={0.42} metalness={0} clearcoat={0.35} clearcoatRoughness={0.6} sheen={0.3} sheenColor="#ffffff" />
      </mesh>
      <mesh>
        <sphereGeometry args={[it.r * it.halo, 24, 24]} />
        <meshBasicMaterial color={it.color} transparent opacity={0.13} depthWrite={false} />
      </mesh>
      {(hovered || selected) && (
        <Billboard>
          <mesh>
            <ringGeometry args={[it.r * 1.16, it.r * 1.22, 64]} />
            <meshBasicMaterial color={colors.navy} transparent opacity={0.9} depthWrite={false} />
          </mesh>
        </Billboard>
      )}
      <Html position={[0, -it.r - 0.16, 0]} center zIndexRange={[20, 0]} style={{ pointerEvents: 'none' }}>
        <div ref={label} className="whitespace-nowrap text-[11px] font-semibold text-navy" style={{ opacity: 0, textShadow: '0 1px 2px #FBF7EA, 0 0 6px #FBF7EA' }}>
          <span ref={txt} />
        </div>
      </Html>
    </group>
  );
}

function Orbit({ radius, tilt, count }: { radius: number; tilt: [number, number, number]; count: number }) {
  const geo = useMemo(() => {
    const pts = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      pts[i * 3] = Math.cos(a) * radius;
      pts[i * 3 + 2] = Math.sin(a) * radius;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    return g;
  }, [radius, count]);
  return (
    <points geometry={geo} rotation={tilt}>
      <pointsMaterial color={colors.navy2} size={0.035} transparent opacity={0.28} depthWrite={false} />
    </points>
  );
}

function Scene({ items, valores, mode, reduced, hoveredId, selectedId, onHover, onPick, zoomRef, onFlat, angosto }: SceneProps) {
  const controls = useRef<ControlsRef>(null);
  const core = useRef<THREE.Group>(null);
  const progress = useRef(mode === 'matriz' ? 1 : 0);
  const flatRef = useRef(mode === 'matriz');
  const zoomLook = useRef<THREE.Vector3 | null>(null);
  const total = DUR + STAGGER * (items.length - 1);
  const { camera, size, scene } = useThree();
  const flatCamera = useMemo(() => {
    const aspect = size.width / Math.max(1, size.height);
    // En lienzos angostos se encuadra un poco más ancho para que entren las etiquetas de las filas.
    const ancho = angosto ? 8.9 : 7.8;
    return CAM_FLAT.clone().setZ(Math.max(CAM_FLAT.z, ancho / (2 * Math.tan(THREE.MathUtils.degToRad(20)) * aspect)));
  }, [size.width, size.height, angosto]);

  useEffect(() => {
    if (mode === 'matriz' && reduced) camera.position.copy(flatCamera);
  }, [mode, reduced, camera, flatCamera]);

  useFrame((_, dt) => {
    // La niebla da profundidad a la esfera. En la matriz, con lienzos angostos la cámara se aleja
    // y la niebla blanqueaba las burbujas: se corre junto con la distancia de la cámara (solo en lienzos angostos).
    if (scene.fog instanceof THREE.Fog) {
      const extra = mode === 'matriz' && angosto ? Math.max(0, camera.position.length() - CAM_FLAT.z) : 0;
      scene.fog.near = 6.5 + extra;
      scene.fog.far = 12 + extra;
    }
    // Pantallas angostas (celular): abre el encuadre para que el núcleo entre a lo ancho.
    // En escritorio (>= 1024 px) el zoom queda en 1, como siempre.
    const fit = mode === 'matriz' || window.innerWidth >= 1024 ? 1 : Math.min(1, (0.86 * size.width) / Math.max(1, size.height));
    if (Math.abs(camera.zoom - fit) > 0.001) {
      camera.zoom = reduced ? fit : THREE.MathUtils.damp(camera.zoom, fit, 5, dt);
      camera.updateProjectionMatrix();
    }
    const target = mode === 'matriz' ? 1 : 0;
    if (reduced) progress.current = target;
    else {
      const step = dt / total;
      progress.current = target > progress.current ? Math.min(target, progress.current + step) : Math.max(target, progress.current - step);
    }
    const flat = progress.current >= 0.999;
    if (flat !== flatRef.current) { flatRef.current = flat; onFlat(flat); }
    const ge = ease(clamp01(progress.current * 1.4));
    if (core.current) core.current.scale.setScalar(Math.max(0.0001, 1 - ge));

    const c = controls.current;
    if (!c) return;
    if (zoomRef.current) {
      c.enabled = false;
      if (!zoomLook.current) zoomLook.current = zoomRef.current.clone();
      const dest = zoomRef.current.clone().add(camera.position.clone().sub(zoomRef.current).normalize().multiplyScalar(2.2));
      camera.position.lerp(dest, 1 - Math.exp(-dt * 7));
      c.target.lerp(zoomLook.current, 1 - Math.exp(-dt * 7));
      camera.lookAt(c.target);
      return;
    }
    zoomLook.current = null;
    if (mode === 'matriz') {
      c.enabled = false;
      c.autoRotate = false;
      camera.position.lerp(flatCamera, reduced ? 1 : 1 - Math.exp(-dt * 5));
      c.target.lerp(new THREE.Vector3(), reduced ? 1 : 1 - Math.exp(-dt * 5));
      camera.lookAt(c.target);
    } else {
      c.enabled = progress.current <= 0.001;
      if (!c.enabled) {
        camera.position.lerp(CAM_SPHERE, 1 - Math.exp(-dt * 5));
        c.target.lerp(new THREE.Vector3(), 1 - Math.exp(-dt * 5));
        camera.lookAt(c.target);
      }
      c.autoRotate = !reduced && !hoveredId && !selectedId;
    }
  });

  const flows = useMemo(() => {
    const byId = new Map(items.map((it) => [it.p.id, it]));
    const max = Math.max(1, ...items.flatMap((it) => it.p.flujos.map((f) => f.clientes)));
    const out: { key: string; a: THREE.Vector3; b: THREE.Vector3; w: number }[] = [];
    for (const it of items) for (const f of it.p.flujos) {
      const t = byId.get(f.hacia);
      if (!t || f.clientes <= 0) continue;
      if (Math.abs(t.p.fila - it.p.fila) + Math.abs(t.p.columna - it.p.columna) !== 1) continue;
      const dir = t.grid.clone().sub(it.grid).normalize();
      out.push({ key: it.p.id + f.hacia, a: it.grid.clone().add(dir.clone().multiplyScalar(it.r + 0.08)), b: t.grid.clone().sub(dir.multiplyScalar(t.r + 0.08)), w: 0.8 + 4.2 * (f.clientes / max) });
    }
    return out;
  }, [items]);

  const [flatState, setFlatState] = useState(mode === 'matriz');
  useEffect(() => { if (mode === 'nucleo') setFlatState(false); }, [mode]);
  useFrame(() => { if (flatRef.current && !flatState && mode === 'matriz') setFlatState(true); });

  const pick = useCallback((id: string, pos: THREE.Vector3) => { zoomRef.current = pos; onPick(id); }, [onPick, zoomRef]);

  return (
    <>
      <ambientLight intensity={0.85} />
      <directionalLight position={[4, 6, 6]} intensity={1.15} />
      <directionalLight position={[-5, -2, -4]} intensity={0.3} color={colors.baby} />
      <fog attach="fog" args={[colors.cream, 6.5, 12]} />
      <OrbitControls ref={controls} makeDefault enablePan={false} enableDamping dampingFactor={0.07} rotateSpeed={0.6}
        autoRotateSpeed={0.45} minDistance={5.8} maxDistance={10} />
      <group ref={core}>
        <group scale={NUCLEO}>
          <mesh>
            <sphereGeometry args={[1.02, 64, 64]} />
            <meshStandardMaterial color={colors.navy} roughness={0.78} metalness={0.05} emissive={colors.navy2} emissiveIntensity={0.15} />
          </mesh>
          <mesh rotation={[Math.PI / 2.3, 0.2, 0]}>
            <torusGeometry args={[1.25, 0.012 / NUCLEO, 12, 160]} />
            <meshBasicMaterial color={colors.baby} />
          </mesh>
        </group>
        <Orbit radius={3.0} tilt={[0.45, 0, 0.25]} count={140} />
        <Orbit radius={3.35} tilt={[-0.35, 0.4, -0.3]} count={160} />
      </group>
      {items.map((it) => (
        <Bubble key={it.p.id} it={it} progress={progress} total={total} hovered={hoveredId === it.p.id}
          selected={selectedId === it.p.id} onHover={onHover} onPick={pick} reduced={reduced} angosto={angosto}
          valor={valores ? valores[it.p.id] ?? null : it.p.tasa_estimada} />
      ))}
      {flatState && flows.map((f) => (
        <Line key={f.key} points={[f.a, f.b]} color={colors.navy2} lineWidth={f.w} transparent opacity={0.22} />
      ))}
      {flatState && (
        <>
          {FILAS.map((f, i) => (
            <Html key={f} position={[gridPos(i, 0).x - 1.05, gridPos(i, 0).y, 0]} center zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
              <div className={'whitespace-nowrap text-ink-soft ' + (angosto ? 'text-[9.5px]' : 'text-[11px]')}>{f}</div>
            </Html>
          ))}
          {COLUMNAS.map((c, i) => (
            <Html key={c} position={[gridPos(0, i).x, gridPos(0, i).y + 0.75, 0]} center zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
              <div className={'whitespace-nowrap text-ink-soft ' + (angosto ? 'text-[9.5px]' : 'text-[11px]')}>{c}</div>
            </Html>
          ))}
        </>
      )}
    </>
  );
}

export function NucleusScene({ perfiles, tasa, mode, reduced, selectedId, onSelect, valores = null, mes = OCTUBRE }: {
  perfiles: Perfil[]; tasa: number; mode: ViewMode; reduced: boolean; selectedId: string | null; onSelect: (id: string | null) => void;
  /** Tasa de cada perfil en el mes mostrado (null = octubre, datos del modelo). */
  valores?: Record<string, number | null> | null; mes?: MesVista;
}) {
  const historico = mes.key !== OCTUBRE.key;
  const tasaAnim = useAnimatedNumber(tasa, MES_MS, reduced);
  const navigate = useNavigate();
  const wrap = useRef<HTMLDivElement>(null);
  // Matriz compacta cuando el lienzo es angosto (celular o laptop de 1024 px).
  const [angosto, setAngosto] = useState(false);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const medir = () => setAngosto(el.clientWidth < 560);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const zoomRef = useRef<THREE.Vector3 | null>(null);
  const [hover, setHover] = useState<{ id: string; x: number; y: number } | null>(null);
  const [flat, setFlat] = useState(mode === 'matriz');
  const hideTimer = useRef<number | undefined>(undefined);

  const items = useMemo<Item[]>(() => {
    const maxN = Math.max(1, ...perfiles.map((p) => p.n_clientes));
    const sorted = [...perfiles].sort((a, b) => a.fila - b.fila || a.columna - b.columna);
    const n = sorted.length;
    const golden = Math.PI * (3 - Math.sqrt(5));
    return sorted.map((p, i) => {
      const y = 1 - (i / Math.max(1, n - 1)) * 2;
      const rad = Math.sqrt(1 - y * y);
      const th = golden * i;
      const w = Math.max(0, (p.rango[1] ?? p.tasa_estimada) - (p.rango[0] ?? p.tasa_estimada));
      return {
        p, i,
        sphere: new THREE.Vector3(Math.cos(th) * rad, y, Math.sin(th) * rad).multiplyScalar(SPHERE_R),
        grid: gridPos(p.fila, p.columna),
        r: 0.24 + 0.22 * Math.sqrt(p.n_clientes / maxN),
        halo: 1.18 + Math.min(0.9, w * 6),
        color: alertMeta(p.alerta).color,
      };
    });
  }, [perfiles]);

  const onHover = useCallback((id: string | null, pos?: { x: number; y: number }) => {
    window.clearTimeout(hideTimer.current);
    if (id && pos) setHover({ id, ...pos });
    else hideTimer.current = window.setTimeout(() => setHover(null), 260);
  }, []);

  const onPick = useCallback((id: string) => {
    setHover(null);
    window.setTimeout(() => navigate('/perfil/' + id), reduced ? 0 : 520);
  }, [navigate, reduced]);

  useEffect(() => () => { window.clearTimeout(hideTimer.current); document.body.style.cursor = ''; }, []);

  const hp = hover ? perfiles.find((p) => p.id === hover.id) : null;
  let cardStyle: React.CSSProperties = {};
  if (hover && wrap.current) {
    const W = wrap.current.clientWidth, H = wrap.current.clientHeight;
    const left = hover.x + 24 + 248 > W - 8 ? Math.max(8, hover.x - 24 - 248) : hover.x + 24;
    const top = Math.min(Math.max(8, hover.y - 90), H - 236);
    cardStyle = { left, top };
  }

  return (
    <div ref={wrap} className="relative h-full w-full overflow-hidden">
      <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 h-[720px] w-[720px] -translate-x-1/2 -translate-y-1/2 rounded-full transition-opacity duration-700"
        style={{ background: 'radial-gradient(circle, rgba(246,233,178,0.85) 0%, rgba(246,233,178,0.35) 38%, rgba(251,247,234,0) 68%)', opacity: mode === 'matriz' ? 0.35 : 1 }} />
      <div aria-hidden className="pointer-events-none absolute bottom-[5%] left-1/2 h-9 w-[380px] -translate-x-1/2 rounded-[50%] max-lg:w-[70%] bg-navy/15 blur-xl transition-opacity duration-700"
        style={{ opacity: mode === 'matriz' ? 0 : 1 }} />
      <Canvas camera={{ position: CAM_SPHERE.toArray(), fov: 40 }} dpr={[1, 2]} gl={{ antialias: true, alpha: true }}
        onPointerMissed={() => onSelect(null)} aria-label="Núcleo 3D de perfiles">
        <Scene items={items} valores={valores} mode={mode} reduced={reduced} hoveredId={hover?.id ?? null} selectedId={selectedId} tasa={tasa}
          onHover={onHover} onPick={onPick} zoomRef={zoomRef} onFlat={setFlat} angosto={angosto} />
      </Canvas>
      <div aria-hidden className="pointer-events-none absolute inset-0 z-30 grid place-items-center transition-opacity duration-500"
        style={{ opacity: mode === 'nucleo' ? 1 : 0 }}>
        <div className="select-none text-center leading-tight text-cream">
          <div className="text-[11px] font-medium text-cream/75 sm:text-[13px]" data-testid="text-mes-nucleo">{mes.largo} 2025</div>
          <div className="num text-[26px] font-semibold leading-none sm:text-[34px] lg:text-[44px]" data-testid="text-tasa-nucleo">{fmtPct(tasaAnim)}</div>
          <div className="mt-1 text-[10.5px] text-baby/90 sm:text-[12px]" data-testid="text-tipo-nucleo">{mes.real ? 'tasa real global' : 'tasa estimada global'}</div>
        </div>
      </div>
      {mode === 'matriz' && flat && (
        <>
          {angosto
            ? <div className="pointer-events-none absolute inset-x-3 top-2 text-center text-[10.5px] font-medium leading-snug text-navy/70">Columnas: % de la deuda en este banco<br />Filas: avance de pago del crédito</div>
            : <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 text-[11px] font-medium text-navy/70">% de la deuda del cliente en este banco</div>}
          {!angosto && <div className="pointer-events-none absolute left-3 top-1/2 origin-left -translate-y-1/2 text-[11px] font-medium text-navy/70" style={{ writingMode: 'vertical-rl', transform: 'translateY(-50%) rotate(180deg)' }}>Avance de pago del crédito</div>}
        </>
      )}
      {hp && hover && (
        <div className="absolute z-50 max-lg:hidden" style={cardStyle}>
          <ProfileCard perfil={hp} onEnter={() => window.clearTimeout(hideTimer.current)} onLeave={() => setHover(null)}
            vista={historico ? { label: mes.corto, valor: valores?.[hp.id] ?? null } : undefined} />
        </div>
      )}
      <ul className="sr-only focus-within:not-sr-only focus-within:absolute focus-within:bottom-2 focus-within:left-2 focus-within:right-2 focus-within:z-40 focus-within:flex focus-within:flex-wrap focus-within:gap-1 focus-within:rounded-xl focus-within:bg-white/95 focus-within:p-2">
        {items.map((it) => (
          <li key={it.p.id}>
            <button type="button" data-testid={'button-kbd-perfil-' + it.p.id}
              onFocus={() => onSelect(it.p.id)} onClick={() => navigate('/perfil/' + it.p.id)}
              className="rounded-lg px-2 py-1 text-[11px] text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-navy-2/50">
              {it.p.id} · {(() => { const v = valores ? valores[it.p.id] ?? null : it.p.tasa_estimada; return v == null ? '—' : fmtPct(v); })()} · {historico ? 'real ' + mes.corto : alertMeta(it.p.alerta).label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
