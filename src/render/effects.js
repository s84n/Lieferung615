// Effekte der Grafikstufen "Hoch" und "Mittel": Partikel (Reifenqualm, Auspuff, Staub, Funken, Konfetti)
// und Lichtflecken (Laternen, Scheinwerfer, Bremslicht). Auf "Schnell"/Handy ist alles aus.
import * as THREE from 'three';

// ---------- Partikel: ein einziger Draw-Call ----------
const MAX = 420;
const VERT = /* glsl */`
  attribute vec4 aPos;   // xyz + Größe
  attribute vec4 aCol;   // rgb + Deckkraft
  attribute vec3 aMisc;  // Drehung, Form (0 weich, 1 Schnipsel), Leuchten (0..1)
  varying vec2 vP; varying vec4 vCol; varying vec2 vMisc;
  void main() {
    vP = position.xy * 2.0; vCol = aCol; vMisc = aMisc.yz;
    float c = cos(aMisc.x), s = sin(aMisc.x);
    vec2 q = position.xy;
    if (aMisc.y > 0.5) q.y *= 0.3 + 0.7 * abs(sin(aMisc.x * 1.7)); // Schnipsel trudeln
    q = mat2(c, s, -s, c) * q * aPos.w;
    vec4 mv = viewMatrix * vec4(aPos.xyz, 1.0);
    mv.xy += q;
    gl_Position = projectionMatrix * mv;
    // Cockpit (Perspektive): direkt vor der Scheibe ausblenden, damit nichts die Sicht nimmt
    if (projectionMatrix[3][3] < 0.5) vCol.a *= smoothstep(2.5, 7.0, -mv.z);
  }`;
const FRAG = /* glsl */`
  uniform vec3 uLight;
  varying vec2 vP; varying vec4 vCol; varying vec2 vMisc;
  void main() {
    float a = vCol.a;
    if (vMisc.x < 0.5) { float d = max(0.0, 1.0 - dot(vP, vP)); a *= d * d; }
    if (a < 0.004) discard;
    vec3 c = vCol.rgb * mix(uLight, vec3(1.0), vMisc.y);
    gl_FragColor = vec4(c * a, a * (1.0 - vMisc.y)); // vormultipliziert: Funken addieren, Qualm deckt
  }`;
const CONFETTI = ['#e4002b', '#ffc21a', '#ffffff', '#2fe08a', '#3d8dff'].map((c) => new THREE.Color(c));
const rnd = (a, b) => a + Math.random() * (b - a);

