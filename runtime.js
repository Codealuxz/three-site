import {
	BufferGeometry, Float32BufferAttribute, HalfFloatType, InstancedMesh, Mesh, NoBlending, OrthographicCamera, Scene, ShaderMaterial,
	Vector2, Vector3, WebGLRenderTarget, WebGLRenderer,
} from 'three';

const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic|mesa offscreen/i;

const TIERS = {
	high: { maxPixelRatio: 2, antialias: true, shadows: true },
	medium: { maxPixelRatio: 1.5, antialias: false, shadows: true },
	low: { maxPixelRatio: 1, antialias: false, shadows: false },
};

const MIN_PIXEL_RATIO = 0.5;
// Sous 20 FPS au plus bas niveau, la 3D dessert la page : repli
const TOO_SLOW_MS = 1000 / 20;
// Au-delà, une image isolée est une pause (réveil de veille) ; deux en moins de 30 s, c'est une machine sans GPU
const MAX_MEASURED_DELTA_MS = 2000;
const HOPELESS_WINDOW_MS = 30000;
// On vise 60 FPS : sur un écran 120 Hz, viser 120 coûterait de la netteté pour un gain qu'un site n'a pas besoin
const TARGET_INTERVAL_MS = 1000 / 60;
const WINDOW_MS = 1000;
const MIN_WINDOW_SAMPLES = 4;
// Une image est en retard quand elle rate la synchro écran
const LATE_FACTOR = 1.5;
const DEGRADE_LATE_SHARE = 0.15;
const IMPROVE_LATE_SHARE = 0.03;
const STABLE_WINDOWS_TO_IMPROVE = 3;
// Images ignorées après un changement de niveau : réallocation des tampons, pas représentatives
const SETTLE_FRAMES = 6;
const SETTLE_MS = 400;
// sous 7 FPS aucun palier intermédiaire ne suffira : on saute au plus bas, puis image fixe si ça ne passe toujours pas
const DESPERATE_MS = 150;
const FIRST_COOLDOWN_MS = 8000;
const MAX_COOLDOWN_MS = 120000;
// Descendu au plus bas sans gagner 5 % de cadence : ce ne sont plus les pixels qui coûtent (CPU, géométrie),
// on remonte au dernier niveau utile et on n'en descend plus pendant une minute, plutôt que flouter pour rien
const MIN_GAIN = 0.05;
const FLOOR_MS = 60000;
const MAX_FLOOR_MS = 600000;
// cas particulier : cadence bloquée pile à 30 FPS, très régulière, c'est le navigateur en économie d'énergie
const POWER_SAVER_INTERVAL_MS = 1000 / 30;
const POWER_SAVER_TOLERANCE_MS = 2.5;
const POWER_SAVER_SPREAD_MS = 3;

// Ce qui se voit le moins part en premier : fréquence des ombres ponctuelles, taille des cartes d'ombre, puis résolution
const LADDER = [
	{ resolution: 1, shadowRate: 1, shadowScale: 1 },
	{ resolution: 1, shadowRate: 2, shadowScale: 1 },
	{ resolution: 0.85, shadowRate: 2, shadowScale: 1 },
	{ resolution: 0.85, shadowRate: 3, shadowScale: 0.5 },
	{ resolution: 0.72, shadowRate: 3, shadowScale: 0.5 },
	{ resolution: 0.6, shadowRate: 3, shadowScale: 0.5 },
	{ resolution: 0.5, shadowRate: 3, shadowScale: 0.5 },
	{ resolution: 0.42, shadowRate: 3, shadowScale: 0.5 },
	{ resolution: 0.35, shadowRate: 3, shadowScale: 0.5 },
	{ resolution: 0.3, shadowRate: 3, shadowScale: 0.5 },
	{ resolution: 0.25, shadowRate: 3, shadowScale: 0.5 },
];
const MIN_SHADOW_MAP = 256;
// Renforcement de l'image agrandie : nul à pleine résolution, plus marqué quand on agrandit beaucoup
const MAX_SHARPNESS = 0.35;

// Calque réservé aux ombres : la caméra principale ne le voit pas, les caméras d'ombre si
const SHADOW_LAYER = 31;
const SHADOW_LOD_MIN_TRIANGLES = 1500;
const SHADOW_LOD_TARGET = 500;
const RESCAN_FRAMES = 120;

// Sonde de remplissage : ≤ 4 ms sur tout GPU testé, ~60 ms sur le rendu logiciel que Firefox masque sous le nom du GPU
const FILL_PROBE = { size: 512, draws: 2, runs: 2 };
const SOFTWARE_FILL_MS = 20;
const FILL_VERTEX = '#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.0-1.0,0.0,1.0);}';
const FILL_FRAGMENT = '#version 300 es\nprecision highp float;out vec4 c;void main(){vec2 u=gl_FragCoord.xy*0.01;float v=0.0;for(int i=0;i<8;i++){v+=sin(u.x+float(i))*cos(u.y-float(i));}c=vec4(v,0.0,0.0,1.0);}';

