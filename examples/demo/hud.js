// panneau d'infos : FPS, temps par image, qualité, poids du JS, GPU, navigateur
const $ = (id) => document.getElementById(id);
const SAMPLE_WINDOW_MS = 3000;
const TIERS = { high: 'haute', medium: 'moyenne', low: 'basse' };
const intervals = [];
let frames = 0, windowStart = performance.now(), last = 0, fpsNow = 0;

function browserName() {
  const ua = navigator.userAgent;
  const match = ua.match(/(Firefox|Edg|OPR|Chrome|Version)\/(\d+)/);
  if (!match) return ua.slice(0, 40);
  const names = { Firefox: 'Firefox', Edg: 'Edge', OPR: 'Opera', Chrome: 'Chrome', Version: 'Safari' };
  return names[match[1]] + ' ' + match[2] + (/Mobile|Android|iPhone|iPad/.test(ua) ? ' (mobile)' : '');
}

function readGPU(gl) {
  // Firefox donne déjà le nom nettoyé dans RENDERER et signale l'extension comme obsolète
  const ext = /Firefox\//.test(navigator.userAgent) ? null : gl.getExtension('WEBGL_debug_renderer_info');
  const raw = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  return raw.replace(/^ANGLE \((.*)\)$/, '$1').replace(/, Unspecified Version$/, '');
}

const percentile = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : 0);

function update(now) {
  if (last) {
    intervals.push({ at: now, ms: now - last });
    while (intervals.length && now - intervals[0].at > SAMPLE_WINDOW_MS) intervals.shift();
  }
  last = now;
  frames++;
  if (now - windowStart >= 1000) {
    fpsNow = Math.round((frames * 1000) / (now - windowStart));
    frames = 0;
    windowStart = now;
    render();
  }
  requestAnimationFrame(update);
}

function showScreen() {
  $('screen').textContent = innerWidth + '×' + innerHeight + ' @' + (devicePixelRatio || 1).toFixed(2).replace(/\.?0+$/, '') + 'x';
}

function showScript() {
  const entry = performance.getEntriesByName(new URL('app.js', location.href).href)[0];
  if (!entry) return;
  const decoded = Math.round(entry.decodedBodySize / 1024);
  $('js').textContent = entry.transferSize ? Math.round(entry.transferSize / 1024) + ' Ko reçus · ' + decoded + ' Ko' : decoded + ' Ko (cache)';
}

function quality(demo) {
  if (demo.version === 'normal') return 'maximale, fixe';
  if (demo.fallback) return 'image fixe';
  const state = demo.state;
  const parts = [(TIERS[state.tier] ?? state.tier) + ' ' + (state.level + 1) + '/' + state.levels, '×' + state.pixelRatio.toFixed(2)];
  if (state.shadowRate > 1) parts.push('ombres 1/' + state.shadowRate);
  if (state.shadowScale < 1) parts.push('cartes ×' + state.shadowScale);
  return parts.join(' · ');
}

function render() {
  showScreen();
  showScript();
  const demo = window.__demo;
  if (!demo) return;
  if (demo.fallback || !demo.renderer) {
    $('fps').textContent = '–';
    $('fps').className = '';
    for (const id of ['frame', 'cpu', 'res', 'draw']) $(id).textContent = '–';
    $('quality').textContent = demo.fallback ? 'image fixe : ' + demo.fallback.toLowerCase() : quality(demo);
    return;
  }
  const fps = $('fps');
  fps.textContent = fpsNow;
  fps.className = fpsNow >= 50 ? '' : fpsNow >= 30 ? 'mid' : 'bad';
  const sorted = intervals.map((sample) => sample.ms).sort((a, b) => a - b);
  $('frame').textContent = percentile(sorted, 0.5).toFixed(1) + ' ms · p95 ' + percentile(sorted, 0.95).toFixed(1) + ' ms';
  $('cpu').textContent = demo.cpuMs.toFixed(2) + ' ms par image';
  const canvas = demo.renderer.domElement;
  if (demo.state?.upscaling) {
    const scale = demo.state.pixelRatio / demo.state.maxPixelRatio;
    $('res').textContent = Math.round(canvas.width * scale) + '×' + Math.round(canvas.height * scale) + ' → ' + canvas.width + '×' + canvas.height;
  } else {
    $('res').textContent = canvas.width + '×' + canvas.height + ' (×' + demo.renderer.getPixelRatio().toFixed(2) + ')';
  }
  $('quality').textContent = quality(demo);
  const info = demo.renderer.info.render;
  $('draw').textContent = info.calls + ' appels · ' + info.triangles.toLocaleString('fr-FR') + ' tri.';
}

function onReady() {
  const demo = window.__demo;
  $('browser').textContent = browserName();
  $('engine').textContent = 'r' + demo.revision;
  if (!demo.renderer) {
    $('gl').textContent = 'indisponible';
    $('gl').classList.add('err');
    $('gpu').textContent = demo.error ?? demo.fallback ?? '–';
    render();
    return;
  }
  const gl = demo.renderer.getContext();
  const isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
  $('gl').textContent = (isWebGL2 ? 'WebGL 2' : 'WebGL 1') + (demo.renderer.getContextAttributes().antialias ? ' · MSAA' : '');
  $('gpu').textContent = readGPU(gl);
  render();
}

function summary() {
  const lines = [document.title, 'FPS : ' + $('fps').textContent];
  for (const [label, id] of [['Image', 'frame'], ['Script', 'cpu'], ['Rendu', 'res'], ['Qualité', 'quality'], ['Dessin', 'draw'], ['JS', 'js'], ['Écran', 'screen'], ['WebGL', 'gl'], ['GPU', 'gpu'], ['Navigateur', 'browser']]) {
    lines.push(label + ' : ' + $(id).textContent);
  }
  return lines.join('\n');
}

$('copy').addEventListener('click', async () => {
  const button = $('copy');
  try {
    await navigator.clipboard.writeText(summary());
    button.textContent = 'Copié';
  } catch {
    button.textContent = 'Copie refusée';
  }
  setTimeout(() => { button.textContent = 'Copier les infos'; }, 1600);
});

function setCompact(compact) {
  $('hud').classList.toggle('compact', compact);
  $('toggle').textContent = compact ? 'Détails' : 'Réduire';
  $('toggle').setAttribute('aria-expanded', String(!compact));
}
$('toggle').addEventListener('click', () => setCompact(!$('hud').classList.contains('compact')));
setCompact(matchMedia('(max-width: 600px)').matches);

addEventListener('demo:ready', onReady, { once: true });
addEventListener('demo:state', render);
$('browser').textContent = browserName();
requestAnimationFrame(update);
