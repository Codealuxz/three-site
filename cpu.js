// Rendu 3D sans WebGL, pour les navigateurs qui n'en proposent plus quand l'accélération graphique est coupée (Chrome 160 et suivants).
// Triangles au z-buffer, éclairage lu dans une matcap : aucun calcul de lumière par pixel. Sans dépendance, utilisable dans un worker.

const BLACK = 0xff000000;
const INSIDE = 0.495;

/**
 * Géométrie compacte : sommets uniques (position + normale) et triangles indexés.
 * Accepte les tableaux d'une BufferGeometry, indexée ou non.
 * `crease` (en degrés) lisse les arêtes moins marquées que cet angle : une courbe reste ronde avec peu de triangles.
 */
export function createCpuGeometry(position, normal, index = null, { crease = 0 } = {}) {
	const count = index ? index.length : position.length / 3;
	if (crease > 0) normal = smoothNormals(position, normal, Math.cos((crease * Math.PI) / 180));
	const known = new Map();
	const vertices = [];
	const triangles = new Uint16Array(count);
	for (let i = 0; i < count; i++) {
		const v = (index ? index[i] : i) * 3;
		const values = [position[v], position[v + 1], position[v + 2], normal[v], normal[v + 1], normal[v + 2]];
		const key = values.map((value) => Math.round(value * 1e4)).join();
		let id = known.get(key);
		if (id === undefined) {
			id = vertices.length / 6;
			if (id > 65535) throw new Error('three-site/cpu : géométrie trop détaillée (65 536 sommets au plus)');
			known.set(key, id);
			vertices.push(...values);
		}
		triangles[i] = id;
	}
	return { vertices: new Float32Array(vertices), triangles };
}

function smoothNormals(position, normal, minDot) {
	const shared = new Map();
	for (let v = 0; v < position.length; v += 3) {
		const key = [position[v], position[v + 1], position[v + 2]].map((value) => Math.round(value * 1e4)).join();
		if (shared.has(key)) shared.get(key).push(v);
		else shared.set(key, [v]);
	}
	const smooth = new Float32Array(normal.length);
	for (const group of shared.values()) {
		// une normale par direction : un sommet partagé par plusieurs triangles d'une même face ne doit pas peser plus
		const directions = [];
		for (const v of group) {
			const n = [normal[v], normal[v + 1], normal[v + 2]];
			if (!directions.some((d) => d[0] * n[0] + d[1] * n[1] + d[2] * n[2] > 0.9999)) directions.push(n);
		}
		for (const v of group) {
			const sum = [0, 0, 0];
			for (const d of directions) {
				if (d[0] * normal[v] + d[1] * normal[v + 1] + d[2] * normal[v + 2] < minDot) continue;
				for (let axis = 0; axis < 3; axis++) sum[axis] += d[axis];
			}
			const length = Math.hypot(...sum) || 1;
			for (let axis = 0; axis < 3; axis++) smooth[v + axis] = sum[axis] / length;
		}
	}
	return smooth;
}

/** Matcap carrée : pixels RGBA d'une sphère éclairée, vue de face. */
export function createMatcap(rgba) {
	const colors = new Uint32Array(rgba.buffer.slice(rgba.byteOffset, rgba.byteOffset + rgba.byteLength));
	return { size: Math.round(Math.sqrt(colors.length)), colors };
}

/** Mélange deux matcaps de même taille dans `out`, pour changer de matière en douceur. */
export function mixMatcaps(a, b, amount, out) {
	const weight = Math.round(Math.min(1, Math.max(0, amount)) * 256);
	for (let i = 0; i < a.colors.length; i++) {
		const from = a.colors[i];
		const to = b.colors[i];
		const rb = ((from & 0xff00ff) * (256 - weight) + (to & 0xff00ff) * weight) / 256;
		const g = ((from & 0xff00) * (256 - weight) + (to & 0xff00) * weight) / 256;
		out.colors[i] = BLACK | (rb & 0xff00ff) | (g & 0xff00);
	}
	return out;
}