// Agrandissement net d'une image calculée en basse résolution : Catmull-Rom en 5 lectures,
// puis renforcement adaptatif au contraste (CAS d'AMD FidelityFX, licence MIT) après la tonalité
const UPSCALE_VERTEX = 'varying vec2 vUv;\nvoid main(){vUv=position.xy*0.5+0.5;gl_Position=vec4(position.xy,0.0,1.0);}';
const UPSCALE_FRAGMENT = `
uniform sampler2D tSource;
uniform vec2 sourceSize;
uniform float sharpness;
varying vec2 vUv;
vec4 catmullRom(vec2 uv) {
	vec2 samplePos = uv * sourceSize;
	vec2 texPos1 = floor(samplePos - 0.5) + 0.5;
	vec2 f = samplePos - texPos1;
	vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
	vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
	vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
	vec2 w3 = f * f * (-0.5 + 0.5 * f);
	vec2 w12 = w1 + w2;
	vec2 p0 = (texPos1 - 1.0) / sourceSize;
	vec2 p3 = (texPos1 + 2.0) / sourceSize;
	vec2 p12 = (texPos1 + w2 / w12) / sourceSize;
	float a = w12.x * w0.y, b = w0.x * w12.y, c = w12.x * w12.y, d = w3.x * w12.y, e = w12.x * w3.y;
	vec4 result = texture2D(tSource, vec2(p12.x, p0.y)) * a + texture2D(tSource, vec2(p0.x, p12.y)) * b
		+ texture2D(tSource, p12) * c + texture2D(tSource, vec2(p3.x, p12.y)) * d + texture2D(tSource, vec2(p12.x, p3.y)) * e;
	return max(result / (a + b + c + d + e), 0.0);
}
vec3 display(vec3 color) {
	#ifdef TONE_MAPPING
	color = toneMapping(color);
	#endif
	return clamp(color, 0.0, 1.0);
}
void main() {
	vec4 center = catmullRom(vUv);
	vec3 c = display(center.rgb);
	// les 4 texels qui entourent le point : le bicubique ne doit jamais sortir de leur plage (sinon halos autour des reflets)
	vec2 base = (floor(vUv * sourceSize - 0.5) + 0.5) / sourceSize;
	vec2 texel = 1.0 / sourceSize;
	vec3 a = display(texture2D(tSource, base).rgb);
	vec3 b = display(texture2D(tSource, base + vec2(texel.x, 0.0)).rgb);
	vec3 d = display(texture2D(tSource, base + vec2(0.0, texel.y)).rgb);
	vec3 f = display(texture2D(tSource, base + texel).rgb);
	vec3 lo = min(min(a, b), min(d, f));
	vec3 hi = max(max(a, b), max(d, f));
	c = clamp(c, lo, hi);
	if (sharpness > 0.0) {
		vec3 amp = sqrt(clamp(min(lo, 1.0 - hi) / max(hi, vec3(1e-4)), 0.0, 1.0));
		vec3 weight = amp * (-1.0 / mix(8.0, 5.0, sharpness));
		c = clamp((c + (a + b + d + f) * weight) / (1.0 + 4.0 * weight), lo, hi);
	}
	gl_FragColor = vec4(c, center.a);
	#ifndef DISPLAY_OUTPUT
	#include <colorspace_fragment>
	#endif
}`;

function createUpscaler(renderer, samples) {
	const geometry = new BufferGeometry();
	geometry.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
	const material = new ShaderMaterial({
		vertexShader: UPSCALE_VERTEX,
		fragmentShader: UPSCALE_FRAGMENT,
		uniforms: { tSource: { value: null }, sourceSize: { value: new Vector2() }, sharpness: { value: 0 } },
		depthTest: false,
		depthWrite: false,
		blending: NoBlending,
	});
	const quad = new Mesh(geometry, material);
	quad.frustumCulled = false;
	const scene = new Scene();
	scene.add(quad);
	const camera = new OrthographicCamera();
	// HDR avant tonalité : un tampon 8 bits écrêterait les hautes lumières avant ACES
	// la passe d'agrandissement ne lit que la couleur : pas de résolution de la profondeur à chaque image
	const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples, depthBuffer: true, resolveDepthBuffer: false, resolveStencilBuffer: false });
	target.texture.generateMipmaps = false;
	return {
		target,
		scene,
		camera,
		resize(width, height) {
			if (target.width !== width || target.height !== height) target.setSize(width, height);
		},
		// shaders maison qui écrivent déjà des couleurs d'écran : recopie telle quelle, sans tonalité ni sRGB
		setDisplayOutput(display) {
			if (material.toneMapped === !display) return;
			material.toneMapped = !display;
			if (display) material.defines.DISPLAY_OUTPUT = '';
			else delete material.defines.DISPLAY_OUTPUT;
			material.needsUpdate = true;
		},
		present(scale) {
			material.uniforms.tSource.value = target.texture;
			material.uniforms.sourceSize.value.set(target.width, target.height);
			material.uniforms.sharpness.value = Math.min(MAX_SHARPNESS, Math.max(0, (1 - scale) * 1.2));
			renderer.setRenderTarget(null);
			renderer.render(scene, camera);
		},
		dispose() {
			target.dispose();
			material.dispose();
			geometry.dispose();
		},
	};
}

export function buildLevels(maxPixelRatio, sceneAware) {
	const levels = [];
	for (const step of LADDER) {
		const level = {
			pixelRatio: Math.max(MIN_PIXEL_RATIO, Math.round(maxPixelRatio * step.resolution * 100) / 100),
			shadowRate: sceneAware ? step.shadowRate : 1,
			shadowScale: sceneAware ? step.shadowScale : 1,
		};
		const previous = levels.at(-1);
		if (previous && previous.pixelRatio === level.pixelRatio && previous.shadowRate === level.shadowRate && previous.shadowScale === level.shadowScale) continue;
		levels.push(level);
	}
	return levels;
}

