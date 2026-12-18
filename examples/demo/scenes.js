// deux scènes volontairement lourdes, identiques dans les deux versions : seul le renderer change
import {
  BoxGeometry, Color, DirectionalLight, Fog, IcosahedronGeometry, InstancedMesh, Mesh, MeshPhysicalMaterial,
  MeshStandardMaterial, Object3D, PerspectiveCamera, PlaneGeometry, PMREMGenerator, PointLight, Scene
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const BG = 0x0a0a0b;
const ACCENT = 0xc6ff3a;
const SCENES = {
  gourmand: { side: 80, shadowMap: 2048, orbs: 0, radius: 74, height: 40 },
  'tres-gourmand': { side: 120, shadowMap: 4096, orbs: 240, radius: 100, height: 50 },
};
const SPACING = 1.6;

const pointer = { x: 0, y: 0 };
addEventListener('pointermove', (e) => {
  pointer.x = (e.clientX / innerWidth) * 2 - 1;
  pointer.y = (e.clientY / innerHeight) * 2 - 1;
}, { passive: true });

// tirage déterministe : la même ville dans les deux versions
function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

function buildCity(scene, side) {
  const count = side * side;
  const rand = seeded(7);
  const half = ((side - 1) * SPACING) / 2;
  const geometry = new BoxGeometry(1, 1, 1);
  geometry.translate(0, 0.5, 0);
  const mesh = new InstancedMesh(geometry, new MeshStandardMaterial({ roughness: 0.55, metalness: 0.25 }), count);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const heights = new Float32Array(count), spots = new Float32Array(count * 2), dist = new Float32Array(count);
  const color = new Color();
  for (let i = 0; i < count; i++) {
    const x = (i % side) * SPACING - half, z = Math.floor(i / side) * SPACING - half;
    spots[i * 2] = x; spots[i * 2 + 1] = z;
    dist[i] = Math.hypot(x, z);
    heights[i] = 0.6 + Math.pow(rand(), 3) * 10 * (1.25 - Math.min(dist[i] / half, 1));
    color.setHex(rand() < 0.035 ? ACCENT : 0x2a2c31).offsetHSL(0, 0, (rand() - 0.5) * 0.06);
    mesh.setColorAt(i, color);
  }
  scene.add(mesh);
  const ground = new Mesh(new PlaneGeometry(half * 5, half * 5), new MeshStandardMaterial({ color: 0x111114, roughness: 0.9 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const dummy = new Object3D();
  function update(t) {
    for (let i = 0; i < count; i++) {
      const wave = Math.sin(dist[i] * 0.18 - t * 1.6) * 0.5 + 0.5;
      dummy.position.set(spots[i * 2], 0, spots[i * 2 + 1]);
      dummy.scale.set(SPACING * 0.72, heights[i] * (0.55 + 0.45 * wave), SPACING * 0.72);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
  return { update, half };
}

// sphères de verre : transmission, dispersion et irisation, soit un rendu de plus de la scène à chaque image
function buildGlass(scene, count, half) {
  const rand = seeded(11);
  const material = new MeshPhysicalMaterial({
    transmission: 1, thickness: 2, roughness: 0.08, ior: 1.5, dispersion: 0.4, iridescence: 0.7, clearcoat: 1,
    attenuationColor: new Color(ACCENT), attenuationDistance: 8,
  });
  const orbs = new InstancedMesh(new IcosahedronGeometry(1, 12), material, count);
  orbs.castShadow = true;
  const items = Array.from({ length: count }, () => ({
    radius: 8 + rand() * half * 0.85, angle: rand() * Math.PI * 2, y: 7 + rand() * 18,
    size: 0.8 + rand() * 1.8, speed: (0.04 + rand() * 0.1) * (rand() < 0.5 ? -1 : 1),
  }));
  scene.add(orbs);
  const dummy = new Object3D();
  return (t) => {
    for (let i = 0; i < count; i++) {
      const o = items[i], a = o.angle + t * o.speed;
      dummy.position.set(Math.cos(a) * o.radius, o.y + Math.sin(t * 0.8 + i) * 1.2, Math.sin(a) * o.radius);
      dummy.scale.setScalar(o.size);
      dummy.updateMatrix();
      orbs.setMatrixAt(i, dummy.matrix);
    }
    orbs.instanceMatrix.needsUpdate = true;
  };
}

// lumières ponctuelles avec ombres : six rendus de la scène par lumière et par image
function buildPointLights(scene, half) {
  const lights = [ACCENT, 0xffffff, 0x58c7ff].map((hex) => {
    const light = new PointLight(hex, 900, 140, 2);
    light.castShadow = true;
    light.shadow.mapSize.set(1024, 1024);
    light.shadow.bias = -0.002;
    scene.add(light);
    return light;
  });
  return (t) => lights.forEach((light, i) => {
    const a = t * (0.25 + i * 0.07) + (i * Math.PI * 2) / 3;
    light.position.set(Math.cos(a) * half * 0.55, 16 + i * 4, Math.sin(a) * half * 0.55);
  });
}

export function buildScene(name, renderer) {
  const conf = SCENES[name] ?? SCENES.gourmand;
  const scene = new Scene();
  scene.background = new Color(BG);
  scene.fog = new Fog(BG, conf.radius * 0.9, conf.radius * 2.4);
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  scene.environmentIntensity = 0.45;

  const city = buildCity(scene, conf.side);
  const sun = new DirectionalLight(0xffffff, 2.2);
  sun.position.set(60, 90, 40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(conf.shadowMap, conf.shadowMap);
  Object.assign(sun.shadow.camera, { left: -city.half * 1.15, right: city.half * 1.15, top: city.half * 1.15, bottom: -city.half * 1.15, near: 1, far: 320 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);

  const updates = [city.update];
  if (conf.orbs) updates.push(buildGlass(scene, conf.orbs, city.half), buildPointLights(scene, city.half));

  const camera = new PerspectiveCamera(45, 1, 0.5, 700);
  const smooth = { x: 0, y: 0 };
  let last = 0;
  return {
    scene, camera,
    update(t) {
      const dt = last ? Math.min(t - last, 0.1) : 1 / 60;
      last = t;
      smooth.x += (pointer.x - smooth.x) * (1 - Math.exp(-4 * dt));
      smooth.y += (pointer.y - smooth.y) * (1 - Math.exp(-4 * dt));
      for (const update of updates) update(t);
      const angle = t * 0.06 + smooth.x * 0.35;
      camera.position.set(Math.cos(angle) * conf.radius, conf.height - smooth.y * 8, Math.sin(angle) * conf.radius);
      camera.lookAt(0, 4, 0);
    },
    resize(width, height) {
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    },
  };
}
