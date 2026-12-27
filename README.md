# Das lebende Gehirn

Eine 3D-Lernsimulation des menschlichen Gehirns für den Browser. Man kann es drehen, Schicht für Schicht abtragen, aufschneiden und bis zur einzelnen Synapse hineinzoomen. Zwölf Zustände zeigen, was sich ändert: Ruhe, Schlaf, Lernen, Sport, Sonne, Hitze, Kälte, Stress, Musik, Sprechen, Meditation und Kaffee.

## Starten

`index.html` im Browser öffnen, fertig. Ein Server ist nicht nötig. Es braucht einen aktuellen Browser mit WebGL2 (Chrome, Edge, Firefox oder Safari ab 16.4).

## Was man sehen kann

- **Schichten:** Haut, Schädel, Hirnhaut, graue Rinde, weiße Substanz, Nervenbahnen, tiefe Kerne
- **Blut:** Arterien und Venen mit fließenden Blutkörperchen, Pulswelle und Gefäßweite je nach Zustand
- **Hirnwasser:** Weg durch die Kammern und um das Gehirn, im Tiefschlaf mit langsamen Wellen
- **Schnitte:** seitlich, von vorn und von oben, mit echter Verteilung von Rinde, Mark und Kernen
- **Zellen und Synapse:** Pyramidenzellen, Kapillare, Astrozyt, Botenstoffe, Rezeptoren
- **Rundgang:** jeder Zustand in vier bis sechs kurzen Schritten erklärt

## Aufbau

| Datei | Inhalt |
|---|---|
| `index.html`, `stil.css` | Seite und Gestaltung |
| `js/daten.js` | Texte, Regionen, Zustände, Körperwerte, Quellen |
| `js/hirn.js` | 3D-Szene des Gehirns |
| `js/mikro.js` | 3D-Szenen für Zellgewebe und Synapse |
| `js/app.js` | Bedienung, Kamera, Simulation, Beschriftung |
| `data/anatomie.js` | gepackte Anatomie (Oberflächen, Schnittvolumen, Gefäße, Fasern) |
| `lib/three.min.js` | three.js r160 |
| `tools/` | Skripte, die `data/anatomie.js` erzeugen |

Einen neuen Zustand legt man in `js/daten.js` unter `MODI` an.

## Woher die Anatomie kommt

Rinde, Kerne, Kleinhirn, Hirnkammern und Schnittbilder stammen aus gemittelten MRT-Aufnahmen vieler Menschen (fsaverage und MNI152, bezogen über TemplateFlow, nilearn und MNE).

**Berechnet statt gemessen** sind die Blutgefäße und die Faserbahnen. Sie folgen Verläufen aus dem Lehrbuch auf dieser Oberfläche. Winzige Kerne sind vergrößert, Farben und Geschwindigkeiten so gewählt, dass man etwas erkennt. Die Körperwerte sind vereinfachte Richtwerte für gesunde Erwachsene. Die Studien dazu stehen in der App unter „Quellen und Grenzen“. Kein medizinischer Rat.

### Daten neu erzeugen

```sh
pip install numpy scipy nibabel nilearn mne pyvista trimesh scikit-image fast-simplification
sh tools/daten_holen.sh <TF-Ordner>
python tools/anatomie_volumen.py <TF-Ordner> <nilearn-fsaverage5-Ordner> <Arbeitsordner>
python tools/anatomie_netze.py <Arbeitsordner> data/anatomie.js
```

## Lizenzen der verwendeten Teile

- three.js: MIT, siehe `lib/three.LICENSE`
- FreeSurfer-Daten (fsaverage): siehe `data/LIZENZ-FreeSurfer.txt`
- MNI152-Vorlage: siehe `data/LIZENZ-MNI.txt`
