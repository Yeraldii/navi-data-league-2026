/* Sati · mascota 3D estilo plastilina (claymorphism) de NAVI Orbit.
   Requiere three.js r128 cargado antes (three.min.js).

   Uso:
     const s = SatiMascota.montar(div, {onTap});                      // dentro de un contenedor cuadrado
     const w = SatiMascota.widget({tam: 96, texto: "Hola, soy Sati"}); // flotando en la esquina
   Ambos devuelven: .saludar()  .color(hex)  .destruir()

   Opciones de color: {cuerpo: 0x5ea8ff, paneles: 0xff9a55, ojos: 0xffd34d}
*/
(function () {
  "use strict";
  const T = window.THREE;
  if (!T) { console.warn("Sati: falta three.js (cárgalo antes que sati.js)"); return; }

  /* ---------------- utilidades ---------------- */
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const easeOutBack = (p, s = 1.70158) => 1 + (s + 1) * Math.pow(p - 1, 3) + s * Math.pow(p - 1, 2);

  // Resorte amortiguado: da el rebote "gelatinoso" de la plastilina.
  function resorte(x, k, c) { return { x, v: 0, obj: x, k, c }; }
  function paso(r, dt) { const a = r.k * (r.obj - r.x) - r.c * r.v; r.v += a * dt; r.x += r.v * dt; return r.x; }

  /* ---------- textura de relieve: plastilina moldeada a mano ---------- */
  let RELIEVE = null;
  function texturaRelieve() {
    const N = 512, c = document.createElement("canvas"); c.width = c.height = N;
    const x = c.getContext("2d");
    x.fillStyle = "rgb(128,128,128)"; x.fillRect(0, 0, N, N);
    // abolladuras suaves (presión de los dedos)
    for (let i = 0; i < 160; i++) {
      const px = Math.random() * N, py = Math.random() * N, r = 10 + Math.random() * 38;
      const claro = Math.random() < .5, a = .05 + Math.random() * .07;
      const g = x.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, claro ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`);
      g.addColorStop(1, "rgba(128,128,128,0)");
      x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, 6.283); x.fill();
    }
    // huellas: arcos concéntricos muy tenues
    for (let h = 0; h < 6; h++) {
      const px = Math.random() * N, py = Math.random() * N, rot = Math.random() * 6.283;
      x.save(); x.translate(px, py); x.rotate(rot); x.strokeStyle = "rgba(70,70,70,.10)"; x.lineWidth = 1.4;
      for (let r = 4; r < 26; r += 3.2) { x.beginPath(); x.ellipse(0, 0, r, r * .7, 0, Math.PI * .1, Math.PI * .95); x.stroke(); }
      x.restore();
    }
    // grano fino
    const im = x.getImageData(0, 0, N, N), d = im.data;
    for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - .5) * 14; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    x.putImageData(im, 0, 0);
    // suavizar para que no parezca lija
    x.filter = "blur(1.2px)"; x.drawImage(c, 0, 0); x.filter = "none";
    const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(1.5, 1.5);
    return t;
  }

  function plastilina(color, extra = {}) {
    return new T.MeshPhysicalMaterial(Object.assign({
      color, roughness: .72, metalness: 0,
      clearcoat: .06, clearcoatRoughness: .7,   // brillo casi nulo, como plastilina recién tocada
      bumpMap: RELIEVE, bumpScale: .018
    }, extra));
  }
  const plano = c => new T.MeshBasicMaterial({ color: c });

  // Rectángulo redondeado extruido con bisel: piezas sin aristas duras.
  function piezaRedondeada(w, h, r, prof) {
    const s = new T.Shape(), x = -w / 2, y = -h / 2;
    s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
    s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
    const g = new T.ExtrudeGeometry(s, { depth: prof, bevelEnabled: true, bevelThickness: .035, bevelSize: .035, bevelSegments: 5, curveSegments: 10 });
    g.center(); g.computeVertexNormals(); return g;
  }

  /* ---------------- el personaje ---------------- */
  function construir(C, mini) {
    const raiz = new T.Group(), salto = new T.Group(), cuerpo = new T.Group();
    raiz.add(salto); salto.add(cuerpo);
    const u = { salto, cuerpo, mats: {} };
    const add = (m, p = cuerpo) => { m.castShadow = true; p.add(m); return m; };

    u.mats.cuerpo = plastilina(C.cuerpo);
    u.mats.gris = plastilina(0xc3c9e6);
    u.mats.panel = plastilina(C.paneles);
    u.mats.surco = plastilina(new T.Color(C.paneles).offsetHSL(0, -.05, .14));
    u.mats.visor = plastilina(0x161a3d, { roughness: .45, clearcoat: .25, clearcoatRoughness: .3 });
    u.mats.ojo = plastilina(C.ojos, { emissive: C.ojos, emissiveIntensity: .55, roughness: .5 });
    u.mats.foco = plastilina(0xffd34d, { emissive: 0xffd34d, emissiveIntensity: .6, roughness: .5 });

    // cuerpo
    u.esfera = add(new T.Mesh(new T.SphereGeometry(1, 64, 48), u.mats.cuerpo));

    // visor (más grande para que la cara se lea a 96 px)
    const visor = add(new T.Mesh(new T.SphereGeometry(1, 48, 32), u.mats.visor));
    visor.scale.set(.66, .42, .32); visor.position.set(0, .04, .79);

    // ojos + brillo; en tamaño mini los rasgos son más gruesos
    const k = mini ? 1.3 : 1;
    u.ojos = new T.Group(); u.ojos.position.set(0, .06, 1.1); cuerpo.add(u.ojos);
    [-1, 1].forEach(s => {
      const o = new T.Mesh(new T.SphereGeometry(1, 32, 24), u.mats.ojo);
      o.scale.set(.1 * k, .13 * k, .07); o.position.x = s * .21; u.ojos.add(o);
      const b = new T.Mesh(new T.SphereGeometry(1, 12, 8), plano(0xffffff));
      b.scale.set(.032 * k, .032 * k, .02); b.position.set(s * .21 - .035 * k, .05 * k, .06); u.ojos.add(b);
    });
    // sonrisa: tubo redondeado, no una línea
    const sonrisa = new T.Mesh(new T.TorusGeometry(.08, .022 * k, 12, 24, Math.PI), u.mats.ojo);
    sonrisa.rotation.z = Math.PI; sonrisa.position.set(0, -.15, 1.115); cuerpo.add(sonrisa);
    // mejillas: bolitas de plastilina rosada pegadas
    [-1, 1].forEach(s => {
      const m = add(new T.Mesh(new T.SphereGeometry(.12, 24, 16), plastilina(0xff9ec7, { transparent: true, opacity: mini ? .9 : .75 })));
      m.scale.set(1, .62, .35); m.position.set(s * .63, -.2, .79); m.lookAt(s * 2.4, -.6, 4);
    });

    // eje con collarines y bisagras: uniones suaves cuerpo → eje → panel
    const eje = add(new T.Mesh(new T.CylinderGeometry(.055, .055, 2.4, 24), u.mats.gris)); eje.rotation.z = Math.PI / 2;
    u.paneles = [];
    [-1, 1].forEach(s => {
      const collar = add(new T.Mesh(new T.TorusGeometry(.085, .05, 16, 32), u.mats.gris));
      collar.position.x = s * .99; collar.rotation.y = Math.PI / 2;
      const bisagra = add(new T.Mesh(new T.SphereGeometry(.105, 24, 16), u.mats.gris)); bisagra.position.x = s * 1.22;
      const piv = new T.Group(); piv.position.x = s * 1.22; cuerpo.add(piv); u.paneles.push(piv);
      const p = add(new T.Mesh(piezaRedondeada(.82, .94, .16, .05), u.mats.panel), piv); p.position.x = s * .52;
      // surcos marcados a mano (cruz), en relieve sobre ambas caras
      [[.66, .035], [.035, .78]].forEach(([w, h]) => {
        const g = add(new T.Mesh(piezaRedondeada(w, h, Math.min(w, h) / 2.2, .14), u.mats.surco), piv); g.position.x = s * .52;
      });
    });

    // antena con base abultada y punta redonda
    const base = add(new T.Mesh(new T.SphereGeometry(.15, 24, 16), u.mats.gris)); base.scale.set(1, .5, 1); base.position.y = .97;
    const palo = add(new T.Mesh(new T.CylinderGeometry(.036, .045, .42, 16), u.mats.gris)); palo.position.y = 1.2;
    u.foco = add(new T.Mesh(new T.SphereGeometry(.15, 32, 24), u.mats.foco)); u.foco.position.y = 1.47;
    u.luzFoco = new T.PointLight(0xffd34d, .5, 3); u.luzFoco.position.copy(u.foco.position); cuerpo.add(u.luzFoco);

    // suelo invisible que solo recibe la sombra real
    const suelo = new T.Mesh(new T.PlaneGeometry(8, 8), new T.ShadowMaterial({ opacity: .24 }));
    suelo.rotation.x = -Math.PI / 2; suelo.position.y = -1.62; suelo.receiveShadow = true; raiz.add(suelo);
    // sombra de contacto difusa (se nota también en mini)
    u.contacto = new T.Mesh(new T.CircleGeometry(.75, 40), new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: .22, depthWrite: false }));
    u.contacto.rotation.x = -Math.PI / 2; u.contacto.position.y = -1.6; raiz.add(u.contacto);
    return { raiz, u };
  }

  /* ---------------- montar en un contenedor ---------------- */
  function montar(host, op = {}) {
    if (!RELIEVE) RELIEVE = texturaRelieve();
    const C = { cuerpo: op.cuerpo ?? 0x5ea8ff, paneles: op.paneles ?? 0xff9a55, ojos: op.ojos ?? 0xffd34d };
    const reducir = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mini = (host.clientWidth || op.tam || 400) <= 140;

    const r = new T.WebGLRenderer({ antialias: true, alpha: true });
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap;
    const el = r.domElement;
    Object.assign(el.style, { width: "100%", height: "100%", display: "block", touchAction: "none", cursor: "grab" });
    host.appendChild(el);

    const esc = new T.Scene();
    const cam = new T.PerspectiveCamera(30, 1, .1, 50); cam.position.set(0, .45, mini ? 8.9 : 9.3); cam.lookAt(0, .05, 0);

    // Luces de estudio: relleno cálido + luz principal con sombra suave + contraluz frío que despega la silueta
    esc.add(new T.HemisphereLight(0xfff1e0, 0x2b2f6b, .62));
    const clave = new T.DirectionalLight(0xfff4e6, .95); clave.position.set(-1.6, 6.5, 3.2);
    clave.castShadow = true; clave.shadow.mapSize.set(2048, 2048); clave.shadow.radius = 6; clave.shadow.bias = -.0008;
    Object.assign(clave.shadow.camera, { left: -4.5, right: 4.5, top: 4.5, bottom: -4.5, near: .5, far: 20 });
    esc.add(clave);
    const borde = new T.DirectionalLight(0x9fc4ff, .75); borde.position.set(3.5, 2.5, -4); esc.add(borde);
    const relleno = new T.DirectionalLight(0xffd9c0, .25); relleno.position.set(4, -1, 3); esc.add(relleno);

    const { raiz, u } = construir(C, mini); esc.add(raiz);

    /* ---- estado de animación ---- */
    const sY = resorte(1, 210, 9);        // aplastar / estirar (gelatina)
    const incl = resorte(0, 60, 9);       // se inclina hacia donde lo arrastras
    let rotY = -.35, vel = 0, arrastrando = false, lx = 0, x0 = 0, y0 = 0;
    let saludoT = -1, aterrizo = false;   // segundos desde que empezó saludar(); -1 = inactivo
    let vivo = true, tPrev = performance.now(), t = 0;

    /* ---- puntero: girar vs. tocar ---- */
    el.addEventListener("pointerdown", e => {
      arrastrando = true; lx = x0 = e.clientX; y0 = e.clientY;
      el.setPointerCapture(e.pointerId); el.style.cursor = "grabbing";
    });
    el.addEventListener("pointermove", e => {
      if (!arrastrando) return;
      const dx = e.clientX - lx; lx = e.clientX; rotY += dx * .012; vel = dx * .012;
      incl.obj = clamp(-dx * .02, -.25, .25);
    });
    const soltar = e => {
      if (!arrastrando) return;
      arrastrando = false; el.style.cursor = "grab"; incl.obj = 0;
      // solo es un "toque" si el puntero se movió menos de 5 px
      if (e.type === "pointerup" && Math.hypot(e.clientX - x0, e.clientY - y0) < 5) {
        vel = 0; api.saludar(); if (op.onTap) op.onTap();
      }
    };
    el.addEventListener("pointerup", soltar); el.addEventListener("pointercancel", soltar);

    const ro = new ResizeObserver(() => { const w = host.clientWidth || op.tam || 96; r.setSize(w, w, false); });
    ro.observe(host);

    /* ---- bucle ---- */
    function cuadro(now) {
      if (!vivo) return;
      const dt = Math.min(.05, (now - tPrev) / 1000); tPrev = now; t += dt;

      if (!arrastrando) { vel *= .93; rotY += vel; if (!reducir && saludoT < 0) rotY += Math.sin(t * .45) * .003; }
      raiz.rotation.y = rotY;

      let y = 0, ojosY = 1, ondaPanel = 0, cabeceo = 0;
      if (!reducir) {
        // reposo: respiración (escala) + flotación lenta
        y = Math.sin(t * 1.4) * .1;
        if (saludoT < 0) sY.obj = 1 + Math.sin(t * 2.1) * .018;
        ondaPanel = Math.sin(t * 1.2) * .28;
        // parpadeo cada ~4 s, con cierre suave
        const f = t % 4.2; if (f < .16) ojosY = 1 - Math.sin(f / .16 * Math.PI) * .9;

        // saludo: anticipación → salto (back-out) → caída → aterrizaje con rebote elástico
        if (saludoT >= 0) {
          saludoT += dt; const s = saludoT, ANT = .16, SUB = .32, BAJ = .26, H = .75;
          if (s < ANT) sY.obj = .8;                                                 // se aplasta para tomar impulso
          else if (s < ANT + SUB) { y += easeOutBack((s - ANT) / SUB, 1.4) * H; sY.obj = 1.1; }  // sale estirado
          else if (s < ANT + SUB + BAJ) { const p = (s - ANT - SUB) / BAJ; y += (1 - p * p) * H; sY.obj = 1.04; }
          else if (!aterrizo) { aterrizo = true; sY.obj = 1; sY.v -= 4.2; }         // golpe al caer → rebote
          const ts = Math.max(0, s - ANT);
          if (s > ANT) ondaPanel += Math.exp(-ts * 2.6) * Math.sin(ts * 15) * .9;  // agita los paneles
          cabeceo = Math.sin(clamp(ts / .9, 0, 1) * Math.PI) * .22;                 // ladea la cabeza
          if (s > ANT && s < 1.3) ojosY = .45;                                      // ojos felices
          if (s > 1.9) saludoT = -1;
        }
      }
      const sy = paso(sY, dt), sx = 1 + (1 - sy) * .55;                             // conserva el volumen
      u.salto.position.y = y;
      u.salto.scale.set(sx, sy, sx);
      u.cuerpo.rotation.z = paso(incl, dt) + cabeceo * .5;
      u.cuerpo.rotation.x = -cabeceo * .4;
      u.ojos.scale.y = ojosY;
      u.paneles[0].rotation.x = ondaPanel; u.paneles[1].rotation.x = -ondaPanel * .85;
      const alto = clamp(y, 0, 1);
      u.contacto.scale.setScalar(1 - alto * .45); u.contacto.material.opacity = .22 * (1 - alto * .6);
      const g = .5 + .5 * Math.sin(t * 3); u.mats.foco.emissiveIntensity = .3 + g * .7; u.luzFoco.intensity = .15 + g * .6;

      r.render(esc, cam);
      requestAnimationFrame(cuadro);
    }
    requestAnimationFrame(cuadro);

    const api = {
      saludar() { if (saludoT < 0 || saludoT > .9) { saludoT = 0; aterrizo = false; } },
      color(hex) { u.mats.cuerpo.color.set(hex); },
      destruir() {
        vivo = false; ro.disconnect();
        esc.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
        r.dispose(); el.remove();
      }
    };
    return api;
  }

  /* ---------------- widget flotante ---------------- */
  function widget(op = {}) {
    const tam = op.tam || 96, caja = document.createElement("div");
    caja.setAttribute("role", "button"); caja.setAttribute("tabindex", "0");
    caja.setAttribute("aria-label", "Sati, asistente de NAVI Orbit. Pulsa para que salude.");
    Object.assign(caja.style, { position: "fixed", right: "18px", bottom: "18px", width: tam + "px", height: tam + "px", zIndex: 9999 });
    document.body.appendChild(caja);
    const s = montar(caja, Object.assign({}, op, { tam }));
    caja.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); s.saludar(); } });
    let globo = null;
    if (op.texto) {
      globo = document.createElement("div"); globo.textContent = op.texto;
      Object.assign(globo.style, {
        position: "fixed", right: (tam + 24) + "px", bottom: (tam * .55) + "px", maxWidth: "220px",
        background: "#f4f6ff", color: "#141838", font: "13px/1.35 Inter,system-ui,sans-serif",
        padding: "8px 11px", borderRadius: "12px 12px 2px 12px", boxShadow: "0 6px 20px rgba(0,0,0,.35)", zIndex: 9999
      });
      document.body.appendChild(globo);
    }
    const destruirEscena = s.destruir;
    s.destruir = () => { destruirEscena(); caja.remove(); if (globo) globo.remove(); };
    s.globo = globo;
    return s;
  }

  window.SatiMascota = { montar, widget };
})();
