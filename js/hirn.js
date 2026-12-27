/* Die 3D-Szene des ganzen Gehirns. Achsen: x = rechts, y = oben, z = hinten, Einheit Millimeter. */
window.baueHirn = (() => {
  const T = THREE, V3 = T.Vector3;
  const ras = (x, y, z) => new V3(x, z, -y);            // Koordinaten aus der Hirnforschung umrechnen

  /* ---------- Daten auspacken ---------- */
  async function auspacken(fortschritt) {
    const M = window.ANATOMIE_META, bin = atob(window.ANATOMIE_DATEN), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    window.ANATOMIE_DATEN = null;
    fortschritt?.(.5);
    const strom = new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'));
    const buf = await new Response(strom).arrayBuffer();
    fortschritt?.(.7);
    const typ = { i2: Int16Array, u2: Uint16Array, u1: Uint8Array, i1: Int8Array, i4: Int32Array }, D = {};
    for (const [k, [o, n, t]] of Object.entries(M.teile)) D[k] = new typ[t](buf, o, n);
    return { M, D };
  }
  const mm = a => { const f = new Float32Array(a.length); for (let i = 0; i < f.length; i++) f[i] = a[i] / 100; return f; };

  /* ---------- kleine Anatomie, die im Atlas fehlt: Ellipsoide an Lehrbuch-Koordinaten ---------- */
  const KLEIN = {
    hypo: [[4.6, -3, -10], [3.4, 6, 4.4], '#d8a24a', 1], scn: [[2.2, 3, -14.5], [1.7, 1.7, 1.7], '#ffe39a', 1],
    pit: [[0, 2, -30], [6, 4.2, 4], '#d98c6a', 0], pin: [[0, -32, 1], [2.8, 4.4, 2.8], '#b7a4e8', 0],
    lc: [[5, -36, -27], [1.7, 1.9, 5.4], '#5c86e0', 1], nts: [[3.2, -41, -57], [2.1, 2.6, 7.5], '#e0b06a', 1],
  };
  const FARBE = { thal: '#d9a85c', caud: '#6fa7a0', put: '#5e8fb0', pall: '#8fb4c9', nacc: '#e08a5a', hipp: '#6cb58c', amyg: '#c8576a', stem: '#dcb39c', cereb: '#cf9585', vta: '#c96a8c', raphe: '#7cc59a' };
  const AUSSEN = { auge: [32, 50, -33], ohr: [70, -20, -28], haut: [58, 40, -62], koerper: [0, -50, -124] };

  return async function baueHirn(renderer, umgebung, fortschritt, sparsam) {
    const { M, D } = await auspacken(fortschritt);
    const REG = M.regionen, szene = new T.Scene(), koerper = new T.Group();
    szene.add(koerper);
    szene.environment = umgebung;
    const sonne = new T.DirectionalLight('#fff1e2', 2.1); sonne.position.set(-120, 220, -140);
    const fuell = new T.DirectionalLight('#cfe2ff', .55); fuell.position.set(180, 20, 120);
    szene.add(sonne, fuell, new T.AmbientLight('#ffffff', .22));

    const schnitt = new T.Plane(new V3(0, 0, -1), 1e4), klemm = [schnitt];
    const U = {                                            // gemeinsame Uniforms
      uZeit: { value: 0 }, uPuls: { value: 0 }, uMix: { value: 1 }, uLangsam: { value: 0 }, uFalten: { value: 0 },
      uSchnitt: { value: new T.Vector4(0, 0, -1, 1e4) }, uWeite: { value: 1 }, uAkt: { value: null }, uTakt: { value: 6 },
    };

    /* ---------- Aktivität ---------- */
    const N = 128, aktTex = new T.DataTexture(new Float32Array(N), N, 1, T.RedFormat, T.FloatType);
    aktTex.needsUpdate = true; U.uAkt.value = aktTex;
    const KLEINNR = Object.fromEntries([...Object.keys(KLEIN), 'vta', 'raphe'].map((k, i) => [k, 40 + i]));
    const nr = k => { const i = REG.indexOf(k); return i > 0 ? i : KLEINNR[k] ?? 0; };
    const ist = new Float32Array(N), soll = new Float32Array(N), alt = new Float32Array(N);

    /* ---------- Materialhilfen ---------- */
    const GLSL_CLIP = 'uniform vec4 uSchnitt;';
    const CLIP = p => `if(dot(${p},uSchnitt.xyz)+uSchnitt.w<0.) discard;`;
    const RAUSCH = `float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
      float rausch(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
      return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
      mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+1.),f.x),f.y),f.z);}`;
    const GLUT = `vec3 glut(float a){float p=clamp(a,0.,1.);return mix(vec3(.95,.13,.05),vec3(1.,.60,.12),smoothstep(.3,1.,p))*smoothstep(.1,.9,p);}`;

    function gewebe(opt, zusatz) {
      const m = new T.MeshPhysicalMaterial({ roughness: .52, clearcoat: .45, clearcoatRoughness: .32, envMapIntensity: .5, clippingPlanes: klemm, ...opt });
      m.userData.u = zusatz.u || {};
      const schluessel = JSON.stringify([zusatz.vk, zusatz.v, zusatz.vn, zusatz.fk, zusatz.f, zusatz.e, zusatz.n, zusatz.o]);
      m.customProgramCacheKey = () => schluessel;     // sonst teilt three.js einen Shader für alle Gewebe
      m.onBeforeCompile = s => {
        Object.assign(s.uniforms, U, m.userData.u);
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + (zusatz.vk || '') + '\nvarying vec3 vOrt;')
          .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + (zusatz.vn || ''))
          .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (zusatz.v || '') + '\nvOrt=transformed;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vOrt;uniform float uZeit,uLangsam,uTakt;\n' + RAUSCH + GLUT + (zusatz.fk || ''))
          .replace('#include <color_fragment>', '#include <color_fragment>\n' + (zusatz.f || ''))
          .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + (zusatz.n || ''))
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + (zusatz.e || ''))
          .replace('#include <opaque_fragment>', (zusatz.o || '') + '\n#include <opaque_fragment>');
      };
      return m;
    }

    /* ---------- Großhirnrinde ---------- */
    const uGlas = { value: 1 }, rinde = {}, weiss = {}, rindeGlasTief = {};
    const nachbarn = {};
    function glaette(h, ziel, aus) {                      // Regionswerte weich auf die Eckpunkte verteilen
      const r = D['reg_' + h], off = h === 'r' ? 64 : 0, n = r.length, [start, liste] = nachbarn[h];
      let a = new Float32Array(n), b = new Float32Array(n);
      for (let i = 0; i < n; i++) a[i] = ziel[r[i] ? r[i] + off : 0];
      for (let k = 0; k < 5; k++) {
        for (let i = 0; i < n; i++) { let s = a[i] * 2, c = 2; for (let j = start[i]; j < start[i + 1]; j++) { s += a[liste[j]]; c++; } b[i] = s / c; }
        [a, b] = [b, a];
      }
      aus.set(a);
    }
    for (const h of ['l', 'r']) {
      const f = D.f, n = D['reg_' + h].length, grad = new Uint32Array(n + 1);
      for (let i = 0; i < f.length; i++) grad[f[i] + 1] += 2;
      for (let i = 0; i < n; i++) grad[i + 1] += grad[i];
      const pos = grad.slice(), liste = new Uint16Array(f.length * 2);
      for (let i = 0; i < f.length; i += 3) for (let k = 0; k < 3; k++) { const a = f[i + k]; liste[pos[a]++] = f[i + (k + 1) % 3]; liste[pos[a]++] = f[i + (k + 2) % 3]; }
      nachbarn[h] = [grad, liste];
      const geo = s => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(mm(D[s + '_' + h]), 3)); g.setIndex(new T.BufferAttribute(f, 1)); g.computeVertexNormals(); return g; };
      const g = geo('pial'), gi = geo('infl'), gw = geo('white');
      g.setAttribute('aFlach', gi.attributes.position); g.setAttribute('aFlachN', gi.attributes.normal);
      const furche = new T.BufferAttribute(D['sulc_' + h], 1, true);
      const A0 = new T.BufferAttribute(new Float32Array(n), 1), A1 = new T.BufferAttribute(new Float32Array(n), 1);
      for (const x of [g, gw]) { x.setAttribute('aFurche', furche); x.setAttribute('aA', A0); x.setAttribute('aB', A1); }
      const vk = 'attribute float aFurche,aA,aB;attribute vec3 aFlach,aFlachN;uniform float uMix,uFalten,uPuls;varying float vF,vA;';
      const mat = gewebe({ color: '#ffffff', transparent: true }, {   // immer transparent: three.js legt "undurchsichtig" sonst fest in den Shader
       
        u: { uGlas }, vk,
        vn: 'objectNormal=normalize(mix(objectNormal,aFlachN,uFalten));',
        v: 'transformed=mix(transformed,aFlach,uFalten)+objectNormal*uPuls*.22;vF=aFurche;vA=mix(aA,aB,uMix);',
        fk: 'varying float vF,vA;uniform float uGlas,uFalten;',
        f: `float tief=smoothstep(-.35,.75,vF);
          vec3 gew=mix(vec3(.90,.535,.475),vec3(.47,.15,.15),tief*.92);
          float n1=rausch(vOrt*.55),n2=rausch(vOrt*1.3+7.);
          float ader=smoothstep(.055,.0,abs(n1-.5))*.5+smoothstep(.05,.0,abs(n2-.5))*.3;
          gew=mix(gew,vec3(.56,.10,.10),ader*(1.-tief*.6)*(1.-uFalten*.7));
          gew*=.92+.16*rausch(vOrt*.12);
          float ruhig=clamp(-vA,0.,1.);
          gew=mix(gew,vec3(.24,.27,.40)*(1.1-tief*.5),ruhig*.72);
          gew=mix(gew,vec3(.95,.42,.16)*(1.-.5*tief),smoothstep(.15,1.,vA)*.7);
          diffuseColor.rgb=gew;`,
        e: `float w=.5+.5*sin(uZeit*uTakt+rausch(vOrt*.045)*14.);
          float lauf=.5+.5*sin(uZeit*3.2-(vOrt.z+60.)*.045);
          float puls=mix(.78+.32*w,.35+.95*lauf,uLangsam);
          totalEmissiveRadiance+=glut(vA)*puls*(1.-.45*tief)*.62;
          totalEmissiveRadiance+=vec3(.10,.16,.42)*uLangsam*lauf*lauf*.55*(1.-tief*.6);`,
        o: `float rand=pow(1.-abs(dot(normalize(normal),normalize(vViewPosition))),2.);
          if(uGlas<.995){diffuseColor.a=clamp(uGlas*(.35+.65*rand)+rand*.42+smoothstep(.25,.9,vA)*.40*(1.-uGlas),0.,1.);}`,
      });
      const o = new T.Mesh(g, mat); o.userData.reg = 'rinde'; o.userData.h = h; rinde[h] = o; koerper.add(o);
      const vor = gewebe({ transparent: true, colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 }, { vk, vn: 'objectNormal=normalize(mix(objectNormal,aFlachN,uFalten));', v: 'transformed=mix(transformed,aFlach,uFalten)+objectNormal*uPuls*.22;vF=0.;vA=0.;', fk: 'varying float vF,vA;' });
      const ov = new T.Mesh(g, vor); ov.renderOrder = 9; ov.visible = false; rindeGlasTief[h] = ov; koerper.add(ov);
      const wm = gewebe({ color: '#f0e2cc', roughness: .6, clearcoat: .3 }, {
        vk: 'attribute float aFurche,aA,aB;uniform float uMix;varying float vF,vA;', v: 'vF=aFurche;vA=mix(aA,aB,uMix);', fk: 'varying float vF,vA;',
        f: 'float tief=smoothstep(-.35,.75,vF);diffuseColor.rgb=mix(vec3(.93,.85,.72),vec3(.62,.47,.38),tief)*(.94+.1*rausch(vOrt*.4));',
        e: 'totalEmissiveRadiance+=glut(vA)*.28;',
      });
      const w = new T.Mesh(gw, wm); weiss[h] = w; koerper.add(w);
    }
    fortschritt?.(.78);

    /* ---------- Kerne, Kleinhirn, Hirnstamm ---------- */
    const teile = {}, wahl = [];                          // wahl = anklickbar
    const netz = k => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(mm(D['v_' + k]), 3)); g.setIndex(new T.BufferAttribute(D['i_' + k], 1)); g.computeVertexNormals(); return g; };
    const kernMat = (farbe, id, extra = {}) => { const u = { uA: { value: 0 } }; const m = gewebe({ color: farbe, roughness: .5, ...extra.opt }, { u, vk: extra.vk, v: extra.v, fk: 'uniform float uA;' + (extra.fk || ''), n: extra.n, f: `diffuseColor.rgb*=.86+.24*rausch(vOrt*.6);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.22,.26,.38),clamp(-uA,0.,1.)*.6);` + (extra.f || ''), e: `totalEmissiveRadiance+=glut(uA)*(.62+.25*sin(uZeit*uTakt+${id}.));` }); m.userData.akt = id; return m; };
    const kern = (k, seite, geo, farbe, extra) => {
      const id = nr(k) + (seite === 'r' ? 64 : 0), o = new T.Mesh(geo, kernMat(farbe, id, extra));
      o.userData = { reg: k, h: seite }; koerper.add(o); wahl.push(o); (teile[k] ||= []).push(o); return o;
    };
    for (const k of ['thal', 'caud', 'put', 'pall', 'nacc', 'hipp', 'amyg', 'vta']) for (const h of ['l', 'r']) kern(k, h, netz(k + '_' + h), FARBE[k]);
    kern('stem', '', netz('stem'), FARBE.stem);
    kern('raphe', '', netz('raphe'), FARBE.raphe);
    {                                                      // Kleinhirn: Furchen aus dem MRT, darauf die feinen Blätter
      const g = netz('cereb'); g.setAttribute('aO', new T.BufferAttribute(D.ao_cereb, 1, true));
      kern('cereb', '', g, FARBE.cereb, {
        vk: 'attribute float aO;varying float vK;', v: 'vK=aO;', fk: `varying float vK;
          float blatt(vec3 p){vec3 q=p-vec3(0.,-31.,50.);float w=atan(q.y,q.z)*24.+rausch(p*.07)*3.4+abs(q.x)*.035;float fein=smoothstep(.55,.16,fwidth(w));return .5+.5*cos(w*6.2832)*fein;}`,
        f: 'float bl=blatt(vOrt),fu=smoothstep(.66,.44,vK);diffuseColor.rgb*=mix(vec3(.40,.30,.30),vec3(1.12,1.08,1.06),fu)*(.62+.46*bl);',
        n: 'float b0=blatt(vOrt);vec3 gr=vec3(blatt(vOrt+vec3(.12,0.,0.)),blatt(vOrt+vec3(0.,.12,0.)),blatt(vOrt+vec3(0.,0.,.12)))-b0;gr=mat3(viewMatrix)*gr*(.36/.12);normal=normalize(normal-gr+dot(gr,normal)*normal);',
      });
    }
    const kugel = new T.SphereGeometry(1, 24, 18);
    for (const [k, [p, r, farbe, paar]] of Object.entries(KLEIN)) for (const s of paar ? [-1, 1] : [0]) {
      const o = kern(k, s > 0 ? 'r' : s < 0 ? 'l' : '', kugel, farbe); o.position.copy(ras(p[0] * (s || 1), p[1], p[2])); o.scale.set(r[0], r[2], r[1]);
      if (k === 'lc' || k === 'nts') o.rotation.x = .28;
      o.material.userData.u.uA.value = 0;
    }
    { const st = new T.Mesh(new T.CylinderGeometry(1.1, 1.6, 13, 10), kernMat('#d98c6a', nr('pit'))); st.position.copy(ras(0, -.5, -20)); st.rotation.x = -.2; koerper.add(st); teile.pit.push(st); }
    const balken = new T.Mesh(netz('balken'), gewebe({ color: '#f3e6cf', roughness: .6 }, { f: 'diffuseColor.rgb*=.82+.25*rausch(vOrt*vec3(.2,1.6,1.6));' })); balken.userData = { reg: 'balken' }; koerper.add(balken); wahl.push(balken);
    const beiwerk = [['fornix', '#ead9b8'], ['chiasma', '#f0d98a'], ['plexus', '#c9656a']].map(([k, f]) => { const o = new T.Mesh(netz(k), gewebe({ color: f, roughness: .55 }, { f: 'diffuseColor.rgb*=.8+.3*rausch(vOrt*1.2);' })); koerper.add(o); if (k !== 'chiasma') { o.userData.reg = k; wahl.push(o); } return o; });

    /* ---------- Glashüllen: Ventrikel, Hirnhaut, Schädel, Haut ---------- */
    const glas = (farbe, k) => new T.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...U, uF: { value: new T.Color(farbe) }, uK: { value: new T.Vector4(...k) } },
      vertexShader: `attribute float aRand;varying vec3 vN,vP,vO;varying float vR;void main(){vO=position;vR=aRand;vec4 p=modelViewMatrix*vec4(position,1.);vN=normalMatrix*normal;vP=p.xyz;gl_Position=projectionMatrix*p;}`,
      // uK: Grunddeckung, Randdeckung, Randschärfe, Rauschen
      fragmentShader: `uniform vec3 uF;uniform vec4 uK;${GLSL_CLIP}varying vec3 vN,vP,vO;varying float vR;${RAUSCH}
        void main(){${CLIP('vO')}vec3 n=normalize(vN),v=normalize(-vP);float r=pow(1.-abs(dot(n,v)),uK.z);
        float l=.6+.5*max(0.,dot(n,normalize(vec3(-.4,.8,.5))));float s=pow(max(0.,dot(reflect(-v,n),normalize(vec3(-.4,.8,.5)))),40.);
        float t=uK.w>0.?(.75+.5*rausch(vO*.35)*uK.w):1.;
        gl_FragColor=vec4(uF*l*t+s*.35,clamp(uK.x+uK.y*r+s*.25,0.,1.)*vR);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    });
    const huelle = (g, mat, ord, rand) => { const n = g.attributes.position.count; g.setAttribute('aRand', new T.BufferAttribute(rand ? new Float32Array(rand).map(x => x / 255) : new Float32Array(n).fill(1), 1)); const o = new T.Mesh(g, mat); o.renderOrder = ord; koerper.add(o); return o; };
    const vent = huelle(netz('vent'), glas('#58c4d6', [.34, .6, 1.6, 0]), 2.5); vent.userData = { reg: 'vent' }; wahl.push(vent);
    const dura = huelle(netz('dura'), glas('#e8c4b4', [.13, .5, 2.2, .6]), 11);
    const gs = new T.BufferGeometry(); gs.setAttribute('position', new T.BufferAttribute(mm(D.v_schaedel), 3)); gs.setIndex(new T.BufferAttribute(D.i_dura, 1)); gs.computeVertexNormals();
    const schaedel = huelle(gs, glas('#f1e6cf', [.42, .5, 1.6, .9]), 12, D.schaedel_a);
    const haut = huelle(netz('kopf'), glas('#e9b79f', [.05, .62, 2.6, 0]), 13);
    const augen = [-1, 1].map(s => {
      const g = new T.Group(); g.position.copy(ras(s * 32, 50, -33));
      const ball = new T.Mesh(new T.SphereGeometry(11.5, 32, 24), new T.MeshPhysicalMaterial({ color: '#efe4de', roughness: .25, clearcoat: 1 })); g.add(ball);
      const kappe = new T.RingGeometry(.001, 5.6, 40, 10); { const q = kappe.attributes.position; for (let i = 0; i < q.count; i++) q.setZ(i, Math.sqrt(11.62 ** 2 - q.getX(i) ** 2 - q.getY(i) ** 2)); }
      const iris = new T.Mesh(kappe, new T.ShaderMaterial({ vertexShader: 'varying vec2 u;void main(){u=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `varying vec2 u;uniform float uW;void main(){float r=length(u),a=atan(u.y,u.x);if(r>1.)discard;vec3 c=mix(vec3(.12,.24,.30),vec3(.42,.60,.62),.5+.5*sin(a*37.+sin(a*11.)*2.))*(1.15-r*.7);c=mix(c,vec3(.03,.07,.09),smoothstep(.84,1.,r));c=mix(vec3(.01),c,smoothstep(uW,uW+.05,r));c+=smoothstep(.16,.1,length(u-vec2(-.3,.35)))*.9;gl_FragColor=vec4(c,1.);}`, uniforms: { uW: { value: .4 } } }));
      iris.rotation.y = Math.PI; g.add(iris); g.userData.iris = iris; koerper.add(g); return g;
    });
    fortschritt?.(.84);

    /* ---------- Gefäße ---------- */
    function baum(k) {
      const p = mm(D[k + '_p']), r = D[k + '_r'], e = D[k + '_e'], n = r.length, art = D[k + '_k'];
      const kinder = Array.from({ length: n }, () => []), dist = new Float32Array(n);
      for (let i = 0; i < n; i++) if (e[i] >= 0) { kinder[e[i]].push(i); dist[i] = dist[e[i]] + Math.hypot(p[i * 3] - p[e[i] * 3], p[i * 3 + 1] - p[e[i] * 3 + 1], p[i * 3 + 2] - p[e[i] * 3 + 2]); }
      return { p, r, e, n, kinder, dist, art };
    }
    function rohre(b, dick) {
      const P = [], Nn = [], R = [], Di = [], I = [], start = [];
      for (let i = 0; i < b.n; i++) if (b.e[i] < 0) start.push([-1, i]);
      const a = new V3(), t = new V3(), u = new V3(), w = new V3(), up = new V3();
      while (start.length) {
        const [von, erst] = start.pop(), kette = von >= 0 ? [von] : []; let i = erst;
        for (;;) { kette.push(i); const c = b.kinder[i]; if (!c.length) break; c.sort((x, y) => b.r[y] - b.r[x]); for (let j = 1; j < c.length; j++) start.push([i, c[j]]); i = c[0]; }
        if (kette.length < 2) continue;
        const rmax = b.r[kette[1]] / 60, seiten = rmax > 1.4 ? 12 : rmax > .6 ? 8 : 5;
        const roh = kette.map(q => new V3(b.p[q * 3], b.p[q * 3 + 1], b.p[q * 3 + 2])), kurve = new T.CatmullRomCurve3(roh, false, 'centripetal');
        const teil = roh.length < 3 ? 1 : rmax > .3 ? 3 : 2, zahl = (kette.length - 1) * teil + 1, pk = [], rk = [], dk = [];
        for (let s = 0; s < zahl; s++) {
          const x = s / teil, j = Math.min(kette.length - 2, Math.floor(x)), f = x - j, A = kette[j], B = kette[j + 1], ra = j === 0 && von >= 0 ? b.r[B] : b.r[A], rb = j === kette.length - 2 && !b.kinder[B].length && b.r[B] < 40 ? b.r[B] * .3 : b.r[B];
          pk.push(teil === 1 ? roh[s] : kurve.getPoint(x / (kette.length - 1))); rk.push((ra + (rb - ra) * f) / 60 * dick); dk.push(b.dist[A] + (b.dist[B] - b.dist[A]) * f);
        }
        const basis = P.length / 3; up.set(.31, .77, .55);
        for (let s = 0; s < pk.length; s++) {
          t.subVectors(pk[Math.min(s + 1, pk.length - 1)], pk[Math.max(s - 1, 0)]).normalize();
          up.addScaledVector(t, -up.dot(t)); if (up.lengthSq() < 1e-4) up.set(t.y, -t.x, .2); up.normalize();
          u.copy(up); w.crossVectors(t, u);
          const rr = rk[s];
          for (let c = 0; c < seiten; c++) { const f = c / seiten * Math.PI * 2; a.copy(u).multiplyScalar(Math.cos(f)).addScaledVector(w, Math.sin(f)); P.push(pk[s].x, pk[s].y, pk[s].z); Nn.push(a.x, a.y, a.z); R.push(rr); Di.push(dk[s]); }
          if (s) for (let c = 0; c < seiten; c++) { const A = basis + (s - 1) * seiten + c, B = basis + (s - 1) * seiten + (c + 1) % seiten; I.push(A, B, A + seiten, B, B + seiten, A + seiten); }
        }
      }
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(Nn, 3));
      g.setAttribute('aR', new T.Float32BufferAttribute(R, 1)); g.setAttribute('aD', new T.Float32BufferAttribute(Di, 1)); g.setIndex(I);
      return g;
    }
    const gefaessMat = (hell, dunkel, puls) => new T.ShaderMaterial({
      transparent: true, uniforms: { ...U, uH: { value: new T.Color(hell) }, uD: { value: new T.Color(dunkel) }, uP: { value: puls }, uDeck: { value: 1 }, uFl: { value: 0 }, uMinR: U.uMinR ||= { value: 0 }, uSchlag: U.uSchlag ||= { value: 0 } },
      vertexShader: `attribute float aR,aD;uniform float uP,uWeite,uSchlag;varying vec3 vN,vP,vO;varying float vS,vR,vD;
        void main(){vR=aR;vD=aD;float ph=fract(uSchlag-aD*.0011);float s=exp(-pow((ph-.12)*9.,2.))+.35*exp(-pow((ph-.42)*9.,2.));vS=s*uP;
        vec3 p=position+normal*aR*mix(1.,uWeite,.9)*(1.+vS*.24);vO=p;vec4 q=modelViewMatrix*vec4(p,1.);vN=normalMatrix*normal;vP=q.xyz;gl_Position=projectionMatrix*q;}`,
      fragmentShader: `uniform vec3 uH,uD;uniform float uDeck,uFl,uMinR;${GLSL_CLIP}varying vec3 vN,vP,vO;varying float vS,vR,vD;${RAUSCH}
        void main(){${CLIP('vO')}if(vR<uMinR)discard;vec3 n=normalize(vN),v=normalize(-vP);if(dot(n,v)<0.)n=-n;float d=dot(n,v),r=pow(1.-d,1.6);vec3 l=normalize(vec3(-.4,.8,.5));
        float dick=smoothstep(.22,.85,vR),s=pow(max(0.,dot(reflect(-l,n),v)),36.)*dick;vec3 c=mix(mix(uD,uH,.45+.55*dick),uD,r)*(.5+.65*max(0.,dot(n,l)))+s*.5+uH*vS*.35*dick;
        float strom=rausch(vec3((vD-uFl)*.42,vO.x*.5+vO.y*.35,vO.z*.5));c*=.72+.62*smoothstep(.3,.75,strom);
        gl_FragColor=vec4(c,clamp(mix(.82,.36,smoothstep(.4,1.5,vR))+.62*r*dick+s,0.,1.)*uDeck);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    });
    const PT = 96;
    function wege(b, umkehren, filter) {                   // Pfade Wurzel -> Ende als Textur für die Blutkörperchen
      const enden = []; for (let i = 0; i < b.n; i++) if (!b.kinder[i].length && (!filter || filter(b.art[i]))) enden.push(i);
      const tex = new Float32Array(enden.length * PT * 4), lang = new Float32Array(enden.length), gew = new Float32Array(enden.length);
      enden.forEach((q, z) => {
        const k = []; for (let i = q; i >= 0; i = b.e[i]) k.push(i); if (!umkehren) k.reverse();
        const d0 = b.dist[k[0]], L = Math.abs(b.dist[k[k.length - 1]] - d0); lang[z] = Math.max(8, L); gew[z] = lang[z] * (b.r[q] > 72 ? 40 : 1); let j = 0;
        for (let s = 0; s < PT; s++) {
          const ziel = L * s / (PT - 1); while (j < k.length - 2 && Math.abs(b.dist[k[j + 1]] - d0) < ziel) j++;
          const A = k[j], B = k[Math.min(j + 1, k.length - 1)], dA = Math.abs(b.dist[A] - d0), dB = Math.abs(b.dist[B] - d0), f = dB > dA ? Math.min(1, (ziel - dA) / (dB - dA)) : 0, o = (z * PT + s) * 4;
          for (let c = 0; c < 3; c++) tex[o + c] = b.p[A * 3 + c] * (1 - f) + b.p[B * 3 + c] * f; tex[o + 3] = (b.r[A] * (1 - f) + b.r[B] * f) / 60;
        }
      });
      return { tex, lang, gew, zahl: enden.length };
    }
    function teilchen(w, anzahl, o) {
      const t = new T.DataTexture(w.tex, PT, w.zahl, T.RGBAFormat, T.FloatType); t.needsUpdate = true;
      const g = new T.BufferGeometry(), a = new Float32Array(anzahl * 4), l = new Float32Array(anzahl);
      let sum = 0; const kum = Array.from(w.gew || w.lang, x => sum += x);
      for (let i = 0; i < anzahl; i++) { const z = Math.random() * sum; let k = kum.findIndex(x => x >= z); a[i * 4] = k; a[i * 4 + 1] = Math.random(); a[i * 4 + 2] = Math.random() * 6.283; a[i * 4 + 3] = Math.sqrt(Math.random()); l[i] = w.lang[k]; }
      g.setAttribute('position', new T.BufferAttribute(new Float32Array(anzahl * 3), 3)); g.setAttribute('aW', new T.BufferAttribute(a, 4)); g.setAttribute('aL', new T.BufferAttribute(l, 1));
      g.boundingSphere = new T.Sphere(new V3(), 400);
      const m = new T.ShaderMaterial({
        transparent: true, depthWrite: false, blending: o.add ? T.AdditiveBlending : T.NormalBlending,
        uniforms: { ...U, uT: { value: t }, uZ: { value: w.zahl }, uFluss: { value: 0 }, uGr: { value: o.gr }, uF1: { value: new T.Color(o.f1) }, uF2: { value: new T.Color(o.f2) }, uDeck: { value: 1 }, uStreu: { value: o.streu }, uPx: U.uPx ||= { value: 1 }, uMinR: { value: 0 } },
        vertexShader: `attribute vec4 aW;attribute float aL;uniform sampler2D uT;uniform float uZ,uFluss,uGr,uStreu,uPx,uDeck,uWeite,uMinR;varying float vA,vQ;varying vec3 vO;
          vec4 hol(float s){return texelFetch(uT,ivec2(int(s),int(aW.x)),0);}
          void main(){float q=fract(aW.y+uFluss*(.75+.5*(1.-aW.w))/aL);float s=q*${PT - 1}.,f=fract(s);vec4 a=hol(floor(s)),b=hol(min(floor(s)+1.,${PT - 1}.));vec4 p=mix(a,b,f);
          vec3 t=normalize(b.xyz-a.xyz+1e-4),u=normalize(cross(t,vec3(.3,.8,.5))),w=cross(t,u);
          p.xyz+=(u*cos(aW.z)+w*sin(aW.z))*aW.w*p.w*uStreu*uWeite;vO=p.xyz;vQ=q;
          vA=smoothstep(0.,.03,q)*smoothstep(1.,.97,q)*uDeck*step(uMinR,p.w);vec4 m=modelViewMatrix*vec4(p.xyz,1.);gl_Position=projectionMatrix*m;
          gl_PointSize=clamp(uGr*(.42+.58*min(p.w,1.7))*mix(1.,.62,smoothstep(1.2,2.6,p.w))*uPx/-m.z,1.5,34.);}`,
        fragmentShader: `uniform vec3 uF1,uF2;${GLSL_CLIP}varying float vA,vQ;varying vec3 vO;
          void main(){${CLIP('vO')}vec2 u=gl_PointCoord*2.-1.;float r=dot(u,u);if(r>1.||vA<.01)discard;vec3 c=mix(uF1,uF2,vQ);
          ${o.add ? 'gl_FragColor=vec4(c,vA*pow(1.-r,1.5));' : 'c*=.72+.5*(1.-r)+.35*max(0.,-u.y);gl_FragColor=vec4(c,vA*smoothstep(1.,.7,r));'}
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          }`,
      });
      const p = new T.Points(g, m); p.frustumCulled = false; return p;
    }
    const bA = baum('art'), bV = baum('ven'), viel = sparsam ? .5 : 1;
    const art = new T.Mesh(rohre(bA, 1), gefaessMat('#e2352a', '#7c0f14', 1)), ven = new T.Mesh(rohre(bV, 1), gefaessMat('#6a62a8', '#2b2450', .06));
    art.renderOrder = ven.renderOrder = 4; koerper.add(art, ven);
    const blutA = teilchen(wege(bA, false), 14000 * viel | 0, { gr: 1250, f1: '#ff5a40', f2: '#ffa070', streu: .74 });
    const blutV = teilchen(wege(bV, true), 8000 * viel | 0, { gr: 1250, f1: '#c3a8ff', f2: '#9c96ff', streu: .74 });
    const glymph = teilchen(wege(bA, false, k => k < 4), 3200 * viel | 0, { gr: 1700, f1: '#6fe6ff', f2: '#b8f4ff', streu: 2.4, add: true });
    blutA.renderOrder = blutV.renderOrder = 3.5;   // vor der Gefäßwand zeichnen: man sieht sie durch die Wand hindurch
    glymph.renderOrder = 6; koerper.add(blutA, blutV, glymph);
    // Hirnwasser
    const cs = mm(D.csf), cz = cs.length / 3 / 72, cw = { tex: new Float32Array(cz * PT * 4), lang: new Float32Array(cz), zahl: cz };
    for (let z = 0; z < cz; z++) { for (let s = 0; s < PT; s++) { const x = s / (PT - 1) * 71, i = Math.min(70, Math.floor(x)), f = x - i; for (let c = 0; c < 3; c++) cw.tex[(z * PT + s) * 4 + c] = cs[(z * 72 + i) * 3 + c] * (1 - f) + cs[(z * 72 + i + 1) * 3 + c] * f; cw.tex[(z * PT + s) * 4 + 3] = 1.6; } for (let s = 1; s < PT; s++) { const a = (z * PT + s) * 4; cw.lang[z] += Math.hypot(cw.tex[a] - cw.tex[a - 4], cw.tex[a + 1] - cw.tex[a - 3], cw.tex[a + 2] - cw.tex[a - 2]); } }
    const wasser = teilchen(cw, 2600 * viel | 0, { gr: 1500, f1: '#27a9c9', f2: '#6fdcec', streu: 1.1, add: true }); wasser.renderOrder = 3; koerper.add(wasser);
    fortschritt?.(.9);

    /* ---------- Faserbahnen: Farbe = Richtung, wie in der Diffusions-MRT üblich ---------- */
    const fasern = (() => {
      const p = mm(D.fib), n = D.fib_n, S = 3, jede = sparsam ? 2 : 1; let o = 0, nv = 0, ni = 0;
      for (let k = 0; k < n.length; k += jede) { nv += n[k] * S; ni += (n[k] - 1) * S * 6; }
      const P = new Float32Array(nv * 3), Nn = new Float32Array(nv * 3), Q = new Float32Array(nv * 4), Ri = new Float32Array(nv * 3), E = new Float32Array(nv * 2), I = new Uint32Array(ni);
      const cs = [0, 1, 2].map(c => [Math.cos(c / S * 6.2832), Math.sin(c / S * 6.2832)]); let v = 0, j = 0;
      for (let k = 0; k < n.length; k++) {
        const m = n[k], z = o * 3; o += m; if (k % jede) continue;
        const basis = v, ph = Math.random(); let ux = .3, uy = .8, uz = .5, len = 0;
        for (let i = 0; i < m; i++) {
          const q = z + i * 3, q1 = z + Math.min(i + 1, m - 1) * 3, q0 = z + Math.max(0, i - 1) * 3;
          if (i) len += Math.hypot(p[q] - p[q - 3], p[q + 1] - p[q - 2], p[q + 2] - p[q - 1]);
          let tx = p[q1] - p[q0], ty = p[q1 + 1] - p[q0 + 1], tz = p[q1 + 2] - p[q0 + 2], l = Math.hypot(tx, ty, tz) || 1; tx /= l; ty /= l; tz /= l;
          const d = ux * tx + uy * ty + uz * tz; ux -= d * tx; uy -= d * ty; uz -= d * tz; l = Math.hypot(ux, uy, uz) || 1; ux /= l; uy /= l; uz /= l;
          const wx = ty * uz - tz * uy, wy = tz * ux - tx * uz, wz = tx * uy - ty * ux;
          for (let c = 0; c < S; c++, v++) {
            const [C, Si] = cs[c]; P.set([p[q], p[q + 1], p[q + 2]], v * 3); Nn.set([ux * C + wx * Si, uy * C + wy * Si, uz * C + wz * Si], v * 3);
            Q.set([len, ph, D.fib_c[k], i / (m - 1)], v * 4); Ri.set([Math.abs(tx), Math.abs(ty), Math.abs(tz)], v * 3); E[v * 2] = D.fib_e[k * 2]; E[v * 2 + 1] = D.fib_e[k * 2 + 1];
          }
          if (i) for (let c = 0; c < S; c++) { const A = basis + (i - 1) * S + c, B = basis + (i - 1) * S + (c + 1) % S; I[j++] = A; I[j++] = B; I[j++] = A + S; I[j++] = B; I[j++] = B + S; I[j++] = A + S; }
        }
      }
      const g = new T.BufferGeometry(); for (const [k, a, w] of [['position', P, 3], ['normal', Nn, 3], ['aQ', Q, 4], ['aT', Ri, 3], ['aE', E, 2]]) g.setAttribute(k, new T.BufferAttribute(a, w)); g.setIndex(new T.BufferAttribute(I, 1));
      const m = new T.ShaderMaterial({
        transparent: true, uniforms: { ...U, uZeig: { value: 0 }, uSig: { value: 1 }, uNur: { value: -1 }, uAuge: { value: 0 }, uLauf: { value: 0 } },
        vertexShader: `attribute vec4 aQ;attribute vec3 aT;attribute vec2 aE;uniform sampler2D uAkt;uniform float uZeig,uLauf,uNur;varying vec3 vN,vP,vO,vC;varying float vG,vNur,vK;
          void main(){vK=aQ.z;float a=max(texelFetch(uAkt,ivec2(int(aE.x),0),0).r,texelFetch(uAkt,ivec2(int(aE.y),0),0).r);
          float ph=fract(uLauf*.9+aQ.y*7.-aQ.x*.0085);vG=smoothstep(.86,.97,ph)*smoothstep(1.,.985,ph)*smoothstep(.2,.8,a);
          vNur=uNur<0.||abs(aQ.z-uNur)<.5?1.:0.;
          vec3 p=position+normal*(.17+(.12+.3*uZeig)*vG+.05*uZeig)*(.35+.65*smoothstep(0.,.12,aQ.w)*smoothstep(1.,.88,aQ.w));vO=p;vec4 q=modelViewMatrix*vec4(p,1.);vP=q.xyz;vN=normalMatrix*normal;gl_Position=projectionMatrix*q;
          vC=mix(vec3(.30),vec3(1.),pow(aT.xzy,vec3(1.5)))*vec3(1.,.86,1.08);vC=mix(vec3(dot(vC,vec3(.33))),vC,1.25);}`,
        fragmentShader: `uniform float uZeig,uSig,uAuge;${GLSL_CLIP}varying vec3 vN,vP,vO,vC;varying float vG,vNur,vK;
          void main(){${CLIP('vO')}if(uAuge<.5&&vK>5.5&&vK<6.5&&vO.z<-13.)discard;vec3 n=normalize(vN),v=normalize(-vP);if(dot(n,v)<0.)n=-n;float l=.42+.7*max(0.,dot(n,normalize(vec3(-.4,.8,.5))));
          float g=vG*uSig*vNur;float a=max(uZeig*.95*vNur,g);if(a<.02)discard;vec3 c=mix(vC*l,vec3(1.,.93,.66)*1.25,g);gl_FragColor=vec4(c,a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          }`,
      });
      const o2 = new T.Mesh(g, m); o2.renderOrder = 3; koerper.add(o2); return o2;
    })();

    /* ---------- Schnittfläche ---------- */
    const [nx, ny, nz] = M.volN, px = nx * ny * nz, rgba = new Uint8Array(px * 4);
    for (let i = 0; i < px; i++) { rgba[i * 4] = D.vol_R[i]; rgba[i * 4 + 1] = D.vol_G[i]; rgba[i * 4 + 2] = D.vol_B[i]; rgba[i * 4 + 3] = D.vol_A[i]; }
    const vol = new T.Data3DTexture(rgba, nx, ny, nz); vol.minFilter = vol.magFilter = T.LinearFilter; vol.unpackAlignment = 1; vol.needsUpdate = true;
    const [ix, iy, iz] = M.idN, aktVol = [0, 1].map(() => { const t = new T.Data3DTexture(new Uint8Array(ix * iy * iz).fill(128), ix, iy, iz); t.format = T.RedFormat; t.minFilter = t.magFilter = T.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t; });
    const flaeche = new T.Mesh(new T.PlaneGeometry(190, 190), new T.ShaderMaterial({
      side: T.DoubleSide, uniforms: { ...U, uV: { value: vol }, uA0: { value: aktVol[0] }, uA1: { value: aktVol[1] }, uLo: { value: new V3(...M.volLo) }, uN: { value: new V3(nx, ny, nz) }, uLoI: { value: new V3(...M.idLo) }, uNI: { value: new V3(ix, iy, iz) }, uHemi: { value: 0 } },
      vertexShader: 'varying vec3 vO,vN;void main(){vec4 p=modelMatrix*vec4(position,1.);vO=p.xyz;vN=normalMatrix*normal;gl_Position=projectionMatrix*viewMatrix*p;}',
      fragmentShader: `precision highp sampler3D;uniform sampler3D uV,uA0,uA1;uniform vec3 uLo,uN,uLoI,uNI;uniform float uMix,uZeit,uHemi;varying vec3 vO,vN;${RAUSCH}${GLUT}
        void main(){vec3 r=vec3(vO.x,-vO.z,vO.y);if(uHemi*r.x<-1.5&&uHemi!=0.)discard;vec4 t=texture(uV,((r-uLo)/${M.volSchritt.toFixed(2)}+.5)/uN);
        float rand=smoothstep(.44,.52,t.r),w=smoothstep(.36,.62,t.g),wa=smoothstep(.36,.5,t.a);if(max(rand,wa)<.5)discard;
        vec3 g=vec3(.70,.40,.36),ws=vec3(.93,.85,.73);vec3 c=mix(g,ws,w)*(.62+.42*t.b);
        c*=.95+.1*rausch(r*1.4);float ad=smoothstep(.03,0.,abs(rausch(r*.42)-.5))*w;c=mix(c,vec3(.62,.16,.14),ad*.35);
        vec3 k=((r-uLoI)/${M.idSchritt.toFixed(1)}+.5)/uNI;float a=mix(texture(uA0,k).r,texture(uA1,k).r,uMix)*2.-1.004;
        c+=glut(a*1.15)*(1.-w*.78)*.75*(.85+.15*sin(uZeit*5.));c=mix(c,vec3(.22,.25,.38),clamp(-a,0.,1.)*.45*(1.-w));
        c=mix(c,vec3(.10,.42,.50),wa);gl_FragColor=vec4(c*.92,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }`,
    })); flaeche.visible = false; szene.add(flaeche);
    fortschritt?.(.96);

    /* ---------- Orte der Regionen ---------- */
    const orte = {};
    for (const h of ['l', 'r']) {
      const p = rinde[h].geometry.attributes.position.array, no = rinde[h].geometry.attributes.normal.array, r = D['reg_' + h], S = {};
      for (let i = 0; i < r.length; i++) if (r[i]) { const s = S[r[i]] ||= [0, 0, 0, 0]; s[0] += p[i * 3]; s[1] += p[i * 3 + 1]; s[2] += p[i * 3 + 2]; s[3]++; }
      for (const k in S) { const s = S[k], c = new V3(s[0] / s[3], s[1] / s[3], s[2] / s[3]); let best = 0, bd = 1e9; const n = new V3(); for (let i = 0; i < r.length; i++) if (r[i] == k) { const d = (p[i * 3] - c.x) ** 2 + (p[i * 3 + 1] - c.y) ** 2 + (p[i * 3 + 2] - c.z) ** 2 - Math.abs(D['sulc_' + h][i] < -20 ? 60 : 0); if (d < bd) { bd = d; best = i; } if (d < 300) n.add(new V3(no[i * 3], no[i * 3 + 1], no[i * 3 + 2])); }
        orte[REG[k] + '_' + h] = { p: new V3(p[best * 3], p[best * 3 + 1], p[best * 3 + 2]), n: n.normalize(), rinde: 1 }; }
    }
    for (const [k, l] of Object.entries(teile)) for (const o of l) { if (o.userData.reg !== k) continue; o.geometry.computeBoundingBox(); const c = o.geometry.boundingBox.getCenter(new V3()); if (o.geometry === kugel) c.copy(o.position); orte[k + (o.userData.h ? '_' + o.userData.h : '')] = { p: c }; }
    for (const [k, a] of Object.entries(AUSSEN)) { if (k === 'koerper') orte[k] = { p: ras(...a) }; else for (const h of ['l', 'r']) orte[k + '_' + h] = { p: ras(a[0] * (h === 'l' ? -1 : 1), a[1], a[2]), aussen: 1 }; }
    orte.vent = { p: ras(0, -10, 10) }; orte.balken = { p: ras(0, -5, 25) };
    orte.stem.p = ras(0, -28, -32); orte.cereb.p = ras(24, -72, -36);
    const ort = (k, h) => orte[k + '_' + h] || orte[k];

    /* ---------- Signalwege der Erklärschritte ---------- */
    const wegGruppe = new T.Group(); koerper.add(wegGruppe);
    const wegMat = new T.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, uniforms: { uLauf: fasern.material.uniforms.uLauf, uF: { value: new T.Color('#fff') } },
      vertexShader: 'varying vec2 u;varying vec3 vN,vP;attribute float aLg;varying float vL;void main(){u=uv;vL=aLg;vec4 p=modelViewMatrix*vec4(position,1.);vP=p.xyz;vN=normalMatrix*normal;gl_Position=projectionMatrix*p;}',
      fragmentShader: `uniform float uLauf;uniform vec3 uF;varying vec2 u;varying vec3 vN,vP;varying float vL;void main(){float s=u.x*vL;float ph=fract(s/26.-uLauf*1.5);float g=smoothstep(.0,.75,ph)*smoothstep(1.,.9,ph);
        float e=smoothstep(0.,.05,u.x)*smoothstep(1.,.97,u.x);float d=abs(dot(normalize(vN),normalize(vP)));gl_FragColor=vec4(mix(uF,vec3(1.),g*.7),(.22+.78*g)*e*(.4+.6*d));
        #include <colorspace_fragment>
        }`,
    });
    function wege3d(liste, seite) {
      for (const c of [...wegGruppe.children]) { c.geometry.dispose(); wegGruppe.remove(c); }
      for (const [von, nach] of liste || []) {
        const a = ort(von, seite), b = ort(nach, seite); if (!a || !b) { console.warn('Weg?', von, nach); continue; }
        const pts = [a.p.clone()];
        if (von === 'koerper' || nach === 'koerper') { const s = seite === 'l' ? 1 : -1, r = [ras(s * 3, -46, -92), ras(s * 1, -34, -58), ras(-s * 6, -20, -30), ras(-s * 13, -16, -8)]; const o = von === 'koerper' ? b : a; const tief = o.p.y < -12 ? 2 : 4; const z = r.slice(0, tief); if (o.rinde) z.push(ras(-s * 24, -14, 22)); pts.push(...(von === 'koerper' ? z : z.reverse())); }
        else { const m = a.p.clone().lerp(b.p, .5), d = a.p.distanceTo(b.p); const innen = new V3((seite === 'l' ? -1 : 1) * 20, 14, 18); if (a.rinde || b.rinde) m.lerp(innen, Math.min(.55, .2 + d * .003)); else m.y += d * .16; pts.push(m); }
        pts.push(b.p.clone());
        const k = new T.CatmullRomCurve3(pts, false, 'centripetal'), g = new T.TubeGeometry(k, 60, 1.15, 8), L = k.getLength();
        g.setAttribute('aLg', new T.BufferAttribute(new Float32Array(g.attributes.position.count).fill(L), 1));
        const o = new T.Mesh(g, wegMat); o.renderOrder = 20; wegGruppe.add(o);
      }
    }

    /* ---------- Zustand ---------- */
    let blendZeit = 1;
    function setzeAktivitaet(akt) {                        // akt: {region: Zahl | {l, r}}
      alt.set(ist); const m = U.uMix.value;
      for (const h of ['l', 'r']) { const g = rinde[h].geometry, a = g.attributes.aA.array, b = g.attributes.aB.array; for (let i = 0; i < a.length; i++) a[i] += (b[i] - a[i]) * m; g.attributes.aA.needsUpdate = true; }
      { const a = aktVol[0].image.data, b = aktVol[1].image.data; for (let i = 0; i < a.length; i++) a[i] += (b[i] - a[i]) * m; aktVol[0].needsUpdate = true; }
      soll.fill(0);
      for (const [k, v] of Object.entries(akt)) { const i = nr(k); if (!i) continue; soll[i] = typeof v === 'number' ? v : v.l; soll[i + 64] = typeof v === 'number' ? v : v.r; }
      for (const h of ['l', 'r']) { const b = rinde[h].geometry.attributes.aB; glaette(h, soll, b.array); b.needsUpdate = true; }
      const b = aktVol[1].image.data; for (let i = 0; i < b.length; i++) b[i] = 128 + soll[D.ids[i]] * 127; aktVol[1].needsUpdate = true;
      blendZeit = 0; U.uMix.value = 0;
    }
    const S = { schale: 3, rindeA: 1, art: true, ven: true, wasser: false, fasern: false, signale: true, hemi: 0, achse: null, lage: 0, falten: 0, tiefSchritt: false };
    let glasIst = 1, faltIst = 0, zeigIst = 0;
    function sichtbar() {
      const s = S.schale, r = s <= 3;
      U.uMinR.value = blutA.material.uniforms.uMinR.value = blutV.material.uniforms.uMinR.value = s === 5 ? 1.5 : s === 6 ? 1.15 : s === 4 ? .5 : S.nurGross ? .85 : glasIst < .6 && !S.alleGefaesse ? .42 : 0;
      haut.visible = s === 0; augen.forEach(a => a.visible = s <= 1); schaedel.visible = s === 1; dura.visible = s === 2;
      for (const h of ['l', 'r']) { const da = S.hemi === 0 || (S.hemi < 0) === (h === 'l'); rinde[h].visible = r && da; weiss[h].visible = s === 4 && da; }
      const falt = S.falten > .02;
      art.visible = blutA.visible = S.art && !falt; ven.visible = blutV.visible = S.ven && !falt;
      wasser.visible = S.wasser && !falt; vent.visible = (S.wasser || s >= 5 || glasIst < .9 || S.achse) && !falt;
      for (const l of Object.values(teile)) for (const o of l) { const seite = o.userData.h; o.visible = !falt && (S.hemi === 0 || !seite || (S.hemi < 0) === (seite === 'l')); }
      balken.visible = !falt && s !== 5; beiwerk.forEach(o => o.visible = !falt);
      fasern.visible = !falt; fasern.material.uniforms.uAuge.value = s <= 1 ? 1 : 0;
      flaeche.visible = !!S.achse && s <= 4 && !falt;
      flaeche.material.uniforms.uHemi.value = S.hemi;
      for (const k of ['cereb']) teile[k].forEach(o => o.visible = o.visible && s <= 4 );
    }
    const kamRicht = new V3();
    function schneide(kamera) {
      if (!S.achse) { schnitt.constant = 1e4; schnitt.normal.set(0, 0, -1); }
      else {
        kamRicht.copy(kamera.position); const a = S.achse, k = { x: 'x', y: 'z', z: 'y' }[a]; // Anatomie-Achse -> three
        let v = Math.sign(kamRicht[k]) || 1; if (a === 'z') v = kamRicht.y > -40 ? 1 : -1;
        const lage = a === 'y' ? -S.lage : S.lage;
        schnitt.normal.set(0, 0, 0); schnitt.normal[k] = -v; schnitt.constant = v * lage + .02;
        flaeche.position.set(0, 0, 0); flaeche.position[k] = lage; if (a !== 'z') flaeche.position.y = 5; if (a !== 'y') flaeche.position.z = 18;
        flaeche.rotation.set(a === 'z' ? -Math.PI / 2 : 0, a === 'x' ? Math.PI / 2 : 0, 0);
      }
      U.uSchnitt.value.set(schnitt.normal.x, schnitt.normal.y, schnitt.normal.z, schnitt.constant);
    }
    const ruhigerBlick = { x: 0, y: 0, t: 0 };
    let sekunde = 0;
    function schritt(dt, P, kamera) {                      // P: Körperwerte und Phasen
      sekunde += dt; U.uZeit.value += dt; U.uTakt.value = P.takt; U.uSchlag.value = P.schlag; U.uWeite.value = P.weite; U.uLangsam.value += (P.langsam - U.uLangsam.value) * Math.min(1, dt * 1.5);
      const ph = P.schlag % 1; U.uPuls.value = Math.exp(-(((ph - .2) * 7) ** 2));
      if (blendZeit < 1) { blendZeit = Math.min(1, blendZeit + dt / 1.1); const e = blendZeit * blendZeit * (3 - 2 * blendZeit); U.uMix.value = e; for (let i = 0; i < N; i++) ist[i] = alt[i] + (soll[i] - alt[i]) * e; aktTex.image.data.set(ist); aktTex.needsUpdate = true; }
      for (const l of Object.values(teile)) for (const o of l) { const m = o.material, i = m.userData.akt; m.userData.u.uA.value = o.userData.h || i >= 64 ? ist[i] : Math.max(ist[i], ist[i + 64]); }
      const schwall = .55 + .9 * U.uPuls.value;
      blutA.material.uniforms.uFluss.value += dt * 46 * P.fluss * schwall; blutV.material.uniforms.uFluss.value += dt * 30 * P.fluss;
      art.material.uniforms.uFl.value = blutA.material.uniforms.uFluss.value; ven.material.uniforms.uFl.value = -blutV.material.uniforms.uFluss.value;
      glymph.material.uniforms.uFluss.value += dt * 16 * (1 + P.langsam * .8 * Math.sin(sekunde * 1.1)); glymph.material.uniforms.uDeck.value += ((P.gly > .35 && S.wasser ? P.gly * .8 : 0) - glymph.material.uniforms.uDeck.value) * Math.min(1, dt * 2); glymph.visible = glymph.material.uniforms.uDeck.value > .02 && S.falten < .02;
      wasser.material.uniforms.uFluss.value += dt * (9 + 22 * P.langsam * Math.max(0, Math.sin(sekunde * 1.1)) + 5 * U.uPuls.value);
      fasern.material.uniforms.uLauf.value += dt * .32 * P.tempo;
      const glasZiel = S.tiefSchritt ? .1 : S.rindeA; glasIst += (glasZiel - glasIst) * Math.min(1, dt * 4); if (Math.abs(glasZiel - glasIst) < .004) glasIst = glasZiel; uGlas.value = glasIst;
      faltIst += (S.falten - faltIst) * Math.min(1, dt * 3); U.uFalten.value = faltIst;
      zeigIst += ((S.fasern || S.schale === 5 ? 1 : 0) - zeigIst) * Math.min(1, dt * 4); fasern.material.uniforms.uZeig.value = zeigIst; fasern.material.uniforms.uNur.value = S.nurFaser ?? -1; fasern.material.depthWrite = zeigIst > .5; fasern.material.uniforms.uSig.value = S.signale && S.schale !== 6 ? (zeigIst > .5 ? 1 : .55) : 0;
      const g = glasIst < .995;
      for (const h of ['l', 'r']) { const o = rinde[h]; o.renderOrder = g ? 10 : 0; o.material.depthWrite = !g; rindeGlasTief[h].visible = g && o.visible; }
      sichtbar(); schneide(kamera);
      const k = 1 + U.uPuls.value * .0016; koerper.scale.setScalar(k);
      // Augen: im Traumschlaf zucken sie
      ruhigerBlick.t -= dt; if (ruhigerBlick.t < 0) { ruhigerBlick.t = P.rem ? .12 + Math.random() * .4 : 1.2 + Math.random() * 3; const w = P.rem ? .55 : P.zu ? 0 : .14; ruhigerBlick.x = (Math.random() - .5) * 2 * w; ruhigerBlick.y = (Math.random() - .5) * w; }
      for (const a of augen) { a.rotation.y += (ruhigerBlick.x - a.rotation.y) * Math.min(1, dt * 18); a.rotation.x += (ruhigerBlick.y - a.rotation.x) * Math.min(1, dt * 18); a.userData.iris.material.uniforms.uW.value += (P.pupille - a.userData.iris.material.uniforms.uW.value) * Math.min(1, dt * 2); }
    }

    /* ---------- Anklicken ---------- */
    const strahl = new T.Raycaster();
    function treffer(ndc, kamera) {
      strahl.setFromCamera(ndc, kamera); const gut = x => S.achse ? schnitt.distanceToPoint(x.point) > -.01 : true;
      const innen = strahl.intersectObjects(wahl.filter(o => o.visible), false).filter(gut)[0];
      const rh = S.falten > .1 ? null : strahl.intersectObjects([rinde.l, rinde.r].filter(o => o.visible), false).filter(gut)[0];
      let fl = null; if (flaeche.visible) fl = strahl.intersectObject(flaeche)[0];
      if (fl) { const r = [fl.point.x, -fl.point.z, fl.point.y], q = r.map((v, i) => Math.round((v - M.idLo[i]) / M.idSchritt)), id = q.every((v, i) => v >= 0 && v < M.idN[i]) ? D.ids[q[0] + ix * (q[1] + iy * q[2])] : 0; if (id && (!rh || fl.distance < rh.distance) && (!innen || fl.distance < innen.distance)) return { reg: REG[id % 64], h: id >= 64 ? 'r' : 'l', p: fl.point }; }
      if (innen && (glasIst < .6 || !rh || innen.distance < rh.distance)) return { reg: innen.object.userData.reg, h: innen.object.userData.h || (innen.point.x > 0 ? 'r' : 'l'), p: innen.point };
      if (rh) { const h = rh.object.userData.h, id = D['reg_' + h][rh.face.a]; if (id) return { reg: REG[id], h, p: rh.point }; return { reg: 'balken', h, p: rh.point }; }
      return null;
    }
    let hoch = 0; for (let i = 0; i < bV.n; i++) if (Math.abs(bV.p[i * 3]) < 1 && bV.r[i] > 72 && bV.p[i * 3 + 1] > bV.p[hoch * 3 + 1]) hoch = i;
    const sinus = new V3(bV.p[hoch * 3], bV.p[hoch * 3 + 1], bV.p[hoch * 3 + 2]);
    return { szene, S, schritt, sinus, abstand: p => schnitt.distanceToPoint(p), setzeAktivitaet, wege3d, ort, treffer, wegMat, wert: (k, h) => { const i = nr(k); return Math.max(ist[i + (h === 'r' ? 64 : 0)], h ? -9 : ist[i + 64]); }, sollwert: (k, h) => soll[nr(k) + (h === 'r' ? 64 : 0)], istRinde: k => REG.indexOf(k) > 0 && REG.indexOf(k) < 20, glas: () => glasIst, _: { art, ven, blutA, fasern, U } };
  };
})();
