// Génère les visuels du README : node docs/readme/build.mjs
import fs from 'node:fs';
import { C, svg, text, splitTitle, monoLabel, icon, measure, wrap, anim, dotMatrix } from './lib.mjs';

const OUT = new URL('./', import.meta.url);
const W = 1000;
const TILE = 320;
const R = 16;
const PAD = 24;

const THEMES = {
  dark: { bg: C.black, fg: C.cream, muted: C.mutedDark, soft: C.panel, faint: C.ink3 },
  panel: { bg: C.panel, fg: C.cream, muted: C.mutedDark, soft: C.ink2, faint: C.ink3 },
  accent: { bg: C.accent, fg: C.black, muted: 'rgba(10,10,11,.7)', soft: 'rgba(10,10,11,.1)', faint: 'rgba(10,10,11,.2)' },
};

// Paliers de résolution de runtime.js (LADDER), du plus net au plus léger.
const LADDER = [1, 1, 0.85, 0.85, 0.72, 0.6, 0.5, 0.42, 0.35, 0.3, 0.25];

const write = (name, content) => {
  fs.writeFileSync(new URL(name, OUT), content);
  console.log(`${name.padEnd(24)} ${(content.length / 1024).toFixed(1)} Ko`);
};

const card = (w, h, fill) => `<rect width="${w}" height="${h}" rx="${R}" fill="${fill}"/>`;

function fits(str, cls, size, maxW, where) {
  if (measure(str, cls, size) > maxW) throw new Error(`Texte trop long (${where}) : ${str}`);
}

// Barre de FPS : piste grise, remplissage proportionnel à 60 FPS.
function fpsBar(x, y, w, fps, color, delay) {
  const fill = (w * Math.min(fps, 60) / 60).toFixed(1);
  return `<rect x="${x}" y="${y}" width="${w}" height="8" rx="4" fill="${C.ink3}"/><rect x="${x}" y="${y}" width="${fill}" height="8" rx="4" fill="${color}" class="fb" style="transform-origin:left;${anim('wipe', 1.1, delay)}"/>`;
}

// ---------- Bannière ----------

