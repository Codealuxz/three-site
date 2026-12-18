// Construit la démo comparative : node examples/demo/build.mjs, puis servir examples/demo/dist
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { brotliCompressSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { threeSite } from '../../plugin.js';

const SRC = fileURLToPath(new URL('./', import.meta.url));
const DIST = SRC + 'dist/';
const SCENES = [
	{ id: 'gourmand', file: 'index.html', label: 'Gourmand', description: '6 400 immeubles animés, matériaux PBR, éclairage d’environnement, ombres 2048 px.' },
	{ id: 'tres-gourmand', file: 'tres-gourmand.html', label: 'Très gourmand', description: '14 400 immeubles, 240 sphères de verre (transmission, dispersion, irisation), ombres 4096 px et 3 lumières ponctuelles avec ombres.' },
];
const VERSIONS = [
	{ id: 'normal', entry: 'main-normal.js', plugins: [], label: 'Three.js normal', note: 'Three.js tel quel : qualité maximale fixe, aucune détection, aucun repli.' },
	{
		id: 'three-site', entry: 'main-site.js', label: 'three-site',
		plugins: [threeSite({ materials: ['standard', 'physical', 'lambert'], shadows: true, xr: false })],
		note: 'Three.js allégé : qualité choisie selon la machine, résolution qui baisse si les FPS chutent, image fixe si c’est trop lent.',
		assets: true,
	},
];
const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

for (const version of VERSIONS) {
	const out = DIST + version.id;
	mkdirSync(out, { recursive: true });
	await build({ entryPoints: [SRC + version.entry], outfile: out + '/app.js', bundle: true, format: 'esm', minify: true, target: 'es2022', legalComments: 'none', plugins: version.plugins, logLevel: 'warning' });
	if (version.assets) for (const file of readdirSync(SRC + 'public')) copyFileSync(SRC + 'public/' + file, `${out}/${file}`);
	const template = readFileSync(SRC + 'page.html', 'utf8');
	for (const scene of SCENES) {
		const nav = SCENES.map((s) => `<a href="${s.file === 'index.html' ? './' : s.file}"${s.id === scene.id ? ' aria-current="page"' : ''}>${s.label}</a>`).join('');
		const html = template
			.replace('__TITLE__', escape(`${scene.label} · ${version.label}`))
			.replace('__SCENE__', scene.id)
			.replace('__VERSION_LABEL__', escape(version.label))
			.replace('__NAV__', nav)
			.replace('__DESCRIPTION__', escape(scene.description))
			.replace('__HUD_TITLE__', escape(version.label))
			.replace('__NOTE__', escape(version.note));
		writeFileSync(`${out}/${scene.file}`, html);
	}
	const js = readFileSync(out + '/app.js');
	console.log(version.id.padEnd(11), 'app.js', (js.length / 1024).toFixed(0), 'Ko minifié,', (brotliCompressSync(js).length / 1024).toFixed(0), 'Ko brotli');
}
