/* Bedienung, Kamera, Körper-Simulation, Beschriftung. */
{
  const $ = i => document.getElementById(i), T = THREE, V3 = T.Vector3, D = window.DATEN;
  const RUHE = D.MODI[0], still = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const klemme = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), misch = (a, b, t) => a + (b - a) * t;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* ---------- Zustand ---------- */
  const Z = { modus: 'ruhe', regler: {}, nacht: 50, ansicht: 'hirn', schritt: -1, tour: false, pause: still, dreh: !still, ton: false, tempo: .6,
    S: { schale: 3, glas: 0, art: true, ven: true, wasser: false, fasern: false, signale: true, namen: true, falten: 0, achse: '', schnitt: .5, hemi: 0 } };
  const modus = () => D.MODI.find(m => m.id === Z.modus);
  const phase = min => D.NACHT.filter(p => p[0] <= min).pop()[1];
  const lauf = (v, r, t) => Array.isArray(v) ? (t < .5 ? misch(v[0], v[1], t * 2) : misch(v[1], v[2], t * 2 - 1)) : misch(r, v, t);
  function lage() {                                       // aktuelle Zielwerte aus Modus und Regler
    const m = modus();
    if (m.id === 'schlaf') { const p = phase(Z.nacht); return { ...D.SCHLAF[p], phase: p, stoff: p === 'rem' ? 'Glutamat' : 'GABA', zelle: D.SCHLAF[p].zelle }; }
    const t = m === RUHE ? 1 : Z.regler[m.id] ?? m.start ?? .85, akt = {};
    for (const k of new Set([...Object.keys(m.akt), ...Object.keys(RUHE.akt)])) {
      const r = typeof RUHE.akt[k] === 'number' ? RUHE.akt[k] : 0, v = m.akt[k] ?? 0;
      akt[k] = v.l !== undefined ? { l: misch(r, v.l, t), r: misch(r, v.r, t) } : lauf(v, r, t);
    }
    const mm = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v]));
    const werte = mm(m.werte); for (const k in werte) werte[k] = lauf(werte[k], RUHE.werte[k], t);
    const boten = {}; for (const k in m.boten) boten[k] = misch(RUHE.boten[k], m.boten[k], t);
    const eeg = {}; for (const k in m.eeg) eeg[k] = misch(RUHE.eeg[k], m.eeg[k], t);
    const zelle = {}; for (const k in m.zelle) zelle[k] = misch(RUHE.zelle[k], m.zelle[k], t);
    return { ...m, akt, werte, boten, eeg, zelle, t };
  }
  let L = lage(); const W = { ...L.werte }, E = { ...L.eeg }, ZE = { ...L.zelle };

  /* ---------- Renderer ---------- */
  const leinwand = $('bild'); let renderer;
  try { renderer = new T.WebGLRenderer({ canvas: leinwand, antialias: true, powerPreference: 'high-performance' }); if (!renderer.capabilities.isWebGL2) throw 0; }
  catch { $('ladetext').textContent = 'Dieser Browser zeigt leider kein WebGL 2. Bitte ein aktuelles Chrome, Safari, Edge oder Firefox verwenden.'; document.querySelector('#laden .balken').hidden = true; throw new Error('WebGL 2 fehlt'); }
  renderer.localClippingEnabled = true; renderer.autoClear = false; renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
  const klein = Math.min(screen.width, screen.height) < 760 || navigator.maxTouchPoints > 1 && innerWidth < 900;
  let dichte = Math.min(devicePixelRatio || 1, klein ? 2 : 2);
  const kamera = new T.PerspectiveCamera(30, 1, 2, 2400);

  // weiches Studiolicht für Glanz auf feuchtem Gewebe
  const umgebung = (() => {
    const s = new T.Scene(), box = (f, x, y, z, a, b, k) => { const m = new T.Mesh(new T.PlaneGeometry(a, b), new T.MeshBasicMaterial({ color: new T.Color(f).multiplyScalar(k), side: T.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
    s.background = new T.Color('#1c1a1d'); box('#fff3e4', -4, 6, -3, 5, 3, 7); box('#dfeaff', 6, 2, 3, 3, 5, 2.2); box('#ffd9c0', 0, -6, 0, 8, 8, .5); box('#ffffff', 2, 5, 6, 2, 2, 4);
    const p = new T.PMREMGenerator(renderer), t = p.fromScene(s, .035).texture; p.dispose(); return t;
  })();

  /* ---------- Himmel: jede Stimmung hat ihren eigenen Hintergrund ---------- */
  const himmel = { szene: new T.Scene(), kam: new T.Camera(), u: { uO: { value: new T.Color(RUHE.himmel[0]) }, uU: { value: new T.Color(RUHE.himmel[1]) }, uM: { value: new T.Vector2(.5, .5) }, uA: { value: 1 }, uZ: { value: 0 }, uS: { value: new T.Vector4(0, 0, 0, 0) } } };
  himmel.szene.add(new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({
    depthTest: false, depthWrite: false, uniforms: himmel.u, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,1.,1.);}',
    fragmentShader: `varying vec2 u;uniform vec3 uO,uU;uniform vec2 uM;uniform float uA,uZ;uniform vec4 uS;
      float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
      float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
      void main(){vec2 p=(u-uM)*vec2(uA,1.);
        if(uS.z>0.)p.x+=(n(vec2(u.x*6.,u.y*9.-uZ*.8))-.5)*.05*uS.z;
        float d=length(p*vec2(.9,1.05));vec3 c=mix(uO,uU,smoothstep(.05,.85,d));c*=1.-.25*smoothstep(.2,1.,1.-u.y);
        if(uS.x>.01){vec2 q=vec2(u.x*uA,u.y)*90.;vec2 i=floor(q);float r=h(i);float s=smoothstep(.32,.0,length(fract(q)-.5-(vec2(h(i+3.),h(i+7.))-.5)*.5))*step(.965,r);c+=s*(.45+.4*sin(uZ*1.3+r*90.))*uS.x*vec3(.8,.85,1.);}
        if(uS.y>.01){vec2 q=(u-vec2(.5-.32/uA*1.2,1.02))*vec2(uA,1.);float a=atan(q.y,q.x),l=length(q);float st=.55+.45*n(vec2(a*9.,uZ*.12))*n(vec2(a*23.+4.,uZ*.2));c+=vec3(1.,.80,.45)*(exp(-l*7.)*1.1+exp(-l*1.9)*.42*st)*uS.y;}
        if(uS.z>.01){float w=n(vec2(u.x*7.,u.y*5.-uZ*.55))*n(vec2(u.x*15.,u.y*8.-uZ*.9));c+=vec3(1.,.36,.10)*w*(1.-u.y)*.38*uS.z;}
        if(uS.w>.01){for(float k=0.;k<4.;k++){float g=16.+k*11.;vec2 q=vec2(u.x*uA+sin(uZ*.3+k*2.)*.03,u.y)*g+vec2(k*7.3,uZ*(1.5+k*.35));vec2 i=floor(q);float r=h(i+k*17.);float s=smoothstep(.16,.03,length(fract(q)-.5-(vec2(h(i+1.),h(i+5.))-.5)*.6))*step(.8,r);c+=s*(.55-k*.1)*uS.w;}}
        c+=(h(gl_FragCoord.xy+uZ)-.5)*.012;gl_FragColor=vec4(c,1.);}`,
  })));

  /* ---------- Kamera ---------- */
  const K = { th: -1.02, ph: 1.32, d: 1, ziel: new V3(0, 0, 14), zth: -1.02, zph: 1.32, zd: 1, zziel: new V3(0, 0, 14), basis: 360 };
  const start = { hirn: { th: -.98, ph: 1.34, ziel: new V3(0, -8, 12), basis: 368 } };
  const blickNach = (th, ph, d, ziel) => { const w = 2 * Math.PI; K.zth = K.th + ((th - K.th + Math.PI) % w + w) % w - Math.PI; K.zph = ph; K.zd = d; if (ziel) K.zziel.copy(ziel); };
  let breit = 1, hoch = 1, frei = { l: 0, r: 0, u: 0, o: 0 };
  function mass() {
    const b = $('buehne').getBoundingClientRect(); breit = b.width; hoch = b.height;
    renderer.setPixelRatio(dichte); renderer.setSize(breit, hoch, false); kamera.aspect = breit / hoch;
    $('app').style.setProperty('--bh', $('buehne').offsetHeight + 'px');
    const weit = innerWidth > 1120; frei = weit ? { l: $('ebenen').offsetWidth, r: $('rechts').offsetWidth, u: $('modi').offsetHeight + 14, o: 58 } : { l: 0, r: 0, u: 22, o: 40 };
    kamera.setViewOffset(breit, hoch, (frei.r - frei.l) / 2, (frei.u - frei.o) / 2, breit, hoch); kamera.updateProjectionMatrix();
    himmel.u.uA.value = breit / hoch; himmel.u.uM.value.set(.5 + (frei.l - frei.r) / 2 / breit, .5 + (frei.u - frei.o) / 2 / hoch);
    if (hirn) hirn._.U.uPx.value = hoch * dichte / 900 * (30 / kamera.fov); eegMass();
  }
  const finger = new Map(); let gezogen = 0, zweier = null, letzteEingabe = -1e9;
  leinwand.addEventListener('pointerdown', e => { leinwand.setPointerCapture(e.pointerId); finger.set(e.pointerId, [e.clientX, e.clientY]); gezogen = 0; zweier = null; });
  leinwand.addEventListener('pointermove', e => {
    const f = finger.get(e.pointerId); if (!f) return; const dx = e.clientX - f[0], dy = e.clientY - f[1]; f[0] = e.clientX; f[1] = e.clientY; gezogen += Math.abs(dx) + Math.abs(dy); letzteEingabe = performance.now();
    if (finger.size === 1 && !(e.buttons & 2) && !e.shiftKey) { K.zth -= dx * .0062; K.zph = klemme(K.zph - dy * .0062, .06, 3.05); }
    else if (finger.size === 1) schwenk(dx, dy);
    else { const [a, b] = [...finger.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; if (zweier) { K.zd = klemme(K.zd * zweier.d / d, .16, 2.2); schwenk(m[0] - zweier.m[0], m[1] - zweier.m[1]); } zweier = { d, m }; }
  });
  const schwenk = (dx, dy) => { const s = K.d * K.basis * .00062, r = new V3().setFromMatrixColumn(kamera.matrix, 0), o = new V3().setFromMatrixColumn(kamera.matrix, 1); K.zziel.addScaledVector(r, -dx * s).addScaledVector(o, dy * s).clampLength(0, 150); };
  const los = e => { if (!finger.delete(e.pointerId)) return; zweier = null; if (gezogen < 7 && e.type === 'pointerup') tippen(e); };
  leinwand.addEventListener('pointerup', los); leinwand.addEventListener('pointercancel', los); leinwand.addEventListener('contextmenu', e => e.preventDefault());
  leinwand.addEventListener('wheel', e => { e.preventDefault(); letzteEingabe = performance.now(); K.zd = klemme(K.zd * Math.exp(e.deltaY * (e.ctrlKey ? .008 : .0011)), .16, 2.2); }, { passive: false });
  leinwand.addEventListener('keydown', e => { const k = { ArrowLeft: () => K.zth += .15, ArrowRight: () => K.zth -= .15, ArrowUp: () => K.zph = klemme(K.zph - .12, .06, 3.05), ArrowDown: () => K.zph = klemme(K.zph + .12, .06, 3.05), '+': () => K.zd = klemme(K.zd * .88, .16, 2.2), '-': () => K.zd = klemme(K.zd * 1.14, .16, 2.2) }[e.key]; if (k) { e.preventDefault(); letzteEingabe = performance.now(); k(); } });

  /* ---------- Szenen ---------- */
  let hirn = null, mikro = {};
  const buehne = () => Z.ansicht === 'hirn' ? hirn : mikro[Z.ansicht === 'zellen' ? 'rinde' : 'synapse'] ||= window.baueMikro[Z.ansicht === 'zellen' ? 'rinde' : 'synapse'](umgebung);

  /* ---------- Schritte ---------- */
  const MEDIAL = ['prec', 'mpfc', 'acc'];
  function schrittZustand() {                             // Ebenen-Einstellung, die ein Erklärschritt vorübergehend erzwingt
    const s = Z.schritt >= 0 && modus().schritte[Z.schritt]; if (!s) return { ...Z.S, tief: false };
    const o = s[4] || {}, S = { ...Z.S, tief: false, falten: 0, hemi: 0, achse: '', schale: 3 }, tiefe = s[2].some(k => !hirn.istRinde(k)), med = s[2].every(k => MEDIAL.includes(k) || ['nacc', 'scn', 'hypo'].includes(k)) && s[2].some(k => MEDIAL.includes(k));
    if (o.haut) S.schale = 0; if (o.fasern) S.fasern = true; if (o.arterien) { S.art = true; } if (o.venen) S.ven = true;
    if (o.wasser) { S.wasser = true; S.art = S.ven = false; }
    if (med && !o.fasern) { S.achse = 'x'; S.schnitt = .5; S.mitte = true; } else if (tiefe || o.fasern || s[3].length && !o.venen) S.tief = !(o.venen);
    if (o.arterien && !o.unten) S.tief = true; if (o.unten) S.tief = true;
    S.alle = !!o.arterien; S.nurGross = S.tief && !o.arterien || !!o.unten; if (o.fasern) S.nurFaser = { pyramide: 1, bogen: 3 }[o.fasern];
    return S;
  }
  function geheZuSchritt(i, fahrt = true) {
    Z.schritt = i; const s = modus().schritte[i], u = $('m-schritte').querySelectorAll('li');
    u.forEach((l, k) => { l.classList.toggle('an', k === i); const p = l.querySelector('p'); p.hidden = k !== i; l.querySelector('button').setAttribute('aria-expanded', k === i); });
    if (!s) { hirn?.wege3d([], 'l'); return anwenden(); }
    { const r = $('rechts'), k = u[i].getBoundingClientRect(), q = r.getBoundingClientRect(); if (k.bottom > q.bottom - 10 || k.top < q.top) r.scrollTo({ top: r.scrollTop + k.top - q.top - 60, behavior: still ? 'auto' : 'smooth' }); }
    const o = s[4] || {}; if (o.min !== undefined) { Z.nacht = o.min; reglerBild(); neueLage(); }
    if (Z.ansicht !== 'hirn') setzeAnsicht('hirn', false);
    anwenden(); hirn.wege3d(s[3], 'l'); hirn.wegMat.uniforms.uF.value.set(modus().akzent);
    if (fahrt) {
      const S = schrittZustand(), z = new V3(); let n = 0; const r = new V3();
      for (const k of s[2]) { const q = hirn.ort(k, 'l'); if (q) { z.add(q.p); if (q.n) r.add(q.n); n++; } } if (n) z.divideScalar(n);
      let th = -1.05, ph = 1.25, d = .82;
      if (o.unten) { th = Math.PI - .45; ph = 2.5; d = .58; z.set(0, -30, 6); } else if (o.venen) { th = -2.45; ph = .85; d = .95; z.set(0, 0, 14); } else if (o.haut) { th = -.95; ph = 1.42; d = 1.02; z.multiplyScalar(.3); }
      else if (S.mitte) { th = 1.35; ph = 1.35; d = .92; z.set(0, 5, 10); }
      else if (r.lengthSq() > .1 && !S.tief) { r.normalize(); th = Math.atan2(r.x, r.z); ph = klemme(Math.acos(klemme(r.y, -1, 1)), .7, 1.6); if (th > 0) th = -1.3; }
      else if (S.tief) { th = -1.12; ph = 1.28; d = s[3].flat().includes('koerper') || o.arterien ? .92 : .72; }
      if (s[3].flat().includes('koerper')) z.lerp(new V3(0, -26, 20), .6);
      const kamR = { x: Math.sin(ph) * Math.sin(th), z: Math.sin(ph) * Math.cos(th) }; void kamR;
      blickNach(th, ph, d, z.multiplyScalar(.7));
    }
  }
  let tourUhr = 0;
  function tour(an) { Z.tour = an; if (an) Z.pause = false; tourUhr = 0; const b = $('tour'); if (b) b.textContent = an ? 'Anhalten' : 'Rundgang abspielen'; if (an) geheZuSchritt(Z.schritt >= 0 && Z.schritt < modus().schritte.length - 1 ? Z.schritt : 0); }

  /* ---------- Darstellung der Bedienelemente ---------- */
  const SYMBOL = {
    ruhe: '<path d="M3 9c3-3 6-3 9 0s6 3 9 0M3 15c3-3 6-3 9 0s6 3 9 0"/>', schlaf: '<path d="M19 14.500A8 8 0 1 1 9.500 5a6.500 6.500 0 0 0 9.500 9.500z"/>',
    lernen: '<path d="M12 7c-2-1.600-5-2-8-1.500v12c3-.5 6-.1 8 1.500 2-1.600 5-2 8-1.500v-12c-3-.5-6-.1-8 1.500zM12 7v12"/>', sport: '<circle cx="15" cy="5" r="1.800"/><path d="M8 9.500l4-1.500 3 3 3 .5M12 8l-1.500 5.500 4 2.500-.5 5M10.500 13.500L9 17l-4 1"/>',
    sonne: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600L7 7M17 17l1.400 1.400M18.400 5.600L17 7M7 17l-1.400 1.400"/>', hitze: '<path d="M10 14V5.500a2 2 0 0 1 4 0V14a4 4 0 1 1-4 0zM12 10v7M17.500 6h3M17.500 10h2"/>',
    kaelte: '<path d="M12 3v18M4.200 7.500l15.600 9M19.800 7.500l-15.600 9M9.500 4.500L12 7l2.500-2.500M9.500 19.500L12 17l2.500 2.500"/>', stress: '<path d="M13 3L5 13.500h6L10 21l9-11.500h-6z"/>',
    musik: '<path d="M9 18V6l10-2v12"/><circle cx="6.500" cy="18" r="2.500"/><circle cx="16.500" cy="16" r="2.500"/>', sprechen: '<path d="M4 5h16v11h-9l-5 4v-4H4zM8 9.500h8M8 12.500h5"/>',
    meditation: '<circle cx="12" cy="5" r="2"/><path d="M12 9c-2.500 0-3.500 2-3.800 4.500L5 16M12 9c2.500 0 3.500 2 3.800 4.500L19 16M4.500 19.500c3 0 5-2.500 7.500-2.500s4.500 2.500 7.500 2.500"/>', kaffee: '<path d="M5 10h11v5a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 11.500h1.500a2.200 2.200 0 0 1 0 4.500H16M8.500 7c0-1.500 1-1.500 1-3M12.500 7c0-1.500 1-1.500 1-3"/>',
  };
  $('modi').innerHTML = D.MODI.map(m => `<button data-m="${m.id}"><i style="background:linear-gradient(160deg,${m.himmel[0]},${m.himmel[1]})"><svg viewBox="0 0 24 24">${SYMBOL[m.id]}</svg></i>${m.name}</button>`).join('');
  const SCHALEN = [['Haut', '#e9b79f'], ['Schädel', '#f1e6cf'], ['Hirnhaut', '#d79a8a'], ['Graue Rinde', '#cf8573'], ['Weiße Substanz', '#eedfc6'], ['Nervenbahnen', '#6f8fe0'], ['Tiefe Kerne', '#d9a85c']];
  $('schalen').innerHTML = SCHALEN.map(([n, f], i) => `<button role="radio" data-i="${i}" style="--f:${f}">${n}</button>`).join('');
  const SCHALTER = [['art', 'Arterien', '#ff5a48'], ['ven', 'Venen', '#8a8cf0'], ['wasser', 'Hirnwasser', '#66d6e8'], ['fasern', 'Fasern', '#7fc98b'], ['signale', 'Signale', '#ffe2a0'], ['namen', 'Namen', '#fbf5ef']];
  $('schalter').innerHTML = SCHALTER.map(([k, n, f]) => `<button data-k="${k}" style="--f:${f}">${n}</button>`).join('');
  $('quellen').innerHTML = D.QUELLEN.map(([n, u]) => `<li><a href="${u}" target="_blank" rel="noopener">${n}</a></li>`).join('');
  const fuell = e => e.style.setProperty('--p', (e.value - e.min) / (e.max - e.min) * 100 + '%');
  document.querySelectorAll('input[type=range]').forEach(fuell);
  document.addEventListener('input', e => { if (e.target.type === 'range') fuell(e.target); });

  function anwenden() {                                   // Zustand in Szene und Knöpfe übertragen
    const S = Z.S; if (hirn) { const x = schrittZustand(), h = hirn.S; h.schale = x.schale; h.rindeA = 1 - x.glas * .9; h.art = x.art; h.ven = x.ven; h.wasser = x.wasser; h.fasern = x.fasern; h.signale = x.signale; h.falten = x.falten; h.hemi = x.hemi; h.tiefSchritt = x.tief; h.nurGross = x.nurGross; h.alleGefaesse = x.alle; h.nurFaser = x.nurFaser; h.achse = x.achse || null; h.lage = x.mitte ? .4 : { x: misch(-66, 66, x.schnitt), y: misch(-100, 66, x.schnitt), z: misch(-60, 76, x.schnitt) }[x.achse] ?? 0; }
    $('schalen').querySelectorAll('button').forEach((b, i) => { b.setAttribute('aria-checked', i === S.schale); b.classList.toggle('da', i >= S.schale); b.tabIndex = i === S.schale ? 0 : -1; });
    $('schalter').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', !!S[b.dataset.k]));
    $('achse').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.a === S.achse)); $('r-schnitt').disabled = !S.achse;
    $('hemi').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', +b.dataset.h === S.hemi));
    for (const [i, v] of [['r-glas', S.glas], ['r-falten', S.falten], ['r-schnitt', S.schnitt], ['r-tempo', Z.tempo]]) if (document.activeElement !== $(i)) { $(i).value = v * 100; fuell($(i)); }
    $('o-tempo').textContent = Z.tempo < .3 ? 'Zeitlupe' : Z.tempo < .5 ? 'langsam' : Z.tempo < .75 ? 'normal' : 'schnell';
    $('ansicht').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === Z.ansicht));
    $('pause').setAttribute('aria-pressed', Z.pause); $('pausebild').setAttribute('d', Z.pause ? 'M8 5l11 7-11 7z' : 'M8 5v14M16 5v14'); $('dreh').setAttribute('aria-pressed', Z.dreh); $('ton').setAttribute('aria-pressed', Z.ton);
    $('app').dataset.ansicht = Z.ansicht; legende(); $('skala').hidden = Z.ansicht !== 'hirn'; { const x = schrittZustand(); $('richtung').hidden = !(x.fasern || x.schale === 5); }
  }
  function legende() {
    if (Z.ansicht === 'hirn' || !hirn) return; const m = buehne().marken;
    $('legende').querySelector('ul').replaceChildren(...(typeof m === 'function' ? m(pMikro()) : m).map(([t, , u, f]) => { const l = document.createElement('li'), i = document.createElement('i'), k = document.createElement('small'); i.style.background = f; k.textContent = u; l.append(i, t, k); return l; }));
    const s = buehne().schichten; $('schichten').hidden = !s; if (s) $('schichten').querySelector('ol').innerHTML = s.map(x => `<li><b>${x[0]}</b>${x[3]}</li>`).join('');
  }
  // Eigene Eingriffe beenden den laufenden Erklärschritt, übernehmen aber dessen Blick
  const eingriff = f => { if (Z.schritt >= 0) { const x = schrittZustand(); if (x.mitte) Object.assign(Z.S, { achse: 'x', schnitt: .5 }); if (x.tief) Z.S.glas = Math.max(Z.S.glas, .9); tour(false); geheZuSchritt(-1); } f(); anwenden(); };

  function reglerBild() {
    const m = modus(), R = $('m-regler');
    if (m.id === 'schlaf') {
      const hoeh = { wach: 8, rem: 22, n1: 34, n2: 48, n3: 62 }, X = q => q / 480 * 300; let d = ''; D.NACHT.forEach(([a, p], i) => { d += (i ? `H${X(a).toFixed(1)}V` : `M0 `) + hoeh[p]; });
      if (!$('nacht')) {
        R.innerHTML = `<label for="r-nacht"><span>Durch die Nacht</span><output id="o-nacht"></output></label><svg id="nacht" viewBox="0 0 300 74" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" stroke-width="2" vector-effect="non-scaling-stroke"/>${D.NACHT.map(([a, p], i) => p === 'rem' ? `<path d="M${X(a)} ${hoeh.rem}H${X(D.NACHT[i + 1][0])}" stroke="var(--akzent)" stroke-width="5" vector-effect="non-scaling-stroke"/>` : '').join('')}<path id="nachtstrich" d="M0 0V74" stroke="var(--akzent)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><input type="range" id="r-nacht" min="0" max="480" step="1"><div id="phasen">${[['n1', 'N1', 10], ['n2', 'N2', 24], ['n3', 'Tief', 52], ['rem', 'Traum', 180]].map(([p, n, q]) => `<button data-p="${p}" data-min="${q}">${n}</button>`).join('')}</div>`;
        $('r-nacht').addEventListener('input', e => { Z.nacht = +e.target.value; if (Z.schritt >= 0) { tour(false); geheZuSchritt(-1); } reglerBild(); neueLage(); });
        $('phasen').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; Z.nacht = +b.dataset.min; tour(false); geheZuSchritt(-1); reglerBild(); neueLage(); });
      }
      $('r-nacht').value = Z.nacht; fuell($('r-nacht')); const uhr = 23 * 60 + Z.nacht; $('o-nacht').textContent = `${String(Math.floor(uhr / 60) % 24).padStart(2, '0')}:${String(uhr % 60).padStart(2, '0')} Uhr`;
      $('nachtstrich').setAttribute('d', `M${X(Z.nacht)} 0V74`); $('phasen').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.p === phase(Z.nacht)));
    } else if (m.regler) {
      R.innerHTML = `<label for="r-staerke">${m.regler[0]}</label><input type="range" id="r-staerke" min="0" max="100" value="${100 * (Z.regler[m.id] ?? m.start ?? .85)}"><div class="enden"><span>${m.regler[1]}</span><span>${m.regler[2]}</span></div>`; fuell($('r-staerke'));
      $('r-staerke').addEventListener('input', e => { Z.regler[m.id] = e.target.value / 100; neueLage(); });
    } else R.innerHTML = '';
  }
  function textBild() {
    const m = modus(), v = Z.ansicht; $('m-titel').textContent = v === 'zellen' ? `${m.name}: im Zellgewebe` : v === 'synapse' ? `${m.name}: an der Synapse` : L.titel || m.titel;
    $('m-kurz').textContent = v === 'zellen' ? m.zellText : v === 'synapse' ? m.synText : L.kurz || m.kurz;
  }
  function schritteBild() {
    $('m-schritte').innerHTML = `<div class="kopf"><b>So läuft es ab</b><button id="tour">Rundgang abspielen</button></div><ol>${modus().schritte.map(s => `<li><button aria-expanded="false">${esc(s[0])}</button><p hidden>${esc(s[1])}</p></li>`).join('')}</ol>`;
    $('tour').onclick = () => tour(!Z.tour);
    $('m-schritte').querySelectorAll('li button').forEach((b, i) => b.onclick = () => { tour(false); geheZuSchritt(Z.schritt === i ? -1 : i); });
  }
  let botenDa = false;
  function werteBild() {
    const w = L.werte, r = RUHE.werte, f = x => x.toFixed(1).replace('.', ',');
    $('zahlen').innerHTML = [[Math.round(w.puls), '/min', 'Herzschlag', r.puls], [Math.round(w.atem), '/min', 'Atemzüge', r.atem], [Math.round(w.blut), '%', 'Blut fürs Gehirn', 100], [f(w.temp), '°C', 'Körperkern', f(r.temp)]].map(([a, e, n, q]) => `<div><b>${a}<small> ${e}</small></b><span>${n}<br>${String(a) !== String(q) ? `in Ruhe ${q}` : 'wie in Ruhe'}</span></div>`).join('');
    $('eeg-band').textContent = L.band;
    if (!botenDa) { $('boten').innerHTML = '<b>Botenstoffe</b>' + D.BOTEN.map(([k, n, t]) => `<div title="${t}"><span>${n}</span><i data-b="${k}" style="--w:0%;--r:${RUHE.boten[k]}%"></i></div>`).join(''); botenDa = true; }
    $('boten').querySelectorAll('i').forEach(i => i.style.setProperty('--w', L.boten[i.dataset.b] + '%'));
  }
  function farben() { const m = modus(), h = L.himmel || m.himmel, st = document.documentElement.style; st.setProperty('--grund', h[1]); st.setProperty('--hell', h[0]); st.setProperty('--akzent', m.akzent); document.querySelector('meta[name=theme-color]').content = h[1]; }
  function neueLage() { L = lage(); hirn?.setzeAktivitaet(L.akt); textBild(); werteBild(); if (!$('karte').hidden) kartenwert(); }
  function setzeModus(id, frisch = true) {
    Z.modus = id; Z.schritt = -1; Z.tour = false; const m = modus(); if (frisch && id === 'schlaf') Z.nacht = m.start;
    $('modi').querySelectorAll('button').forEach(b => { const an = b.dataset.m === id; b.setAttribute('aria-pressed', an); if (an) { const n = $('modi'); n.scrollTo({ left: b.offsetLeft - n.offsetLeft - n.clientWidth / 2 + b.offsetWidth / 2, behavior: still ? 'auto' : 'smooth' }); } });
    $('m-regler').innerHTML = ''; reglerBild(); schritteBild(); hirn?.wege3d([], 'l'); neueLage(); farben(); anwenden();
    if (frisch) try { history.replaceState(null, '', '#' + id); } catch { }
  }
  function setzeAnsicht(v, frei = true) {
    if (v !== 'hirn' && Z.schritt >= 0) { tour(false); geheZuSchritt(-1); }
    Z.ansicht = v; const b = v === 'hirn' ? start.hirn : { ...buehne().blick, basis: buehne().blick.dist };
    K.basis = b.basis || b.dist; K.zziel.copy(b.ziel); K.ziel.copy(b.ziel); K.zth = K.th = b.th; K.zph = K.ph = b.ph; K.zd = 1; K.d = v === 'hirn' ? .5 : 1.7; if (!frei) K.d = 1; $('karte').hidden = true; textBild(); anwenden();
  }

  /* ---------- Regionskarte ---------- */
  let gewaehlt = null;
  const stufe = a => a > .7 ? 'arbeitet auf Hochtouren' : a > .35 ? 'ist aktiv' : a > .12 ? 'ist etwas aktiver als sonst' : a < -.45 ? 'ist stark gedrosselt' : a < -.12 ? 'ist etwas leiser als sonst' : 'läuft im Grundbetrieb';
  const wertIn = (m, k, h) => { let q = 0; for (const x of m.id === 'schlaf' ? Object.values(D.SCHLAF) : [m]) { let v = x.akt[k] ?? 0; if (Array.isArray(v)) v = Math.max(...v); else if (v.l !== undefined) v = v[h]; q = Math.max(q, v); } return q; };
  function kartenwert() { const p = $('karte-jetzt'); if (p && gewaehlt) p.textContent = `Gerade: ${stufe(hirn.sollwert(gewaehlt.reg, gewaehlt.h))}.`; }
  function karte(t) {
    const r = D.REGIONEN[t.reg]; if (!r) return; gewaehlt = t; const seite = hirn.istRinde(t.reg) || !['stem', 'pit', 'pin', 'raphe', 'vent', 'balken', 'fornix', 'plexus', 'cereb'].includes(t.reg) ? (t.h === 'r' ? ', rechts' : ', links') : '';
    const wo = ['vent', 'balken', 'fornix', 'plexus'].includes(t.reg) ? [] : D.MODI.map(m => [m, wertIn(m, t.reg, t.h || 'l')]).filter(x => x[1] > .5 && x[0].id !== Z.modus).sort((a, b) => b[1] - a[1]).slice(0, 3);
    $('karte').innerHTML = `<button class="zu" aria-label="Schließen"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button><h3>${esc(r[0] + seite)}</h3><em>${esc(r[1])}</em><p>${esc(r[2])}</p>${wo.length || t.reg in L.akt ? '<p id="karte-jetzt"></p>' : ''}${r[3] ? `<p>Blut kommt über: ${esc(r[3])}</p>` : ''}${wo.length ? `<div class="wo">Besonders gefragt bei ${wo.map(([m]) => `<button data-m="${m.id}">${m.name}</button>`).join('')}</div>` : ''}`;
    $('karte').hidden = false; kartenwert(); $('karte').querySelector('.zu').onclick = () => { $('karte').hidden = true; gewaehlt = null; };
    $('karte').querySelectorAll('[data-m]').forEach(b => b.onclick = () => setzeModus(b.dataset.m));
    if (innerWidth <= 1120) $('karte').style.top = $('buehne').offsetHeight - $('karte').offsetHeight - 8 + 'px'; else $('karte').style.top = '';
  }
  function tippen(e) {
    if (Z.ansicht !== 'hirn' || !hirn) return; const b = leinwand.getBoundingClientRect(), x = (e.clientX - b.left) / b.width * 2 - 1, y = -(e.clientY - b.top) / b.height * 2 + 1;
    const t = hirn.treffer(new T.Vector2(x, y), kamera); if (t) karte(t); else { $('karte').hidden = true; gewaehlt = null; }
  }

  /* ---------- Beschriftung wie auf einer Anatomietafel: Spalten links und rechts ---------- */
  const schilder = [], pr = new V3();
  function beschriften() {
    let liste = []; const S = hirn?.S, eng = innerWidth <= 1120;
    if (Z.ansicht === 'hirn') {
      if (!Z.S.namen || S.falten > .02) liste = [];
      else {
        const s = Z.schritt >= 0 && modus().schritte[Z.schritt], blickL = kamera.position.x < 0, glas = hirn.glas() < .6;
        const name = (k, h, zu = '') => { const o = hirn.ort(k, h); if (o) liste.push({ id: k + h, t: { koerper: 'zum Körper', haut: 'Haut', ohr: 'Ohr' }[k] || D.REGIONEN[k]?.[0] || k, u: zu, p: o.p, n: glas || S.achse ? null : o.n, tief: !o.n && !o.aussen && !glas && !S.achse && S.schale < 4 && k !== 'koerper' && k !== 'stem' && k !== 'cereb' }); };
        if (s) { const n = new Set([...s[2], ...s[3].flat()]); n.forEach(k => name(k, 'l', '')); if (s[4]?.arterien || s[4]?.venen) blutnamen(); }
        else {
          const w = Object.entries(L.akt).map(([k, v]) => { const l = hirn.wert(k, 'l'), r = hirn.wert(k, 'r'), h = Math.abs(l - r) > .15 ? (l > r ? 'l' : 'r') : blickL ? 'l' : 'r'; return [k, h, h === 'l' ? l : r, v]; }).filter(x => Math.abs(x[2]) > .42 && (hirn.istRinde(x[0]) ? S.schale <= 4 : glas || S.achse || S.schale >= 4)).sort((a, b) => Math.abs(b[2]) - Math.abs(a[2])).slice(0, eng ? 4 : 7);
          w.forEach(([k, h, x]) => name(k, h, x < 0 ? 'gedrosselt' : '')); if (!eng || S.schale >= 4) blutnamen();
        }
        function blutnamen() { if (s?.[4]?.unten) return void liste.push({ id: 'ring', t: 'Arterienring', u: 'Circulus Willisii', p: new V3(0, -17, 14) }); if (s?.[4]?.venen) return void liste.push({ id: 'sinus', t: 'Oberer Blutleiter', u: 'sammelt verbrauchtes Blut', p: hirn.sinus }); if (S.achse === 'z' || K.ph < 1) return; const q = (blickL ? -1 : 1) * (S.achse === 'x' ? -1 : 1); if (S.art) liste.push({ id: 'rein', t: 'Blut strömt ein', u: 'Halsschlagader', p: new V3(q * 29, -98, 20) }); if (S.ven) liste.push({ id: 'raus', t: 'Blut fließt ab', u: 'Drosselvene', p: new V3(q * 34, -84, 30) }); if (S.wasser) liste.push({ id: 'wasser', t: 'Hirnkammern', u: 'gefüllt mit Hirnwasser', p: new V3(q * 14, 18, 0) }); }
      }
    } else if (Z.S.namen) { const m = buehne().marken; (typeof m === 'function' ? m(pMikro()) : m).forEach(([t, p, u], i) => liste.push({ id: 'm' + i, t, u, p })); if (eng) liste = liste.slice(0, 5); }
    if (S?.achse && Z.ansicht === 'hirn') liste = liste.filter(q => {    // am Schnitt nur benennen, was auch zu sehen ist
      let d = hirn.abstand(q.p); if (d < -5) { q.p = q.p.clone(); q.p.x *= -1; d = hirn.abstand(q.p); }
      return d > -5 && (d < 15 || Z.schritt >= 0 || q.u || /^(stem|cereb)/.test(q.id));
    });
    const l0 = frei.l + 14, r0 = breit - frei.r - 14, o0 = frei.o + (eng ? 52 : 26), u0 = hoch - frei.u - 44, mitte = (l0 + r0) / 2, sp = { l: [], r: [] };
    for (const q of liste) {
      pr.copy(q.p).project(kamera); q.x = (pr.x + 1) / 2 * breit; q.y = (1 - pr.y) / 2 * hoch; q.a = 1;
      if (q.n) { const v = kamera.position.clone().sub(q.p).normalize().dot(q.n); if (v < .08) continue; q.a = klemme((v - .08) * 6); } if (q.tief) continue;
      if (q.x < l0 || q.x > r0 || q.y < 8 || q.y > hoch - 6) continue; (q.x < mitte ? sp.l : sp.r).push(q);
    }
    const zeig = [];
    for (const s of ['l', 'r']) { const a = sp[s].sort((x, y) => x.y - y.y), h = q => (q.u && !eng ? 48 : 34) + (q.t.length > (eng ? 15 : 22) ? 18 : 0); let y = o0; a.forEach(q => { q.ly = Math.max(y, q.y - 14); y = q.ly + h(q); q.s = s; }); if (y > u0) for (let i = a.length - 1, g = u0 + 24; i >= 0; i--) { a[i].ly = Math.min(a[i].ly, g - h(a[i])); g = a[i].ly; } zeig.push(...a); }
    const da = new Set();
    for (const q of zeig) {
      let e = schilder.find(x => x.id === q.id); if (!e) { e = { id: q.id, d: document.createElement('div'), g: document.createElementNS('http://www.w3.org/2000/svg', 'g'), y: q.ly }; e.g.innerHTML = '<path/><circle r="2.600"/>'; $('schilder').append(e.d); $('linien').append(e.g); schilder.push(e); }
      const txt = q.t + '|' + q.u; if (e.txt !== txt) { e.txt = txt; e.d.textContent = q.t; if (q.u) { const k = document.createElement('small'); k.textContent = q.u; e.d.append(k); } e.b = 0; } e.b ||= e.d.offsetWidth;
      e.y += (q.ly - e.y) * .3; if (e.s !== q.s) { e.s = q.s; e.y = q.ly; e.d.className = q.s; } da.add(e);
      const bx = q.s === 'l' ? l0 : r0 - e.b; e.d.style.transform = `translate(${bx.toFixed(1)}px,${e.y.toFixed(1)}px)`; e.d.style.opacity = e.g.style.opacity = q.a;
      const ax = q.s === 'l' ? bx + e.b + 7 : bx - 7, ay = e.y + 11; e.g.firstChild.setAttribute('d', `M${ax.toFixed(1)} ${ay.toFixed(1)}L${misch(ax, q.x, .35).toFixed(1)} ${ay.toFixed(1)}L${q.x.toFixed(1)} ${q.y.toFixed(1)}`); e.g.lastChild.setAttribute('cx', q.x.toFixed(1)); e.g.lastChild.setAttribute('cy', q.y.toFixed(1));
    }
    for (let i = schilder.length - 1; i >= 0; i--) if (!da.has(schilder[i])) { schilder[i].d.remove(); schilder[i].g.remove(); schilder.splice(i, 1); }
  }

  /* ---------- EEG ---------- */
  const eegC = $('eeg-bild'), ex = eegC.getContext('2d'), kurve = new Float32Array(900); let eegZeit = 0, eegPos = 0;
  const wellen = [['d', .9, 1], ['d', 1.7, .4], ['t', 5.2, .5], ['t', 6.6, .4], ['a', 9.4, .5], ['a', 10.6, .42], ['be', 17, .22], ['be', 23.5, .2], ['g', 38, .13]].map(([k, f, a]) => ({ k, f, a, p: Math.random() * 6 }));
  function eegMass() { const w = eegC.clientWidth; if (w) { eegC.width = w * 2; eegC.height = 128; } }
  function eegWert(t) { let s = 0; for (const w of wellen) s += Math.sin(t * w.f * 6.283 + w.p + Math.sin(t * .7 + w.p) * 1.2) * w.a * E[w.k] * (.72 + .28 * Math.sin(t * .43 * w.f / 4 + w.p * 2)); if (E.sp > .1) { const q = t % 3.4; s += Math.sin(t * 13.4 * 6.283) * Math.exp(-(((q - 1.7) / .3) ** 2)) * .55 * E.sp; const k = t % 6.8 - 1.1; s += (-Math.exp(-((k / .07) ** 2)) * 1.3 + Math.exp(-(((k - .24) / .14) ** 2)) * .9) * E.sp; } return s + (Math.random() - .5) * .05; }
  function eegBild(dt) {
    if (!eegZeit) for (; eegPos < 899; eegPos++) kurve[eegPos + 1] = eegWert(eegZeit += 1 / 225);   // Streifen ist von Anfang an gefüllt
    if (!eegC.width || !eegC.offsetParent) return; const n = Math.floor((eegZeit + dt) * 225) - Math.floor(eegZeit * 225); for (let i = 0; i < Math.min(n, 60); i++) { eegPos = (eegPos + 1) % 900; kurve[eegPos] = eegWert(eegZeit + i / 225); } eegZeit += dt;
    const w = eegC.width, h = eegC.height; ex.clearRect(0, 0, w, h); ex.lineWidth = 2.6; ex.lineJoin = 'round'; ex.strokeStyle = modus().akzent; ex.beginPath(); for (let i = 0; i < 900; i++) { const y = h / 2 - kurve[(eegPos + 1 + i) % 900] * h * .3, x = i / 899 * w; i ? ex.lineTo(x, y) : ex.moveTo(x, y); } ex.stroke();
  }

  /* ---------- Herzton ---------- */
  let klang = null; function schlagTon() { if (!Z.ton || !klang) return; for (const [t, f, v] of [[0, 58, .5], [.27 * Math.min(1, 70 / W.puls), 76, .3]]) { const o = klang.createOscillator(), g = klang.createGain(), a = klang.currentTime + t; o.frequency.setValueAtTime(f, a); o.frequency.exponentialRampToValueAtTime(f * .55, a + .12); g.gain.setValueAtTime(0, a); g.gain.linearRampToValueAtTime(v, a + .012); g.gain.exponentialRampToValueAtTime(.001, a + .17); o.connect(g).connect(klang.destination); o.start(a); o.stop(a + .2); } }

  /* ---------- Ereignisse ---------- */
  $('modi').onclick = e => { const b = e.target.closest('button'); if (b) setzeModus(b.dataset.m); };
  $('ansicht').onclick = e => { const b = e.target.closest('button'); if (b && hirn) setzeAnsicht(b.dataset.v); };
  $('schalen').onclick = e => { const b = e.target.closest('button'); if (b) eingriff(() => { Z.S.schale = +b.dataset.i; if (Z.S.schale > 3) Z.S.falten = 0; if (Z.ansicht !== 'hirn') setzeAnsicht('hirn'); }); };
  $('schalen').addEventListener('keydown', e => { const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); eingriff(() => Z.S.schale = klemme(Z.S.schale + d, 0, 6)); $('schalen').children[Z.S.schale].focus(); } });
  $('schalter').onclick = e => { const b = e.target.closest('button'); if (b) eingriff(() => { const k = b.dataset.k; Z.S[k] = !Z.S[k]; if (Z.S[k] && (k === 'wasser' || k === 'fasern') && Z.S.glas < .6 && Z.S.schale <= 3) Z.S.glas = .92; }); };
  $('achse').onclick = e => { const b = e.target.closest('button'); if (b) eingriff(() => { Z.S.achse = b.dataset.a; Z.S.falten = 0; Z.S.glas = b.dataset.a ? 0 : Z.S.glas; if (b.dataset.a) { if (Z.S.schale > 4) Z.S.schale = 3; const v = { x: [-1.25, 1.4], y: [-2.72, 1.3], z: [-.9, .62] }[b.dataset.a]; blickNach(v[0], v[1], 1, start.hirn.ziel); } }); };
  $('hemi').onclick = e => { const b = e.target.closest('button'); if (b) eingriff(() => { Z.S.hemi = +b.dataset.h; if (Z.S.hemi) blickNach(Z.S.hemi < 0 ? 1.25 : -1.25, 1.38, 1, start.hirn.ziel); }); };
  $('r-glas').oninput = e => eingriff(() => { Z.S.glas = e.target.value / 100; });
  $('r-falten').oninput = e => eingriff(() => { Z.S.falten = e.target.value / 100; Z.S.achse = ''; Z.S.schale = 3; Z.S.glas = 0; });
  $('r-schnitt').oninput = e => eingriff(() => { Z.S.schnitt = e.target.value / 100; });
  $('r-tempo').oninput = e => { Z.tempo = e.target.value / 100; anwenden(); };
  $('pause').onclick = () => { Z.pause = !Z.pause; anwenden(); }; $('dreh').onclick = () => { Z.dreh = !Z.dreh; letzteEingabe = -1e9; anwenden(); };
  $('ton').onclick = () => { Z.ton = !Z.ton; if (Z.ton) { klang ||= new (window.AudioContext || window.webkitAudioContext)(); klang.resume(); } anwenden(); };
  $('zurueck').onclick = () => { tour(false); Object.assign(Z.S, { schale: 3, glas: 0, art: true, ven: true, wasser: false, fasern: false, signale: true, namen: true, falten: 0, achse: '', schnitt: .5, hemi: 0 }); if (Z.ansicht !== 'hirn') setzeAnsicht('hirn'); geheZuSchritt(-1); $('karte').hidden = true; blickNach(start.hirn.th, start.hirn.ph, 1, start.hirn.ziel); anwenden(); };
  $('reiter').onclick = e => { const b = e.target.closest('button'); if (!b) return; $('app').dataset.r = b.dataset.r; $('reiter').querySelectorAll('button').forEach(x => x.setAttribute('aria-selected', x === b)); eegMass(); };
  $('app').dataset.r = 'erklaerung';
  addEventListener('hashchange', () => { const h = location.hash.slice(1); if (h !== Z.modus && D.MODI.some(m => m.id === h)) setzeModus(h, false); });
  new ResizeObserver(mass).observe($('buehne')); new ResizeObserver(mass).observe($('rechts'));

  /* ---------- Hauptschleife ---------- */
  let schlag = 0, vorher = 0, langsamZaehler = 0, bild = 0; const stimm = new T.Vector4(0, 0, 0, 0);
  const farbO = new T.Color(), farbU = new T.Color();
  const pMikro = () => ({ zelle: ZE, weite: 1 + (W.blut - 100) / 100 * .9, fluss: W.blut / 100 * (.7 + .3 * W.puls / 65), pulsw: hirn?._.U.uPuls.value || 0, stoff: L.stoff, ltp: L.ltp ? L.t : 0, koffein: L.koffein, koffeinStaerke: L.t ?? 0, boten: L.boten });
  function rahmen(jetzt) {
    requestAnimationFrame(rahmen); const roh = Math.min(.05, (jetzt - vorher) / 1000 || .016) * (window.__raffer || 1), echt = (jetzt - vorher) / 1000; vorher = jetzt; if (!hirn || document.hidden) return;
    if (++bild > 40 && echt < .3) { langsamZaehler += echt > .034 ? 1 : -.7; langsamZaehler = Math.max(0, langsamZaehler); if (langsamZaehler > 50 && dichte > 1) { dichte = Math.max(1, dichte - .35); langsamZaehler = 0; mass(); } }
    const tempo = Z.pause ? 0 : Z.tempo < .6 ? Z.tempo / .6 * .92 + .08 : 1 + (Z.tempo - .6) * 3, dt = roh * tempo;
    const k = Math.min(1, roh * 1.6); for (const x in W) W[x] += (L.werte[x] - W[x]) * k; for (const x in E) E[x] += (L.eeg[x] - E[x]) * k; for (const x in ZE) ZE[x] += (L.zelle[x] - ZE[x]) * k;
    const s0 = schlag; schlag += dt * W.puls / 60; if (Math.floor(schlag) > Math.floor(s0)) schlagTon();
    // Himmel
    const m = modus(), h = L.himmel || m.himmel; farbO.set(h[0]).convertLinearToSRGB(); farbU.set(h[1]).convertLinearToSRGB(); himmel.u.uO.value.lerp(farbO, k); himmel.u.uU.value.lerp(farbU, k); himmel.u.uZ.value += dt; stimm.set(m.sterne || 0, (m.sonne || 0) * (.35 + .65 * (L.t ?? 0)), (m.hitze || 0) * (L.t ?? 0), (m.schnee || 0) * (.25 + .75 * (L.t ?? 0))); himmel.u.uS.value.lerp(stimm, k);
    // Rundgang
    if (Z.tour && !Z.pause) { tourUhr += roh; if (tourUhr > 9) { tourUhr = 0; const n = Z.schritt + 1; if (n < m.schritte.length) geheZuSchritt(n); else tour(false); } }
    // Kamera
    if (Z.dreh && !Z.pause && !finger.size && jetzt - letzteEingabe > 9000 && !(Z.S.achse) && Z.schritt < 0) K.zth += roh * (Z.ansicht === 'hirn' ? .085 : .05);
    else if (Z.schritt >= 0 && !finger.size && jetzt - letzteEingabe > 4000 && !Z.pause) K.zth += Math.sin(jetzt / 3800) * roh * .035;
    const g = 1 - Math.exp(-roh * (finger.size ? 18 : 3.4)); K.th += (K.zth - K.th) * g; K.ph += (K.zph - K.ph) * g; K.d += (K.zd - K.d) * g; K.ziel.lerp(K.zziel, g);
    const fw = Math.max(200, breit - frei.l - frei.r), fh = hoch - frei.u - frei.o, form = Z.ansicht === 'hirn' ? .98 : 1.0, pass = Math.max(hoch / fh, hoch / fw * form) * .98, d = K.basis * K.d * pass;
    kamera.position.set(K.ziel.x + d * Math.sin(K.ph) * Math.sin(K.th), K.ziel.y + d * Math.cos(K.ph), K.ziel.z + d * Math.sin(K.ph) * Math.cos(K.th)); kamera.near = Math.max(1, d * .02); kamera.lookAt(K.ziel); kamera.updateProjectionMatrix(); kamera.updateMatrixWorld();
    // Körper
    const P = { schlag, weite: 1 + (W.blut - 100) / 100 * .9, fluss: W.blut / 100 * (.75 + .25 * W.puls / 65), langsam: ZE.takt > .75 ? klemme((ZE.takt - .75) * 4) : 0, gly: ZE.gly, tempo: .55 + ZE.rate * .7, rem: L.phase === 'rem', zu: m.id === 'schlaf', takt: 3 + E.a * 3 + E.be * 8 + E.g * 10, pupille: m.id === 'sonne' ? .26 : m.id === 'stress' || m.id === 'kaelte' ? .56 : .4 };
    renderer.clear(); renderer.render(himmel.szene, himmel.kam); renderer.clearDepth();
    if (Z.ansicht === 'hirn') { hirn.schritt(dt, P, kamera); renderer.render(hirn.szene, kamera); }
    else { hirn._.U.uPuls.value = Math.exp(-(((schlag % 1 - .2) * 7) ** 2)); const b = buehne(); b.schritt(dt, pMikro()); renderer.render(b.szene, kamera); }
    beschriften(); eegBild(dt);
    window.__bild = bild;
  }

  /* ---------- Laden ---------- */
  const GROESSE = 9565000, fort = x => { $('ladebalken').style.width = Math.round(x * 100) + '%'; };
  async function anatomieLaden() {
    try {                                                 // über das Netz: mit echtem Fortschritt
      if (location.protocol === 'file:') throw 0;
      const r = await fetch('data/anatomie.js'); if (!r.ok || !r.body) throw 0; const l = r.body.getReader(), teile = []; let n = 0;
      for (;;) { const { done, value } = await l.read(); if (done) break; teile.push(value); n += value.length; fort(Math.min(1, n / GROESSE) * .8); }
      const t = await new Blob(teile).text(), a = t.indexOf('ANATOMIE_META='), b = t.indexOf(';\n', a), c = t.indexOf('ANATOMIE_DATEN="') + 16; window.ANATOMIE_META = JSON.parse(t.slice(a + 14, b)); window.ANATOMIE_DATEN = t.slice(c, t.indexOf('"', c));
    } catch { await new Promise((ok, nein) => { const s = document.createElement('script'); s.src = 'data/anatomie.js'; s.onload = ok; s.onerror = nein; document.body.append(s); }); }
  }
  async function starten(alt) {
    if (alt && alt.S) { Object.assign(Z, alt, { S: { ...Z.S, ...alt.S }, schritt: -1, tour: false, ton: false }); }
    const h = location.hash.slice(1); if (D.MODI.some(m => m.id === h)) Z.modus = h; if (!D.MODI.some(m => m.id === Z.modus)) Z.modus = 'ruhe';
    const v = Z.ansicht; Z.ansicht = 'hirn'; setzeModus(Z.modus, false); mass(); requestAnimationFrame(rahmen);
    try {
      await anatomieLaden(); $('ladetext').textContent = 'Gewebe, Gefäße und Fasern werden aufgebaut'; await new Promise(r => setTimeout(r, 30));
      hirn = await window.baueHirn(renderer, umgebung, x => fort(.8 + x * .2), klein);
      Object.assign(K, { th: start.hirn.th - .7, ph: start.hirn.ph, zth: start.hirn.th, zph: start.hirn.ph, d: 1.5, zd: 1, basis: start.hirn.basis }); K.ziel.copy(start.hirn.ziel); K.zziel.copy(start.hirn.ziel);
      mass(); neueLage(); anwenden(); if (v !== 'hirn') setzeAnsicht(v); fort(1); $('laden').classList.add('weg'); setTimeout(() => $('laden').remove(), 900); window.__fertig = true;
    } catch (e) { console.error(e); $('ladetext').textContent = 'Das 3D-Modell konnte nicht geladen werden. Bitte die Seite neu laden.'; }
  }
  window.claude?.hot?.snapshot?.(() => ({ modus: Z.modus, regler: Z.regler, nacht: Z.nacht, ansicht: Z.ansicht, tempo: Z.tempo, pause: Z.pause, dreh: Z.dreh, S: Z.S }));
  if (window.claude?.hot?.ready) window.claude.hot.ready(starten); else starten(window.claude?.hot?.data ?? {});
  window.__test = { Z, K, setzeModus, geheZuSchritt, setzeAnsicht, anwenden, blickNach, hirn: () => hirn, tippen };
}