/**
 * Choisit un niveau de qualité à partir des intervalles entre images.
 * Baisse vite quand les images ratent la synchro, remonte lentement, et ne retente pas
 * tout de suite un niveau qui a déjà échoué : sinon la netteté pompe en permanence.
 */
export function createQualityGovernor({ levelCount }) {
	let level = 0;
	let samples = [];
	let windowSum = 0;
	let settle = 0;
	let settleUntil = 0;
	let clock = 0;
	let capMs = 0;
	let stableWindows = 0;
	let sinceHopeless = Infinity;
	let trial = null;
	let check = null;
	let floor = Infinity;
	let floorUntil = 0;
	let floorLength = 0;
	// l'image fixe est définitive : il faut plusieurs fenêtres lentes d'affilée, pas un à-coup passager
	// une machine qui a déjà tenu 20 FPS ne tombe en image fixe qu'après une longue période lente (onglet chargé, autre app)
	let slowWindows = 0;
	let provenCapable = false;
	const giveUp = (needed) => (++slowWindows >= (provenCapable ? needed * 4 : needed) ? { action: 'fallback' } : null);
	const cooldownUntil = new Array(levelCount).fill(0);
	const cooldownLength = new Array(levelCount).fill(0);

	function move(to) {
		level = to;
		settle = SETTLE_FRAMES;
		settleUntil = clock + SETTLE_MS;
		stableWindows = 0;
		samples = [];
		windowSum = 0;
		return { action: 'level', level };
	}

	function cooldown(failedLevel) {
		const length = cooldownLength[failedLevel] ? Math.min(MAX_COOLDOWN_MS, cooldownLength[failedLevel] * 2) : FIRST_COOLDOWN_MS;
		cooldownLength[failedLevel] = length;
		cooldownUntil[failedLevel] = clock + length;
	}

	return {
		get level() { return level; },
		get targetMs() { return Math.max(TARGET_INTERVAL_MS, capMs); },
		push(intervalMs) {
			if (intervalMs <= 0) return null;
			clock += Math.min(intervalMs, MAX_MEASURED_DELTA_MS);
			if (intervalMs > MAX_MEASURED_DELTA_MS) {
				// la première image après un changement de niveau peut recompiler des shaders : elle ne compte pas
				if (settle === SETTLE_FRAMES) {
					settle -= 1;
					return null;
				}
				// les images rapides entre deux images très lentes ne prouvent rien : le rendu logiciel alterne les deux
				const repeated = sinceHopeless < HOPELESS_WINDOW_MS;
				sinceHopeless = 0;
				return repeated ? { action: 'fallback' } : null;
			}
			sinceHopeless += intervalMs;
			if (settle > 0 && (settle === SETTLE_FRAMES || clock < settleUntil)) {
				settle -= 1;
				return null;
			}
			settle = 0;
			samples.push(intervalMs);
			windowSum += intervalMs;
			if (windowSum < WINDOW_MS || (samples.length < MIN_WINDOW_SAMPLES && windowSum < WINDOW_MS * 2)) return null;

			const sorted = samples.sort((a, b) => a - b);
			const mean = windowSum / sorted.length;
			const spread = sorted[Math.floor(sorted.length * 0.9)] - sorted[Math.floor(sorted.length * 0.1)];
			const looksCapped = Math.abs(mean - POWER_SAVER_INTERVAL_MS) < POWER_SAVER_TOLERANCE_MS && spread < POWER_SAVER_SPREAD_MS;
			const median = sorted[Math.floor(sorted.length / 2)];
			let variance = 0;
			for (const interval of sorted) variance += (interval - mean) ** 2;
			// erreur type de la moyenne : un gain plus petit que le bruit de mesure ne prouve rien
			const stderr = Math.sqrt(variance) / sorted.length;
			const target = Math.max(TARGET_INTERVAL_MS, capMs);
			let late = 0;
			for (const interval of sorted) if (interval > target * LATE_FACTOR) late += 1;
			const lateShare = late / sorted.length;
			samples = [];
			windowSum = 0;

			if (clock >= floorUntil) floor = Infinity;
			if (median <= TOO_SLOW_MS) {
				slowWindows = 0;
				provenCapable = true;
			}
			if (median > DESPERATE_MS) {
				check = null;
				trial = null;
				return level >= levelCount - 1 ? giveUp(2) : move(levelCount - 1);
			}
			const bad = lateShare > DEGRADE_LATE_SHARE || median > target * 1.25;
			if (check && !bad) check = null;

			if (bad) {
				const lowest = Math.min(levelCount - 1, floor);
				if (check) {
					// avec la synchro écran, 20 ms et 30 ms donnent toutes deux 33 ms : une baisse sans gain ne prouve rien
					// tant qu'on n'a pas tout essayé, on ne conclut qu'arrivé au plus bas
					if (mean < check.meanBefore - Math.max(check.meanBefore * MIN_GAIN, 2 * Math.hypot(stderr, check.stderr))) {
						check = { meanBefore: mean, stderr, startLevel: level };
					} else if (level >= lowest) {
						const back = check.startLevel;
						check = null;
						if (looksCapped) {
							capMs = POWER_SAVER_INTERVAL_MS;
							return move(back);
						}
						if (median > TOO_SLOW_MS && giveUp(3)) return { action: 'fallback' };
						// chaque nouvelle descente sans gain double la durée du plancher : sinon on refloute pour rien chaque minute
						floorLength = Math.min(MAX_FLOOR_MS, floorLength ? floorLength * 2 : FLOOR_MS);
						floor = back;
						floorUntil = clock + floorLength;
						return move(back);
					}
				}
				if (trial) {
					const failed = trial.to;
					const from = trial.from;
					trial = null;
					cooldown(failed);
					return move(from);
				}
				if (level >= lowest) return median > TOO_SLOW_MS ? giveUp(3) : null;
				// le niveau qu'on quitte a échoué, même s'il a tenu un moment : on n'y revient qu'après une pause qui double à chaque échec
				cooldown(level);
				check ??= { meanBefore: mean, stderr, startLevel: level };
				const steps = mean > target * 2 ? 2 : 1;
				return move(Math.min(lowest, level + steps));
			}
			trial = null;
			if (lateShare <= IMPROVE_LATE_SHARE && median <= target * 1.05) {
				stableWindows += 1;
				if (level > 0 && stableWindows >= STABLE_WINDOWS_TO_IMPROVE && clock >= cooldownUntil[level - 1]) {
					trial = { from: level, to: level - 1 };
					check = null;
					return move(level - 1);
				}
			} else {
				stableWindows = 0;
			}
			return null;
		},
	};
}