function hero() {
  const h = 480;
  const t = splitTitle(['Three.js,', 'taillé pour', 'les sites.'], { x: 40, y: 172, size: 56, lh: 62, fill: C.cream, highlight: new Set(['sites']), hlText: C.black, delay: 0.2 });

  const tags = ['esbuild', 'WebGL2', 'Firefox', 'sans GPU'];
  let rx = 40;
  const pills = tags.map((tag, i) => {
    const w = measure(tag, 'm5', 12, 0.04) + 28;
    const g = `<g style="${anim('rise', 0.7, t.end + 0.25 + i * 0.07)}"><rect x="${rx}" y="398" width="${w.toFixed(1)}" height="32" rx="16" stroke="${C.lineDark}"/>${text(tag, { x: (rx + 14).toFixed(1), y: 418.5, size: 12, cls: 'm5', fill: C.cream, tracking: 0.04 })}</g>`;
    rx += w + 10;
    return g;
  }).join('');
  if (rx > 470) throw new Error('Pastilles de la bannière trop larges');

  const px = 500, py = 84, pw = 460, ph = 356, inner = pw - 48;
  const row = (y, name, sub, fps, color, delay) => `<g style="${anim('rise', 0.8, delay)}">
${text(name, { x: px + 24, y, size: 16, cls: 's5', fill: C.cream })}${text(sub, { x: px + 24, y: y + 22, size: 13, fill: C.mutedDark })}
${text(String(fps), { x: px + pw - 64, y: y + 18, size: 46, cls: 's5', fill: color, anchor: 'end', tracking: -0.03 })}${text('FPS', { x: px + pw - 24, y: y + 18, size: 11, cls: 'm5', fill: C.mutedDark, anchor: 'end', tracking: 0.08 })}</g>
${fpsBar(px + 24, y + 42, inner, fps, color, delay + 0.3)}`;

  const barW = 28, gap = (inner - LADDER.length * barW) / (LADDER.length - 1), base = 420, maxH = 34;
  const ladder = LADDER.map((r, i) => {
    const bh = Math.max(6, maxH * r);
    const x = px + 24 + i * (barW + gap);
    return `<rect x="${x.toFixed(1)}" y="${(base - bh).toFixed(1)}" width="${barW}" height="${bh.toFixed(1)}" rx="4" fill="${i === 0 ? C.accent : C.ink3}" class="fb" style="transform-origin:bottom;${anim('pop', 0.5, 1.6 + i * 0.05)}"/>`;
  }).join('');

  const panel = `<g style="${anim('fade', 0.8, 0.25)}"><rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="${R}" fill="${C.panel}"/>
${text('tres-gourmand.html', { x: px + 24, y: 118, size: 13, cls: 'm5', fill: C.cream })}${text('CHROMIUM · MAC M5', { x: px + pw - 24, y: 117.5, size: 11, cls: 'm5', fill: C.mutedDark, anchor: 'end', tracking: 0.08 })}
<path d="M${px} 136.5h${pw}" stroke="${C.lineDark}"/></g>
${row(176, 'Three.js normal', 'qualité maximale fixe', 17, C.bad, 0.7)}
${row(266, 'three-site', 'résolution adaptée, agrandie net', 60, C.accent, 0.95)}
${monoLabel('11 paliers de qualité', { x: px + 24, y: 372, size: 11, fill: C.mutedDark, delay: 1.4 })}
${ladder}`;

  const body = `${card(W, h, C.black)}
${monoLabel('three-site', { x: 40, y: 52, fill: C.cream, delay: 0.05 })}
${monoLabel('Plugin esbuild + renderer', { x: 960, y: 52, fill: C.accent, anchor: 'end', delay: 0.1 })}
${t.svg}
${text('Plus léger au build, adaptatif à l’exécution,', { x: 40, y: 340, size: 18, fill: C.mutedDark, style: anim('rise', 0.8, t.end) })}
${text('et une image fixe quand la machine ne suit pas.', { x: 40, y: 366, size: 18, fill: C.mutedDark, style: anim('rise', 0.8, t.end + 0.06) })}
${pills}
${panel}`;
  write('hero.svg', svg(W, h, body, { title: 'three-site : Three.js taillé pour les sites, plus léger au build, adaptatif à l’exécution, avec une image fixe quand la machine ne suit pas. Scène très gourmande sur Chromium : 17 FPS avec Three.js normal, 60 FPS avec three-site' }));
}

// ---------- Schéma : du build à l'image ----------

