#!/bin/sh
# Lädt die offenen Vorlagen aus TemplateFlow. Aufruf: sh tools/daten_holen.sh <Zielordner>
set -e
mkdir -p "$1"; cd "$1"
B=https://templateflow.s3.amazonaws.com
F=tpl-fsaverage; C=tpl-MNI152NLin2009cAsym; H=tpl-MNI152NLin2009bAsym
hol() { [ -s "$(basename "$1")" ] || curl -sfO --retry 3 "$B/$1"; }
for h in L R; do
  for x in pial.surf white.surf sulc.shape sphere.surf atlas-Desikan2006_seg-aparc_dseg.label; do hol "$F/${F}_hemi-${h}_den-41k_$x.gii"; done
done
for x in label-GM_probseg label-WM_probseg seg-aseg_probseg atlas-MASSP20_dseg; do hol "$C/${C}_res-01_$x.nii.gz"; done
hol "$H/${H}_res-1_T1w.nii.gz"
