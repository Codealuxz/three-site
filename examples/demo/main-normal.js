// Three.js tel qu'on l'utilise d'habitude : qualité maximale, aucune détection, aucun repli
import { ACESFilmicToneMapping, PCFSoftShadowMap, REVISION, WebGLRenderer } from 'three';
import { buildScene } from './scenes.js';
import './hud.js';

const container = document.getElementById('stage');
const stats = { version: 'normal', revision: REVISION, cpuMs: 0 };
window.__demo = stats;
try {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  stats.renderer = renderer;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.toneMapping = ACESFilmicToneMapping;
  container.appendChild(renderer.domElement);
  const demo = buildScene(document.body.dataset.scene, renderer);
  demo.resize(innerWidth, innerHeight);
  addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); demo.resize(innerWidth, innerHeight); });
  renderer.setAnimationLoop((time) => {
    const started = performance.now();
    demo.update(time / 1000);
    renderer.render(demo.scene, demo.camera);
    stats.cpuMs = stats.cpuMs * 0.95 + (performance.now() - started) * 0.05;
  });
} catch (error) {
  console.error('WebGL indisponible, aucun repli dans cette version', error);
  stats.error = String(error?.message ?? error);
  document.body.classList.add('no-webgl');
}
dispatchEvent(new Event('demo:ready'));
