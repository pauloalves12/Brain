"""Schritt 2: Gefäße, Hirnwasserwege und Faserbahnen berechnen, alles nach data/anatomie.js packen.

Aufruf:  python tools/anatomie_netze.py <Arbeitsordner> data/anatomie.js

Die Gefäßbäume sind keine Messdaten: Stämme folgen Lehrbuch-Koordinaten, die Äste sind
kürzeste Wege auf der echten Hirnoberfläche (bevorzugt entlang der Furchen).
"""
import base64
import gzip
import json
import sys

import numpy as np
from scipy.sparse import coo_matrix, csr_matrix
from scipy.sparse import hstack as sp_hstack
from scipy.sparse import vstack as sp_vstack
from scipy.sparse.csgraph import dijkstra
from scipy.spatial import cKDTree

W, OUT = sys.argv[1], sys.argv[2]
M = dict(np.load(W + '/mesh.npz'))
V = np.load(W + '/vol.npz')
rng = np.random.default_rng(7)
A = np.array


def normals(v, f):
    n = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    o = np.zeros_like(v)
    for k in range(3):
        np.add.at(o, f[:, k], n)
    o /= np.linalg.norm(o, axis=1, keepdims=True) + 1e-9
    c = v - v.mean(0)
    return o if (o * c).sum() > 0 else -o


def graph(v, f, weight):
    e = np.unique(np.sort(np.r_[f[:, :2], f[:, 1:], f[:, [2, 0]]], axis=1), axis=0)
    w = np.linalg.norm(v[e[:, 0]] - v[e[:, 1]], axis=1) * (weight[e[:, 0]] + weight[e[:, 1]]) / 2
    return coo_matrix((np.r_[w, w], (np.r_[e[:, 0], e[:, 1]], np.r_[e[:, 1], e[:, 0]])), (len(v),) * 2).tocsr()


# ---------------------------------------------------------------- Regionen der Rinde
KURZ = dict(caudalanteriorcingulate='cac', caudalmiddlefrontal='cmf', inferiortemporal='it', isthmuscingulate='isthmus',
            lateraloccipital='latocc', lateralorbitofrontal='lof', medialorbitofrontal='mof', middletemporal='mt',
            parahippocampal='parahip', parsopercularis='pop', parsorbitalis='porb', parstriangularis='ptri',
            pericalcarine='pericalc', posteriorcingulate='pcc', rostralanteriorcingulate='rac', rostralmiddlefrontal='rmf',
            superiorfrontal='sf', superiorparietal='spl', superiortemporal='st', supramarginal='smg', frontalpole='fp',
            temporalpole='tp', transversetemporal='tt', unknown='', corpuscallosum='')
NM = {h: A([KURZ.get(n, n) for n in M['dk_' + h]]) for h in 'lr'}
REG = ['', 'dlpfc', 'mpfc', 'ofc', 'sma', 'broca', 'motor', 'sens', 'spl', 'ipl', 'prec', 'acc', 'ins', 'aud', 'wern',
       'temp', 'fus', 'mtl', 'v1', 'vis', 'thal', 'caud', 'put', 'pall', 'nacc', 'hipp', 'amyg', 'stem', 'cereb']
R = {n: i for i, n in enumerate(REG)}
SIMPLE = dict(bankssts='wern', cac='acc', rac='acc', cmf='sma', cuneus='vis', entorhinal='mtl', fusiform='fus',
              inferiorparietal='ipl', it='temp', isthmus='prec', latocc='vis', lof='ofc', lingual='vis', mof='ofc',
              mt='temp', parahip='mtl', pop='broca', porb='ofc', ptri='broca', pericalc='v1', postcentral='sens',
              pcc='prec', precentral='motor', precuneus='prec', rmf='dlpfc', spl='spl', smg='ipl', fp='mpfc',
              tp='temp', tt='aud', insula='ins')


def region(name, p):
    if name == 'sf':
        return 'sma' if p[1] < 14 else ('mpfc' if abs(p[0]) < 13 else 'dlpfc')
    if name == 'st':
        return 'wern' if p[1] < -32 else ('aud' if p[1] < 0 else 'temp')
    if name == 'paracentral':
        return 'motor' if p[1] > -30 else 'sens'
    return SIMPLE.get(name, '')


reg = {}
for h in 'lr':
    reg[h] = A([R[region(l, p)] for l, p in zip(NM[h], M['pial_' + h])], np.uint8)
    # Medialwand (unbeschriftet) bleibt 0

