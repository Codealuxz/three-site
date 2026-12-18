// même scène, rendue par three-site : qualité selon la machine, résolution adaptée aux FPS, image fixe si trop lent
import { ACESFilmicToneMapping, PCFSoftShadowMap, REVISION } from 'three';
import { createSiteRenderer } from '../../runtime.js';
import { buildScene } from './scenes.js';
import './hud.js';

const container = document.getElementById('stage');
const sceneName = document.body.dataset.scene;
const stats = { version: 'three-site', revision: REVISION, cpuMs: 0 };
window.__demo = stats;
const site = createSiteRenderer({
  container,
  poster: 'poster-' + sceneName + '.webp',
  shadows: true,
  onFallback(reason) {
    stats.fallback = reason;
    document.body.classList.add('fallback');
    dispatchEvent(new Event('demo:state'));
  },
  onStateChange: () => dispatchEvent(new Event('demo:state')),
});
stats.state = site.state;
if (site.renderer) {
  const { renderer } = site;
  stats.renderer = renderer;
  renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.toneMapping = ACESFilmicToneMapping;
  const demo = buildScene(sceneName, renderer);
  demo.resize(container.clientWidth || innerWidth, container.clientHeight || innerHeight);
  demo.update(0);
  await site.prepare(demo.scene, demo.camera);
  site.start(({ time, size }) => {
    const started = performance.now();
    if (size) demo.resize(size.width, size.height);
    demo.update(time);
    site.render(demo.scene, demo.camera);
    stats.cpuMs = stats.cpuMs * 0.95 + (performance.now() - started) * 0.05;
  });
}
dispatchEvent(new Event('demo:ready'));