function isMirrored(m) {
	return m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]) < 0;
}

/**
 * Petit moteur de rendu : clear(), draw() autant de fois que nécessaire, puis `pixels` à passer à putImageData.
 * La caméra est à l'origine et regarde vers -z : les matrices données à draw() sont déjà dans son repère.
 */
export function createCpuRenderer({ fov = 30 } = {}) {
	let width = 0;
	let height = 0;
	let focal = 1;
	let pixels = new Uint8ClampedArray(0);
	let colors = new Uint32Array(0);
	let depth = new Float32Array(0);
	let screen = new Float32Array(0);

	function setFov(degrees) {
		fov = degrees;
		focal = height / 2 / Math.tan((fov * Math.PI) / 360);
	}

	// coordonnées écran, profondeur (1/distance, linéaire à l'écran) et point de la matcap de chaque sommet
	function project({ vertices }, m, matcapSize) {
		const count = vertices.length / 6;
		if (screen.length < count * 5) screen = new Float32Array(count * 5);
		const out = screen;
		const scale = 1 / Math.hypot(m[0], m[1], m[2]);
		const half = matcapSize / 2;
		const reach = matcapSize * INSIDE;
		const centerX = width / 2;
		const centerY = height / 2;
		for (let i = 0, v = 0, s = 0; i < count; i++, v += 6, s += 5) {
			const px = vertices[v];
			const py = vertices[v + 1];
			const pz = vertices[v + 2];
			const x = m[0] * px + m[4] * py + m[8] * pz + m[12];
			const y = m[1] * px + m[5] * py + m[9] * pz + m[13];
			const z = m[2] * px + m[6] * py + m[10] * pz + m[14];
			const nx = vertices[v + 3];
			const ny = vertices[v + 4];
			const nz = vertices[v + 5];
			const ex = (m[0] * nx + m[4] * ny + m[8] * nz) * scale;
			const ey = (m[1] * nx + m[5] * ny + m[9] * nz) * scale;
			const ez = (m[2] * nx + m[6] * ny + m[10] * nz) * scale;
			// devant la caméra seulement : le triangle entier est écarté plus loin si un sommet passe derrière
			const inverse = z < -0.01 ? -1 / z : 0;
			out[s] = centerX + x * focal * inverse;
			out[s + 1] = centerY - y * focal * inverse;
			out[s + 2] = inverse;
			// même repère que MeshMatcapMaterial : la normale est lue par rapport à la direction du regard
			const toEye = -1 / Math.sqrt(x * x + y * y + z * z);
			const vx = x * toEye;
			const vy = y * toEye;
			const vz = z * toEye;
			const side = 1 / Math.sqrt(vz * vz + vx * vx);
			const ax = vz * side;
			const az = -vx * side;
			out[s + 3] = half + (ax * ex + az * ez) * reach;
			out[s + 4] = half - (vy * az * ex + (vz * ax - vx * az) * ey - vy * ax * ez) * reach;
		}
	}

	// tout dans une seule boucle, sur des variables locales : deux fois plus rapide qu'une fonction par triangle
	function fill(triangles, mirrored, { size, colors: light }) {
		const points = screen;
		const target = colors;
		const zBuffer = depth;
		const stride = width;
		const rows = height;
		const last = size - 1;
		const second = mirrored ? 2 : 1;
		const third = 3 - second;
		for (let t = 0; t < triangles.length; t += 3) {
			const a = triangles[t] * 5, b = triangles[t + second] * 5, c = triangles[t + third] * 5;
			const ax = points[a], ay = points[a + 1];
			const bx = points[b], by = points[b + 1];
			const cx = points[c], cy = points[c + 1];
			const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
			// face arrière (l'axe y de l'écran est inversé) ou triangle vu par la tranche
			if (area >= -1e-3) continue;
			const az = points[a + 2], bz = points[b + 2], cz = points[c + 2];
			if (az === 0 || bz === 0 || cz === 0) continue;
			const low = ay < by ? (ay < cy ? ay : cy) : by < cy ? by : cy;
			const high = ay > by ? (ay > cy ? ay : cy) : by > cy ? by : cy;
			const top = low > 0.5 ? Math.ceil(low - 0.5) : 0;
			const bottom = high < rows ? Math.ceil(high - 0.5) : rows;
			if (top >= bottom) continue;
			const inverse = 1 / area;
			const gx1 = (cy - ay) * inverse, gx2 = (ay - by) * inverse;
			const gy1 = (ax - cx) * inverse, gy2 = (bx - ax) * inverse;
			const au = points[a + 3], av = points[a + 4];
			const dz1 = bz - az, dz2 = cz - az;
			const du1 = points[b + 3] - au, du2 = points[c + 3] - au;
			const dv1 = points[b + 4] - av, dv2 = points[c + 4] - av;
			const zx = dz1 * gx1 + dz2 * gx2, zy = dz1 * gy1 + dz2 * gy2;
			const ux = du1 * gx1 + du2 * gx2, uy = du1 * gy1 + du2 * gy2;
			const wx = dv1 * gx1 + dv2 * gx2, wy = dv1 * gy1 + dv2 * gy2;
			// une ligne horizontale coupe deux côtés ; un côté horizontal n'est jamais coupé, sa pente infinie ne sert pas
			const ab = (bx - ax) / (by - ay), bc = (cx - bx) / (cy - by), ca = (ax - cx) / (ay - cy);
			for (let y = top; y < bottom; y++) {
				const row = y + 0.5;
				const aboveA = ay <= row, aboveB = by <= row, aboveC = cy <= row;
				let left = Infinity;
				let right = -Infinity;
				if (aboveA !== aboveB) left = right = ax + (row - ay) * ab;
				if (aboveB !== aboveC) { const x = bx + (row - by) * bc; if (x < left) left = x; if (x > right) right = x; }
				if (aboveC !== aboveA) { const x = cx + (row - cy) * ca; if (x < left) left = x; if (x > right) right = x; }
				const start = left > 0.5 ? Math.ceil(left - 0.5) : 0;
				const end = right < stride ? Math.ceil(right - 0.5) : stride;
				if (start >= end) continue;
				const dx = start + 0.5 - ax;
				const dy = row - ay;
				let z = az + dx * zx + dy * zy;
				let u = au + dx * ux + dy * uy;
				let v = av + dx * wx + dy * wy;
				for (let i = y * stride + start, stop = y * stride + end; i < stop; i++) {
					if (z > zBuffer[i]) {
						zBuffer[i] = z;
						const mu = u < 0 ? 0 : u > last ? last : u | 0;
						const mv = v < 0 ? 0 : v > last ? last : v | 0;
						target[i] = light[mv * size + mu];
					}
					z += zx;
					u += ux;
					v += wx;
				}
			}
		}
	}

	return {
		get width() { return width; },
		get height() { return height; },
		get pixels() { return pixels; },
		get colors() { return colors; },
		setFov,
		resize(nextWidth, nextHeight) {
			if (nextWidth === width && nextHeight === height) return;
			width = nextWidth;
			height = nextHeight;
			pixels = new Uint8ClampedArray(width * height * 4);
			colors = new Uint32Array(pixels.buffer);
			depth = new Float32Array(width * height);
			setFov(fov);
		},
		/** Fond uni (entier ABGR, 0 = transparent), ou image de même taille déjà prête (Uint32Array). */
		clear(background = 0) {
			if (typeof background === 'number') colors.fill(background);
			else colors.set(background);
			depth.fill(0);
		},
		/** matrix : 16 valeurs par colonnes (Matrix4.elements), échelle uniforme, miroir accepté. */
		draw(geometry, matrix, matcap) {
			project(geometry, matrix, matcap.size);
			fill(geometry.triangles, isMirrored(matrix), matcap);
		},
	};
}
