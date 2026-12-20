const { createQualityGovernor, writesDisplayColors } = await import('../runtime.js');
const check = (label, ok) => { console.log(ok ? 'OK ' : 'ÉCHEC', label); if (!ok) process.exitCode = 1; };
function simulate({ costs, seconds = 120, noise = 0, cap = 0, seed = 3, spike = null }) {
	let s = seed; const rand = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
	const g = createQualityGovernor({ levelCount: costs.length });
	let t = 0, changes = 0, fallback = false, late = 0, frames = 0;
	const timeline = [];
	while (t < seconds * 1000) {
		const cost = costs[g.level] * (1 + (rand() - 0.5) * noise);
		let interval = Math.ceil(cost / 16.667) * 16.667;
		if (cap) interval = Math.max(interval, cap);
		if (spike && t >= spike.at && t < spike.at + spike.length) interval = Math.max(interval, spike.ms);
		t += interval;
		if (t > 30000) { frames++; if (interval > 25) late++; }
		const r = g.push(interval);
		if (r?.action === 'level') { changes++; timeline.push(Math.round(t / 1000) + 's→' + r.level); }
		if (r?.action === 'fallback') { fallback = true; break; }
	}
	return { final: g.level, changes, fallback, seconds: (t / 1000).toFixed(1), timeline: timeline.join(' '), lateAfter30s: frames ? (100 * late / frames).toFixed(1) + ' %' : '-' };
}
const costs = [40, 36, 30, 28, 24, 20, 16, 14, 12, 10, 8];
let r = simulate({ costs });
check(`scène lourde : niveau ${r.final}, ${r.changes} changements · ${r.timeline}`, costs[r.final] <= 16.7 && r.changes <= 12);
for (const seed of [3, 7, 11]) {
	r = simulate({ costs, noise: 0.5, seed });
	check(`bruit 50 % (graine ${seed}) : ${r.changes} changements, images en retard après 30 s ${r.lateAfter30s} · ${r.timeline}`, r.changes <= 14 && !r.fallback);
}
r = simulate({ costs: costs.map(() => 10) });
check('scène légère : qualité maximale, aucun changement', r.final === 0 && r.changes === 0);
r = simulate({ costs: costs.map(() => 10), cap: 33.334 });
check(`navigateur bridé à 30 FPS : revient au niveau ${r.final} · ${r.timeline}`, r.final === 0 && !r.fallback);
r = simulate({ costs: costs.map((c) => c * 8) });
check('machine trop lente : image fixe', r.fallback);
r = simulate({ costs: [40, 36, 30, 28, 24, 20, 18, 18, 18, 18, 18] });
check(`coût fixe (plus de gain sous le niveau 6) : s'arrête au niveau ${r.final} · ${r.timeline}`, r.final <= 7 && !r.fallback);
r = simulate({ costs: [40, 36, 30, 28, 24, 20, 18, 18, 18, 18, 18], noise: 0.4, seed: 5 });
check(`coût fixe + bruit : niveau ${r.final}, ${r.changes} changements · ${r.timeline}`, r.final <= 8 && !r.fallback);
r = simulate({ costs: costs.map((c) => c * 1.6), noise: 0.3 });
check(`entre 20 et 60 FPS au plus bas : pas de repli, niveau ${r.final}`, !r.fallback);
for (const frame of [1000, 400, 180]) {
	r = simulate({ costs: costs.map(() => frame) });
	check(`rendu logiciel à ${frame} ms par image : image fixe après ${r.seconds} s`, r.fallback && r.seconds < 8);
}
r = simulate({ costs: costs.map((c, i) => (i === 0 ? 200 : c * 1.2)) });
check(`démarrage à 5 FPS mais niveaux bas jouables : pas d'image fixe, niveau ${r.final} · ${r.timeline}`, !r.fallback);
r = simulate({ costs, spike: { at: 40000, length: 4000, ms: 250 } });
check(`surcharge passagère de 4 s (4 FPS) au niveau le plus bas : pas d'image fixe, niveau ${r.final} · ${r.timeline}`, !r.fallback);
r = simulate({ costs, spike: { at: 40000, length: 1500, ms: 2500 } });
check('deux images de 2,5 s pendant une surcharge : pas d’image fixe', !r.fallback);
r = simulate({ costs, spike: { at: 40000, length: 60000, ms: 250 } });
check(`machine devenue durablement lente : image fixe quand même (après ${r.seconds} s, surcharge à 40 s)`, r.fallback && r.seconds < 60);
// coûts réels relevés sur la scène très gourmande (ms GPU par niveau) : la synchro écran arrondit tout à 33 ms jusqu'au niveau 8
r = simulate({ costs: [48, 44, 37, 34, 30, 26, 22, 19, 16, 14, 12], noise: 0.15 });
check(`synchro écran qui masque les gains : atteint 60 FPS au niveau ${r.final} · ${r.timeline}`, r.final >= 8 && !r.fallback);
// un shader pris à tort pour « déjà en couleurs d'écran » sort sombre et fluo dès que la résolution baisse
const shader = (fragmentShader) => writesDisplayColors({ isShaderMaterial: true, fragmentShader });
check('couleurs : shader maison avec colorspace_fragment ou linearToOutputTexel converti à l’agrandissement', !shader('#include <colorspace_fragment>') && !shader('gl_FragColor = linearToOutputTexel(c);'));
check('couleurs : shader maison sans conversion recopié tel quel, matière three convertie', shader('gl_FragColor = c;') && !writesDisplayColors({ isMeshStandardMaterial: true }));