export class Particles {
  constructor(scene) {
    const plane = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = plane.index;
    geo.setAttribute('position', plane.attributes.position);
    this.attrs = [['aPos', 4], ['aCol', 4], ['aMisc', 3]].map(([n, s]) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * s), s);
      a.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(n, a);
      return a;
    });
    geo.instanceCount = 0;
    this.light = new THREE.Color(1, 1, 1);
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, uniforms: { uLight: { value: this.light } },
      transparent: true, depthWrite: false, premultipliedAlpha: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
    this.list = [];
    this.amount = 1;  // 0 = aus, 0.5 = Mittel, 1 = Hoch
    this.acc = { skid: 0, exhaust: 0, dust: 0 };
  }

  setAmount(a) { this.amount = a; if (!a) this.clear(); }
  clear() { this.list.length = 0; this.mesh.geometry.instanceCount = 0; this.mesh.visible = false; }

  spawn(x, y, z, vx, vy, vz, o) {
    if (this.list.length >= MAX) this.list.shift();
    this.list.push({ x, y, z, vx, vy, vz, t: 0, rot: rnd(0, 6), spin: 0, grav: 0, drag: 1.5, grow: 0, shape: 0, glow: 0, ...o });
  }
  // Anzahl aus Rate und Zeit (bildratenunabhängig)
  count(key, rate, dt) {
    this.acc[key] += rate * this.amount * dt;
    const n = Math.floor(this.acc[key]);
    this.acc[key] -= n;
    return n;
  }

  // Dauer-Effekte am LKW
  emitTruck(truck, dt, onSite) {
    if (!this.amount || dt <= 0) return;
    const f = truck.forward, v = truck.vel;
    if (truck.skid > 0.2) {
      const wheels = truck.rearWheels();
      for (let n = this.count('skid', 70 * truck.skid, dt); n > 0; n--) {
        const w = wheels[n & 1];
        this.spawn(w.x + rnd(-0.15, 0.15), 0.25, w.z + rnd(-0.15, 0.15), v.x * 0.25 + rnd(-0.6, 0.6), rnd(0.5, 1.3), v.y * 0.25 + rnd(-0.6, 0.6),
          { life: rnd(0.6, 1.1), size: 0.7, grow: 2.2, r: 0.86, g: 0.87, b: 0.9, a: 0.4 * truck.skid + 0.12, spin: rnd(-1, 1) });
      }
    }
    if (truck.load > 0.4) {
      for (let n = this.count('exhaust', 16 * truck.load, dt); n > 0; n--) {
        // Auspuff hinter dem Fahrerhaus, rechte Seite
        this.spawn(truck.pos.x + f.x * 0.72 - f.y * 0.95, 0.75, truck.pos.y + f.y * 0.72 + f.x * 0.95, v.x * 0.35 - f.y * 0.8, rnd(0.6, 1.1), v.y * 0.35 + f.x * 0.8,
          { life: rnd(0.5, 0.9), size: 0.3, grow: 1.3, r: 0.32, g: 0.33, b: 0.36, a: 0.3, spin: rnd(-1, 1) });
      }
    }
    const sp = v.length();
    if (onSite && sp > 1.5) {
      for (let n = this.count('dust', 5 * Math.min(sp, 9), dt); n > 0; n--) {
        const s = rnd(-0.9, 0.9);
        this.spawn(truck.pos.x - f.x * 1.4 + f.y * s, 0.3, truck.pos.y - f.y * 1.4 - f.x * s, rnd(-0.7, 0.7), rnd(0.4, 1.1), rnd(-0.7, 0.7),
          { life: rnd(0.8, 1.5), size: 0.8, grow: 1.9, r: 0.78, g: 0.62, b: 0.4, a: 0.32, spin: rnd(-0.6, 0.6) });
      }
    }
  }

  sparks(x, y, z, strength = 1) {
    for (let n = Math.round(22 * this.amount * Math.min(1.5, strength)); n > 0; n--) {
      const a = rnd(0, Math.PI * 2), s = rnd(2, 8);
      this.spawn(x, y, z, Math.cos(a) * s, rnd(2, 7), Math.sin(a) * s,
        { life: rnd(0.25, 0.6), size: rnd(0.14, 0.28), r: 5, g: 2.4, b: 0.6, a: 1, grav: 16, drag: 0.8, glow: 1 });
    }
  }

  confetti(x, z) {
    for (let n = Math.round(60 * this.amount); n > 0; n--) {
      const a = rnd(0, Math.PI * 2), s = rnd(0.8, 4.5), c = CONFETTI[n % CONFETTI.length];
      this.spawn(x, 1.6, z, Math.cos(a) * s, rnd(6, 11), Math.sin(a) * s,
        { life: rnd(1.3, 2.2), size: rnd(0.2, 0.32), r: c.r, g: c.g, b: c.b, a: 1, grav: 11, drag: 1.6, spin: rnd(-9, 9), shape: 1, glow: 0 });
    }
  }

  update(dt) {
    if (!this.amount) return;
    const L = this.list;
    let k = 0;
    for (const p of L) {
      p.t += dt;
      if (p.t >= p.life) continue;
      const d = Math.exp(-p.drag * dt);
      p.vx *= d; p.vz *= d; p.vy = p.vy * d - p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 0.08) { p.y = 0.08; p.vy = 0; p.vx *= 0.8; p.vz *= 0.8; p.spin *= 0.8; }
      p.rot += p.spin * dt;
      L[k++] = p;
    }
    L.length = k;
    const [pos, col, misc] = this.attrs.map((a) => a.array);
    for (let i = 0; i < k; i++) {
      const p = L[i], q = p.t / p.life;
      const fade = p.shape || p.glow ? Math.min(1, (1 - q) * 4) : Math.min(1, q * 8) * (1 - q);
      pos[i * 4] = p.x; pos[i * 4 + 1] = p.y; pos[i * 4 + 2] = p.z; pos[i * 4 + 3] = p.size + p.grow * q;
      col[i * 4] = p.r; col[i * 4 + 1] = p.g; col[i * 4 + 2] = p.b; col[i * 4 + 3] = p.a * fade;
      misc[i * 3] = p.rot; misc[i * 3 + 1] = p.shape; misc[i * 3 + 2] = p.glow;
    }
    this.mesh.geometry.instanceCount = k;
    this.mesh.visible = k > 0;
    if (k) for (const a of this.attrs) { a.clearUpdateRanges(); a.addUpdateRange(0, k * a.itemSize); a.needsUpdate = true; }
  }
}

