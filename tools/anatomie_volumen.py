"""Schritt 1: Oberflächen und Volumen aufbereiten.

Aufruf:  python tools/anatomie_volumen.py <TemplateFlow-Ordner> <nilearn fsaverage5-Ordner> <Arbeitsordner>

Eingaben: TemplateFlow (tools/daten_holen.sh), die aufgeblasene fsaverage5-Oberfläche aus dem
Paket nilearn sowie Kopf und Schädelinnenfläche aus dem Paket mne.
Gerechnet wird im Raum von fsaverage (MNI305, RAS, Millimeter).
"""
import os
import sys
from multiprocessing import Pool

import mne
import nibabel as nib
import numpy as np
import pyvista as pv
import trimesh
from scipy import ndimage as ndi
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes

TF, F5, OUT = sys.argv[1:4]
os.makedirs(OUT, exist_ok=True)
FS = TF + '/tpl-fsaverage_hemi-%s_den-41k_%s.gii'
C = TF + '/tpl-MNI152NLin2009cAsym_res-01_%s.nii.gz'

# MNI305 (fsaverage) -> MNI152, Matrix aus der FreeSurfer-Dokumentation
M305_152 = np.array([[0.9975, -0.0073, 0.0176, -0.0429],
                     [0.0146, 1.0009, -0.0024, 1.5496],
                     [-0.0130, -0.0093, 0.9971, 1.1840],
                     [0, 0, 0, 1]])
LO, HI = np.array([-76, -114, -76]), np.array([77, 79, 87])


def grid(lo, hi, step=1.):
    return np.stack(np.meshgrid(*[np.arange(a, b, step) for a, b in zip(lo, hi)], indexing='ij'), -1).astype(np.float32)


def poly(v, f):
    return pv.PolyData(v, np.c_[np.full(len(f), 3), f].ravel())


def sdf(job):
    """Vorzeichenbehafteter Abstand zur Oberfläche (innen negativ)."""
    v, f, innen = job
    G = grid(LO, HI)
    d = pv.PolyData(G.reshape(-1, 3)).compute_implicit_distance(poly(v, f))['implicit_distance'].reshape(G.shape[:3])
    return (d if d[tuple(np.array(innen) - LO)] < 0 else -d).astype(np.float32)


