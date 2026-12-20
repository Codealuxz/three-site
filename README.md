<p align="center">
  <img src="docs/readme/hero.svg" alt="three-site : Three.js taillé pour les sites, plus léger au build, adaptatif à l'exécution, animé même sans carte graphique" width="100%">
</p>

<p align="center">
  <b>Three.js taillé pour les sites : une scène 3D qui tient la cadence sur la machine du visiteur, et ne laisse jamais un trou noir.</b><br>
  Un plugin esbuild qui retire de Three.js ce qu'un site n'utilise pas, et un renderer qui choisit la qualité selon la machine, la baisse quand les FPS chutent et garde la scène animée même sans carte graphique.
</p>

<p align="center">
  <code>three.js r187</code>&nbsp;&nbsp;<code>esbuild 0.20+</code>&nbsp;&nbsp;<code>WebGL2</code>&nbsp;&nbsp;<code>Chromium · Firefox</code>&nbsp;&nbsp;<code>JS natif</code>&nbsp;&nbsp;<code>MIT</code>
</p>

---

## Ce que ça fait

<p align="center">
  <img src="docs/readme/feature-build.svg" alt="Build allégé : shaders, WebXR et ombres à la carte" width="32%">&nbsp;<img src="docs/readme/feature-tier.svg" alt="Qualité dès le départ : sonde GPU, puis un palier sur trois" width="32%">&nbsp;<img src="docs/readme/feature-adapt.svg" alt="Résolution qui suit les FPS : baisse vite, remonte lentement" width="32%">
  <img src="docs/readme/feature-upscale.svg" alt="Agrandissement net : Catmull-Rom et renforcement CAS" width="32%">&nbsp;<img src="docs/readme/feature-shadows.svg" alt="Ombres allégées : maillages simplifiés, rendus étalés" width="32%">&nbsp;<img src="docs/readme/feature-fallback.svg" alt="Image de repli : seulement sans WebGL2" width="32%">
</p>

Three.js est fait pour tout faire : jeux, réalité virtuelle, éditeurs. Sur un site, la 3D a un autre travail : ne pas ralentir la page, tenir sur un portable fatigué comme sur une machine de jeu, et ne jamais laisser un canvas noir ou figé. three-site s'occupe de ça, sans changer la façon d'écrire la scène.