function readRendererName(gl) {
	const info = gl.getExtension('WEBGL_debug_renderer_info');
	return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
}

function measureFill(gl) {
	const program = gl.createProgram();
	for (const [type, source] of [[gl.VERTEX_SHADER, FILL_VERTEX], [gl.FRAGMENT_SHADER, FILL_FRAGMENT]]) {
		const shader = gl.createShader(type);
		gl.shaderSource(shader, source);
		gl.compileShader(shader);
		gl.attachShader(program, shader);
	}
	gl.linkProgram(program);
	if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
	gl.useProgram(program);
	const pixel = new Uint8Array(4);
	// premier dessin à 1 pixel : la compilation ne doit pas compter dans la mesure
	gl.viewport(0, 0, 1, 1);
	gl.drawArrays(gl.TRIANGLES, 0, 3);
	gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
	gl.viewport(0, 0, FILL_PROBE.size, FILL_PROBE.size);
	let fastest = Infinity;
	for (let run = 0; run < FILL_PROBE.runs; run++) {
		const started = performance.now();
		for (let draw = 0; draw < FILL_PROBE.draws; draw++) gl.drawArrays(gl.TRIANGLES, 0, 3);
		gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
		fastest = Math.min(fastest, performance.now() - started);
	}
	return fastest;
}

function probeContext(attributes, withFill = false) {
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = FILL_PROBE.size;
	const gl = canvas.getContext('webgl2', { ...attributes, antialias: false, depth: false });
	if (!gl) return null;
	const name = readRendererName(gl) ?? '';
	const fillMs = withFill && !SOFTWARE_RENDERER.test(name) ? measureFill(gl) : null;
	gl.getExtension('WEBGL_lose_context')?.loseContext();
	return { name, fillMs };
}

let cachedProbe = null;
const PROBE_STORAGE_KEY = 'three-site:gpu';

// Mis en cache, aussi pour la session : ni les autres renderers de la page ni la page suivante ne refont
// la détection (2 contextes jetables, une compilation et 3 lectures bloquantes)
export function probeGPU() {
	if (cachedProbe) return cachedProbe;
	try {
		cachedProbe = JSON.parse(sessionStorage.getItem(PROBE_STORAGE_KEY));
	} catch {
		cachedProbe = null;
	}
	if (cachedProbe?.webgl2 === undefined) {
		cachedProbe = runProbe();
		try {
			if (cachedProbe.webgl2) sessionStorage.setItem(PROBE_STORAGE_KEY, JSON.stringify(cachedProbe));
		} catch {
			// stockage refusé (navigation privée stricte) : le cache mémoire suffit
		}
	}
	return cachedProbe;
}

function runProbe() {
	if (typeof document === 'undefined') return { webgl2: false, software: false, renderer: null };

	const fast = probeContext({ failIfMajorPerformanceCaveat: true }, true);
	if (fast !== null) {
		const slowFill = fast.fillMs !== null && fast.fillMs > SOFTWARE_FILL_MS;
		return { webgl2: true, software: slowFill || SOFTWARE_RENDERER.test(fast.name), renderer: fast.name, fillMs: fast.fillMs };
	}

	const slow = probeContext({});
	if (slow === null) return { webgl2: false, software: false, renderer: null };
	return { webgl2: true, software: true, renderer: slow.name };
}

export function pickTier(gpu) {
	if (!gpu.webgl2) return 'none';
	if (gpu.software) return 'low';
	const cores = navigator.hardwareConcurrency ?? 8;
	const memory = navigator.deviceMemory ?? 8;
	const coarsePointer = matchMedia('(pointer: coarse)').matches;
	if (cores <= 4 || memory <= 4 || coarsePointer) return 'medium';
	return 'high';
}