def main():
    out = {}
    # ------------------------------------------------------------ Rinde
    for S, H, h in (('L', 'l', 'left'), ('R', 'r', 'right')):
        for s in ('pial', 'white'):
            d = nib.load(FS % (S, s + '.surf')).darrays
            out[f'{s}_{H}'] = d[0].data.astype(float)
            out['f_' + H] = d[1].data.astype(int)
        out['sulc_' + H] = nib.load(FS % (S, 'sulc.shape')).darrays[0].data
        L = nib.load(FS % (S, 'atlas-Desikan2006_seg-aparc_dseg.label'))
        names = L.labeltable.get_labels_as_dict()
        out['dk_' + H] = np.array([names[i] for i in L.darrays[0].data.astype(int)])
        # aufgeblasene Oberfläche: nur in fsaverage5 vorhanden, auf das feinere Gitter übertragen
        sp = nib.load(FS % (S, 'sphere.surf')).darrays[0].data
        inf5 = nib.load(f'{F5}/infl_{h}.gii.gz').darrays[0].data
        dist, k = cKDTree(sp[:10242]).query(sp, k=3)
        w = 1 / (dist + 1e-3) ** 2
        inf = (inf5[k] * (w / w.sum(1, keepdims=True))[..., None]).sum(1)
        f = out['f_' + H]
        for _ in range(3):
            acc, n = np.zeros_like(inf), np.zeros(len(inf))
            for a, b in ((0, 1), (1, 2), (2, 0)):
                np.add.at(acc, f[:, a], inf[f[:, b]])
                np.add.at(n, f[:, a], 1)
            inf = inf * .5 + acc / n[:, None] * .5
        out['infl_' + H] = inf
    print('gleiche Topologie:', np.array_equal(out['f_l'], out['f_r']))

    cache = OUT + '/sdf41.npz'
    if os.path.exists(cache):
        sd = dict(np.load(cache))
    else:
        keys = [(s, H) for s in ('pial', 'white') for H in 'lr']
        with Pool(4) as p:
            r = p.map(sdf, [(out[f'{s}_{H}'], out['f_' + H], (-30 if H == 'l' else 30, -20, 30)) for s, H in keys])
        sd = {f'{s}_{H}': d for (s, H), d in zip(keys, r)}
        np.savez(cache, **sd)
    pial, white = np.minimum(sd['pial_l'], sd['pial_r']), np.minimum(sd['white_l'], sd['white_r'])

    # ------------------------------------------------------------ Volumen auf das gemeinsame Gitter
    G = grid(LO, HI)

    def res(img, G=G, order=1, data=None):
        m = np.linalg.inv(img.affine) @ M305_152
        p = G @ m[:3, :3].T.astype(np.float32) + m[:3, 3].astype(np.float32)
        d = np.asarray(img.dataobj) if data is None else data
        return ndi.map_coordinates(d.astype(np.float32), np.moveaxis(p, -1, 0), order=order, cval=0)

    gm, wm = res(nib.load(C % 'label-GM_probseg')), res(nib.load(C % 'label-WM_probseg'))
    A = nib.load(C % 'seg-aseg_probseg')
    P = np.asarray(A.dataobj)
    grp = lambda ids, G=G: res(A, G, data=P[..., [i - 1 for i in ids]].astype(np.float32).sum(-1))
    massp = nib.load(C % 'atlas-MASSP20_dseg')
    ms = np.asarray(massp.dataobj)
    mas = lambda ids, G=G: res(massp, G, data=np.isin(ms, ids).astype(np.float32))
    T = nib.load(TF + '/tpl-MNI152NLin2009bAsym_res-1_T1w.nii.gz')
    t05 = np.asarray(T.dataobj).astype(np.float32)
    t1 = res(T, data=t05)
    ref = np.percentile(t1[wm > .95], 50)                       # weiße Substanz = 1
    t1 = t1 / ref
    print('T1 grau/weiß', np.median(t1[gm > .95]))

    p_cer, p_cerw, p_stem = grp([6, 7, 26, 27]), grp([6, 26]), grp([14])
    p_vent = np.clip(grp([4, 5, 12, 13, 21, 24, 25, 37]), 0, 1)
    p_cc = grp([40, 41, 42, 43, 44])
    p_deep = np.clip(grp([8, 28, 19, 35, 14, 9, 29, 18, 34, 39]) + p_cc + mas([25]), 0, 1)

    def tube(G, p, pts, r):
        for a, b in zip(pts[:-1], pts[1:]):
            a, b = np.array(a, np.float32), np.array(b, np.float32)
            for t in np.linspace(0, 1, 20):
                d = np.sqrt(((G - (a + (b - a) * t)) ** 2).sum(-1))
                np.maximum(p, np.clip(.5 + (r - d) / 1.6, 0, 1), out=p)

    # Engstellen, die im Mittel vieler Gehirne verschwimmen: Aquädukt und Foramina
    tube(G, p_vent, [(0, -25, -3), (0, -31, -8), (0, -35, -16), (0, -40, -25), (0, -44, -31)], 1.5)
    for s in (-1, 1):
        tube(G, p_vent, [(s * 7, 1, 13), (s * 3, -1, 7), (0, -4, 1)], 1.6)

    # ------------------------------------------------------------ Netze
    def mc(field, lo, faces, level=.5, step=1., sigma=.6, taubin=8, parts=1):
        p = np.pad(ndi.gaussian_filter(field.astype(np.float32), sigma), 2)
        v, f, _, _ = marching_cubes(p, level)
        m = trimesh.Trimesh((v - 2) * step + lo, f[:, ::-1])
        s = sorted(m.split(only_watertight=False), key=lambda q: -len(q.faces))
        m = trimesh.util.concatenate(s[:parts]) if parts > 1 else s[0]
        if taubin:
            trimesh.smoothing.filter_taubin(m, iterations=taubin)
        if len(m.faces) > faces:
            m = m.simplify_quadric_decimation(face_count=faces)
        return np.asarray(m.vertices), np.asarray(m.faces)

    mesh = {}
    for nme, l, r in (('thal', 8, 28), ('caud', 9, 29), ('put', 10, 30), ('pall', 11, 31), ('nacc', 18, 34), ('hipp', 15, 32), ('amyg', 16, 33)):
        for H, i in (('l', l), ('r', r)):
            f = grp([i])
            mesh[f'{nme}_{H}'] = mc(f, LO, 5000, min(.45, f.max() * .5))
    fein = lambda lo, hi: (grid(lo, hi, .5), np.array(lo))
    g2, l2 = fein((-18, -36, -26), (18, -4, 0))
    for H, ids in (('l', [5, 23]), ('r', [6, 24])):
        mesh['vta_' + H] = mc(mas(ids, g2), l2, 3000, .45, .5, 1.2, parts=2)
    g2, l2 = fein((-8, -44, -42), (8, -18, 0))
    mesh['raphe'] = mc(mas([58, 59], g2), l2, 2000, .35, .5, 1.3, parts=2)
    g2, l2 = fein((-22, -50, -30), (22, 20, 34))
    mesh['fornix'] = mc(mas([25], g2), l2, 6000, .4, .5, 1.3, parts=3)
    mesh['chiasma'] = mc(grp([39]), LO, 1500, .3)
    mesh['plexus'] = mc(grp([21, 37]), LO, 6000, .3, parts=6)
    mesh['balken'] = mc(p_cc, LO, 12000, .45)
    mesh['vent'] = mc(p_vent, LO, 26000, .45, sigma=.5)

    # Kleinhirn mit seinen Blättern aus dem 0,5-mm-MRT
    lo, hi = (-60, -102, -72), (60, -28, 6)
    g5 = grid(lo, hi, .5)
    t5 = res(T, g5, data=t05) / ref
    pc = ndi.gaussian_filter(grp([6, 7, 26, 27], g5), 1.2)
    scharf = t5 + 1.6 * (t5 - ndi.gaussian_filter(t5, 2.2))     # Furchen betonen
    feld = np.clip((scharf - .46) / .22, 0, 1) * np.clip((pc - .25) / .3, 0, 1)
    voll = ndi.binary_erosion(pc > .55, iterations=9)           # innen geschlossen
    feld = np.maximum(feld, ndi.gaussian_filter(voll.astype(np.float32), 1.5))
    mesh['cereb'] = mc(feld, np.array(lo), 128000, .5, .5, .5, taubin=3)
    um = ndi.gaussian_filter((feld > .5).astype(np.float32), 3.2)
    out['ao_cereb'] = ndi.map_coordinates(um, ((mesh['cereb'][0] - np.array(lo)) / .5).T, order=1)
    print('AO', np.percentile(out['ao_cereb'], [5, 50, 95]))

    # Hirnstamm mit verlängertem Rückenmark
    lo, hi = (-32, -78, -128), (32, 12, 14)
    gs = grid(lo, hi)
    f = grp([14], gs)
    tube(gs, f, [(0, -43, -68), (0, -47, -80), (0, -50, -100), (0, -51, -127)], 5.6)
    mesh['stem'] = mc(f, np.array(lo), 14000, .5, sigma=.8)
    for k, (v, f) in mesh.items():
        print(k, len(v), len(f), v.min(0).round(), v.max(0).round())

    d = os.path.join(os.path.dirname(mne.__file__), 'data/fsaverage/')
    mne.set_log_level('ERROR')
    hd = mne.read_bem_surfaces(d + 'fsaverage-head.fif')[0]
    sk = mne.read_bem_surfaces(d + 'fsaverage-inner_skull-bem.fif')[0]
    h = trimesh.Trimesh(hd['rr'] * 1000, hd['tris']).subdivide_loop(2)
    mesh['kopf'] = (np.asarray(h.vertices), np.asarray(h.faces))
    mesh['dura'] = (sk['rr'] * 1000, sk['tris'])

    # ------------------------------------------------------------ Schnittvolumen
    # R Außenkontur (0.5 = Rand), G Anteil weiße Substanz, B MRT-Helligkeit, A Hirnwasser
    ramp = lambda s, w=4.: np.clip(.5 - s / (2 * w), 0, 1)
    stem = ndi.gaussian_filter(p_stem, .5)
    mitte = ndi.binary_closing(np.pad(p_deep + p_vent, 4) > .4, iterations=2)[4:-4, 4:-4, 4:-4] & (gm + wm > .45) & (np.abs(G[..., 0]) < 20)
    R = np.maximum.reduce([ramp(pial), p_cer * np.clip((t1 - .3) / .3, 0, 1), stem, ndi.gaussian_filter(mitte.astype(np.float32), .5)])
    kern = np.clip(grp([8, 9, 10, 11, 15, 16, 18, 28, 29, 30, 31, 32, 33, 34]) + mas([5, 6, 7, 8, 26, 27]), 0, 1)
    W = ramp(white, 2.) * (1 - kern)
    W = np.where((pial > 0) & mitte, np.clip((t1 - .72) / .2, 0, 1) * (1 - kern * .8), W)
    W = np.where(p_cer > .5, np.clip((t1 - .70) / .2, 0, 1), W)
    W = np.where(stem > .5, .3 + .5 * np.clip((t1 - .75) / .25, 0, 1) - .3 * mas([5, 6, 7, 8]), W)
    vol = np.stack([R, W, np.clip(t1 / 1.12, 0, 1), np.clip(p_vent, 0, 1)], -1)

    kern_id = np.zeros(G.shape[:3], np.uint8)
    for n, (l, r) in enumerate(((8, 28), (9, 29), (10, 30), (11, 31), (18, 34), (15, 32), (16, 33))):
        kern_id[grp([l]) > .4] = n + 1
        kern_id[grp([r]) > .4] = n + 65
    np.savez_compressed(OUT + '/vol.npz', vol=(np.clip(vol, 0, 1) * 255).round().astype(np.uint8), lo=LO, kern=kern_id,
                        cereb=p_cer > .5, stem=stem > .5, inner=pial < 1.5, left=sd['pial_l'] < 1.5)
    np.savez_compressed(OUT + '/mesh.npz', **out, **{f'v_{k}': m[0] for k, m in mesh.items()}, **{f'i_{k}': m[1] for k, m in mesh.items()})


if __name__ == '__main__':
    main()
