import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, sep } from 'node:path';

const require = createRequire(import.meta.url);
const THREE_ROOT = dirname(dirname(require.resolve('three')));
const SRC = join(THREE_ROOT, 'src');
const SHADERS = join(SRC, 'renderers', 'shaders');

const MATERIAL_TO_SHADERLIB = {
	basic: 'meshbasic',
	lambert: 'meshlambert',
	phong: 'meshphong',
	standard: 'meshphysical',
	physical: 'meshphysical',
	toon: 'meshtoon',
	matcap: 'meshmatcap',
	normal: 'meshnormal',
	points: 'points',
	dashed: 'linedashed',
	sprite: 'sprite',
	shadow: 'shadow',
	depth: 'depth',
	distance: 'distance',
};

// Utilisés en interne par le renderer (fond de scène, PMREM, cubemaps), jamais retirés
const INTERNAL_SHADERLIB = ['background', 'backgroundCube', 'cube', 'equirect'];
const SHADOW_SHADERLIB = ['depth', 'distance', 'vsm'];
const SHADOW_CHUNKS = ['shadowmap_pars_fragment', 'shadowmap_pars_vertex', 'shadowmap_vertex', 'shadowmask_pars_fragment'];
const PHYSICAL_ONLY_CHUNKS = [
	'clearcoat_normal_fragment_begin',
	'clearcoat_normal_fragment_maps',
	'clearcoat_pars_fragment',
	'iridescence_fragment',
	'iridescence_pars_fragment',
	'transmission_fragment',
	'transmission_pars_fragment',
];
// Définies uniquement par MeshPhysicalMaterial (cf. WebGLPrograms / WebGLProgram)
const PHYSICAL_ONLY_MACROS = new Set([
	'PHYSICAL',
	'USE_ANISOTROPY', 'USE_ANISOTROPYMAP',
	'USE_CLEARCOAT', 'USE_CLEARCOATMAP', 'USE_CLEARCOAT_ROUGHNESSMAP', 'USE_CLEARCOAT_NORMALMAP',
	'USE_DISPERSION',
	'USE_IRIDESCENCE', 'USE_IRIDESCENCEMAP', 'USE_IRIDESCENCE_THICKNESSMAP',
	'USE_SHEEN', 'USE_SHEEN_COLORMAP', 'USE_SHEEN_ROUGHNESSMAP',
	'USE_SPECULAR_COLORMAP', 'USE_SPECULAR_INTENSITYMAP',
	'USE_TRANSMISSION', 'USE_TRANSMISSIONMAP', 'USE_THICKNESSMAP',
]);
// Options de MeshPhysicalMaterial : celles que la page n'utilise pas sortent du shader (option physicalFeatures)
const PHYSICAL_FEATURES = {
	clearcoat: ['USE_CLEARCOAT', 'USE_CLEARCOATMAP', 'USE_CLEARCOAT_ROUGHNESSMAP', 'USE_CLEARCOAT_NORMALMAP'],
	iridescence: ['USE_IRIDESCENCE', 'USE_IRIDESCENCEMAP', 'USE_IRIDESCENCE_THICKNESSMAP'],
	sheen: ['USE_SHEEN', 'USE_SHEEN_COLORMAP', 'USE_SHEEN_ROUGHNESSMAP'],
	transmission: ['USE_TRANSMISSION', 'USE_TRANSMISSIONMAP', 'USE_THICKNESSMAP'],
	anisotropy: ['USE_ANISOTROPY', 'USE_ANISOTROPYMAP'],
	dispersion: ['USE_DISPERSION'],
	specular: ['USE_SPECULAR_COLORMAP', 'USE_SPECULAR_INTENSITYMAP'],
	diffuseRoughness: ['USE_DIFFUSE_ROUGHNESS', 'USE_DIFFUSE_ROUGHNESSMAP'],
	retroreflection: ['USE_RETROREFLECTION'],
};
// Définies par WebGLProgram seulement quand les ombres sont actives, jamais avec le stub
const SHADOW_MACROS = ['USE_SHADOWMAP', 'SHADOWMAP_TYPE_BASIC', 'SHADOWMAP_TYPE_PCF', 'SHADOWMAP_TYPE_PCF_SOFT', 'SHADOWMAP_TYPE_VSM'];
// Appelés directement par WebGLProgram, hors #include
const ALWAYS_CHUNKS = ['tonemapping_pars_fragment', 'colorspace_pars_fragment'];

