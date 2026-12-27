/* Zwei Mikroskop-Szenen: ein Stück Hirnrinde (Zellen) und eine einzelne Synapse. */
window.baueMikro = (() => {
  const T = THREE, V3 = T.Vector3;
  const STOFF = { Glutamat: '#ff9a4d', GABA: '#7db4ff', Dopamin: '#ff6f91', Serotonin: '#ffd65c', Noradrenalin: '#ff5548', Adenosin: '#b48cf2', Koffein: '#a8743f' };
  let samen = 11; const z = () => (samen = (samen * 16807) % 2147483647) / 2147483647, zz = (a, b) => a + (b - a) * z();
  const LICHT = 'normalize(vec3(-.45,.8,.55))';
  const AUS = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';

  function glas(farbe, grund, rand, schaerfe, zusatz = {}) {
    return new T.ShaderMaterial({
      transparent: true, depthWrite: false, side: zusatz.side ?? T.FrontSide, uniforms: { uF: { value: new T.Color(farbe) }, uK: { value: new V3(grund, rand, schaerfe) }, uG: { value: 0 }, uGF: { value: new T.Color('#ffe2a0') } },
      vertexShader: 'varying vec3 vN,vP;void main(){vec4 p=modelViewMatrix*vec4(position,1.);vP=p.xyz;vN=normalMatrix*normal;gl_Position=projectionMatrix*p;}',
      fragmentShader: `uniform vec3 uF,uK,uGF;uniform float uG;varying vec3 vN,vP;void main(){vec3 n=normalize(vN),v=normalize(-vP);if(dot(n,v)<0.)n=-n;float r=pow(1.-dot(n,v),uK.z),s=pow(max(0.,dot(reflect(-${LICHT},n),v)),60.);
        gl_FragColor=vec4(mix(uF*(.55+.6*max(0.,dot(n,${LICHT}))),uGF,uG*.7)+s*.6,clamp(uK.x+uK.y*r+s*.5+uG*.35,0.,1.));${AUS}}`,
    });
  }

  /* ================= Hirnrinde ================= */
  function rinde(umgebung) {
    const szene = new T.Scene(); szene.environment = umgebung;
    const l = new T.DirectionalLight('#fff0dd', 2.2); l.position.set(-60, 120, 90); szene.add(l, new T.AmbientLight('#fff', .35));
    const SCHICHT = [['I', 50, 43, 'Verbindungen'], ['II/III', 43, 17, 'spricht mit anderen Rindenfeldern'], ['IV', 17, 4, 'Eingang vom Thalamus'], ['V', 4, -20, 'Ausgang zum Körper'], ['VI', -20, -40, 'Rückmeldung zum Thalamus'], ['Mark', -40, -58, 'isolierte Leitungen']];
    const P = [], N = [], Q = [], I = [], myelin = [], somaMat = [];
    const S = 6;
    function rohr(pts, r0, r1, id, d0, sinn, art) {
      const t = new V3(), u = new V3(), w = new V3(), a = new V3(), up = new V3(.3, .5, .8), basis = P.length / 3; let d = d0;
      for (let i = 0; i < pts.length; i++) {
        if (i) d += pts[i].distanceTo(pts[i - 1]);
        t.subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(0, i - 1)]).normalize(); up.addScaledVector(t, -up.dot(t)); if (up.lengthSq() < 1e-3) up.set(t.y, -t.x, .1); up.normalize(); u.copy(up); w.crossVectors(t, u);
        const r = r0 + (r1 - r0) * i / (pts.length - 1);
        for (let c = 0; c < S; c++) { const f = c / S * 6.2832; a.copy(u).multiplyScalar(Math.cos(f)).addScaledVector(w, Math.sin(f)); P.push(pts[i].x + a.x * r, pts[i].y + a.y * r, pts[i].z + a.z * r); N.push(a.x, a.y, a.z); Q.push(id, d * sinn, art); }
        if (i) for (let c = 0; c < S; c++) { const A = basis + (i - 1) * S + c, B = basis + (i - 1) * S + (c + 1) % S; I.push(A, B, A + S, B, B + S, A + S); }
      }
      return d;
    }
    function ast(p, dir, len, r, tiefe, id, d0, sinn, art, zug) {
      const pts = [p.clone()], d = dir.clone().normalize(), n = 5, q = p.clone();
      for (let i = 0; i < n; i++) { d.x += zz(-.22, .22); d.z += zz(-.22, .22); d.y += zz(-.16, .16) + (zug || 0); d.normalize(); q.addScaledVector(d, len / n); q.y = Math.min(q.y, 49.5); pts.push(q.clone()); }
      const e = rohr(pts, r, r * .62, id, d0, sinn, art);
      // Dornen auf den Dendriten
      if (sinn < 0 && art < .5) for (let i = 1; i < pts.length; i++) for (let k = 0; k < 2; k++) { const m = pts[i - 1].clone().lerp(pts[i], z()), v = new V3(zz(-1, 1), zz(-1, 1), zz(-1, 1)).normalize(); rohr([m, m.clone().addScaledVector(v, r + .38), m.clone().addScaledVector(v, r + .62)], .07, .17, id, d0, sinn, art); }
      if (tiefe > 0) for (let k = 0, m = z() < .25 ? 3 : 2; k < m; k++) { const nd = d.clone().add(new V3(zz(-.8, .8), zz(-.5, .5), zz(-.8, .8))); ast(q, nd, len * zz(.65, .95), r * .66, tiefe - 1, id, e, sinn, art, zug); }
    }
    const zellen = [], somaGeo = [];
    function pyramide(x, y, zt, g, oben) {
      const id = zellen.length, p = new V3(x, y, zt); zellen.push({ p, art: 0, g });
      const spitze = Math.min(oben, 47), pts = [p.clone()]; const n = Math.max(4, Math.round((spitze - y) / 5));
      for (let i = 1; i <= n; i++) pts.push(new V3(x + zz(-.7, .7) * Math.min(1, i / 2), y + (spitze - y) * i / n, zt + zz(-.7, .7)));
      const L = rohr(pts, .95 * g, .36 * g, id, 0, -1, 0);
      for (let k = 0; k < 5; k++) ast(pts[n], new V3(zz(-1, 1), .35, zz(-1, 1)), 6, .32 * g, 1, id, L, -1, 0);
      for (let i = 1; i < n; i += 1) if (z() < .75) ast(pts[i], new V3(zz(-1, 1), .25, zz(-1, 1)), 6.5, .32 * g, 1, id, (pts[i].y - y), -1, 0);
      for (let k = 0; k < 6; k++) { const a = k / 6 * 6.28 + z(); ast(p, new V3(Math.cos(a), -.45, Math.sin(a)), 6.5 * g, .5 * g, 2, id, 0, -1, 0, -.03); }
      const ax = [p.clone()], m = Math.max(6, Math.round((y + 62) / 4)); for (let i = 1; i <= m; i++) ax.push(new V3(x + zz(-.35, .35) * i / 3, y - (y + 62) * i / m, zt + zz(-.35, .35) * i / 3));
      rohr(ax, .3, .24, id, 0, 1, 0);
      for (let k = 0; k < 2; k++) ast(ax[2 + k], new V3(zz(-1, 1), -.2, zz(-1, 1)), 9, .15, 2, id, 8 + k * 4, 1, 1);
      for (let i = 3; i < ax.length; i++) if (ax[i].y < -24) myelin.push([ax[i - 1], ax[i]]);
    }
    function stern(x, y, zt, g) {
      const id = zellen.length, p = new V3(x, y, zt); zellen.push({ p, art: 1, g });
      for (let k = 0; k < 8; k++) ast(p, new V3(zz(-1, 1), zz(-1, 1), zz(-1, 1)), 5, .34, 1, id, 0, -1, 2);
      ast(p, new V3(zz(-1, 1), zz(-1, 1), zz(-1, 1)), 7, .18, 3, id, 0, 1, 2);
    }
    [[-22, 34, -6, .85], [-6, 30, 7, .85], [9, 36, -9, .8], [24, 31, 4, .85], [-14, 23, 10, .95], [17, 22, -4, .95], [2, 24, -14, .9]].forEach(a => pyramide(a[0], a[1], a[2], a[3], 48));
    [[-24, -6, 2, 1.45], [-7, -11, -9, 1.55], [11, -7, 9, 1.5], [26, -12, -6, 1.4], [1, -15, 14, 1.35]].forEach(a => pyramide(a[0], a[1], a[2], a[3], 47));
    [[-17, -29, -4, .95], [6, -31, 3, .95], [21, -28, 8, .95]].forEach(a => pyramide(a[0], a[1], a[2], a[3], 12));
    [[-28, 13, 10], [-11, 9, -5], [5, 12, 5], [19, 8, 12], [27, 14, -10], [-20, 37, 12], [14, -22, -12], [-28, -22, 9]].forEach(a => stern(...a, 1));
    const ANZ = zellen.length, uSp = new Float32Array(64).fill(-99);
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); g.setAttribute('aQ', new T.Float32BufferAttribute(Q, 3)); g.setIndex(I);
    const U = { uSp: { value: uSp }, uZeit: { value: 0 } };
    const FEUER = `float feuer(float id,float d){float v=uZeit-uSp[int(id+.5)];float s=d>=0.?exp(-pow((d-v*70.)/7.,2.))*step(0.,v):exp(-pow((-d+v*70.)/6.,2.))*step(v,.02);return s;}`;
    const zellMat = new T.ShaderMaterial({
      uniforms: U, vertexShader: `attribute vec3 aQ;uniform float uSp[64],uZeit;${FEUER}varying vec3 vN,vP;varying float vF,vA,vS;void main(){vF=feuer(aQ.x,aQ.y);vA=aQ.z;vS=step(0.,aQ.y);vec4 p=modelViewMatrix*vec4(position+normal*vF*.16,1.);vP=p.xyz;vN=normalMatrix*normal;gl_Position=projectionMatrix*p;}`,
      fragmentShader: `varying vec3 vN,vP;varying float vF,vA,vS;void main(){vec3 n=normalize(vN),v=normalize(-vP);vec3 c=vA>1.5?vec3(.24,.56,.58):mix(vec3(.80,.52,.42),vec3(.84,.70,.54),vS);
        float d=max(0.,dot(n,${LICHT})),r=pow(1.-max(0.,dot(n,v)),2.5);float ferne=smoothstep(190.,80.,-vP.z);c*=(.26+.8*d+.35*r)*mix(.35,1.,ferne);c+=vec3(1.,.82,.42)*vF*1.9;gl_FragColor=vec4(c,1.);${AUS}}`,
    });
    szene.add(new T.Mesh(g, zellMat));
    // Zellkörper
    zellen.forEach((q, i) => {
      const k = new T.SphereGeometry(q.art ? 1.9 : 2.35 * q.g, 28, 20); if (!q.art) { const a = k.attributes.position; for (let j = 0; j < a.count; j++) { const y = a.getY(j) / (2.35 * q.g); const f = y > 0 ? 1 - .5 * y : 1; a.setXYZ(j, a.getX(j) * f, a.getY(j) * (y > 0 ? 1.55 : .95), a.getZ(j) * f); } k.computeVertexNormals(); }
      const m = new T.MeshPhysicalMaterial({ color: q.art ? '#4a9296' : '#cf8a72', roughness: .5, clearcoat: .3, envMapIntensity: .5, emissive: '#ffcf70', emissiveIntensity: 0 }); const o = new T.Mesh(k, m); o.position.copy(q.p); szene.add(o); somaMat.push(m);
    });
    // Myelin
    const mg = new T.CapsuleGeometry(.62, 2.5, 6, 12), mi = new T.InstancedMesh(mg, new T.MeshPhysicalMaterial({ color: '#f1e8d4', roughness: .45, clearcoat: .5, envMapIntensity: .5 }), myelin.length), M4 = new T.Matrix4(), q4 = new T.Quaternion(), hoch = new V3(0, 1, 0);
    myelin.forEach(([a, b], i) => { q4.setFromUnitVectors(hoch, b.clone().sub(a).normalize()); M4.compose(a.clone().lerp(b, .5), q4, new V3(1, a.distanceTo(b) / 4.3, 1)); mi.setMatrixAt(i, M4); }); szene.add(mi);
    // Kapillare mit roten Blutkörperchen
    const kap = new T.CatmullRomCurve3([[-46, 56, 6], [-37, 38, 10], [-33, 20, 3], [-15, 4, 17], [2, -3, 20], [20, 2, 19], [34, 18, 6], [37, 38, -2], [44, 56, -6]].map(a => new V3(...a)), false, 'centripetal'), kl = kap.getLength(), PN = 400, kp = kap.getSpacedPoints(PN);
    const kg = new T.TubeGeometry(kap, 220, 3, 20), kapMat = glas('#d8605a', .16, .7, 1.8); const wand = new T.Mesh(kg, kapMat); wand.renderOrder = 5; szene.add(wand);
    const lp = []; for (let i = 0; i <= 22; i++) { const x = i / 22 * 2.35, t = x / 2.35; lp.push(new T.Vector2(x, (.42 + 1.15 * t * t - 1.05 * t ** 6) * .62 * Math.sqrt(Math.max(0, 1 - t ** 8)))); }
    const halb = new T.LatheGeometry(lp, 26), unten = halb.clone().scale(1, -1, 1); { const ix = unten.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; } }
    const rn = 46, zellRot = new T.InstancedMesh(verein(halb, unten), new T.MeshPhysicalMaterial({ roughness: .42, clearcoat: .6, envMapIntensity: .6, side: T.DoubleSide }), rn); szene.add(zellRot);
    const phase = Array.from({ length: rn }, (_, i) => (i + zz(.1, .6)) / rn), dreh = phase.map(() => [zz(0, 6), zz(.7, 1.4)]);
    // Astrozyt
    const astro = new V3(-8, 14, 24), AP = P.length; const ag = { P: [], N: [], Q: [], I: [] };
    const merk = [P.splice(0), N.splice(0), Q.splice(0), I.splice(0)];
    [.30, .42, .55].forEach(t => { const e = kap.getPointAt(t), m = astro.clone().lerp(e, .5).add(new V3(zz(-3, 3), zz(1, 4), zz(-2, 2))); rohr(new T.CatmullRomCurve3([astro, m, e.clone().lerp(astro, .14)]).getPoints(10), .8, .55, 0, 0, -1, 1); });
    for (let k = 0; k < 11; k++) ast(astro, new V3(zz(-1, 1), zz(-.6, 1), zz(-.8, 1)), 5.5, .5, 2, 0, 0, -1, 1);
    const agg = new T.BufferGeometry(); agg.setAttribute('position', new T.Float32BufferAttribute(P, 3)); agg.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); agg.setIndex([...I]);
    const am = new T.MeshPhysicalMaterial({ color: '#8f9f4e', roughness: .55, envMapIntensity: .5 }); szene.add(new T.Mesh(agg, am));
    const ak = new T.Mesh(new T.IcosahedronGeometry(2.5, 3), am); ak.position.copy(astro); szene.add(ak);
    [.30, .42, .55].forEach(t => { const e = kap.getPointAt(t), f = new T.Mesh(new T.SphereGeometry(2.4, 20, 14), am); f.position.copy(e.clone().addScaledVector(astro.clone().sub(e).normalize(), 3)); f.scale.set(1.25, 1.25, .34); f.lookAt(e); szene.add(f); });
    // Sauerstoff und Zwischenzellflüssigkeit
    const punkte = (n, farbe, gr) => { const pg = new T.BufferGeometry(), a = new Float32Array(n * 3); pg.setAttribute('position', new T.BufferAttribute(a, 3)); const c = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { uF: { value: new T.Color(farbe) }, uA: { value: 1 }, uG: { value: gr } }, vertexShader: 'uniform float uG;varying float vZ;void main(){vec4 p=modelViewMatrix*vec4(position,1.);vZ=smoothstep(190.,70.,-p.z);gl_PointSize=uG*160./-p.z;gl_Position=projectionMatrix*p;}', fragmentShader: `uniform vec3 uF;uniform float uA;varying float vZ;void main(){float r=length(gl_PointCoord*2.-1.);if(r>1.)discard;gl_FragColor=vec4(uF,uA*pow(1.-r,1.6)*vZ);${AUS}}` }); const o = new T.Points(pg, c); o.frustumCulled = false; szene.add(o); return o; };
    const o2 = punkte(260, '#ff8f7a', 5), od = Array.from({ length: 260 }, () => ({ t: z() })), flu = punkte(900, '#66dcff', 5.5), fd = Array.from({ length: 900 }, () => new V3(zz(-42, 42), zz(-50, 50), zz(-18, 22)));
    // Zeitplan der Impulse
    const plan = zellen.map(() => zz(0, 2)); let uhr = 0, schub = 0; const F = new T.Color(), hell = new T.Color('#e8392b'), dunkel = new T.Color('#8c2136'), v = new V3(), t = new V3(), sk = new V3(1, 1, 1); let fl = 0, weite = 1;
    function schritt(dt, P_) {
      uhr += dt; U.uZeit.value = uhr; schub += dt * P_.zelle.takt * .85;
      const welle = P_.zelle.takt > .8 ? (Math.sin(schub * 6.283) > .1 ? 1 : 0) : 1;
      for (let i = 0; i < ANZ; i++) {
        if (uhr > uSp[i] + 1.7 && uhr > plan[i]) {
          if (P_.zelle.takt > .8) { const ph = schub % 1; const bis = ((.12 - ph + 1) % 1) / Math.max(.05, P_.zelle.takt * .85); uSp[i] = uhr + Math.max(.35, bis) + z() * .16; plan[i] = uSp[i] + .5; }
          else { uSp[i] = uhr + .5; plan[i] = uhr + 1.2 - Math.log(1 - z() * .98) / Math.max(.1, P_.zelle.rate * (zellen[i].art ? 1.3 : .8)); }
        }
        const x = uhr - uSp[i]; somaMat[i].emissiveIntensity = Math.exp(-((x / .11) ** 2)) * 1.5;
      }
      weite += ((P_.weite - 1) * 1.6 + 1 - weite) * Math.min(1, dt * 2); fl += dt * P_.fluss * (.75 + .5 * P_.pulsw) * 11 / kl;
      for (let i = 0; i < rn; i++) { const s = (phase[i] + fl) % 1, x = s * (PN - 1), k = Math.floor(x); v.copy(kp[k]).lerp(kp[k + 1], x - k); t.copy(kp[Math.min(PN, k + 2)]).sub(kp[Math.max(0, k - 2)]).normalize(); q4.setFromUnitVectors(hoch, t); const kipp = new T.Quaternion().setFromAxisAngle(new V3(1, 0, 0), .45 * Math.sin(dreh[i][0] + uhr * dreh[i][1] * .4)); q4.multiply(kipp); sk.setScalar(.98 * Math.min(1.06, weite)); M4.compose(v, q4, sk); zellRot.setMatrixAt(i, M4); zellRot.setColorAt(i, F.copy(hell).lerp(dunkel, T.MathUtils.smoothstep(s, .25, .8))); }
      zellRot.instanceMatrix.needsUpdate = true; zellRot.instanceColor.needsUpdate = true;
      wand.scale.setScalar(1); { const a = kg.attributes.position, n = kg.attributes.normal; if (Math.abs((wand.userData.w ?? 1) - weite) > .004) { const d = (weite - (wand.userData.w ?? 1)) * 3; for (let i = 0; i < a.count; i++) a.setXYZ(i, a.getX(i) + n.getX(i) * d, a.getY(i) + n.getY(i) * d, a.getZ(i) + n.getZ(i) * d); a.needsUpdate = true; wand.userData.w = weite; } }
      { const a = o2.geometry.attributes.position; od.forEach((q, i) => { q.t += dt * (.22 + .1 * (i % 5)); if (!q.p || q.t > 1) { q.t = z() * .2; const s = zz(.15, .85); q.p = kap.getPointAt(s); q.d = new V3(zz(-1, 1), zz(-1, 1), zz(-1, .4)).normalize().multiplyScalar(zz(8, 16)); } a.setXYZ(i, q.p.x + q.d.x * q.t, q.p.y + q.d.y * q.t, q.p.z + q.d.z * q.t); }); a.needsUpdate = true; o2.material.uniforms.uA.value = .8; }
      { const a = flu.geometry.attributes.position, G = P_.zelle.gly, sp = 5 * G * (1 + .8 * Math.sin(uhr * 1.1)); fd.forEach((p, i) => { p.x += dt * sp * (1 + .4 * Math.sin(i)); p.y += dt * (Math.sin(i * 3 + uhr) * .8 - sp * .15); if (p.x > 42) { p.x = -42; p.y = zz(-50, 50); } a.setXYZ(i, p.x, p.y, p.z + Math.sin(uhr * .7 + i) * .6); }); a.needsUpdate = true; flu.material.uniforms.uA.value += (Math.max(0, G - .25) * .95 - flu.material.uniforms.uA.value) * Math.min(1, dt * 2); }
    }
    const marken = [['Pyramidenzelle', zellen[8].p.clone(), 'sendet weit', '#e08a66'], ['Hemmende Zelle', zellen[15].p.clone(), 'bremst die Nachbarn', '#2f8a94'], ['Kapillare', kap.getPointAt(.68), 'ein Blutkörperchen nach dem anderen', '#d4202c'], ['Astrozyt', astro.clone(), 'versorgt und räumt auf', '#8a9a3c'], ['Axon mit Myelin', myelin[Math.floor(myelin.length * .4)][0].clone(), 'isoliert, darum schnell', '#ddd3c4']];
    return { szene, schritt, marken, schichten: SCHICHT, blick: { ziel: new V3(0, 1, 0), dist: 150, th: .12, ph: 1.5 } };
  }
  function verein(a, b) { const g = new T.BufferGeometry(), n = a.attributes.position.count; for (const k of ['position', 'normal']) { const x = new Float32Array(n * 6); x.set(a.attributes[k].array); x.set(b.attributes[k].array, n * 3); g.setAttribute(k, new T.BufferAttribute(x, 3)); } g.setIndex([...a.index.array, ...Array.from(b.index.array, i => i + n)]); g.computeVertexNormals(); return g; }

  /* ================= Synapse ================= */
  function synapse(umgebung) {
    const szene = new T.Scene(); szene.environment = umgebung;
    const l = new T.DirectionalLight('#fff0dd', 2.4); l.position.set(-60, 110, 80); szene.add(l, new T.AmbientLight('#fff', .4));
    const profil = a => a.map(([x, y]) => new T.Vector2(x, y));
    const glatt = (p, n = 90) => new T.SplineCurve(profil(p)).getPoints(n).map(q => { q.x = Math.max(0, q.x); return q; });
    // Senderzelle: Axon läuft von oben in den Endknopf
    const knopfP = glatt([[0, 3.2], [7, 3.2], [13.2, 3.8], [16.4, 8], [16.8, 14], [14.2, 21], [8.4, 27.5], [4.8, 34], [4.1, 44], [4, 60], [4, 74]]);
    const knopfM = glas('#e2a184', .13, .62, 2.1, { side: T.DoubleSide }), knopf = new T.Mesh(new T.LatheGeometry(knopfP, 80), knopfM); knopf.renderOrder = 6;
    // Empfängerzelle: Dorn auf einem Dendriten
    const dornP = glatt([[0, -2.6], [6, -2.7], [12, -3.4], [14.6, -7], [13.4, -12], [8, -16], [4, -20], [3.3, -26], [4.4, -31], [7, -34]]);
    const dornM = glas('#7fb7b0', .2, .6, 1.9, { side: T.DoubleSide }), dorn = new T.Mesh(new T.LatheGeometry(dornP, 80), dornM); dorn.renderOrder = 5;
    const dendM = glas('#7fb7b0', .3, .55, 1.8), dend = new T.Mesh(new T.CylinderGeometry(8.5, 8.5, 170, 48, 1, true).rotateZ(Math.PI / 2), dendM); dend.position.set(0, -41, 0); dend.renderOrder = 4;
    szene.add(knopf, dorn, dend);
    // Astrozyt umfasst den Spalt
    const as = new T.Mesh(new T.TorusGeometry(21, 4.4, 28, 80, 2.5).rotateX(Math.PI / 2).rotateY(.6), glas('#a3b45c', .3, .5, 1.8)); as.position.y = .5; as.renderOrder = 7; szene.add(as);
    // Mitochondrien
    const mitoM = new T.MeshPhysicalMaterial({ color: '#c9763e', roughness: .5, clearcoat: .4, envMapIntensity: .5 });
    [[-6, 19, -5, .5], [7.5, 17, 4, -.6]].forEach(([x, y, zt, r]) => { const m = new T.Mesh(new T.CapsuleGeometry(2.1, 6, 10, 20), mitoM); m.position.set(x, y, zt); m.rotation.set(.4, 0, r + 1.2); szene.add(m); for (let k = -2; k <= 2; k++) { const ring = new T.Mesh(new T.TorusGeometry(2.12, .2, 8, 28).rotateX(Math.PI / 2), mitoM); ring.position.y = k * 1.4; m.add(ring); } });
    // Bläschen
    const VN = 74, vg = new T.SphereGeometry(1.25, 20, 14), vM = new T.MeshPhysicalMaterial({ color: '#fff', roughness: .3, clearcoat: .8, transparent: true, opacity: .92, envMapIntensity: .6 }), ves = new T.InstancedMesh(vg, vM, VN); szene.add(ves);
    const V = []; let sicher = 0; while (V.length < VN && sicher++ < 9000) { const dock = V.length < 16, a = z() * 6.283, r = Math.sqrt(z()) * (dock ? 10 : 12.4), p = new V3(Math.cos(a) * r, dock ? 4.8 : zz(7, 24), Math.sin(a) * r); if (!dock && Math.hypot(p.x, p.z) > 12.4 - Math.max(0, p.y - 17) * .95) continue; if (V.some(q => q.h.distanceTo(p) < 2.35)) continue; V.push({ h: p, p: p.clone(), t: 0, dock, s: z() * 9 }); }
    // Rezeptoren
    const RN = 44, rg = (() => { const a = new T.CapsuleGeometry(.36, 1.7, 5, 10).translate(-.42, 0, 0), b = a.clone().translate(.84, 0, 0); const g = new T.BufferGeometry(), n = a.attributes.position.count; for (const k of ['position', 'normal']) { const x = new Float32Array(n * 6); x.set(a.attributes[k].array); x.set(b.attributes[k].array, n * 3); g.setAttribute(k, new T.BufferAttribute(x, 3)); } g.setIndex([...a.index.array, ...Array.from(a.index.array, i => i + n)]); return g; })();
    const rez = new T.InstancedMesh(rg, new T.MeshPhysicalMaterial({ roughness: .4, clearcoat: .6, envMapIntensity: .5 }), RN); szene.add(rez);
    const R = Array.from({ length: RN }, (_, i) => { const r = 11 * Math.sqrt((i + .6) / RN), a = i * 2.39996; return { x: Math.cos(a) * r, z: Math.sin(a) * r, y: -2.5 - (r / 12) ** 3 * .8, an: 0, ein: 0, w: z() * 3 }; });
    // Pumpen für die Wiederaufnahme und Adenosin-Rezeptoren am Rand des Endknopfs
    const pump = Array.from({ length: 8 }, (_, i) => { const a = i / 8 * 6.283 + .2, m = new T.Mesh(new T.TorusGeometry(.95, .38, 10, 20), new T.MeshPhysicalMaterial({ color: '#d9c7ef', roughness: .4 })); m.position.set(Math.cos(a) * 14.6, 5.2, Math.sin(a) * 14.6); m.lookAt(0, 9, 0); szene.add(m); return m; });
    const ad = Array.from({ length: 7 }, (_, i) => { const a = i / 7 * 6.283 + .55, r = 16.6, g = new T.Group(); const kelch = new T.Mesh(new T.CylinderGeometry(1.5, .8, 1.7, 18, 1, true), new T.MeshPhysicalMaterial({ color: '#9d7fe0', roughness: .4, side: T.DoubleSide })); g.add(kelch); const pf = new T.Mesh(new T.DodecahedronGeometry(1.15), new T.MeshPhysicalMaterial({ color: STOFF.Koffein, roughness: .45 })); pf.position.y = 1; g.add(pf); g.position.set(Math.cos(a) * r, 12.5, Math.sin(a) * r); g.quaternion.setFromUnitVectors(new V3(0, 1, 0), new V3(Math.cos(a), .15, Math.sin(a)).normalize()); szene.add(g); g.userData.pf = pf; return g; });
    // Teilchen
    const TN = 900, tp = new Float32Array(TN * 3), tc = new Float32Array(TN * 4), tg = new T.BufferGeometry(); tg.setAttribute('position', new T.BufferAttribute(tp, 3)); tg.setAttribute('aC', new T.BufferAttribute(tc, 4));
    const tm = new T.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader: 'attribute vec4 aC;varying vec4 c;void main(){c=aC;vec4 p=modelViewMatrix*vec4(position,1.);gl_PointSize=1050./-p.z;gl_Position=projectionMatrix*p;}', fragmentShader: `varying vec4 c;void main(){vec2 u=gl_PointCoord*2.-1.;float r=dot(u,u);if(r>1.||c.a<.02)discard;gl_FragColor=vec4(c.rgb*(.75+.5*(1.-r)+.4*max(0.,-u.y)),c.a*smoothstep(1.,.75,r));${AUS}}` });
    const tpk = new T.Points(tg, tm); tpk.frustumCulled = false; tpk.renderOrder = 8; szene.add(tpk);
    const tl = Array.from({ length: TN }, () => ({ an: false, p: new V3(), v: new V3(), t: 0, art: 0 })); let zeiger = 0;
    const neu = (p, art) => { for (let i = 0; i < TN; i++) { zeiger = (zeiger + 1) % TN; if (!tl[zeiger].an) { const q = tl[zeiger]; q.an = true; q.p.copy(p); q.v.set(zz(-1, 1), art === 1 ? zz(-.3, .3) : -1, zz(-1, 1)); q.t = 0; q.art = art; q.b = -1; return q; } } };
    const impuls = new T.Mesh(new T.SphereGeometry(3.2, 20, 14), new T.MeshBasicMaterial({ color: '#ffe2a0', transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false })); impuls.scale.y = 2.2; szene.add(impuls);
    const kalzium = [];
    let uhr = 0, naechst = .8, ap = -9, erfolg = 0, ltp = 0, hem = 0; const M4 = new T.Matrix4(), q4 = new T.Quaternion(), e = new V3(), c = new T.Color(), farbe = new T.Color(STOFF.Glutamat), adF = new T.Color(STOFF.Adenosin), kF = new T.Color('#fff4b0'), ruhe = new T.Color('#3e7f86'), auf = new T.Color('#ffe9a8');
    function schritt(dt, P_) {
      uhr += dt; farbe.set(STOFF[P_.stoff]); hem = P_.stoff === 'GABA' ? 1 : 0; vM.color.copy(farbe).lerp(c.set('#ffffff'), .45);
      ltp += ((P_.ltp ? 1 : P_.zelle.takt > .8 ? -.35 : 0) - ltp) * Math.min(1, dt * (P_.ltp ? .09 : .6));
      if (uhr > naechst) { ap = uhr; naechst = uhr + (P_.zelle.takt > .8 ? 1.25 : 2.1 / Math.max(.45, P_.zelle.rate) * zz(.7, 1.3)); }
      const x = uhr - ap;                                   // Impuls läuft das Axon hinab
      const y = 74 - x * 150; impuls.position.y = Math.max(5, y); impuls.material.opacity = x < .5 ? .75 * Math.min(1, (74 - Math.max(5, y)) / 8) * T.MathUtils.smoothstep(.5 - x, 0, .1) : 0; impuls.scale.setScalar(1); impuls.scale.y = y > 26 ? 2.2 : 1; if (y < 26) impuls.scale.multiplyScalar(1 + (26 - Math.max(5, y)) * .1);
      knopfM.uniforms.uG.value = Math.max(0, 1 - Math.abs(x - .5) * 4) * .5;
      if (x > .42 && !ap.frei && ap !== kalzium.zuletzt) { kalzium.zuletzt = ap; for (let k = 0; k < 26; k++) { const a = z() * 6.283; const q = neu(new V3(Math.cos(a) * 17.5, zz(4, 9), Math.sin(a) * 17.5), 2); if (q) q.v.set(-Math.cos(a), 0, -Math.sin(a)); } const d = V.filter(b => b.dock && b.t === 0); const n = Math.min(d.length, P_.ltp ? 6 : 4); for (let k = 0; k < n; k++) d.splice(z() * d.length | 0, 1)[0].t = .001 + k * .0001; }
      V.forEach((b, i) => {
        let s = 1; if (b.t > 0) { b.t += dt; const u = b.t; if (u < .25) { b.p.y = b.h.y - u * 4 * .9; } else if (u < .55) { if (!b.leer) { b.leer = true; for (let k = 0; k < 24; k++) neu(b.p.clone().add(new V3(zz(-.8, .8), -1.6, zz(-.8, .8))), 0); } s = 1 - (u - .25) / .3; b.p.y = 3.6; } else if (u < 1.5) { s = 0; b.p.copy(b.h); b.p.y += 6; } else { const w = Math.min(1, (u - 1.5) / .9); s = w; b.p.copy(b.h); b.p.y += 6 * (1 - w) ** 2; if (w >= 1) { b.t = 0; b.leer = false; } } }
        else { b.p.set(b.h.x + Math.sin(uhr * .9 + b.s) * .16, b.h.y + Math.sin(uhr * 1.1 + b.s * 2) * (b.dock ? .05 : .2), b.h.z + Math.cos(uhr * .8 + b.s) * .16); }
        sk.setScalar(Math.max(.001, s)); M4.compose(b.p, q4.identity(), sk); ves.setMatrixAt(i, M4);
      }); ves.instanceMatrix.needsUpdate = true;
      const dichte = Math.round(20 + 24 * Math.max(0, ltp)), gr = 1 + ltp * .16; dorn.scale.set(gr, 1, gr); let offen = 0;
      R.forEach((r, i) => { r.ein += ((i < dichte ? 1 : 0) - r.ein) * Math.min(1, dt * 1.5); r.an = Math.max(0, r.an - dt * 1.6); offen += r.an; e.set(r.x * gr, r.y, r.z * gr); sk.set(r.ein * (1 + r.an * .3) + .001, r.ein + .001, r.ein + .001); q4.setFromAxisAngle(hoch, r.w); M4.compose(e, q4, sk); rez.setMatrixAt(i, M4); rez.setColorAt(i, c.copy(ruhe).lerp(hem ? adHell : auf, Math.min(1, r.an * 1.3))); }); rez.instanceMatrix.needsUpdate = true; rez.instanceColor.needsUpdate = true;
      erfolg += (Math.min(1, offen / 9) - erfolg) * Math.min(1, dt * 5); dornM.uniforms.uG.value = erfolg * .75; dendM.uniforms.uG.value = erfolg * .5; dornM.uniforms.uGF.value.set(hem ? '#6fa0ff' : '#ffdc90'); dendM.uniforms.uGF.value.copy(dornM.uniforms.uGF.value);
      if (z() < dt * (P_.boten.adenosin / 100) * 5) { const a = z() * 6.283; const q = neu(new V3(Math.cos(a) * 30, zz(4, 26), Math.sin(a) * 30), 1); if (q) q.v.set(-Math.cos(a) * .8, zz(-.3, .3), -Math.sin(a) * .8); }
      for (let i = 0; i < TN; i++) {
        const q = tl[i], o = i * 4; if (!q.an) { tc[o + 3] = 0; continue; } q.t += dt; let a = 1;
        if (q.art === 0) {
          if (q.b >= 0) { const r = R[q.b]; q.p.set(r.x * gr, r.y + 1.35, r.z * gr); if (q.t > q.bis) { q.b = -1; q.v.set(zz(-1, 1) + r.x * .08, .5, zz(-1, 1) + r.z * .08); q.weg = true; } }
          else { q.v.x += zz(-1, 1) * dt * 22; q.v.y += zz(-1, 1) * dt * 18; q.v.z += zz(-1, 1) * dt * 22; q.v.multiplyScalar(1 - dt * 1.4); q.p.addScaledVector(q.v, dt * 4.6); if (q.weg) { q.p.x += q.p.x * dt * .5; q.p.z += q.p.z * dt * .5; } if (q.p.y > 2.2 && Math.hypot(q.p.x, q.p.z) < 14) { q.p.y = 2.2; q.v.y = -Math.abs(q.v.y); } if (q.p.y < -1.2 && Math.hypot(q.p.x, q.p.z) < 12.5) { q.p.y = -1.2; q.v.y = Math.abs(q.v.y) * .4; if (!q.weg) for (let k = 0; k < dichte; k++) { const r = R[k]; if (r.an < .3 && Math.hypot(r.x * gr - q.p.x, r.z * gr - q.p.z) < 1.5) { q.b = k; r.an = 1; q.bis = q.t + zz(.5, 1.1); break; } } }
            if (Math.hypot(q.p.x, q.p.z) > 14) { const s = pump[i % 8].position; q.v.addScaledVector(e.copy(s).sub(q.p).normalize(), dt * 9); if (q.p.distanceTo(s) < 1.6) q.an = false; } }
          a = Math.min(1, (4.2 - q.t) * 1.5); if (q.t > 4.2) q.an = false; c.copy(farbe);
        } else if (q.art === 2) { q.p.addScaledVector(q.v, dt * 17); a = Math.max(0, 1 - q.t * 1.7); if (q.t > .6) q.an = false; c.copy(kF); }
        else { q.v.x += zz(-1, 1) * dt * 2; q.v.y += zz(-1, 1) * dt * 2; q.v.z += zz(-1, 1) * dt * 2; if (q.b >= 0) { const g = ad[q.b]; q.p.copy(g.position).addScaledVector(e.copy(g.position).setY(0).normalize(), 1.2); if (q.t > q.bis) { q.b = -1; q.v.copy(e).multiplyScalar(1.2); q.weg = true; } } else { q.p.addScaledVector(q.v, dt * 3.4); const rr = Math.hypot(q.p.x, q.p.z); if (rr < 17.8 && !q.weg) { let best = -1, bd = 5.5; if (!P_.koffein) ad.forEach((g, k) => { const d = g.position.distanceTo(q.p); if (d < bd) { bd = d; best = k; } }); if (best >= 0) { q.b = best; q.bis = q.t + zz(1.5, 3); } else { q.v.x = q.p.x / rr; q.v.z = q.p.z / rr; q.weg = true; } } } a = Math.min(1, q.t * 2, (11 - q.t)); if (q.t > 11) q.an = false; c.copy(adF); }
        tp[i * 3] = q.p.x; tp[i * 3 + 1] = q.p.y; tp[i * 3 + 2] = q.p.z; tc[o] = c.r; tc[o + 1] = c.g; tc[o + 2] = c.b; tc[o + 3] = Math.max(0, a);
      }
      tg.attributes.position.needsUpdate = tg.attributes.aC.needsUpdate = true;
      ad.forEach((g, k) => { const w = P_.koffein ? P_.koffeinStaerke > k / 7 ? 1 : 0 : 0; const s = g.userData.pf.scale.x + (w - g.userData.pf.scale.x) * Math.min(1, dt * 3); g.userData.pf.scale.setScalar(Math.max(.001, s)); });
    }
    const adHell = new T.Color('#9cc4ff'), hoch = new V3(0, 1, 0), sk = new V3();
    const marken = P_ => [['Endknopf der Senderzelle', new V3(-13, 17, 8), 'hier kommt der Impuls an', '#d9925f'], ['Bläschen', new V3(6, 11, 11), 'gefüllt mit ' + P_.stoff, '#d9b3a0'], ['Synaptischer Spalt', new V3(13.5, .4, 6), 'etwa 20 Millionstel Millimeter', '#f2b45c'], [P_.ltp ? 'Rezeptoren, es werden mehr' : 'Rezeptoren', new V3(-8, -2.6, 10), P_.stoff === 'GABA' ? 'bremsen die Zelle' : 'lassen den Strom hinein', '#3f8f7c'], ['Dorn der Empfängerzelle', new V3(9, -12, 7), P_.ltp ? 'wächst beim Üben' : 'nimmt das Signal auf', '#7fa39c'], ['Mitochondrium', new V3(-6, 19, -3), 'liefert Energie', '#d9742e'], [P_.koffein ? 'Koffein blockiert Adenosin' : 'Adenosin-Rezeptor', ad[1].position.clone(), P_.koffein ? 'die Müdigkeit kommt nicht an' : 'macht müde', '#9a78d8'], ['Astrozyt', new V3(-19, .5, 9), 'hält den Spalt sauber', '#8a9a3c']];
    return { szene, schritt, marken, blick: { ziel: new V3(0, 1, 0), dist: 112, th: .32, ph: 1.36 } };
  }
  return { rinde, synapse, STOFF };
})();
