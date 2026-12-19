# Soma — Guide d’icône (compact)

## 1. L’icône

- **Idée** : un **B** dont les deux bols sont deux **plaques de fonte** percées en leur centre, reliées par une barre verticale. Les deux plaques rappellent les deux séances alternées **A / B** et le carnet d’entraînement ; l’ensemble reste lisible comme un B à 16 px.
- **Type de marque** : monogramme / letterform géométrique.
- **Concept retenu** : A — *B en plaques*, décliné dans la variante **1 · Nuit chaude** : symbole terracotta clair `#FF8259` sur tuile sombre à halo chaud (`#2A2420` → `#1B1B19` → `#3B2419`). Voir `brand/concepts.png` (trois concepts) et `brand/variantes.png` (huit variantes d’icône ; sources dans `brand/variants/`).
- **Fichiers** :
  - `brand/soma-symbol.svg` — master du symbole (encre, sur transparent)
  - `brand/soma-symbol-black.svg`, `-white.svg`, `-terracotta.svg` — variantes une couleur
  - `brand/soma-app-icon.svg` — icône applicative Nuit chaude (tuile arrondie sombre, B `#FF8259`)
  - `brand/soma-app-icon-square.svg` — même icône en tuile carrée pleine (stores, Apple Touch, maskable)
  - `brand/soma-app-icon-1024.png`, `brand/soma-app-icon-square-1024.png` — exports 1024 px
  - `brand/variantes.png`, `brand/variants/` — planche et sources des variantes d’icône
  - `icons/` et `favicon.svg` / `favicon.ico` — déclinaisons web et PWA (variante Nuit chaude)
  - `brand/concepts.png` / `brand/concepts.svg` — planche des concepts

## 2. Espace de respiration

Laisser autour du symbole un espace libre au moins égal au **diamètre d’un trou des plaques** (40 unités sur la toile de 256, soit ≈ 15,6 % de la hauteur du B). Cet espace s’échelle avec la marque.
Dans l’icône applicative, le B occupe 66 % de la tuile ; dans la version maskable, 50 % pour rester dans la zone sûre de 80 %.

## 3. Taille minimale

| Version | Écran | Impression |
| --- | --- | --- |
| Icône applicative (tuile) | 16 px (favicon) | 8 mm |
| Symbole seul | 24 px | 6 mm |

## 4. Couleurs

| Rôle | Nom | HEX | RVB | CMJN (approx.) | Pantone (approx.) |
| --- | --- | --- | --- | --- | --- |
| Principale | Terracotta | `#DF562E` | 223 86 46 | 0 61 79 13 | 7579 C |
| Accent sombre | Terracotta clair | `#FF8259` | 255 130 89 | 0 49 65 0 | 1635 C |
| Encre | Encre | `#1B1B19` | 27 27 25 | 0 0 7 89 | Black 6 C |
| Tuile sombre | Brun nuit | `#2A2420` / `#3B2419` | 42 36 32 / 59 36 25 | — | — |
| Papier | Papier | `#F3F2EE` | 243 242 238 | 0 0 2 5 | — |
| Réserve | Blanc | `#FFFFFF` | 255 255 255 | 0 0 0 0 | — |

Les valeurs CMJN et Pantone sont des approximations à vérifier sur nuancier avant impression.
La tuile sombre est un dégradé linéaire (haut gauche → bas droite) : `#2A2420` à 0 %, `#1B1B19` à 55 %, `#3B2419` à 100 % ; le master à plat de référence reste `#1B1B19`.
**Association logo / fond approuvées** : terracotta clair `#FF8259` sur tuile Nuit chaude (icône) · blanc sur terracotta `#DF562E` · terracotta sur blanc ou papier · encre sur blanc ou papier · papier sur encre. Le B `#FF8259` sur la tuile Nuit chaude offre un contraste de ≈ 6 : 1.

## 5. Typographie

Aucun texte dans l’icône. L’interface utilise la police système (SF Pro sur Apple, Segoe UI sur Windows, Roboto sur Android), sans licence à acquérir.

## 6. À éviter

Ne pas étirer ni incliner le B · ne pas le faire pivoter · ne pas le recolorer hors de la palette · ne pas ajouter d’ombre, de contour ni d’effet en dehors du dégradé de tuile défini · ne pas redessiner le B avec une police · ne pas utiliser le symbole en couleur encre sur un fond sombre · ne pas placer le symbole nu sur une photo chargée sans tuile.

## 7. Notes de livraison

- **Tests effectués** : audit SVG sans échec sur le symbole et les variantes à plat (`svg_audit.py` ; les deux variantes à dégradé signalent seulement l’avertissement `gradient`, assumé pour la tuile) ; lisible en 64 / 32 / 16 px (`concept_sheet.py`, planche `variantes.png` et test de réduction du favicon) ; une couleur et blanc sur terracotta vérifiés ; tuile maskable dans la zone sûre ; test PWA hors ligne avec le service worker.
- **Rendu** : les PNG ont été produits depuis le master 1024 px (Quick Look a mal rendu certains petits gabarits, ils ont été régénérés par redimensionnement haute qualité).
- **À faire avant diffusion publique** : recherche d’antériorité de marque (bases INPI / EUIPO / OMPI) et recherche d’image inversée ; ce guide ne garantit pas la disponibilité juridique du signe.
- **Skill utilisé** : `logo-design` (MIT, <https://github.com/kaankiziltug/logo-design-skill>), installé dans `.claude/skills/logo-design/`.
- **Masters** : dossier `brand/` ; les PNG/SVG servis par l’application sont dans `icons/`, `favicon.svg` et `favicon.ico`.