const WEBXR_STUB = `
import { EventDispatcher } from '../../core/EventDispatcher.js';
let warned = false;
function unavailable() {
	if (!warned) { console.warn('three-site: WebXR retiré du build (option xr: true pour le garder).'); warned = true; }
	return null;
}
class WebXRManager extends EventDispatcher {
	constructor() {
		super();
		this.cameraAutoUpdate = true;
		this.isPresenting = false;
		this._enabled = false;
	}
	get enabled() { return this._enabled; }
	set enabled(value) { if (value) unavailable(); }
	getController() { return unavailable(); }
	getControllerGrip() { return unavailable(); }
	getHand() { return unavailable(); }
	setFramebufferScaleFactor() {}
	setReferenceSpaceType() {}
	getReferenceSpace() { return null; }
	setReferenceSpace() {}
	getBaseLayer() { return null; }
	getBinding() { return null; }
	getFrame() { return null; }
	getSession() { return null; }
	async setSession() { unavailable(); }
	getEnvironmentBlendMode() { return undefined; }
	getDepthTexture() { return null; }
	updateCamera() {}
	getCamera() { return null; }
	getFoveation() { return undefined; }
	setFoveation() {}
	hasDepthSensing() { return false; }
	getDepthSensingMesh() { return null; }
	getCameraTexture() { return null; }
	setAnimationLoop() {}
	dispose() {}
}
export { WebXRManager };
`;

const SHADOWMAP_STUB = `
import { PCFShadowMap } from '../../constants.js';
let warned = false;
function WebGLShadowMap() {
	this.autoUpdate = true;
	this.needsUpdate = false;
	this.type = PCFShadowMap;
	Object.defineProperty(this, 'enabled', {
		get: () => false,
		set: (value) => {
			if (value && !warned) { console.warn('three-site: ombres retirées du build (option shadows: true pour les garder).'); warned = true; }
		},
	});
	this.render = function () {};
}
export { WebGLShadowMap };
`;