# ---------------------------------------------------------------- Bäume
nodes = dict(art=[], ven=[])      # je Knoten: x, y, z, Radius, Elternindex, Gebiet
KIND = dict(mca=0, aca=1, pca=2, kh=3, stamm=4, tief=5, sinus=0, rinde=1)


def add(tree, p, r, parent, kind):
    nodes[tree].append([*p, r, parent, KIND[kind]])
    return len(nodes[tree]) - 1


def smooth(p, n=60, k=3):
    """Catmull-Rom-ähnliche Glättung eines Linienzugs."""
    p = A(p, float)
    t = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    q = np.stack([np.interp(np.linspace(0, t[-1], n), t, p[:, i]) for i in range(3)], 1)
    for _ in range(k * n // 12):
        q[1:-1] = (q[:-2] + 2 * q[1:-1] + q[2:]) / 4
    return q


def trunk(tree, pts, r0, r1, parent, kind, step=3.):
    L = np.linalg.norm(np.diff(A(pts, float), axis=0), axis=1).sum()
    q = smooth(pts, max(6, int(L / step)))
    if parent >= 0:
        q = q[1:]
    for i, p in enumerate(q):
        parent = add(tree, p, r0 + (r1 - r0) * i / (len(q) - 1), parent, kind)
    return parent


def sample(cand, v, gap):
    """Zielpunkte mit Mindestabstand auswählen."""
    cand = rng.permutation(cand)
    got = []
    for c in cand:
        if not got or np.min(np.linalg.norm(v[got] - v[c], axis=1)) > gap:
            got.append(c)
    return A(got)


def grow(tree, v, nrm, g, roots, targets, kind, rmax, rmin=.19, lift=.12, stufen=(34, 19, 11, 0)):
    """Kürzeste-Wege-Baum. roots: {Vertex: Knotenindex des Stammendes}"""
    # In Stufen wachsen: erst wenige lange Äste, dann Seitenäste, dann feine Zweige. Jede Stufe hängt
    # sich an den schon vorhandenen Baum; ZUG < 1 bevorzugt gemeinsame Wege statt paralleler Leitungen.
    ZUG = .42
    rv = A(list(roots))
    n0 = len(v)
    d, pred = np.full(n0, np.inf), np.full(n0, -1)
    d[rv] = 0
    drin = np.zeros(n0, bool)
    drin[rv] = True
    rest = list(targets)
    for gap in stufen:
        stufe = sample(rest, v, gap) if gap else A(rest)
        t = np.where(drin)[0]
        vg = sp_vstack([sp_hstack([g, csr_matrix((n0, 1))]), csr_matrix((d[t] * ZUG + 1e-6, (np.zeros(len(t), int), t)), (1, n0 + 1))]).tocsr()
        _, pr = dijkstra(vg, indices=n0, return_predecessors=True)
        for z in stufe:
            weg, n = [], z
            while n != n0 and n >= 0 and not drin[n]:
                weg.append(n)
                n = pr[n]
            for q in weg[::-1]:
                pred[q] = n
                d[q] = d[n] + np.linalg.norm(v[q] - v[n])
                drin[q] = True
                n = q
        s_ = set(stufe.tolist())
        rest = [z for z in rest if z not in s_]
    cnt = np.zeros(n0)
    for t in targets:
        n = t
        while n >= 0:
            cnt[n] += 1
            n = pred[n]
    used = np.where(cnt > 0)[0]
    pos = v.copy()
    kids = {}
    for n in used:
        if pred[n] >= 0:
            kids.setdefault(pred[n], []).append(n)
    N = max(1, cnt[rv].max())
    rad = rmin + (rmax - rmin) * (np.maximum(cnt, 1) / N) ** .5
    for _ in range(14):
        new = pos.copy()
        for n in used:
            if pred[n] >= 0 and n in kids:
                k = max(kids[n], key=lambda q: cnt[q])
                new[n] = pos[n] * .4 + (pos[pred[n]] + pos[k]) * .3
        pos = new
    gapn = ((pos - v) * nrm).sum(1)
    pos = pos + nrm * (np.maximum(0, rad * .8 + lift - gapn))[:, None]
    idx, lauf = {}, {}
    for n in used[np.argsort(d[used])]:
        if pred[n] < 0:
            idx[n], lauf[n] = add(tree, pos[n], rad[n], roots[n], kind), 0
            continue
        lauf[n] = lauf[pred[n]] + 1
        einzeln = len(kids.get(n, [])) == 1
        weit = np.linalg.norm(pos[n] - A(nodes[tree][idx[pred[n]]][:3])) > 2.7
        if einzeln and not weit:
            idx[n] = idx[pred[n]]
        else:
            idx[n] = add(tree, pos[n], rad[n], idx[pred[n]], kind)
    return idx


near = lambda v, p: int(np.argmin(((v - A(p)) ** 2).sum(1)))

# Vertebralarterien -> Basilaris -> Circulus arteriosus Willisii
bas0 = {}
bas = None
for s in (-1, 1):
    e = trunk('art', [(s * 17, -52, -125), (s * 18, -52, -104), (s * 15, -50, -88), (s * 9, -38, -74), (s * 1.2, -22, -58)],
              1.9, 1.7, -1, 'stamm')
    if s == -1:
        bas = trunk('art', [nodes['art'][e][:3], (0, -12, -48), (0, -9, -36), (0, -11, -24), (0, -14, -17)], 2.0, 1.8, e, 'stamm')
        basmid = bas - 4
    else:
        # zweite Vertebralis mündet in den Anfang der Basilaris
        va2 = e
icat = {}
for s in (-1, 1):
    icat[s] = trunk('art', [(s * 30, -22, -125), (s * 29, -20, -100), (s * 27, -18, -78), (s * 25, -15, -58), (s * 25, -10, -47),
                            (s * 17, -4, -42), (s * 13, 3, -38), (s * 13, 9, -33), (s * 14, 8, -26), (s * 14, 3, -20), (s * 16, 3, -16)],
                    2.4, 1.9, -1, 'stamm')

ge, targ = {}, {}
for h, s in (('l', -1), ('r', 1)):
    v, f = M['pial_' + h], M['f_' + h]
    n = normals(v, f)
    sulc = np.clip(M['sulc_' + h] / 1.2, -1, 1)
    noise = rng.random(len(v))
    g = graph(v, f, 1.15 - .42 * sulc + .5 * noise)
    nm = NM[h]
    dk = (nm != '').astype(int)
    y, z = v[:, 1], v[:, 2]
    med = np.abs(v[:, 0]) < 14
    aca = np.isin(nm, ['cac', 'rac', 'pcc', 'paracentral', 'mof', 'fp']) | ((nm == 'sf') & (np.abs(v[:, 0]) < 22)) \
        | ((nm == 'precuneus') & (z > 24)) | ((nm == 'spl') & (np.abs(v[:, 0]) < 14) & (z > 50))
    pca = np.isin(nm, ['pericalc', 'cuneus', 'lingual', 'parahip', 'isthmus', 'fusiform', 'entorhinal']) \
        | ((nm == 'it') & (y < -30)) | ((nm == 'latocc') & (np.abs(v[:, 0]) < 28)) | ((nm == 'precuneus') & (z <= 24))
    mca = (dk > 0) & ~aca & ~pca
    # MCA: M1 zur Insel, dann auf der Oberfläche weiter
    r = near(v, (s * 39, 2, -12))
    m1a = len(nodes['art'])
    m1 = trunk('art', [nodes['art'][icat[s]][:3], (s * 24, 5, -17), (s * 33, 4, -16), v[r] + n[r]], 1.6, 1.45, icat[s], 'mca')
    grow('art', v, n, g, {r: m1}, sample(np.where(mca)[0], v, 7.6), 'mca', 1.55)
    # Lentikulostriatale Äste in die Basalganglien
    m1n = list(range(m1a, m1 + 1))
    for k in range(9):
        a = nodes['art'][m1n[k * len(m1n) // 9]][:3]
        px = s * (17 + k * 1.7)
        trunk('art', [a, (px, 4 + rng.normal() * 2, -8), (px + s * 2, 2 + rng.normal() * 5, 3),
                      (px + s * rng.normal() * 2, rng.normal() * 8, 13 + rng.random() * 6)], .42, .16, m1n[k * len(m1n) // 9], 'tief', 2.5)
    # ACA: A1 zur Mittellinie, um das Balkenknie
    r = near(v, (s * 4, 32, -8))
    a1 = trunk('art', [nodes['art'][icat[s]][:3], (s * 9, 7, -15), (s * 2.4, 11, -14), (s * 2, 20, -14), v[r] + n[r] * .8], 1.2, 1.05, icat[s], 'aca')
    grow('art', v, n, g, {r: a1}, sample(np.where(aca)[0], v, 7.4), 'aca', 1.2)
    if s == 1:
        comr = a1
    # PCA: um das Mittelhirn
    r = near(v, (s * 22, -38, -10))
    p2 = trunk('art', [nodes['art'][bas][:3], (s * 8, -15, -17), (s * 16, -20, -17), (s * 20, -29, -14), v[r] + n[r]], 1.25, 1.1, bas, 'pca')
    grow('art', v, n, g, {r: p2}, sample(np.where(pca)[0], v, 7.4), 'pca', 1.2)
    # Ramus communicans posterior
    trunk('art', [nodes['art'][icat[s]][:3], (s * 12, -5, -17), (s * 10, -14, -17)], .6, .55, icat[s], 'stamm')
    ge[h] = (v, f, n, g, dk, nm)
# Ramus communicans anterior
trunk('art', [(-2.4, 11, -14), (0, 11.6, -14), (2.4, 11, -14)], .8, .8, -1, 'stamm', 1)

# Kleinhirnarterien (SCA, AICA, PICA)
cv, cf = M['v_cereb'], M['i_cereb']
cn = normals(cv, cf)
cg = graph(cv, cf, 1 + rng.random(len(cv)) * .8)
for s in (-1, 1):
    side = cv[:, 0] * s > 2
    for pts, pick, r0 in (([(s * 6, -16, -21), (s * 17, -26, -22)], (s * 22, -40, -20), .8),
                          ([(s * 8, -16, -40), (s * 20, -28, -42)], (s * 28, -44, -42), .6),
                          ([(s * 9, -30, -62), (s * 12, -44, -64)], (s * 14, -52, -62), .7)):
        r = near(cv, pick)
        base = {-21: bas, -40: basmid - 3, -62: basmid - 7}[pts[0][2]]
        e = trunk('art', [nodes['art'][base][:3], *pts, cv[r] + cn[r]], r0, r0 * .9, base, 'kh')
        zone = side & ({-21: cv[:, 2] > -34, -40: (cv[:, 2] <= -30) & (cv[:, 2] > -48) & (cv[:, 1] > -75), -62: cv[:, 2] <= -42}[pts[0][2]])
        grow('art', cv, cn, cg, {r: e}, sample(np.where(zone)[0], cv, 9), 'kh', r0 * .9, .18, .25)

# ---------------------------------------------------------------- Venen (Elternknoten = Richtung Herz)
D = M['v_dura']
Dn = normals(D, M['i_dura'])
midd = D[np.abs(D[:, 0]) < 3.2]
ang = np.degrees(np.arctan2(midd[:, 2] + 5, midd[:, 1] + 18))
sss = []
for a in np.arange(8, 192, 5):
    aa = (ang - a + 180) % 360 - 180
    k = np.abs(aa) < 4
    if k.sum():
        p = midd[k].mean(0)
        c = A([0, -18, -5])
        d = p - c
        sss.append(c + d * (1 - 1.8 / np.linalg.norm(d)))
sss = A(sss)
sss[:, 0] = 0
torc = sss[-1]
print('Confluens', torc.round())


def on_dura(p, inset=2.):
    i = near(D, p)
    return D[i] - Dn[i] * inset


for s in (-1, 1):
    tz = torc[2]
    side = [(s * 14, torc[1] + 1, tz), (s * 34, -91, tz + 1), (s * 52, -74, tz), (s * 62, -58, tz - 3), (s * 61, -44, tz - 10)]
    P = [on_dura(p) for p in side]
    P += [(s * 50, -40, -44), (s * 42, -42, -54), (s * 34, -38, -60), (s * 33, -32, -72), (s * 34, -28, -90), (s * 35, -28, -125)]
    P = P[::-1]
    e = trunk('ven', P + [torc], 3.6, 2.5, -1, 'sinus')
    if s == 1:
        conf = e
    else:
        conf_l = e
    (ge['tv%d' % s]) = e
sssn = [conf]
par = conf
q = smooth(sss[::-1], 90, 1)
for i, p in enumerate(q[1:]):
    par = add('ven', p, 2.6 - 1.5 * i / len(q), par, 'sinus')
    sssn.append(par)
gal = trunk('ven', [torc, (0, -78, 2), (0, -60, 8), (0, -46, 11)], 1.8, 1.6, conf, 'sinus')
iss = trunk('ven', [nodes['ven'][gal][:3], (0, -46, 26), (0, -30, 37), (0, -8, 42), (0, 14, 38), (0, 30, 25)], .9, .5, gal, 'sinus')
for s in (-1, 1):
    trunk('ven', [nodes['ven'][gal][:3], (s * 3, -36, 9), (s * 3, -20, 13), (s * 4, 0, 11), (s * 12, 10, 14)], 1., .4, gal, 'sinus')
    trunk('ven', [nodes['ven'][gal][:3], (s * 12, -34, -4), (s * 20, -22, -14), (s * 18, -4, -20), (s * 26, 4, -16)], 1., .5, gal, 'sinus')
SN = A([nodes['ven'][i][:3] for i in sssn])
VN = None
for h, s in (('l', -1), ('r', 1)):
    v, f, n, g0, dk, nm = ge[h]
    g = graph(v, f, 1 + .25 * np.clip(M['sulc_' + h], -1, 1) + .9 * rng.random(len(v)))
    roots = {}
    for i in range(8, len(sssn) - 6, 6):
        p = SN[i]
        r = near(v, p + A([s * 9, 5, -5]))
        if r in roots:
            continue
        roots[r] = trunk('ven', [p, p + A([s * 4, 3, -1.5]), v[r] + n[r] * 1.2], .95, .85, sssn[i], 'rinde', 2.5)
    # seitliche Abflüsse zum Sinus transversus
    base = ge['tv%d' % s]
    lat = [i for i in range(base - 30, base - 4) if abs(nodes['ven'][i][0]) > 45 and nodes['ven'][i][1] < -45]
    for i in lat[::4]:
        p = A(nodes['ven'][i][:3])
        r = near(v, p + A([-s * 2, 4, 10]))
        if r not in roots:
            roots[r] = trunk('ven', [p, (p + v[r]) / 2, v[r] + n[r]], .9, .8, i, 'rinde', 2.5)
    out = np.where((dk > 0) & (nm != 'insula') & (np.abs(v[:, 0]) > 10))[0]
    grow('ven', v, n, g, roots, sample(out, v, 8.6), 'rinde', 1.35, .19, .25)

for k, a in nodes.items():
    a = A(a)
    print(k, len(a), 'Knoten,', len(a) - len(np.unique(a[a[:, 4] >= 0, 4])), 'Enden', a[:, :3].min(0).round(), a[:, :3].max(0).round())

# ---------------------------------------------------------------- Hirnwasser
paths = []
dg = graph(D, M['i_dura'], np.ones(len(D)))
base = near(D, (0, -50, -62))
dd, dp = dijkstra(dg, indices=base, return_predecessors=True)
for s in (-1, 1):
    for k in range(20):
        j = lambda a: rng.normal(size=3) * a
        horn = [[(s * 26, -52, 6), (s * 24, -38, 14), (s * 14, -18, 20)], [(s * 28, -28, -14), (s * 28, -40, 0), (s * 20, -34, 16), (s * 12, -14, 20)],
                [(s * 14, 26, 8), (s * 11, 14, 14)], [(s * 18, -26, 20), (s * 11, -8, 20)]][k % 4]
        inner = [A(p) + j(1.4) for p in horn] + [(s * 6, 3, 13), (s * 2.5, 0, 6), (0, -8, 0), (0, -22, -2), (0, -30, -7), (0, -36, -18), (s * rng.random() * 3, -44, -30), (0, -50, -46)]
        a = s * 90 if k % 5 else 0
        tgt = SN[rng.integers(14, len(SN) - 12)] + A([s * rng.uniform(1, 40), rng.normal() * 25, 0])
        n = near(D, tgt)
        o = []
        while n >= 0:
            o.append(D[n] - Dn[n] * 2.6)
            n = dp[n]
        o = o[::-1]
        end = SN[np.argmin(np.linalg.norm(SN - o[-1], axis=1))]
        paths.append(smooth(A(inner + o[2:] + [end]), 72, 1))
paths = A(paths)

# ---------------------------------------------------------------- Faserbahnen
fib, fcat, fend = [], [], []
CAT = ['balken', 'pyramide', 'strahlung', 'bogen', 'cingulum', 'fornix', 'seh', 'laengs', 'kleinhirn', 'u']


def fibre(pts, cat, a=0, b=0, jit=0., n=22):
    p = A(pts, float)
    if jit:
        p = p + rng.normal(size=3) * jit
        p[1:-1] += rng.normal(size=(len(p) - 2, 3)) * jit * .5
    q = smooth(p, n, 5)
    x = np.linspace(0, 1, n)[:, None]                       # leichte, weiche Unruhe wie bei echten Bündeln
    q = q + np.sin(np.pi * x) * sum(rng.normal(size=3) * np.sin(2 * np.pi * (f * x + rng.random())) * w for f, w in ((.8, .75), (1.7, .42), (3.1, .16)))
    fib.append(q)
    fcat.append(CAT.index(cat))
    fend.append((a, b))


wm = {h: M['white_' + h] for h in 'lr'}
wn = {h: normals(wm[h], M['f_' + h]) for h in 'lr'}
tree_r = cKDTree(wm['r'])
gy = {h: (M['sulc_' + h] < -.1) & (reg[h] > 0) for h in 'lr'}
code = lambda h, i: int(reg[h][i]) + (64 if h == 'r' else 0)
hem = lambda s: 'l' if s < 0 else 'r'
ein = lambda h, i, t: wm[h][i] - wn[h][i] * t                # Punkt t mm unter der Windung: Fasern laufen senkrecht in die Rinde

for i in sample(np.where(gy['l'] & (np.abs(M['pial_l'][:, 0]) > 6))[0], wm['l'], 3.9)[:1100]:
    p = wm['l'][i]
    if p[2] < -12 and p[1] > -30:
        continue
    k = tree_r.query(p * A([-1, 1, 1]))[1]
    q = wm['r'][k]
    yy = np.interp(p[1], [-105, -60, -20, 20, 66], [-42, -37, -14, 12, 29])
    zz = np.interp(yy, [-43, -36, -20, 0, 18, 30], [8, 18, 24, 26, 21, 8]) + rng.normal()
    fibre([p, ein('l', i, 5), p * .72 + A([-10, yy, zz + 9]) * .28, A([-20, yy * .8 + p[1] * .2, zz + 7]), A([-8, yy, zz + 1]), A([0, yy, zz]), A([8, yy, zz + 1]),
           A([20, yy * .8 + q[1] * .2, zz + 7]), q * .72 + A([10, yy, zz + 9]) * .28, ein('r', k, 5), q], 'balken', code('l', i), code('r', k), 0, 30)
for h, s in (('l', -1), ('r', 1)):
    W_, r_ = wm[h], reg[h]
    for i in sample(np.where(gy[h] & np.isin(r_, [R['motor'], R['sma'], R['sens']]) & (W_[:, 2] > 5))[0], W_, 3)[:220]:
        p = W_[i]
        t = rng.normal(size=3)
        fibre([p, ein(h, i, 6), p * .55 + A([s * 27, -16, 30]) * .45, A([s * 26, -16, 24]) + t * 2.5, A([s * 21, -13, 6]) + t * 1.5, A([s * 13, -17, -14]) + t * 1.2, A([s * 6, -20, -32]) + t,
               A([s * 3, -31, -54]) + t * .6, A([-s * 1, -40, -72]) + t * .5, A([-s * 4, -48, -100]) + t * .5, A([-s * 4, -50, -125]) + t * .5], 'pyramide', code(h, i), R['stem'] + (64 if s > 0 else 0), 0, 34)
    for i in sample(np.where(gy[h] & (r_ != R['ins']))[0], W_, 5.2)[:560]:
        p = W_[i]
        c = A([s * 12, -18, 8]) + rng.normal(size=3) * A([2.5, 6, 3.5])
        o = A([s * 24, np.clip(p[1] * .35, -34, 14) - 6, 14 if p[2] > -5 else 0]) + rng.normal(size=3) * 2
        fibre([c, o, p * .6 + o * .4, ein(h, i, 7), p], 'strahlung', R['thal'] + (64 if s > 0 else 0), code(h, i))
    b, w = np.where(r_ == R['broca'])[0], np.where(r_ == R['wern'])[0]
    for k in range(110 if s < 0 else 48):
        i, e = rng.choice(b), rng.choice(w)
        fibre([W_[i], ein(h, i, 6), (s * 38, 8, 22), (s * 36, -12, 27), (s * 37, -34, 25), (s * 42, -46, 14), ein(h, e, 6), W_[e]], 'bogen', code(h, i), code(h, e), 1.6, 28)
    for k in range(60):
        fibre([(s * 8, 30, -8), (s * 8, 42, 8), (s * 8, 28, 26), (s * 8, 2, 35), (s * 8, -24, 34), (s * 9, -46, 22), (s * 14, -46, 2), (s * 24, -30, -16), (s * 26, -14, -24)],
              'cingulum', R['acc'] + (64 if s > 0 else 0), R['hipp'] + (64 if s > 0 else 0), 1.5, 34)
    for k in range(34):
        fibre([(s * 27, -18, -17), (s * 26, -32, -6), (s * 16, -38, 9), (s * 5, -28, 18), (s * 2, -10, 17), (s * 2, 2, 8), (s * 2.5, 0, -4), (s * 3, -8, -13)],
              'fornix', R['hipp'] + (64 if s > 0 else 0), R['thal'] + (64 if s > 0 else 0), .7, 30)
    vv = np.where(r_ == R['v1'])[0]
    for k in range(90):
        i = rng.choice(vv)
        t = rng.normal(size=3)
        m = [(s * 38, -18, -10), (s * 38, -40, -4)] if k % 2 else [(s * 32, -36, 8), (s * 28, -58, 12)]
        fibre([(s * 32, 48, -34), (s * 18, 24, -28), (s * 3 * (1 if k % 4 < 2 else 1), 5, -20), (s * 10, -6, -16), (s * 23, -23, -5), A(m[0]) + t * 2, A(m[1]) + t * 2, ein(h, i, 5), W_[i]], 'seh', R['thal'] + (64 if s > 0 else 0), code(h, i), .25, 36)
    fr, oc, tm = np.where(gy[h] & (r_ == R['dlpfc']))[0], np.where(gy[h] & np.isin(r_, [R['vis'], R['ipl']]))[0], np.where(gy[h] & (r_ == R['temp']))[0]
    for k in range(130):
        i, e = rng.choice(fr), rng.choice(oc)
        mid_ = [(s * 30, 24, 2), (s * 34, 2, -8), (s * 38, -30, -4)] if k % 2 else [(s * 32, 20, 24), (s * 32, -10, 32), (s * 32, -44, 28)]
        fibre([W_[i], ein(h, i, 7), *mid_, ein(h, e, 7), W_[e]], 'laengs', code(h, i), code(h, e), 1.8, 30)
    for k in range(120):
        t = rng.normal(size=3) * 1.6
        fibre([A([s * 6, -20, -34]) + t, A([s * 20, -28, -38]) + t, A([s * 26, -44, -42]) + t, cv[near(cv, (s * rng.uniform(12, 50), rng.uniform(-85, -45), rng.uniform(-60, -15)))]], 'kleinhirn', R['stem'] + (64 if s > 0 else 0), R['cereb'] + (64 if s > 0 else 0))
    tw = cKDTree(W_)                                        # kurze U-Fasern von Windung zu Windung
    for i in sample(np.where(gy[h] & (r_ != R['ins']) & (np.abs(W_[:, 0]) > 5))[0], W_, 6.5)[:420]:
        nah = A(tw.query_ball_point(W_[i], 27))
        nah = nah[gy[h][nah] & (np.linalg.norm(W_[nah] - W_[i], axis=1) > 15) & (wn[h][nah] @ wn[h][i] > .1)]
        if len(nah):
            e = rng.choice(nah)
            fibre([W_[i], ein(h, i, 7), (ein(h, i, 15) + ein(h, e, 15)) / 2, ein(h, e, 7), W_[e]], 'u', code(h, i), code(h, e), 0, 16)
print('Fasern', len(fib), 'Punkte', sum(map(len, fib)))

# ---------------------------------------------------------------- Schädeldach
S_ = D + Dn * 4.5
fz = lambda p: p[:, 2] - np.interp(p[:, 1], [-115, -60, 0, 60, 80], [-32, -44, -36, -22, -14])
keep = fz(D) > 0

# ---------------------------------------------------------------- Regionskarte 3 mm für die Schnittfläche
lo = V['lo']
kern, step = V['kern'], 2
gi = np.stack(np.meshgrid(*[np.arange(0, n, step) for n in kern.shape], indexing='ij'), -1)
pp = gi + lo
idv = np.zeros(gi.shape[:3], np.uint8)
inner, left = V['inner'], V['left']
at = lambda a: a[gi[..., 0], gi[..., 1], gi[..., 2]]
for h, m in (('l', at(inner) & at(left)), ('r', at(inner) & ~at(left))):
    _, k = cKDTree(M['pial_' + h]).query(pp[m])
    idv[m] = reg[h][k] + (64 if h == 'r' else 0)
sub = ['thal', 'caud', 'put', 'pall', 'nacc', 'hipp', 'amyg']
L_ = at(kern)
for i, nme in enumerate(sub):
    idv[L_ == i + 1] = R[nme]
    idv[L_ == i + 65] = R[nme] + 64
idv[at(V['cereb'])] = R['cereb']
idv[at(V['cereb']) & (pp[..., 0] > 0)] = R['cereb'] + 64
idv[at(V['stem'])] = R['stem']

# ---------------------------------------------------------------- Ausgabe (three.js-Achsen: x, z, -y)
T = lambda p: np.stack([p[..., 0], p[..., 2], -p[..., 1]], -1)
q16 = lambda p: np.clip(np.round(T(A(p)) * 100), -32767, 32767).astype('<i2')
blob, idx = [], {}
size = 0


def put(name, a):
    global size
    b = a.tobytes()
    pad = -len(b) % 4
    idx[name] = [size, a.size, a.dtype.str[1:], list(a.shape)]
    blob.append(b + b'\0' * pad)
    size += len(b) + pad


def orient(v, f):
    """Flächen so drehen, dass sie nach außen zeigen (Volumen positiv)."""
    vol = np.einsum('ij,ij->i', v[f[:, 0]], np.cross(v[f[:, 1]], v[f[:, 2]])).sum()
    return f if vol > 0 else f[:, ::-1]


for h in 'lr':
    for s in ('pial', 'white'):
        put(f'{s}_{h}', q16(M[f'{s}_{h}']))
    inf = M['infl_' + h] * .92
    inf[:, 0] += (-1 if h == 'l' else 1) * 30
    inf[:, 1:] += M['pial_' + h][:, 1:].mean(0) - inf[:, 1:].mean(0)
    put('infl_' + h, q16(inf))
    put('reg_' + h, reg[h])
    put('sulc_' + h, np.clip(M['sulc_' + h] * 70, -127, 127).astype('i1'))
    if h == 'l':
        put('f', orient(M['pial_l'], M['f_l']).astype('<u2'))
for k in ['cereb', 'stem', 'vent', 'balken', 'kopf', 'dura', 'raphe', 'fornix', 'chiasma', 'plexus'] + [f'{a}_{h}' for a in sub + ['vta'] for h in 'lr']:
    v, f = M['v_' + k], M['i_' + k]
    put('v_' + k, q16(v))
    put('i_' + k, orient(v, f).astype('<u2'))
# Kleinhirn: Verschattung in den Furchen (Anteil Gewebe in der Umgebung)
put('ao_cereb', (np.clip(M['ao_cereb'], 0, 1) * 255).astype('u1'))
put('v_schaedel', q16(S_))
put('schaedel_a', (np.clip(fz(D) / 6, 0, 1) * 255).astype('u1'))
for k in ('art', 'ven'):
    a = A(nodes[k])
    put(k + '_p', q16(a[:, :3]))
    put(k + '_r', (a[:, 3] * 60).round().astype('u1'))
    put(k + '_e', a[:, 4].astype('<i4'))
    put(k + '_k', a[:, 5].astype('u1'))
put('csf', q16(paths))
put('fib', q16(np.concatenate(fib)))
put('fib_n', A([len(p) for p in fib], 'u1'))
put('fib_c', A(fcat, 'u1'))
put('fib_e', A(fend, 'u1'))

vv = V['vol'].copy()                      # 1 mm, Rauschen außerhalb entfernen
nn, s3 = A(vv.shape[:3]), 1
aus = np.maximum(vv[..., 0], vv[..., 3]) < 60
vv[aus] = 0
vv[..., :2] &= 0xFC
vv[..., 2] &= 0xFC
vv[..., 3] &= 0xF8
for c, nme in enumerate('RGBA'):
    put('vol_' + nme, np.transpose(vv[..., c], (2, 1, 0)).copy())     # x läuft am schnellsten
put('ids', np.transpose(idv, (2, 1, 0)).copy())
meta = dict(teile=idx, regionen=REG, volLo=lo.tolist(), volN=nn.tolist(), volSchritt=s3, idN=list(idv.shape), idLo=lo.tolist(),
            idSchritt=step, fasern=CAT)
raw = b''.join(blob)
z = gzip.compress(raw, 9, mtime=0)
with open(OUT, 'w') as fh:
    fh.write('// Erzeugt von tools/anatomie_netze.py. Nicht von Hand bearbeiten.\n')
    fh.write('window.ANATOMIE_META=' + json.dumps(meta, separators=(',', ':')) + ';\n')
    fh.write('window.ANATOMIE_DATEN="' + base64.b64encode(z).decode() + '";\n')
for k, (o, n, t, s) in idx.items():
    if n > 60000:
        print('  ', k, n, t)
print('roh MB', len(raw) / 1e6, 'gz MB', len(z) / 1e6)