function flow() {
  const h = 440, cy = 220, r = 52;
  const nodes = [
    { x: 125, name: 'Build', sub: 'shaders inutiles retirés', fill: C.accent, ic: 'cube', color: C.black },
    { x: 375, name: 'Démarrage', sub: 'sonde GPU, palier choisi', fill: C.ink3, ic: 'chip', color: C.cream },
    { x: 625, name: 'Chaque seconde', sub: 'FPS mesurés, qualité ajustée', fill: C.ink3, ic: 'gauge', color: C.cream },
    { x: 875, name: 'Repli', sub: 'image fixe si trop lent', fill: C.cream, ic: 'image', color: C.black },
  ];
  const span = nodes[1].x - nodes[0].x - 2 * r - 28;
  const labels = [['ESBUILD', 'APP.JS'], ['WEBGL2', 'PALIER'], ['< 20 FPS', 'POSTER']];
  let lanes = '';
  for (let seg = 0; seg < 3; seg++) {
    const x1 = nodes[seg].x + r + 14;
    const mid = x1 + span / 2;
    labels[seg].forEach((l) => fits(l, 'm5', 11, span, 'flèche'));
    lanes += `<g style="${anim('fade', 0.8, 0.9 + seg * 0.2)}">
<path d="M${x1} ${cy}h${span}" stroke="${C.ink3}" stroke-width="2" stroke-dasharray="1 9" stroke-linecap="round"/>
${text(labels[seg][0], { x: mid, y: cy - 20, size: 11, cls: 'm5', fill: C.mutedDark, anchor: 'middle', tracking: 0.04 })}
${text(labels[seg][1], { x: mid, y: cy + 32, size: 11, cls: 'm5', fill: C.mutedDark, anchor: 'middle', tracking: 0.04 })}</g>`;
    for (let k = 0; k < 2; k++) {
      const delay = -(k * 1.2 + seg * 0.4);
      lanes += `<rect x="${x1 - 5}" y="${cy - 5}" width="10" height="10" rx="3" fill="${C.accent}" style="animation:right 2.4s linear ${delay.toFixed(2)}s infinite"/>`;
    }
  }
  const boxes = nodes.map((n, i) => {
    fits(n.sub, 's4', 15, 240, 'schéma');
    return `<g class="fb" style="transform-origin:center;${anim('pop', 0.7, 0.2 + i * 0.12)}"><circle cx="${n.x}" cy="${cy}" r="${r}" fill="${n.fill}"/>${icon(n.ic, { x: n.x - 18, y: cy - 18, size: 36, color: n.color })}</g>
${text(n.name, { x: n.x, y: cy + r + 44, size: 21, cls: 's5', fill: C.cream, anchor: 'middle', tracking: -0.03, style: anim('rise', 0.8, 0.4 + i * 0.12) })}
${text(n.sub, { x: n.x, y: cy + r + 70, size: 15, fill: C.mutedDark, anchor: 'middle', style: anim('rise', 0.8, 0.5 + i * 0.12) })}`;
  }).join('');
  const head = splitTitle(['Du build à l’image'], { x: 40, y: 70, size: 30, lh: 30, fill: C.cream });
  const foot = 'Sans WebGL2, la page montre directement l’image de repli : rien ne casse.';
  const body = `${card(W, h, C.black)}
${head.svg}
${monoLabel('le canvas ne change jamais de taille', { x: 960, y: 66, fill: C.accent, anchor: 'end', delay: 0.4 })}
${lanes}${boxes}
<path d="M40 384.5h920" stroke="${C.lineDark}" style="${anim('fade', 0.8, 1.2)}"/>
${text(foot, { x: W / 2, y: 414, size: 15, fill: C.mutedDark, anchor: 'middle', style: anim('fade', 0.8, 1.3) })}`;
  const css = `@keyframes right{from{transform:translateX(0);opacity:0}12%{opacity:1}88%{opacity:1}to{transform:translateX(${span}px);opacity:0}}`;
  write('flow.svg', svg(W, h, body, { css, title: 'Du build à l’image : le plugin retire les shaders inutiles, le démarrage sonde le GPU et choisit un palier, chaque seconde les FPS ajustent la qualité, et une image fixe remplace la 3D si la machine est trop lente' }));
}

// ---------- Tuiles de fonctionnalités ----------

const strike = (x, y, w, delay, color) => `<rect x="${x}" y="${y}" width="${w.toFixed(1)}" height="1.6" fill="${color}" class="fb" style="transform-origin:left;${anim('wipe', 0.5, delay)}"/>`;

