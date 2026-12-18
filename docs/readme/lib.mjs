// Briques des visuels du README. DA du projet : celle de la page de démo
// (noir, vert citron des compteurs de FPS, rouge et jaune des mesures).
import fs from 'node:fs';

const FONTS_DIR = new URL('./fonts/', import.meta.url);

export const C = {
  black: '#0a0a0b',
  panel: '#141416',
  ink2: '#1c1c1f',
  ink3: '#2e2e33',
  cream: '#f5f5f6',
  cream2: '#dcdde0',
  muted: '#b4b7be',
  mutedDark: '#8b8e96',
  accent: '#c6ff3a',
  bad: '#ff5a4e',
  mid: '#f5c94a',
  line: 'rgba(245,245,246,0.08)',
  lineDark: 'rgba(245,245,246,0.1)',
};

export const EASE = 'cubic-bezier(0.22,1,0.36,1)';

const metrics = JSON.parse(fs.readFileSync(new URL('metrics.json', FONTS_DIR), 'utf8'));
const FONT_FILES = { s4: 'Geist-Regular', s5: 'Geist-Medium', m4: 'GeistMono-Regular', m5: 'GeistMono-Medium' };
const fontData = Object.fromEntries(
  Object.entries(FONT_FILES).map(([k, f]) => [k, fs.readFileSync(new URL(`${f}.woff2`, FONTS_DIR)).toString('base64')]),
);

export const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function measure(str, cls = 's4', size = 16, tracking = 0) {
  const m = metrics[FONT_FILES[cls]];
  let w = 0;
  for (const ch of str) {
    if (m.adv[ch] === undefined) throw new Error(`Glyphe absent du sous-ensemble : « ${ch} » dans « ${str} »`);
    w += m.adv[ch] / m.upm * size;
  }
  return w + tracking * size * Math.max(0, [...str].length - 1);
}