function transformGLSL(code, { minify, deadMacros }) {
	return code.replace(/\/\* glsl \*\/`([\s\S]*?)`/g, (match, body) => {
		const stripped = deadMacros.size ? stripDeadBlocks(body.replace(/\r/g, ''), deadMacros) : body;
		if (!minify) return '`' + stripped + '`';
		const minified = stripped
			.replace(/\r/g, '')
			.replace(/\/\*[\s\S]*?\*\//g, '')
			.replace(/\/\/[^\n]*/g, '')
			.split('\n')
			.map((line) => line.trim())
			.filter(Boolean)
			.join('\n');
		return '`\n' + minified + '\n`';
	});
}

function singleMacro(line) {
	const ifdef = line.match(/^#ifdef\s+(\w+)\s*$/);
	if (ifdef) return { macro: ifdef[1], negated: false };
	const ifndef = line.match(/^#ifndef\s+(\w+)\s*$/);
	if (ifndef) return { macro: ifndef[1], negated: true };
	const defined = line.match(/^#if\s+(!)?\s*defined\s*\(\s*(\w+)\s*\)\s*$/);
	if (defined) return { macro: defined[2], negated: Boolean(defined[1]) };
	return null;
}

/**
 * Supprime les blocs #ifdef / #if defined() dont la macro ne sera jamais définie.
 * Seules les conditions à macro unique sont évaluées, les expressions composées restent telles quelles.
 */
export function stripDeadBlocks(glsl, deadMacros) {
	const output = [];
	// keep : bloc conservé tel quel. dead : bloc évalué ici, mode = skip | emit | passthrough
	const stack = [];
	const emitting = (frames = stack) => frames.every((frame) => frame.kind === 'keep' || frame.mode !== 'skip');

	for (const rawLine of glsl.split('\n')) {
		const line = rawLine.trim();
		const top = stack[stack.length - 1];
		const parentsEmit = emitting(stack.slice(0, -1));

		if (/^#if(n?def)?\b/.test(line)) {
			const condition = singleMacro(line);
			if (condition && deadMacros.has(condition.macro)) {
				stack.push({ kind: 'dead', mode: condition.negated ? 'emit' : 'skip', taken: condition.negated, rewritten: false });
				continue;
			}
			if (emitting()) output.push(rawLine);
			stack.push({ kind: 'keep' });
			continue;
		}

		if (top?.kind === 'dead' && /^#elif\b/.test(line)) {
			if (top.taken) top.mode = 'skip';
			else {
				if (parentsEmit) output.push(top.rewritten ? rawLine : rawLine.replace('#elif', '#if'));
				top.rewritten = true;
				top.mode = 'passthrough';
			}
			continue;
		}
		if (top?.kind === 'dead' && /^#else\b/.test(line)) {
			if (top.taken) top.mode = 'skip';
			else if (top.rewritten) {
				if (parentsEmit) output.push(rawLine);
				top.mode = 'passthrough';
			} else {
				top.mode = 'emit';
				top.taken = true;
			}
			continue;
		}
		if (top?.kind === 'dead' && /^#endif\b/.test(line)) {
			if (top.rewritten && parentsEmit) output.push(rawLine);
			stack.pop();
			continue;
		}

		if (emitting()) output.push(rawLine);
		if (/^#endif\b/.test(line)) stack.pop();
	}
	return output.join('\n');
}

function collectIncludes(source, chunkDir, seen) {
	for (const [, name] of source.matchAll(/#include\s+<(\w+)>/g)) {
		if (seen.has(name)) continue;
		seen.add(name);
		const file = join(chunkDir, name + '.glsl.js');
		try {
			collectIncludes(readFileSync(file, 'utf8'), chunkDir, seen);
		} catch (error) {
			// chunk inexistant en fichier (ex. généré) : WebGLProgram lèvera l'erreur lui-même
			if (error.code !== 'ENOENT') throw error;
		}
	}
	return seen;
}

function resolveKeptSets({ materials, shadows, keepChunks }) {
	const unknown = materials.filter((m) => !(m in MATERIAL_TO_SHADERLIB));
	if (unknown.length) {
		throw new Error(`three-site: matériau(x) inconnu(s) ${unknown.join(', ')}. Valeurs possibles : ${Object.keys(MATERIAL_TO_SHADERLIB).join(', ')}`);
	}

	const shaderLib = new Set(INTERNAL_SHADERLIB);
	for (const material of materials) shaderLib.add(MATERIAL_TO_SHADERLIB[material]);
	if (shadows) for (const name of SHADOW_SHADERLIB) shaderLib.add(name);

	const chunkDir = join(SHADERS, 'ShaderChunk');
	const chunks = new Set([...ALWAYS_CHUNKS, ...keepChunks]);
	for (const name of shaderLib) {
		collectIncludes(readFileSync(join(SHADERS, 'ShaderLib', name + '.glsl.js'), 'utf8'), chunkDir, chunks);
	}
	for (const name of keepChunks) {
		collectIncludes(readFileSync(join(chunkDir, name + '.glsl.js'), 'utf8'), chunkDir, chunks);
	}
	if (!shadows) for (const name of SHADOW_CHUNKS) if (!keepChunks.includes(name)) chunks.delete(name);
	if (!materials.includes('physical')) for (const name of PHYSICAL_ONLY_CHUNKS) if (!keepChunks.includes(name)) chunks.delete(name);

	const allChunks = readdirSync(chunkDir).map((f) => f.replace('.glsl.js', ''));
	const allShaderLib = readdirSync(join(SHADERS, 'ShaderLib')).map((f) => f.replace('.glsl.js', ''));

	return {
		removedChunks: new Set(allChunks.filter((c) => !chunks.has(c))),
		removedShaderLib: new Set(allShaderLib.filter((s) => !shaderLib.has(s))),
	};
}

function removedShaderLibModule(name) {
	// GLSL n'accepte que l'ASCII : message en anglais
	const reason = `#error three-site removed the "${name}" shader from this build: add its material to the materials option\n`;
	return `export const vertex = ${JSON.stringify(reason)};\nexport const fragment = ${JSON.stringify(reason)};\n`;
}

export function threeSite(options = {}) {
	const config = {
		materials: options.materials ?? Object.keys(MATERIAL_TO_SHADERLIB),
		xr: options.xr ?? false,
		shadows: options.shadows ?? true,
		keepChunks: options.keepChunks ?? [],
		minifyShaders: options.minifyShaders ?? true,
		physicalFeatures: options.physicalFeatures ?? Object.keys(PHYSICAL_FEATURES),
	};
	const unknownFeatures = config.physicalFeatures.filter((f) => !(f in PHYSICAL_FEATURES));
	if (unknownFeatures.length) {
		throw new Error(`three-site: option(s) physical inconnue(s) ${unknownFeatures.join(', ')}. Valeurs possibles : ${Object.keys(PHYSICAL_FEATURES).join(', ')}`);
	}
	const deadMacros = new Set(config.materials.includes('physical') ? [] : PHYSICAL_ONLY_MACROS);
	for (const [feature, macros] of Object.entries(PHYSICAL_FEATURES)) {
		if (!config.physicalFeatures.includes(feature)) for (const macro of macros) deadMacros.add(macro);
	}
	if (!config.shadows) for (const macro of SHADOW_MACROS) deadMacros.add(macro);
	const { removedChunks, removedShaderLib } = resolveKeptSets(config);

	const chunkPrefix = join(SHADERS, 'ShaderChunk') + sep;
	const libPrefix = join(SHADERS, 'ShaderLib') + sep;
	const xrFile = join(SRC, 'renderers', 'webxr', 'WebXRManager.js');
	const inlineGlslFiles = new Set([
		join(SRC, 'extras', 'PMREMGenerator.js'),
		join(SRC, 'renderers', 'WebGLCubeRenderTarget.js'),
		join(SRC, 'renderers', 'webgl', 'WebGLOutput.js'),
	]);
	const shadowFile = join(SRC, 'renderers', 'webgl', 'WebGLShadowMap.js');

	const plugin = {
		name: 'three-site',
		setup(build) {
			build.onResolve({ filter: /^three$/ }, () => ({ path: join(SRC, 'Three.js') }));
			build.onResolve({ filter: /^three\/src\// }, (args) => ({ path: join(THREE_ROOT, args.path.slice('three/'.length)) }));

			build.onLoad({ filter: /[\\/]three[\\/]src[\\/].*\.js$/ }, (args) => {
				const file = args.path;
				if (!config.xr && file === xrFile) return { contents: WEBXR_STUB, loader: 'js', resolveDir: dirname(file) };
				if (!config.shadows && file === shadowFile) return { contents: SHADOWMAP_STUB, loader: 'js', resolveDir: dirname(file) };

				if (file.startsWith(chunkPrefix) && removedChunks.has(file.slice(chunkPrefix.length).replace('.glsl.js', ''))) {
					return { contents: 'export default "";', loader: 'js' };
				}
				if (file.startsWith(libPrefix) && removedShaderLib.has(file.slice(libPrefix.length).replace('.glsl.js', ''))) {
					return { contents: removedShaderLibModule(file.slice(libPrefix.length).replace('.glsl.js', '')), loader: 'js' };
				}
				if (!config.minifyShaders && !deadMacros.size) return undefined;
				if (file.endsWith('.glsl.js')) {
					return { contents: transformGLSL(readFileSync(file, 'utf8'), { minify: config.minifyShaders, deadMacros }), loader: 'js' };
				}
				// GLSL écrit en ligne dans le JS (PMREM, sortie, cubemaps)
				if (!config.minifyShaders || !inlineGlslFiles.has(file)) return undefined;
				return { contents: transformGLSL(readFileSync(file, 'utf8'), { minify: true, deadMacros }), loader: 'js', resolveDir: dirname(file) };
			});
		},
	};
	// Non énumérable : esbuild refuse les clés inconnues sur un plugin
	Object.defineProperty(plugin, 'stats', {
		value: { removedChunks: removedChunks.size, removedShaderLib: [...removedShaderLib] },
	});
	return plugin;
}