// ---------- Lichtflecken auf dem Boden ----------
// Statt echter Lichtquellen (teuer für jeden Pixel) hellen flache Flächen den Untergrund auf:
// Ergebnis = Untergrund × (1 + Lichtfarbe). Dadurch bleibt die Straßenstruktur im Licht sichtbar.
function lightTexture(draw) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const img = g.createImageData(128, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const v = Math.max(0, Math.min(1, draw((x + 0.5) / 64 - 1, (y + 0.5) / 128)));
    const i = (y * 128 + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.round(v * 255);
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const poolMat = (map) => new THREE.MeshBasicMaterial({
  map, transparent: true, depthWrite: false, fog: false, toneMapped: false,
  blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
});
const Y = 0.3; // knapp über dem Gehweg (0,25 + Beläge)
const MAX_CONES = 34;

export class NightLights {
  constructor(scene, lamps) {
    this.on = true;
    const m = new THREE.Matrix4();
    const round = lightTexture((x, v) => { const r = Math.hypot(x, v * 2 - 1); return Math.pow(1 - ss(0, 1, r), 1.4); });
    this.lampMat = poolMat(round);
    this.lamps = new THREE.InstancedMesh(new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2), this.lampMat, lamps.length);
    lamps.forEach((p, i) => this.lamps.setMatrixAt(i, m.makeTranslation(p.x, Y + 0.01, p.z)));
    // Lichtkegel: schmal am Fahrzeug (v = 1 unten im Canvas), nach vorne breiter und weicher
    const coneTex = lightTexture((x, d) => {
      const w = 0.2 + d * 0.72;
      return (1 - ss(w * 0.35, w, Math.abs(x))) * ss(0, 0.06, d) * Math.pow(1 - d, 1.3) * 1.25;
    });
    this.coneMat = poolMat(coneTex);
    // Canvas-Oberkante (d = 0) liegt am Fahrzeug, Kegel zeigt nach +z
    const coneGeo = new THREE.PlaneGeometry(5.4, 9).rotateX(-Math.PI / 2).translate(0, 0, 4.5);
    this.cones = new THREE.InstancedMesh(coneGeo, this.coneMat, MAX_CONES);
    this.brakeMat = poolMat(round);
    this.brake = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 3.6).rotateX(-Math.PI / 2), this.brakeMat);
    this.brakeK = 0;
    for (const o of [this.lamps, this.cones, this.brake]) { o.frustumCulled = false; o.renderOrder = 2; o.visible = false; scene.add(o); }
  }

  update(night, truck, cars, dt) {
    const lit = this.on && night > 0.02;
    this.lamps.visible = this.cones.visible = lit;
    this.brakeK += ((truck.braking ? 1 : 0) - this.brakeK) * (1 - Math.exp(-dt * 14));
    this.brake.visible = this.on && this.brakeK > 0.03;
    if (this.brake.visible) {
      const f = truck.forward;
      this.brake.position.set(truck.pos.x - f.x * 3.1, Y - 0.02, truck.pos.y - f.y * 3.1);
      this.brake.rotation.y = truck.heading;
      const k = this.brakeK * (0.7 + night * 2.2);
      this.brakeMat.color.setRGB(k, k * 0.06, k * 0.04);
    }
    if (!lit) return;
    this.lampMat.color.setRGB(4.2 * night, 2.6 * night, 1.1 * night);
    this.coneMat.color.setRGB(4.4 * night, 3.6 * night, 2.2 * night);
    let n = 0;
    const put = (x, z, h, off) => {
      _q.setFromAxisAngle(_up, h);
      _p.set(x + Math.sin(h) * off, Y + 0.02, z + Math.cos(h) * off);
      this.cones.setMatrixAt(n++, _m.compose(_p, _q, _one));
    };
    put(truck.pos.x, truck.pos.y, truck.heading, 1.8);
    for (const c of cars) if (n < MAX_CONES && c.ghost <= 0) put(c.pos.x, c.pos.z, c.heading ?? 0, 1.05);
    this.cones.count = n;
    this.cones.instanceMatrix.needsUpdate = true;
  }
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1), _up = new THREE.Vector3(0, 1, 0);
