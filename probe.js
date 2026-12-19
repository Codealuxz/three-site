const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic|mesa offscreen/i;

// Sonde de remplissage : ≤ 4 ms sur tout GPU testé, ~60 ms sur le rendu logiciel que Firefox masque sous le nom du GPU
const FILL_PROBE = { size: 512, draws: 2, runs: 2 };
const SOFTWARE_FILL_MS = 20;
const FILL_VERTEX = '#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.0-1.0,0.0,1.0);}';
const FILL_FRAGMENT = '#version 300 es\nprecision highp float;out vec4 c;void main(){vec2 u=gl_FragCoord.xy*0.01;float v=0.0;for(int i=0;i<8;i++){v+=sin(u.x+float(i))*cos(u.y-float(i));}c=vec4(v,0.0,0.0,1.0);}';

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

// Une fois par page (5 à 17 ms avec GPU). Pas de sessionStorage : Chrome le restaure quand on le relance
// après avoir coupé l'accélération graphique, et la page croirait encore avoir un GPU
export function probeGPU() {
	cachedProbe ??= runProbe();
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