export function wrap(str, cls, size, maxW) {
  const lines = [];
  let cur = '';
  for (const word of str.split(' ')) {
    const next = cur ? `${cur} ${word}` : word;
    if (cur && measure(next, cls, size) > maxW) { lines.push(cur); cur = word; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

const FACE = { s4: ['G', 400], s5: ['G', 500], m4: ['M', 400], m5: ['M', 500] };
const fontCss = used => [...used].map(k =>
  `@font-face{font-family:'${FACE[k][0]}';font-weight:${FACE[k][1]};src:url(data:font/woff2;base64,${fontData[k]}) format('woff2')}`).join('');

const BASE_CSS = `
.s4{font-family:'G',Helvetica,Arial,sans-serif;font-weight:400}
.s5{font-family:'G',Helvetica,Arial,sans-serif;font-weight:500}
.m4{font-family:'M',ui-monospace,monospace;font-weight:400}
.m5{font-family:'M',ui-monospace,monospace;font-weight:500}
.fb{transform-box:fill-box}
@keyframes rise{from{opacity:0;transform:translateY(18px)}}
@keyframes fade{from{opacity:0}}
@keyframes pop{from{opacity:0;transform:scale(.4)}}
@keyframes wipe{from{transform:scaleX(0)}}
@keyframes vis{0%,100%{opacity:1}}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:.25}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}.sc{display:none}}
`;

export function svg(w, h, body, { css = '', title = '' } = {}) {
  const used = new Set([...body.matchAll(/class="(s4|s5|m4|m5)\b/g)].map(m => m[1]));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none" role="img"${title ? ` aria-label="${esc(title)}"` : ''}>
${title ? `<title>${esc(title)}</title>` : ''}<defs><style>${fontCss(used)}${BASE_CSS}${css}</style></defs>
${body}
</svg>
`;
}

export const anim = (name, dur, delay = 0, extra = 'both') =>
  `animation:${name} ${dur}s ${EASE} ${delay.toFixed(3)}s ${extra}`;

export function text(str, { x = 0, y = 0, cls = 's4', size = 16, fill = C.black, tracking = 0, anchor = 'start', style = '', extra = '' } = {}) {
  measure(str, cls.split(' ')[0], size);
  const ls = tracking ? ` letter-spacing="${(tracking * size).toFixed(2)}"` : '';
  const an = anchor !== 'start' ? ` text-anchor="${anchor}"` : '';
  const st = style ? ` style="${style}"` : '';
  return `<text x="${x}" y="${y}" class="${cls}" font-size="${size}" fill="${fill}"${ls}${an}${st}${extra}>${esc(str)}</text>`;
}

// Titre découpé mot par mot, apparition en cascade comme le SplitText du site.
export function splitTitle(lines, { x, y, size, lh, fill = C.black, delay = 0, step = 0.06, highlight = null, hlFill = C.accent, hlText = C.black }) {
  const tracking = -0.035;
  const space = measure(' ', 's5', size) * 0.82;
  const wordW = w => measure(w, 's5', size, tracking);
  let marks = '';
  let words = '';
  let i = 0;
  lines.forEach((line, li) => {
    let cx = x;
    const ly = y + li * lh;
    let hl = null;
    const flush = () => {
      if (!hl) return;
      marks += `<rect x="${(hl.x - 8).toFixed(1)}" y="${(ly - size * 0.8).toFixed(1)}" width="${(hl.end - hl.x + 16).toFixed(1)}" height="${(size * 1.02).toFixed(1)}" rx="${(size * 0.14).toFixed(1)}" fill="${hlFill}" class="fb" style="transform-origin:left;${anim('wipe', 0.8, hl.d + 0.3)}"/>`;
      hl = null;
    };
    for (const word of line.split(' ')) {
      const w = wordW(word);
      const d = delay + i * step;
      const isHl = highlight && highlight.has(word.replace(/[.,!?:]/g, ''));
      if (isHl) { if (!hl) hl = { x: cx, d }; hl.end = cx + w; } else flush();
      words += text(word, { x: cx.toFixed(1), y: ly, size, cls: 's5', fill: isHl ? hlText : fill, tracking, style: anim('rise', 0.9, d) });
      cx += w + space;
      i++;
    }
    flush();
  });
  return { svg: marks + words, end: delay + i * step };
}

const SCRAMBLE = '#%&@$*+=<>/|_-01';
function scrambled(str, seed) {
  let s = seed * 9301 + 49297;
  return [...str].map(ch => {
    if (ch === ' ') return ' ';
    s = (s * 9301 + 49297) % 233280;
    return SCRAMBLE[Math.floor(s / 233280 * SCRAMBLE.length)];
  }).join('');
}

// Label en Geist Mono majuscules, avec l'effet ScrambleText du site.
export function monoLabel(str, { x, y, size = 12, fill = C.black, delay = 0, anchor = 'start', tracking = 0.08 } = {}) {
  const up = str.toUpperCase();
  const frames = 4, fd = 0.07;
  let out = '';
  for (let f = 0; f < frames; f++) {
    out += text(scrambled(up, f + up.length), { x, y, size, cls: 'm5 sc', fill, anchor, tracking, extra: ' opacity="0"', style: `animation:vis ${fd}s steps(1) ${(delay + f * fd).toFixed(3)}s 1` });
  }
  return out + text(up, { x, y, size, cls: 'm5', fill, anchor, tracking, style: `animation:fade .01s linear ${(delay + frames * fd).toFixed(3)}s backwards` });
}

// Pictogramme en matrice de points, comme les cartes de projets du site.
export function dotMatrix(rows, { x, y, step = 13, r = 4, on = C.accent, off = C.ink3, delay = 0 } = {}) {
  let out = '';
  rows.forEach((row, ry) => {
    [...row].forEach((ch, rx) => {
      const cx = x + rx * step, cy = y + ry * step;
      out += ch === '#'
        ? `<rect x="${cx - r}" y="${cy - r}" width="${r * 2}" height="${r * 2}" rx="${(r * 0.38).toFixed(1)}" fill="${on}" class="fb" style="${anim('pop', 0.45, delay + (rx + ry) * 0.03)}"/>`
        : `<circle cx="${cx}" cy="${cy}" r="${(r * 0.4).toFixed(1)}" fill="${off}"/>`;
    });
  });
  return out;
}

// Icônes tracées sur une grille de 24, trait de 2.
const ICONS = {
  cube: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
  chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>',
  gauge: '<path d="M4.5 17a8 8 0 1 1 15 0"/><path d="M12 13.5l4-4"/><circle class="dot" cx="12" cy="13.5" r="1.5"/>',
  image: '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M3.5 17l5-5 4 4 2.5-2.5 5.5 5.5"/><circle class="dot" cx="15.5" cy="9" r="1.6"/>',
};

export function icon(name, { x, y, size = 24, color = C.black, width = 2 }) {
  const body = ICONS[name].replace(/class="dot"/g, `class="dot" fill="${color}" stroke="none"`);
  return `<g transform="translate(${x} ${y}) scale(${size / 24})" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${body}</g>`;
}