| | |
|---|---|
| **Build allégé** | Le plugin esbuild compile Three.js depuis ses sources et remplace ce que la page n'utilise pas : shaders des matériaux absents, WebXR, gestion des ombres. Les blocs GLSL propres à `MeshPhysicalMaterial` disparaissent quand il n'est pas utilisé, et les shaders sont minifiés |
| **Qualité dès le départ** | Au chargement, une sonde mesure le GPU (y compris le rendu logiciel que Firefox fait passer pour un GPU) et choisit un palier : haute (densité 2, MSAA, ombres), moyenne (densité 1,5, ombres) ou basse (densité 1, sans ombres) |
| **Résolution qui suit les FPS** | Chaque seconde, les intervalles entre images sont mesurés. Si trop d'images ratent la synchro écran, la qualité descend d'un ou deux crans (jusqu'à 11 niveaux) ; elle ne remonte qu'après au moins trois secondes stables, et ne retente pas tout de suite un niveau qui a échoué |
| **Agrandissement net** | Avec `site.render`, la scène est dessinée dans une texture plus petite puis agrandie en Catmull-Rom avec un renforcement adaptatif au contraste (inspiré du CAS d'AMD). Le canvas garde toujours sa taille : aucune image vide, aucun clignotement. Un `ShaderMaterial` maison qui écrit ses couleurs sans `colorspace_fragment` ni `linearToOutputTexel` est recopié tel quel, sans être délavé. En rendu logiciel, où cette passe coûte plus qu'elle ne rapporte, ou si la scène mélange les deux sortes de matériaux, c'est le canvas lui-même qui baisse de résolution |
| **Ombres allégées** | Ce qui se voit le moins part en premier : fréquence des ombres ponctuelles (6 rendus chacune), taille des cartes d'ombre, puis résolution. Les sphères, tores et polyèdres très détaillés projettent leur ombre avec une version simplifiée |
| **Animé sans carte graphique** | Accélération désactivée dans le navigateur, machine virtuelle, pilote bloqué : la scène continue de tourner avec peu de pixels, agrandis par le navigateur, et une cadence plafonnée à 30 FPS. Une machine qui reste sous 20 FPS au niveau le plus bas passe dans le même régime |
| **Image de repli** | Seulement quand WebGL2 n'existe pas ou que le contexte est refusé : le canvas est remplacé par l'image `poster`. Pour rester animé là aussi, voir [`three-site/cpu`](#sans-webgl--three-sitecpu) |
| **Sobre** | Rendu coupé quand la scène sort de l'écran ou que l'onglet est caché, compilation des shaders en parallèle avant la première image, mode « à la demande » automatique avec `prefers-reduced-motion` |

## Comment ça marche

<p align="center">
  <img src="docs/readme/flow.svg" alt="Du build à l'image : le plugin retire les shaders inutiles, le démarrage sonde le GPU et choisit un palier, chaque seconde les FPS ajustent la qualité, et la scène reste animée avec peu de pixels si la machine est trop lente" width="100%">
</p>

1. **Au build**, le plugin redirige `import 'three'` vers les sources de Three.js et réécrit à la volée les fichiers concernés : les shaders inutiles deviennent un `#error` explicite, WebXR (et les ombres si `shadows: false`) deviennent des modules vides qui préviennent dans la console si on les active quand même.
2. **Au démarrage**, `createSiteRenderer` sonde le GPU dans deux contextes jetables, choisit le palier, crée le `WebGLRenderer` et pose le canvas dans le conteneur.
3. **À chaque image**, le temps écoulé depuis la précédente alimente le régulateur. Il travaille par fenêtres d'une seconde, ignore les images qui suivent un changement de niveau et les pauses (retour sur l'onglet, sortie de veille).
4. **Quand la page appelle `site.render(scene, camera)`**, three-site connaît la scène : il règle les ombres, rend dans la texture réduite puis l'agrandit vers le canvas.
5. **Si même le niveau le plus bas ne suit pas**, la scène passe au régime sans carte graphique : très peu de pixels, 30 FPS au plus, sans ombres. Avec `fallbackWhenTooSlow: true`, la boucle s'arrête, le contexte WebGL est libéré et l'image fixe prend la place du canvas.

<p align="center">
  <img src="docs/readme/stat-chromium.svg" alt="17 → 60 FPS sur Chromium, scène très gourmande" width="32%">&nbsp;<img src="docs/readme/stat-firefox.svg" alt="13 → 52 FPS sur Firefox, scène très gourmande" width="32%">&nbsp;<img src="docs/readme/stat-triangles.svg" alt="-84 % de triangles dessinés par image" width="32%">
</p>

## Mesures

La démo du dossier [`examples/demo`](examples/demo) compare la même scène rendue par Three.js tel quel et par three-site. Mesuré sur un Mac M5, écran Retina (densité 2), avec Playwright.

**Scène « très gourmande »** : 14 400 immeubles, 240 sphères de verre (transmission, dispersion, irisation), ombres 4096 px et trois lumières ponctuelles avec ombres.

| Navigateur | Three.js normal | three-site |
|---|---|---|
| Chromium, GPU | 17 FPS | **60 FPS** |
| Firefox, GPU | 13 FPS | **52 FPS** |
| Chromium sans GPU | page figée | 1,5 FPS |
| Firefox sans GPU | page figée | page figée |
| Appels de dessin par image | 43 | 20 |
| Triangles par image | 19,8 M | 3,2 M |

**Scène « gourmande »** (6 400 immeubles, ombres 2048 px) : 60 FPS en qualité maximale pour les deux. three-site n'a rien à retirer, il ne touche à rien. Sans GPU : 6 FPS sur Chromium, 1 FPS sur Firefox.

**Poids du JavaScript de la démo** : 546 Ko minifiés (113 Ko en brotli) pour Three.js normal, 506 Ko (109 Ko) avec le plugin. Le gain dépend des matériaux gardés : la démo garde `standard`, `physical` et `lambert`, avec les ombres.

## Démarrer

### Installer

```bash
npm install github:Codealuxz/three-site three
npm install -D esbuild
```

three-site suit Three.js **r187** (`three@0.187.x`) : le plugin s'appuie sur l'organisation interne des sources de Three.js.

### Le build : `three-site/plugin`

```js
// build.mjs
import { build } from 'esbuild';
import { threeSite } from 'three-site/plugin';

await build({
  entryPoints: ['src/main.js'],
  outfile: 'dist/app.js',
  bundle: true,
  format: 'esm',
  minify: true,
  plugins: [threeSite({ materials: ['standard'], shadows: false })],
});
```

Le code de la page continue d'importer `three` normalement : c'est le plugin qui décide de ce qui part dans le build.

### La page : `three-site`

```html
<div id="hero-3d" style="height: 100svh"></div>
<script type="module" src="/dist/app.js"></script>
```

```js
// src/main.js
import { DirectionalLight, HemisphereLight, IcosahedronGeometry, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene } from 'three';
import { createSiteRenderer } from 'three-site';

const site = createSiteRenderer({
  container: document.getElementById('hero-3d'),
  poster: '/hero.webp',
});

if (site.renderer) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(40, 1, 0.1, 100);
  camera.position.z = 6;
  const mesh = new Mesh(new IcosahedronGeometry(1.5, 2), new MeshStandardMaterial({ color: '#c6ff3a', roughness: 0.5, flatShading: true }));
  const sun = new DirectionalLight('#ffffff', 2.5);
  sun.position.set(3, 4, 5);
  scene.add(mesh, sun, new HemisphereLight('#ffffff', '#1c1c1f', 1.2));

  await site.prepare(scene, camera);
  site.start(({ time, size }) => {
    if (size) {
      camera.aspect = size.width / size.height;
      camera.updateProjectionMatrix();
    }
    mesh.rotation.y = time * 0.4;
    site.render(scene, camera);
  });
}
```

Trois règles :

- **Dessiner avec `site.render(scene, camera)`**, pas avec `site.renderer.render` : c'est ce qui active l'agrandissement net et l'allègement des ombres.
- **Ne jamais appeler `setSize` ou `setPixelRatio`** : le conteneur est observé, la taille est appliquée au début d'une image, juste avant de la dessiner. `size` n'est fourni que lorsqu'elle a changé.
- **Prévoir l'image `poster`** : une capture de la scène suffit. Sans elle, le conteneur reste vide quand WebGL2 manque.

## Référence

### `threeSite(options)`

| Option | Par défaut | Rôle |
|---|---|---|
| `materials` | tous | Matériaux gardés : `basic`, `lambert`, `phong`, `standard`, `physical`, `toon`, `matcap`, `normal`, `points`, `dashed`, `sprite`, `shadow`, `depth`, `distance`. Le shader d'un matériau absent est remplacé par un `#error` qui dit quoi ajouter |
| `physicalFeatures` | toutes | Effets de `physical` gardés : `clearcoat`, `iridescence`, `sheen`, `transmission`, `anisotropy`, `dispersion`, `specular`, `diffuseRoughness`, `retroreflection`. Un logo vernis ne garde que `['clearcoat']` |
| `shadows` | `true` | `false` retire la gestion des ombres du build, shaders compris |
| `xr` | `false` | `true` garde WebXR |
| `keepChunks` | `[]` | Morceaux de GLSL à garder quoi qu'il arrive, pour un `ShaderMaterial` maison qui fait `#include <...>` |
| `minifyShaders` | `true` | Retire commentaires, lignes vides et indentation du GLSL |

`MeshStandardMaterial` et `MeshPhysicalMaterial` partagent le même shader. Sans `physical` dans la liste, la transmission, le vernis, l'irisation et le reflet de velours sont retirés : une page qui utilise `MeshPhysicalMaterial` doit l'y mettre. Le plugin expose ce qu'il a retiré dans `plugin.stats`.

### `createSiteRenderer(options)`

| Option | Par défaut | Rôle |
|---|---|---|
| `container` | requis | Élément qui reçoit le canvas. Sa taille vient du CSS |
| `poster` | `null` | Image affichée à la place de la 3D quand elle est retirée |
| `forceTier` | auto | `high`, `medium`, `low` ou `none` |
| `mode` | `continuous` | `demand` : une image seulement quand la page appelle `site.invalidate()`. Forcé avec `prefers-reduced-motion` |
| `maxFps` | `60` | Plafond d'images par seconde : un écran 120 ou 144 Hz ne fait pas chauffer la carte pour rien. `0` pour suivre l'écran |
| `shadows` | `false` | Active `renderer.shadowMap` sur les paliers qui gardent les ombres |
| `shadowLOD` | `true` | Ombres projetées par des maillages simplifiés |
| `adaptive` | `true` | Régulation de la qualité selon les FPS |
| `software` | `{ pixelBudget: 160000, maxFps: 30 }` | Régime sans carte graphique : pixels dessinés au plus, quelle que soit la taille du conteneur, et cadence. `false` garde le comportement du palier `low` |
| `fallbackWhenTooSlow` | `false` | `true` : image fixe quand la machine reste sous 20 FPS au plus bas, au lieu de rester animée |
| `rendererOptions` | `{}` | Passées au `WebGLRenderer` |
| `onStateChange` | `null` | Appelée à chaque changement de niveau |
| `onFallback` | `null` | Appelée avec la raison du repli |

Ce qui est renvoyé :

| | |
|---|---|
| `renderer` | Le `WebGLRenderer`, ou `null` quand la 3D est retirée dès le départ |
| `state` | `tier`, `level`, `levels`, `pixelRatio`, `upscaling`, `colorMode`, `shadowRate`, `shadowScale`, `shadowProxies`, `software`, `fallback`, `gpu`... |
| `prepare(scene, camera)` | Compile les shaders en parallèle avant la première image |
| `start(callback)` | Lance la boucle. `callback({ time, delta, size })`, en secondes |
| `render(scene, camera)` | Dessine la scène avec les allègements |
| `invalidate()` | Demande une image (mode `demand`) |
| `setLevel(index)` | Niveau imposé, 0 étant le plus net. Avec `adaptive: false` pour un réglage manuel |
| `dispose()` | Libère tout, rend aux maillages leur ombre d'origine |

Quand la 3D est retirée, le conteneur reçoit l'attribut `data-three-site-fallback` avec la raison : de quoi adapter le reste de la page en CSS.

Le test de la carte graphique est fait une fois par page (5 à 17 ms avec GPU) et n'est pas gardé d'une page à l'autre : Chrome restaure `sessionStorage` quand on le relance après avoir coupé l'accélération graphique.

Exports utiles en plus : `probeGPU()`, `pickTier(gpu)`, `buildLevels(maxPixelRatio, sceneAware)` et `createQualityGovernor({ levelCount })`.

### Savoir s'il y a une carte graphique : `three-site/probe`

`probeGPU()` sans Three.js ni le renderer (2 Ko), pour décider avant de charger la 3D. Renvoie `{ webgl2, software, renderer }`.

```js
import { probeGPU } from 'three-site/probe';

const gpu = probeGPU();
const hasGPU = gpu.webgl2 && !gpu.software;
```

### Sans WebGL : `three-site/cpu`

Quand l'accélération graphique est coupée, Chrome 160 et suivants ne proposent plus de WebGL du tout, et avant eux WebGL passe par le processeur, trop lent en plein écran. `three-site/cpu` dessine une petite scène (un logo, quelques dizaines d'objets) sans WebGL : triangles au z-buffer, éclairage lu dans une matcap. Sans dépendance, 4 Ko, utilisable dans un worker.

```js
import { createCpuGeometry, createCpuRenderer, createMatcap } from 'three-site/cpu';

const { position, normal } = mesh.geometry.attributes;
const geometry = createCpuGeometry(position.array, normal.array, mesh.geometry.index?.array, { crease: 25 });
const matcap = createMatcap(context.getImageData(0, 0, 64, 64).data);
const cpu = createCpuRenderer({ fov: 30 });
cpu.resize(canvas.width, canvas.height);
const image = new ImageData(cpu.pixels, cpu.width, cpu.height);

function frame() {
  cpu.clear();
  mesh.updateMatrixWorld();
  modelView.multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld);
  cpu.draw(geometry, modelView.elements, matcap);
  context2d.putImageData(image, 0, 0);
}
```

| | |
|---|---|
| `createCpuGeometry(position, normal, index, { crease })` | Géométrie compacte, 65 536 sommets au plus. `crease` lisse les arêtes moins marquées que cet angle |
| `createMatcap(rgba)` | Image carrée d'une sphère éclairée, vue de face : c'est elle qui porte la matière et les lumières |
| `mixMatcaps(a, b, amount, out)` | Mélange deux matières |
| `createCpuRenderer({ fov })` | `resize`, `setFov`, `clear(fond)`, `draw(geometry, matrice, matcap)`, et `pixels` à donner à `putImageData` |

Pas d'anticrénelage : pour un petit objet, dessiner deux fois plus grand puis réduire avec `drawImage`.

## Limites

- **Le plugin est pour esbuild.** Le renderer marche avec n'importe quel bundler, une import map ou un CDN, mais le build allégé demande esbuild : Vite, par exemple, ne passe pas par esbuild pour son build de production.
- **Three.js r187 uniquement**, à cause de l'organisation interne des sources. Le renderer seul tolère d'autres versions, sans garantie.
- **WebGL2 seulement**, pas de `WebGPURenderer`.
- **Une scène légère ne gagne pas de FPS** : elle tient déjà 60 FPS, three-site n'y touche pas. Restent le build plus léger et l'image de repli.
- **Sans GPU, une grosse scène reste lente** : le régime sans carte graphique réduit les pixels, pas les triangles (voir les mesures sans GPU). Alléger la scène, la redessiner avec `three-site/cpu`, ou demander l'image fixe avec `fallbackWhenTooSlow: true`.
- **La cible est 60 FPS**, même sur un écran 120 Hz : la boucle est plafonnée à `maxFps` et un site n'a pas besoin de sacrifier de la netteté pour 120.

## Tester

```bash
npm install
npm test
```

`npm test` lance le simulateur du régulateur, 18 scénarios (scène lourde, bruit, navigateur bridé à 30 FPS, rendu logiciel, surcharge passagère, synchro écran qui masque les gains...), puis les contrôles du rendu sans WebGL. Tous doivent passer.

```bash
npm run demo
npx serve examples/demo/dist
```

`npm run demo` construit la démo comparative dans `examples/demo/dist` : `normal/` et `three-site/`, chacun avec ses deux scènes et un panneau de mesures (FPS, temps par image, résolution, qualité, appels de dessin).

`npm run readme` régénère les visuels de ce README.

## Crédits

- [three.js](https://github.com/mrdoob/three.js) (MIT), compilé depuis `node_modules`, jamais redistribué ici.
- Le renforcement de l'agrandissement reprend l'idée du [CAS d'AMD FidelityFX](https://github.com/GPUOpen-Effects/FidelityFX-CAS) (MIT).
- Les visuels du README utilisent [Geist](https://github.com/vercel/geist-font) (SIL Open Font License 1.1).

## Licence

MIT
