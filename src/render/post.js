// Postprocessing: Bloom, dann EIN Vollbild-Durchgang (ACES-Tonemapping + sRGB + Farbstimmung,
// Vignette, Körnung, Crash-Blitz). Seit v1.15 ohne Tilt-Shift (sparte 2 Vollbild-Durchgänge mit bis
// zu 13 Texturzugriffen je Pixel). MSAA nur auf dem Szenen-Puffer (2× ab Pixeldichte > 1,25),
// Bloom in halber Auflösung und auf schwachen Geräten ganz aus (setQuality), AO eingebacken (ao.js).
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { QUALITY } from '../config.js';

const VERT = /* glsl */`
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null },
    uExposure: { value: 1 },
    resolution: { value: new THREE.Vector2(1, 1) },
    time: { value: 0 },
    saturation: { value: 1.04 },
    vignette: { value: 0.4 },
    grain: { value: 0.035 },
    flash: { value: 0 },
    tint: { value: new THREE.Vector3(1, 1, 1) },
    flashColor: { value: new THREE.Color(1, 0.2, 0.2) },
  },
  vertexShader: VERT,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse; uniform float uExposure; uniform vec2 resolution;
    uniform float time, saturation, vignette, grain, flash;
    uniform vec3 flashColor; uniform vec3 tint;
    varying vec2 vUv;
    vec3 acesFit(vec3 v) {
      vec3 a = v * (v + 0.0245786) - 0.000090537;
      vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
      return a / b;
    }
    vec3 display(vec3 color) {
      const mat3 ACESInputMat = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
      const mat3 ACESOutputMat = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
      color *= uExposure / 0.6;
      color = ACESOutputMat * acesFit(ACESInputMat * color);
      color = clamp(color, 0.0, 1.0);
      return mix(pow(color, vec3(0.41666)) * 1.055 - vec3(0.055), color * 12.92, vec3(lessThanEqual(color, vec3(0.0031308))));
    }
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec3 c = display(texture2D(tDiffuse, vUv).rgb);
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(l), c, saturation);
      c *= tint; // Tageszeit-Farbstimmung
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.18);
      c = c / (1.0 + max(c - 0.85, 0.0) * 0.8); // Spitzlichter weich abfangen
      float v = smoothstep(0.95, 0.3, length((vUv - 0.5) * vec2(1.1, 1.0)));
      c *= mix(1.0 - vignette, 1.0, v);
      c = mix(c, flashColor, flash * (1.0 - v * 0.7));
      c += (hash(vUv * resolution + fract(time) * 100.0) - 0.5) * grain;
      gl_FragColor = vec4(c, 1.0);
    }`,
};

export function createPost(renderer, scene, camera) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, {
    type: THREE.HalfFloatType,
    samples: QUALITY === 'low' ? 0 : 4,
  });
  const composer = new EffectComposer(renderer, rt);
  // Die Szene landet in renderTarget2 (MSAA). renderTarget1 wird nicht mehr beschrieben -> kein MSAA.
  composer.renderTarget1.samples = 0;
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  // Bloom in halber Auflösung (weichgezeichnet sieht man den Unterschied nicht)
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 4, size.y / 4), 0.16, 0.5, 1.05);
  const bloomSetSize = bloom.setSize.bind(bloom);
  bloom.setSize = (w, h) => bloomSetSize(Math.max(2, Math.round(w / 2)), Math.max(2, Math.round(h / 2)));
  composer.addPass(bloom);

  const grade = new ShaderPass(FinalShader);
  // Der letzte Durchgang zeichnet direkt auf den Bildschirm: kein Puffertausch, damit die Szene
  // immer im MSAA-Puffer landet
  grade.needsSwap = false;
  grade.material.toneMapped = false; // eigenes ACES im Shader, kein zweites von three.js
  composer.addPass(grade);

  let msaa = QUALITY === 'low' ? 0 : 4; // Obergrenze je Qualitätsstufe
  function applySamples() {
    const samples = Math.min(msaa, renderer.getPixelRatio() > 1.25 ? 2 : 4);
    const srt = composer.renderTarget2;
    if (srt.samples !== samples) { srt.samples = samples; srt.dispose(); }
  }
  function resize() {
    const s = renderer.getDrawingBufferSize(new THREE.Vector2());
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(window.innerWidth, window.innerHeight);
    grade.uniforms.resolution.value.set(s.x, s.y);
    // MSAA an die Pixeldichte anpassen (dynamische Auflösung ändert sie zur Laufzeit)
    applySamples();
  }
  resize();

  return {
    composer, bloom, grade, resize,
    setCamera(cam) { renderPass.camera = cam; renderPass.scene = scene; bloom.threshold = 1.05; },
    // andere Szene (Garage) durch dieselbe Kette schicken, damit auch sie Kantenglättung bekommt
    setScene(sc, cam) { renderPass.scene = sc; renderPass.camera = cam; bloom.threshold = 1.6; },
    // Qualitätsstufe zur Laufzeit: Bloom an/aus, MSAA-Obergrenze
    setQuality({ bloom: bloomOn, msaa: m }) {
      bloom.enabled = bloomOn;
      msaa = m;
      applySamples();
    },
    render(dt, time) {
      grade.uniforms.time.value = time;
      grade.uniforms.uExposure.value = renderer.toneMappingExposure;
      composer.render(dt);
    },
  };
}