const MINI = {
  build: (t) => {
    const removed = ['meshtoon', 'meshmatcap', 'linedashed', 'WebXRManager'];
    return `${text('retirés du build', { x: PAD, y: 44, size: 12, cls: 'm5', fill: t.fg, style: anim('fade', 0.6, 0.1) })}
${removed.map((name, i) => {
    const y = 76 + i * 24;
    const w = measure(name, 'm4', 13);
    return `<g style="${anim('rise', 0.6, 0.25 + i * 0.07)}">${text(name, { x: PAD, y, size: 13, cls: 'm4', fill: t.muted })}</g>${strike(PAD - 2, y - 5, w + 4, 0.8 + i * 0.12, C.bad)}`;
  }).join('')}
${text('démo : 546 → 506 Ko', { x: PAD, y: 176, size: 12, cls: 'm5', fill: C.accent, style: anim('fade', 0.6, 1.4) })}`;
  },

  tier: (t) => {
    const tiers = [['HAUTE', 'ratio 2 · MSAA · ombres'], ['MOYENNE', 'ratio 1,5 · ombres'], ['BASSE', 'ratio 1 · sans ombres']];
    return tiers.map(([name, detail], i) => {
      const y = 28 + i * 46;
      const on = i === 0;
      return `<g style="${anim('rise', 0.6, 0.2 + i * 0.08)}"><rect x="${PAD}" y="${y}" width="${TILE - PAD * 2}" height="38" rx="12" fill="${on ? C.accent : t.soft}"/>
${text(name, { x: PAD + 14, y: y + 24, size: 11, cls: 'm5', fill: on ? C.black : t.fg, tracking: 0.08 })}${text(detail, { x: TILE - PAD - 14, y: y + 24, size: 12, cls: 'm4', fill: on ? C.black : t.muted, anchor: 'end' })}</g>`;
    }).join('');
  },

  adapt: (t) => {
    const barW = 18, gap = (TILE - PAD * 2 - LADDER.length * barW) / (LADDER.length - 1), base = 136, maxH = 100;
    const bars = LADDER.map((r, i) => {
      const bh = maxH * r;
      const x = PAD + i * (barW + gap);
      return `<rect x="${x.toFixed(1)}" y="${(base - bh).toFixed(1)}" width="${barW}" height="${bh.toFixed(1)}" rx="5" fill="${i === 4 ? t.fg : t.faint}" class="fb" style="transform-origin:bottom;${anim('pop', 0.5, 0.2 + i * 0.05)}"/>`;
    }).join('');
    return `${bars}${text('×1', { x: PAD, y: 156, size: 11, cls: 'm5', fill: t.muted })}${text('×0,25', { x: TILE - PAD, y: 156, size: 11, cls: 'm5', fill: t.muted, anchor: 'end' })}`;
  },

  upscale: (t) => {
    const low = ['..###..', '.#####.', '#######', '#######', '#######', '.#####.', '..###..'];
    return `${dotMatrix(low, { x: PAD + 6, y: 46, step: 14, r: 5.5, on: t.fg, off: t.faint, delay: 0.2 })}
<g style="${anim('fade', 0.6, 0.7)}"><path d="M140 88h32" stroke="${t.muted}" stroke-width="2" stroke-linecap="round"/><path d="M166 82l6 6-6 6" stroke="${t.muted}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g>
<circle cx="238" cy="88" r="50" fill="${t.fg}" class="fb" style="transform-origin:center;${anim('pop', 0.7, 0.9)}"/>
${text('canvas fixe, aucun clignotement', { x: PAD, y: 176, size: 12, cls: 'm5', fill: t.muted, style: anim('fade', 0.6, 1.2) })}`;
  },

  shadows: (t) => {
    const ring = (cx, cy, rr, n, color, width) => {
      let d = '';
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2 - Math.PI / 2;
        d += `${i ? 'L' : 'M'}${(cx + Math.cos(a) * rr).toFixed(1)} ${(cy + Math.sin(a) * rr).toFixed(1)}`;
      }
      return `<path d="${d}" stroke="${color}" stroke-width="${width}" stroke-linejoin="round"/>`;
    };
    return `<g class="fb" style="transform-origin:center;${anim('pop', 0.7, 0.2)}">${ring(86, 84, 50, 48, t.fg, 2)}${[0.35, 0.7].map((k) => `<ellipse cx="86" cy="84" rx="${(50 * k).toFixed(1)}" ry="50" stroke="${t.faint}" stroke-width="1.5"/>`).join('')}<path d="M36 84h100" stroke="${t.faint}" stroke-width="1.5"/></g>
<g class="fb" style="transform-origin:center;${anim('pop', 0.7, 0.5)}"><ellipse cx="234" cy="124" rx="46" ry="12" fill="${t.soft}"/>${ring(234, 84, 30, 8, t.fg, 2)}</g>
${text('19,8 M → 3,2 M triangles', { x: PAD, y: 176, size: 12, cls: 'm5', fill: t.muted, style: anim('fade', 0.6, 0.9) })}`;
  },

  fallback: (t) => `<g style="${anim('rise', 0.7, 0.2)}"><rect x="${PAD}" y="28" width="${TILE - PAD * 2}" height="118" rx="12" fill="${t.soft}"/>
<path d="M${PAD + 20} 128l52-48 36 32 26-22 64 38" stroke="${t.fg}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${TILE - PAD - 44}" cy="62" r="12" fill="${t.fg}"/></g>
${text('data-three-site-fallback', { x: PAD, y: 176, size: 12, cls: 'm5', fill: t.muted, style: anim('fade', 0.6, 0.7) })}`,
};

