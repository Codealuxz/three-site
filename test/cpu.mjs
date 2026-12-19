import { BoxGeometry, Object3D } from 'three';
import { createCpuGeometry, createCpuRenderer, createMatcap, mixMatcaps } from '../cpu.js';
const check = (label, ok) => { console.log(ok ? 'OK ' : 'ÉCHEC', label); if (!ok) process.exitCode = 1; };
const SIZE = 100;
const solid = (r, g, b) => createMatcap(Uint8ClampedArray.from({ length: 16 * 4 }, (_, i) => [r, g, b, 255][i % 4]));
const red = solid(255, 0, 0);
const blue = solid(0, 0, 255);
const box = new BoxGeometry(1, 1, 1);
const cube = createCpuGeometry(box.attributes.position.array, box.attributes.normal.array, box.index.array);
const place = (z, { x = 0, scale = 1, mirror = false } = {}) => {
	const object = new Object3D();
	object.position.set(x, 0, z);
	object.scale.set(mirror ? -scale : scale, scale, scale);
	object.updateMatrix();
	return object.matrix.elements;
};
const renderer = createCpuRenderer({ fov: 90 });
renderer.resize(SIZE, SIZE);
const count = (color) => renderer.colors.reduce((total, value) => total + (value === color ? 1 : 0), 0);
const RED = red.colors[0];
const BLUE = blue.colors[0];

renderer.clear();
renderer.draw(cube, place(-2.5), red);
// face avant à 2 unités, champ de 90° : 1 / (2 * 2) de la largeur
check(`cube de face : ${count(RED)} pixels, 625 attendus`, count(RED) === 625);

renderer.draw(cube, place(-6, { scale: 2 }), blue);
check('un objet plus loin ne recouvre pas le plus proche', count(RED) === 625 && renderer.colors[(SIZE / 2) * SIZE + SIZE / 2] === RED);

renderer.clear();
renderer.draw(cube, place(-2.5, { mirror: true }), red);
check('objet en miroir : mêmes faces visibles', count(RED) === 625);

renderer.clear(BLUE);
renderer.draw(cube, place(3), red);
renderer.draw(cube, place(-2.5, { x: 40 }), red);
check('derrière la caméra ou hors du cadre : rien de dessiné', count(BLUE) === SIZE * SIZE);

check('un cube garde 24 sommets et ses arêtes vives', cube.vertices.length / 6 === 24 && createCpuGeometry(box.attributes.position.array, box.attributes.normal.array, box.index.array, { crease: 25 }).vertices.length / 6 === 24);
check('crease au-dessus de 90° : 8 sommets partagés', createCpuGeometry(box.attributes.position.array, box.attributes.normal.array, box.index.array, { crease: 95 }).vertices.length / 6 === 8);

const mixed = mixMatcaps(red, blue, 0.5, solid(0, 0, 0)).colors[0];
check('mélange de matcaps à moitié', Math.abs((mixed & 255) - 127) <= 1 && Math.abs(((mixed >>> 16) & 255) - 127) <= 1 && mixed >>> 24 === 255);
