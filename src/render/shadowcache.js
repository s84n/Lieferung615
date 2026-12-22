// Schatten-Cache: Die Stadt steht still, ihre Schatten müssen also nicht 60× pro Sekunde neu gezeichnet
// werden. Sie liegen in einer Kopie der Schattenkarte; pro Bild wird diese Kopie zurückgespielt und nur
// das Bewegte (LKW, Autos, Fußgänger, Kranausleger ...) dazugezeichnet. Neu berechnet wird die Stadt nur,
// wenn lights.follow() die Schattenkamera versetzt (siehe renderer.js). Optisch identisch, nur billiger.
import * as THREE from 'three';

const STATIC_LAYER = 1;

// roots: statische Teilbäume, skip: bewegte Teile darin (Kranausleger)
export function installShadowCache(renderer, lights, roots, skip = []) {
  const { sun } = lights;
  const shadow = sun.shadow;
  const sm = renderer.shadowMap;
  const gl = renderer.getContext();
  const skipSet = new Set();
  for (const s of skip) s.traverse((o) => skipSet.add(o));
  const casters = [];
  for (const r of roots) r.traverse((o) => {
    if (!o.isMesh || !o.castShadow || skipSet.has(o)) return;
    o.layers.enable(STATIC_LAYER);
    casters.push(o);
  });

  let cache = null;        // Kopie der Tiefenkarte, nur Stadt
  let mode = 'off';        // 'store': Karte enthält gerade die Stadt -> sichern, 'load': Kopie zurückspielen
  const fbo = (rt) => renderer.properties.get(rt).__webglFramebuffer;

  function ensureCache(map) {
    if (cache && cache.width === map.width && cache.height === map.height) return;
    cache?.depthTexture.dispose();
    cache?.dispose();
    cache = new THREE.WebGLRenderTarget(map.width, map.height);
    cache.depthTexture = new THREE.DepthTexture(map.width, map.height, THREE.UnsignedIntType);
    cache.depthTexture.format = THREE.DepthFormat; // gleiches Format wie die Schattenkarte (Pflicht für blit)
    renderer.initRenderTarget(cache);
    renderer.setRenderTarget(map);
  }

  // three.js leert die Schattenkarte vor jedem Durchgang; im zweiten Durchgang tritt an diese Stelle die Kopie
  const clear = renderer.clear;
  renderer.clear = function (...args) {
    const map = shadow.map;
    if (mode === 'off' || renderer.getRenderTarget() !== map) return clear.apply(renderer, args);
    if (mode === 'store') ensureCache(map);
    const from = mode === 'store' ? map : cache, to = mode === 'store' ? cache : map;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fbo(from));
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fbo(to));
    gl.blitFramebuffer(0, 0, map.width, map.height, 0, 0, map.width, map.height, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo(map)); // Stand, den three.js erwartet
  };

  const render = sm.render;
  const api = { enabled: true, staticPasses: 0 };
  sm.render = function (list, scene, camera) {
    if (!api.enabled || !list.includes(sun) || sm.autoUpdate === false) return render.call(sm, list, scene, camera);
    const map = shadow.map;
    const stale = lights.shadowDirty || !map || !cache || cache.width !== shadow.mapSize.x;
    if (stale) {
      shadow.camera.layers.set(STATIC_LAYER); // nur die Stadt
      render.call(sm, list, scene, camera);
      shadow.camera.layers.set(0);
      lights.shadowDirty = false;
      api.staticPasses++;
    }
    for (const o of casters) o.castShadow = false;
    mode = stale ? 'store' : 'load';
    try { render.call(sm, list, scene, camera); } finally {
      mode = 'off';
      for (const o of casters) o.castShadow = true;
    }
  };
  return api;
}