const polyhedron = (baseFaces) => (parameters) => {
	const detail = Math.max(0, Math.floor(Math.sqrt(SHADOW_LOD_TARGET / baseFaces)) - 1);
	return detail < parameters.detail ? [parameters.radius, detail] : null;
};
const fewer = (value, factor, minimum) => Math.min(value, Math.max(minimum, Math.round(value * factor)));

// Géométries paramétriques : on sait les reconstruire moins détaillées. Les autres gardent leur ombre d'origine
const SHADOW_LOD_BUILDERS = {
	IcosahedronGeometry: polyhedron(20),
	OctahedronGeometry: polyhedron(8),
	DodecahedronGeometry: polyhedron(36),
	TetrahedronGeometry: polyhedron(4),
	SphereGeometry: (p, f) => [p.radius, fewer(p.widthSegments, f, 12), fewer(p.heightSegments, f, 8), p.phiStart, p.phiLength, p.thetaStart, p.thetaLength],
	TorusGeometry: (p, f) => [p.radius, p.tube, fewer(p.radialSegments, f, 6), fewer(p.tubularSegments, f, 16), p.arc, p.thetaStart, p.thetaLength],
	TorusKnotGeometry: (p, f) => [p.radius, p.tube, fewer(p.tubularSegments, f, 48), fewer(p.radialSegments, f, 6), p.p, p.q],
};
const lowPolyCache = new WeakMap();

// ShaderMaterial sans conversion de sortie : il écrit lui-même les couleurs d'écran, dans une texture comme à l'écran
const writesDisplayColors = (material) => material.isShaderMaterial && !material.fragmentShader.includes('colorspace_fragment');
const boxSize = new Vector3();
const drawingBuffer = new Vector2();

function lowPolyGeometry(geometry) {
	if (lowPolyCache.has(geometry)) return lowPolyCache.get(geometry);
	let low = null;
	const build = SHADOW_LOD_BUILDERS[geometry.type];
	const triangles = (geometry.index ? geometry.index.count : geometry.attributes.position?.count ?? 0) / 3;
	if (build && geometry.parameters && triangles >= SHADOW_LOD_MIN_TRIANGLES && !Object.keys(geometry.morphAttributes).length) {
		const args = build(geometry.parameters, Math.sqrt(SHADOW_LOD_TARGET / triangles));
		if (args) {
			low = new geometry.constructor(...args);
			// la géométrie a pu être déplacée ou déformée après sa création : on ne la remplace que si son encombrement n'a pas bougé
			if (!geometry.boundingBox) geometry.computeBoundingBox();
			low.computeBoundingBox();
			const tolerance = geometry.boundingBox.getSize(boxSize).length() * 0.03;
			if (low.boundingBox.min.distanceTo(geometry.boundingBox.min) > tolerance || low.boundingBox.max.distanceTo(geometry.boundingBox.max) > tolerance) {
				low.dispose();
				low = null;
			}
		}
	}
	lowPolyCache.set(geometry, low);
	return low;
}

function showFallback(container, poster, reason, onFallback) {
	container.dataset.threeSiteFallback = reason;
	onFallback?.(reason);
	container.querySelector('canvas')?.remove();
	if (!poster || container.querySelector('img[data-three-site-poster]')) return;
	const image = document.createElement('img');
	image.src = poster;
	image.alt = '';
	image.decoding = 'async';
	image.dataset.threeSitePoster = '';
	image.style.cssText = 'display:block;width:100%;height:100%;object-fit:cover';
	container.appendChild(image);
}

/**
 * Renderer pensé pour un site : qualité choisie selon la machine puis ajustée aux FPS,
 * rendu coupé hors écran, image de repli sans WebGL2 ou si c'est trop lent.
 * site.render(scene, camera) ajoute les allègements qui demandent de connaître la scène (ombres, transmission).
 */