const FEATURES = [
  { slug: 'build', title: 'Build allégé', sub: 'Shaders, WebXR et ombres à la carte', theme: 'dark' },
  { slug: 'tier', title: 'Qualité dès le départ', sub: 'Sonde GPU, puis un palier sur trois', theme: 'panel' },
  { slug: 'adapt', title: 'Résolution qui suit les FPS', sub: 'Baisse vite, remonte lentement', theme: 'accent' },
  { slug: 'upscale', title: 'Agrandissement net', sub: 'Catmull-Rom et renforcement CAS', theme: 'dark' },
  { slug: 'shadows', title: 'Ombres allégées', sub: 'Maillages simplifiés, rendus étalés', theme: 'panel' },
  { slug: 'fallback', title: 'Image de repli', sub: 'Sans WebGL2 ou sous 20 FPS', theme: 'accent' },
];

function feature(f) {
  const t = THEMES[f.theme], h = 280;
  const lines = wrap(f.title, 's5', 26, TILE - PAD * 2);
  const head = splitTitle(lines, { x: PAD, y: 228 - (lines.length - 1) * 28, size: 26, lh: 28, fill: t.fg, delay: 0.35 });
  fits(f.sub, 's4', 15, TILE - PAD * 2, f.slug);
  const body = `${card(TILE, h, t.bg)}${MINI[f.slug](t)}${head.svg}${text(f.sub, { x: PAD, y: 258, size: 15, fill: t.muted, style: anim('rise', 0.7, head.end) })}`;
  write(`feature-${f.slug}.svg`, svg(TILE, h, body, { title: `${f.title} : ${f.sub}` }));
}

// ---------- Chiffres ----------

function stat(file, value, label, theme) {
  const t = THEMES[theme], h = 170;
  let size = 66;
  while (measure(String(value), 's5', size, -0.04) > TILE - PAD * 2) size -= 2;
  fits(label, 's4', 15, TILE - PAD * 2, file);
  const body = `${card(TILE, h, t.bg)}${text(String(value), { x: PAD, y: 102, size, cls: 's5', fill: t.fg, tracking: -0.04, style: anim('rise', 0.9, 0.2) })}${text(label, { x: PAD + 2, y: 138, size: 15, fill: t.muted, style: anim('rise', 0.8, 0.35) })}`;
  write(file, svg(TILE, h, body, { title: `${value} ${label}` }));
}

hero();
flow();
FEATURES.forEach(feature);
stat('stat-chromium.svg', '17 → 60', 'FPS sur Chromium, très gourmand', 'accent');
stat('stat-firefox.svg', '13 → 52', 'FPS sur Firefox, très gourmand', 'dark');
stat('stat-triangles.svg', '-84 %', 'de triangles dessinés par image', 'panel');