export function createSiteRenderer({
	container,
	poster = null,
	forceTier = null,
	mode = 'continuous',
	maxFps = 60,
	shadows = false,
	shadowLOD = true,
	adaptive = true,
	fallbackWhenTooSlow = true,
	rendererOptions = {},
	onStateChange = null,
	onFallback = null,
} = {}) {
	if (!container) throw new Error('three-site: container requis');

	const gpu = probeGPU();
	const tier = forceTier ?? pickTier(gpu);
	const state = { tier, gpu, pixelRatio: 1, maxPixelRatio: 1, frames: 0, fallback: null, mode, level: 0, levels: 1, shadowRate: 1, shadowScale: 1, shadowProxies: 0, transmissionScale: 1, upscaling: false, colorMode: 'linear' };
	const noop = { renderer: null, state, start() {}, render() {}, async prepare() {}, setLevel() {}, invalidate() {}, dispose() {} };
	const minIntervalMs = maxFps > 0 ? 1000 / maxFps : 0;

	if (tier === 'none') {
		state.fallback = 'WebGL2 indisponible';
		showFallback(container, poster, state.fallback, onFallback);
		return noop;
	}

	const settings = TIERS[tier];
	if (matchMedia('(prefers-reduced-motion: reduce)').matches) state.mode = 'demand';

	let renderer;
	try {
		renderer = new WebGLRenderer({
			antialias: settings.antialias,
			powerPreference: tier === 'high' ? 'high-performance' : 'low-power',
			alpha: true,
			...rendererOptions,
		});
	} catch (error) {
		console.warn('three-site: création du contexte WebGL impossible', error);
		state.fallback = 'Contexte WebGL refusé';
		showFallback(container, poster, state.fallback, onFallback);
		return noop;
	}

	if (shadows && settings.shadows) renderer.shadowMap.enabled = true;

	const maxPixelRatio = Math.min(window.devicePixelRatio || 1, settings.maxPixelRatio);
	state.pixelRatio = maxPixelRatio;
	state.maxPixelRatio = maxPixelRatio;
	// dimensionné tout de suite à la taille du conteneur : pas de passage par le 300×150 par défaut
	renderer.setDrawingBufferSize(container.clientWidth || 1, container.clientHeight || 1, maxPixelRatio);

	const canvas = renderer.domElement;
	canvas.style.cssText = 'display:block;width:100%;height:100%';
	container.appendChild(canvas);

	let frameCallback = null;
	let disposed = false;
	let renderedThisFrame = false;
	let lastRafTime = 0;
	let vsyncMs = 0;
	let visible = true;
	let looping = false;
	let frameScheduled = false;
	let sizeDirty = true;
	let pendingPixelRatio = null;
	let lastSize = null;
	let lastTime = 0;
	let governor = null;
	let levels = null;
	let sceneAware = false;
	let upscaler = null;
	// avec site.render, la résolution baisse dans une texture agrandie ensuite : le canvas ne change jamais de taille.
	// Sauf en rendu logiciel : chaque lecture de texture y coûte du CPU, la passe plein écran mange plus qu'elle ne rend
	// (mesuré : 6 à 20 FPS avec, 25 à 41 sans), on réduit alors le canvas lui-même
	const canUpscale = !gpu.software && (renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float'));
	// le MSAA de la texture suit celui du canvas, même imposé par rendererOptions (alphaToCoverage en dépend)
	const upscaleSamples = renderer.getContext().getContextAttributes()?.antialias ? 4 : 0;

	// Redimensionner le canvas efface son contenu : on ne le fait qu'au début d'une image, juste avant de la dessiner
	function applyPendingSize() {
		const ratio = pendingPixelRatio ?? renderer.getPixelRatio();
		const ratioChanged = ratio !== renderer.getPixelRatio();
		if (!sizeDirty && !ratioChanged) {
			pendingPixelRatio = null;
			return null;
		}
		const width = container.clientWidth;
		const height = container.clientHeight;
		if (width === 0 || height === 0) return null;
		pendingPixelRatio = null;
		sizeDirty = false;
		const sizeChanged = !lastSize || lastSize.width !== width || lastSize.height !== height;
		// une seule réallocation du canvas, et aucune si rien n'a bougé
		const buffer = renderer.getDrawingBufferSize(drawingBuffer);
		if (ratioChanged || buffer.x !== Math.floor(width * ratio) || buffer.y !== Math.floor(height * ratio)) {
			renderer.setDrawingBufferSize(width, height, ratio);
		}
		if (!sizeChanged) return null;
		lastSize = { width, height };
		return lastSize;
	}

	function renderFrame(time, delta) {
		const size = applyPendingSize();
		renderedThisFrame = false;
		frameCallback({ time: time / 1000, delta: delta / 1000, size });
		state.frames += 1;
	}

	function requestFrame() {
		if (disposed || !frameCallback || state.fallback || !visible) return;
		if (state.mode === 'continuous') {
			if (looping) return;
			looping = true;
			lastTime = 0;
			renderer.setAnimationLoop(tick);
			return;
		}
		if (frameScheduled) return;
		frameScheduled = true;
		requestAnimationFrame((time) => {
			frameScheduled = false;
			if (frameCallback && !state.fallback) renderFrame(time, 0);
		});
	}

	function stopLoop() {
		looping = false;
		renderer.setAnimationLoop(null);
	}

	function applyLevel(index) {
		const level = levels[index];
		state.level = index;
		if (level.pixelRatio !== state.pixelRatio) {
			state.pixelRatio = level.pixelRatio;
			if (!(sceneAware && canUpscale)) pendingPixelRatio = level.pixelRatio;
		}
		state.shadowRate = level.shadowRate;
		state.shadowScale = level.shadowScale;
		onStateChange?.(state);
	}

	function ensureLevels() {
		if (levels) return;
		// sans ombres, les marches qui ne touchent qu'aux ombres ne changeraient rien : seule la résolution compte
		levels = buildLevels(maxPixelRatio, sceneAware && renderer.shadowMap.enabled);
		state.levels = levels.length;
	}

	function adaptQuality(frameMs) {
		if (!adaptive) return;
		ensureLevels();
		governor ??= createQualityGovernor({ levelCount: levels.length });
		const decision = governor.push(frameMs);
		if (!decision) return;
		if (decision.action === 'fallback') {
			if (!fallbackWhenTooSlow) return;
			state.fallback = 'Rendu trop lent sur cette machine';
			teardown();
			showFallback(container, poster, state.fallback, onFallback);
			onStateChange?.(state);
			return;
		}
		applyLevel(decision.level);
	}

	// au retour sur l'onglet, le premier écart mesure l'absence et non le rendu
	function onVisibilityChange() {
		lastTime = 0;
		lastRafTime = 0;
	}
	document.addEventListener('visibilitychange', onVisibilityChange);

	function tick(time) {
		const rafInterval = lastRafTime ? time - lastRafTime : 0;
		lastRafTime = time;
		if (rafInterval > 0 && rafInterval < 100) vsyncMs = vsyncMs ? vsyncMs * 0.9 + rafInterval * 0.1 : rafInterval;
		const isFirstFrame = lastTime === 0;
		// écran 120 Hz et plus : une image sur deux (ou plus) suffit à tenir les 60 visés, pour moitié moins de GPU
		if (!isFirstFrame && minIntervalMs && time - lastTime < minIntervalMs - vsyncMs * 0.6) return;
		const delta = isFirstFrame ? 1000 / 60 : time - lastTime;
		lastTime = time;
		renderFrame(time, delta);
		// image sautée par la page (vue masquée, pause) : elle ne mesure rien, le gouverneur l'ignore
		if (sceneAware && !renderedThisFrame) return;
		if (!isFirstFrame && !document.hidden) adaptQuality(delta);
	}

	// --- allègements liés à la scène, actifs avec site.render ---
	const shadowLights = [];
	const lightInfo = new WeakMap();
	const proxies = new Map();
	let scannedScene = null;
	let lastScanFrame = -Infinity;
	let insideRender = false;
	let shadowScheduling = true;

	function addShadowProxy(mesh) {
		const low = lowPolyGeometry(mesh.geometry);
		if (!low) return;
		const proxy = mesh.isInstancedMesh ? new InstancedMesh(low, mesh.material, mesh.count) : new Mesh(low, mesh.material);
		if (mesh.isInstancedMesh) {
			proxy.instanceMatrix = mesh.instanceMatrix;
			proxy.boundingSphere = mesh.boundingSphere;
		}
		proxy.name = 'three-site:ombre';
		proxy.userData.threeSiteProxy = true;
		proxy.castShadow = true;
		proxy.receiveShadow = false;
		proxy.frustumCulled = mesh.frustumCulled;
		proxy.layers.set(SHADOW_LAYER);
		mesh.add(proxy);
		// le maillage détaillé ne projette plus son ombre pendant le rendu, mais garde la valeur voulue par la page
		Object.defineProperty(mesh, 'castShadow', {
			configurable: true,
			enumerable: true,
			get: () => (insideRender ? false : proxy.castShadow),
			set: (value) => { proxy.castShadow = value; },
		});
		proxies.set(mesh, proxy);
	}

	function scan(scene) {
		scannedScene = scene;
		lastScanFrame = state.frames;
		shadowLights.length = 0;
		const candidates = [];
		let displayMaterials = 0;
		let linearMaterials = 0;
		scene.traverse((object) => {
			if (object.material && !object.userData.threeSiteProxy) {
				for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
					if (writesDisplayColors(material)) displayMaterials += 1;
					else linearMaterials += 1;
				}
			}
			if (object.isLight && object.shadow) {
				let info = lightInfo.get(object);
				if (!info) {
					info = { light: object, baseWidth: object.shadow.mapSize.x, baseHeight: object.shadow.mapSize.y, managed: object.shadow.autoUpdate };
					lightInfo.set(object, info);
				}
				shadowLights.push(info);
			} else if (shadowLOD && object.isMesh && object.castShadow && !object.isSkinnedMesh && !object.userData.threeSiteProxy && !proxies.has(object)) {
				candidates.push(object);
			}
		});
		candidates.forEach(addShadowProxy);
		state.shadowProxies = proxies.size;
		// les deux sortes à la fois : aucune recopie ne convient aux deux, la résolution baisse alors sur le canvas
		state.colorMode = displayMaterials && linearMaterials ? 'mixed' : displayMaterials ? 'display' : 'linear';
	}

	function syncProxies() {
		for (const [mesh, proxy] of proxies) {
			if (!mesh.isInstancedMesh) continue;
			proxy.count = mesh.count;
			proxy.instanceMatrix = mesh.instanceMatrix;
			proxy.boundingSphere = mesh.boundingSphere;
		}
	}

	function scheduleShadows(camera) {
		if (!renderer.shadowMap.enabled || !shadowScheduling) return;
		const layerMask = camera.layers.mask | (1 << SHADOW_LAYER);
		const rate = state.shadowRate;
		renderer.shadowMap.autoUpdate = rate === 1;
		if (rate !== 1) renderer.shadowMap.needsUpdate = true;
		let pointIndex = 0;
		for (const info of shadowLights) {
			const { light } = info;
			const shadow = light.shadow;
			shadow.camera.layers.mask = layerMask;
			const width = Math.max(MIN_SHADOW_MAP, Math.round(info.baseWidth * state.shadowScale));
			const height = Math.max(MIN_SHADOW_MAP, Math.round(info.baseHeight * state.shadowScale));
			if (shadow.mapSize.x !== width || shadow.mapSize.y !== height) {
				shadow.mapSize.set(width, height);
				shadow.map?.dispose();
				shadow.map = null;
			}
			if (!info.managed) continue;
			if (rate === 1 || !light.isPointLight) {
				shadow.autoUpdate = true;
				continue;
			}
			// une ombre ponctuelle coûte 6 rendus de la scène : on les étale sur plusieurs images, sans jamais laisser une carte vide
			shadow.autoUpdate = false;
			shadow.needsUpdate = shadow.map === null || (state.frames + pointIndex) % rate === 0;
			pointIndex += 1;
		}
	}

	function becomeSceneAware() {
		if (scannedScene) return;
		sceneAware = true;
		// une page qui pilote elle-même ses ombres (mises à jour manuelles) les garde
		shadowScheduling = renderer.shadowMap.autoUpdate;
	}

	function render(scene, camera) {
		if (disposed || state.fallback) return;
		renderedThisFrame = true;
		becomeSceneAware();
		if (scene !== scannedScene || state.frames - lastScanFrame >= RESCAN_FRAMES) scan(scene);
		syncProxies();
		scheduleShadows(camera);
		// la transmission (verre) se calcule à la densité de l'écran, pas au double : sa netteté est déjà floutée par la rugosité
		state.transmissionScale = Math.min(1, Math.max(0.5, 1 / state.pixelRatio));
		renderer.transmissionResolutionScale = state.transmissionScale;
		const scale = state.pixelRatio / maxPixelRatio;
		const upscalable = canUpscale && state.colorMode !== 'mixed';
		const upscaling = upscalable && scale < 0.999;
		state.upscaling = upscaling;
		// appliqué au début de l'image suivante, comme tout changement de taille
		const canvasRatio = upscalable ? maxPixelRatio : state.pixelRatio;
		if (renderer.getPixelRatio() !== canvasRatio && pendingPixelRatio !== canvasRatio) pendingPixelRatio = canvasRatio;
		renderer.info.reset();
		renderer.info.autoReset = false;
		insideRender = true;
		try {
			if (upscaling) {
				upscaler ??= createUpscaler(renderer, upscaleSamples);
				upscaler.setDisplayOutput(state.colorMode === 'display');
				const width = Math.max(1, Math.round(canvas.width * scale));
				const height = Math.max(1, Math.round(canvas.height * scale));
				upscaler.resize(width, height);
				renderer.setRenderTarget(upscaler.target);
				renderer.render(scene, camera);
				insideRender = false;
				upscaler.present(scale);
			} else {
				renderer.render(scene, camera);
			}
		} finally {
			insideRender = false;
			renderer.info.autoReset = true;
		}
	}

	async function prepare(scene, camera) {
		if (disposed || state.fallback) return;
		becomeSceneAware();
		scan(scene);
		// compilation parallèle avant la première image : pas d'à-coup au démarrage
		await renderer.compileAsync(scene, camera);
		if (!disposed && !state.fallback && canUpscale && adaptive) warmUpscaler(scene, camera);
	}

	// rendre dans une texture change les shaders (ni tonalité ni sRGB) : on les compile en tâche de fond,
	// sinon la première baisse de résolution fige l'image le temps de tout recompiler
	function warmUpscaler(scene, camera) {
		upscaler ??= createUpscaler(renderer, upscaleSamples);
		upscaler.setDisplayOutput(state.colorMode === 'display');
		const previous = renderer.getRenderTarget();
		renderer.setRenderTarget(upscaler.target);
		const sceneReady = renderer.compileAsync(scene, camera);
		renderer.setRenderTarget(previous);
		Promise.all([sceneReady, renderer.compileAsync(upscaler.scene, upscaler.camera)]).catch((error) => {
			console.warn('three-site : précompilation de l’agrandissement impossible', error);
		});
	}

	const resizeObserver = new ResizeObserver(() => {
		sizeDirty = true;
		requestFrame();
	});
	resizeObserver.observe(container);

	// plusieurs entrées possibles après un défilement rapide : seule la dernière dit l'état actuel
	const intersectionObserver = new IntersectionObserver((entries) => {
		visible = entries[entries.length - 1].isIntersecting;
		if (visible) requestFrame();
		else stopLoop();
	});
	intersectionObserver.observe(container);

	function onContextLost(event) {
		event.preventDefault();
		stopLoop();
	}
	function onContextRestored() {
		requestFrame();
	}
	canvas.addEventListener('webglcontextlost', onContextLost);
	canvas.addEventListener('webglcontextrestored', onContextRestored);

	// libère tout, contexte WebGL compris : un navigateur n'en garde qu'une quinzaine à la fois
	function teardown() {
		if (disposed) return;
		disposed = true;
		stopLoop();
		frameCallback = null;
		resizeObserver.disconnect();
		intersectionObserver.disconnect();
		document.removeEventListener('visibilitychange', onVisibilityChange);
		canvas.removeEventListener('webglcontextlost', onContextLost);
		canvas.removeEventListener('webglcontextrestored', onContextRestored);
		for (const [mesh, proxy] of proxies) {
			const wanted = proxy.castShadow;
			delete mesh.castShadow;
			mesh.castShadow = wanted;
			mesh.remove(proxy);
		}
		proxies.clear();
		upscaler?.dispose();
		renderer.dispose();
		renderer.forceContextLoss();
	}

	return {
		renderer,
		state,
		prepare,
		render,
		start(callback) {
			if (disposed) return;
			frameCallback = callback;
			sizeDirty = true;
			requestFrame();
		},
		// niveau 0 = qualité maximale ; utile avec adaptive: false pour un réglage manuel
		setLevel(index) {
			if (disposed) return;
			ensureLevels();
			applyLevel(Math.min(levels.length - 1, Math.max(0, index)));
			requestFrame();
		},
		invalidate: requestFrame,
		dispose() {
			teardown();
			canvas.remove();
		},
	};
}
