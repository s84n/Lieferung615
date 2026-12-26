// Crashkurs: eigene Strecke neben der Stadt, auf der Kisten, Mauern und Rohre umgefahren werden sollen.
// Läuft in derselben Physikwelt wie die Liefertour. Die Teile gibt es nur, solange der Kurs aktiv ist.
import * as THREE from 'three';
import { MOBILE } from '../config.js';
import { mulberry32 } from '../util.js';
import { mergeByMaterial } from '../world/builder.js';
import { makeProduct } from '../world/products.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  BODEN, FLUG_PUNKTE, GERAEUMT, GERAEUMT_BONUS, KURS, RAENGE, RAMPE, SERIE, SERIE_PAUSE, STATIONEN, MASSE, TURBO, TURBO_DAUER, ZEITBONUS, ZIEL,
} from './werte.js';

const HALB = KURS.breite / 2;
const matte = (color, roughness = 0.85) => new THREE.MeshStandardMaterial({ color, roughness });
const QUER = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
const GERADE = new THREE.Quaternion();
// Kollisionsgruppen (Mitglied << 16 | trifft): Räder rollen nicht auf losen Teilen, der Räumschild trifft nur lose Teile
const LOS = 4, GRUPPE = {
  fest: (1 << 16) | 0xffff, teil: (LOS << 16) | 0xffff, auto: (8 << 16) | 0xffff, keil: (16 << 16) | LOS,
  rau: (32 << 16) | LOS, schild: (2 << 16) | LOS, lkw: (2 << 16) | 0xffff, unten: (LOS << 16) | (0xffff & ~2), alles: 0xffffffff, raeder: (1 << 16) | (0xffff & ~LOS & ~16 & ~32),
};

function bild(b, h, male) {
  const c = document.createElement('canvas'); c.width = b; c.height = h;
  male(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const holz = () => bild(128, 128, (g) => {
  g.fillStyle = '#b98348'; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 4; i++) { g.fillStyle = i % 2 ? '#c48f54' : '#ad783f'; g.fillRect(0, i * 32, 128, 30); }
  g.strokeStyle = '#7d5228'; g.lineWidth = 13; g.strokeRect(6, 6, 116, 116);
  g.beginPath(); g.moveTo(10, 118); g.lineTo(118, 10); g.stroke();
});
const schild = (s, nr) => bild(1024, 256, (g) => {
  g.fillStyle = '#b5002f'; g.fillRect(0, 0, 1024, 256); g.fillStyle = '#f5b800'; g.fillRect(0, 226, 1024, 30);
  g.fillStyle = '#f5b800'; g.beginPath(); g.arc(120, 112, 72, 0, 7); g.fill();
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#1d2733'; g.font = "900 100px 'Exo 2', sans-serif"; g.fillText(nr, 120, 118);
  g.fillStyle = '#fff'; g.font = "italic 900 92px 'Exo 2', sans-serif"; g.fillText(s.name, 610, 118, 760);
});

export function createCrashkurs({ scene, truck, physik, hooks }) {
  const { R, welt, takt, lkw } = physik;
  const gruppe = new THREE.Group();
  gruppe.visible = false;
  scene.add(gruppe);
  const ort = (q, h, s) => new THREE.Vector3(KURS.x + q, h, -s); // q = quer, h = Höhe, s = Strecke

  // ---------- Gelände (unbeweglich) ----------
  const kulisse = new THREE.Group();
  const netz = (geo, mat, p, wirft = true) => { const m = new THREE.Mesh(geo, mat); m.position.copy(p); m.castShadow = wirft; m.receiveShadow = true; kulisse.add(m); return m; };
  const L = KURS.laenge + 14, mitte = (KURS.laenge - 14) / 2;
  const sand = matte('#b9a07c', 1); // rund um die Fahrbahn, nicht darunter (sonst schimmert er durch)
  for (const v of [-1, 1]) netz(new THREE.BoxGeometry(13, 0.02, L + 26), sand, ort(v * (HALB + 6.5), 0.005, mitte), false);
  for (const v of [-1, 1]) netz(new THREE.BoxGeometry(KURS.breite, 0.02, 13), sand, ort(0, 0.005, mitte + v * (L / 2 + 6.5)), false);
  const weiss = matte('#eef0f2'), rot = matte('#d7263d', 0.6), gelb = matte('#f5b800', 0.6), beton = matte('#b8bcc0', 0.95);
  for (let s = 2; s < KURS.laenge - 6; s += 6) netz(new THREE.BoxGeometry(0.22, 0.012, 2.6), weiss, ort(0, BODEN.hoehe + 0.01, s), false);
  for (let i = 0; i < KURS.breite / 1.5 - 0.01; i++) for (let k = 0; k < 2; k++) netz(new THREE.BoxGeometry(1.5, 0.012, 0.8), (i + k) % 2 ? weiss : matte('#22262c'), ort(-HALB + 0.75 + i * 1.5, BODEN.hoehe + 0.01, 3 + k * 0.8), false);
  // Betonleitwände in Rot und Weiß
  for (let s = -10; s < KURS.laenge; s += 4) for (const q of [-HALB - 0.3, HALB + 0.3]) netz(new THREE.BoxGeometry(0.5, 0.9, 3.9), (s / 4 | 0) % 2 ? rot : weiss, ort(q, 0.45, s + 2));
  for (const s of [-12, KURS.laenge]) netz(new THREE.BoxGeometry(KURS.breite + 1, 0.9, 0.5), rot, ort(0, 0.45, s));
  // Stationsschilder auf der kameraabgewandten Seite, damit sie nichts verdecken
  STATIONEN.forEach((s, i) => {
    const m = netz(new THREE.PlaneGeometry(9, 2.25), new THREE.MeshStandardMaterial({ map: schild(s, i + 1), roughness: 0.6 }), ort(-HALB - 3.4, 3.4, s.bei));
    m.rotation.y = Math.PI / 4;
    for (const d of [-3, 3]) netz(new THREE.BoxGeometry(0.2, 2.6, 0.2), beton, ort(-HALB - 3.5 + d * 0.7, 1.3, s.bei + d * 0.7));
  });
  // Turbofelder
  const pfeil = new THREE.Shape([[-2.4, -0.7], [0, 0.7], [2.4, -0.7], [2.4, 0.2], [0, 1.6], [-2.4, 0.2]].map(([x, y]) => new THREE.Vector2(x, y)));
  const leucht = new THREE.MeshStandardMaterial({ color: '#f5b800', emissive: '#f5a000', emissiveIntensity: 0.9 });
  for (const s of TURBO) for (let k = 0; k < 3; k++) { const m = netz(new THREE.ShapeGeometry(pfeil), leucht, ort(0, BODEN.hoehe + 0.02, s + k * 1.8), false); m.rotation.x = -Math.PI / 2; }
  // Rampe
  {
    const { von, bis, breite, hoehe } = RAMPE, l = bis - von, form = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(l, 0), new THREE.Vector2(l, hoehe)]);
    const g = new THREE.ExtrudeGeometry(form, { depth: breite, bevelEnabled: false }); // Profil in x/y, Breite in z
    g.rotateY(Math.PI / 2); // Länge zeigt danach in Fahrtrichtung (-z), Breite nach +x
    netz(g, beton, ort(-breite / 2, 0, von));
    const w = Math.atan2(hoehe, l), n = Math.hypot(hoehe, l);
    for (let k = 0; k < 4; k++) { const m = netz(new THREE.BoxGeometry(breite, 0.03, 0.55), k % 2 ? weiss : rot, ort(0, (k + 0.5) / 4 * hoehe + 0.02, von + (k + 0.5) / 4 * l)); m.rotation.x = w; }
    netz(new THREE.BoxGeometry(0.25, 0.25, n), gelb, ort(-breite / 2, hoehe / 2 + 0.05, (von + bis) / 2)).rotation.x = w;
    netz(new THREE.BoxGeometry(0.25, 0.25, n), gelb, ort(breite / 2, hoehe / 2 + 0.05, (von + bis) / 2)).rotation.x = w;
  }
  // Mauerpfeiler lassen in der Mitte eine Öffnung, die zugemauert ist
  const MAUERN = [100, 111], OEFFNUNG = MOBILE ? 8.2 : 10.6;
  const pfeilerB = (KURS.breite - OEFFNUNG) / 2;
  for (const s of MAUERN) for (const v of [-1, 1]) netz(new THREE.BoxGeometry(pfeilerB, 3, 0.9), beton, ort(v * (HALB - pfeilerB / 2), 1.5, s));
  gruppe.add(kulisse);
  // Räumschild am LKW: schiebt Teile vor sich her, sonst klettert er auf die Steine und bleibt hängen
  const KEIL = [[0, 2.26 + BODEN.pfeil], [-1.2, 2.26], [-1.2, 1.9], [1.2, 1.9], [1.2, 2.26]];
  const raeumschild = new THREE.Group(); raeumschild.visible = false;
  {
    const f = new THREE.Shape(KEIL.map(([x, z]) => new THREE.Vector2(x, z)));
    const teilG = (h, y, mat) => { const m = new THREE.Mesh(new THREE.ExtrudeGeometry(f, { depth: h, bevelEnabled: false }).rotateX(Math.PI / 2), mat); m.position.y = y + h; m.castShadow = true; raeumschild.add(m); };
    teilG(0.28, 0.1, matte('#22262c', 0.5)); teilG(0.3, 0.38, gelb); teilG(0.27, 0.68, matte('#22262c', 0.5));
  }
  truck.mesh.add(raeumschild);
  mergeByMaterial(kulisse);

  // ---------- Bewegliche Teile ----------
  // Sorte = ein InstancedMesh je Material, alle Teile einer Sorte teilen sich die Matrizen
  const sorten = new Map();
  function sorte(id, netze, hoechstens) {
    const ims = netze.map(([geo, mat]) => {
      const im = new THREE.InstancedMesh(geo, mat, hoechstens);
      im.castShadow = im.receiveShadow = true; im.frustumCulled = false; im.count = 0;
      gruppe.add(im);
      return im;
    });
    sorten.set(id, { ims, n: 0 });
  }
  const K = 0.9, ZB = 0.8, ZH = 0.4, ROHR = { r: 0.36, l: 3.6 }, BAD = 1.5;
  const holzMat = new THREE.MeshStandardMaterial({ map: holz(), roughness: 0.85 });
  sorte('kiste', [[new THREE.BoxGeometry(K, K, K), holzMat]], 340);
  sorte('ziegel', [[new THREE.BoxGeometry(ZB - 0.02, ZH - 0.015, 0.4), matte('#ffffff', 0.9)]], 200);
  sorte('rohr', [[new THREE.CylinderGeometry(ROHR.r, ROHR.r, ROHR.l, 18, 1, true), new THREE.MeshStandardMaterial({ color: '#d07b40', roughness: 0.35, metalness: 0.55, side: THREE.DoubleSide })]], 24);
  // Altes Auto aus Einzelteilen: heil ein Körper, beim Treffer zerfällt es in genau diese Teile.
  // Je Teil: Geometrie, Material, Mitte, halbe Maße (Rad: Halbmesser und halbe Breite), Masse
  const RUND = (b, h, t, r) => new RoundedBoxGeometry(b, h, t, 2, r);
  const LACK = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5, metalness: 0.1 }), GLAS = matte('#203548', 0.2), GUMMI = matte('#1c1f24', 0.9), BLECH = matte('#4a5058', 0.6);
  const AUTOTEILE = [
    { art: 'a-rahmen', lack: false, geo: RUND(1.1, 0.24, 2.1, 0.06), mat: BLECH, orte: [[0, 0.36, 0]], halb: [0.55, 0.12, 1.05], masse: 0.03 },
    { art: 'a-haube', lack: true, geo: RUND(1.18, 0.3, 0.72, 0.1), mat: LACK, orte: [[0, 0.62, 0.77]], halb: [0.59, 0.15, 0.36], masse: 0.012 },
    { art: 'a-heck', lack: true, geo: RUND(1.18, 0.3, 0.5, 0.1), mat: LACK, orte: [[0, 0.62, -0.9]], halb: [0.59, 0.15, 0.25], masse: 0.012 },
    { art: 'a-tuer', lack: true, geo: RUND(0.12, 0.42, 1.06, 0.04), mat: LACK, orte: [[-0.6, 0.58, -0.12], [0.6, 0.58, -0.12]], halb: [0.06, 0.21, 0.53], masse: 0.008 },
    { art: 'a-kabine', lack: false, geo: RUND(1.0, 0.4, 1.06, 0.12), mat: GLAS, orte: [[0, 0.93, -0.12]], halb: [0.5, 0.2, 0.53], masse: 0.01 },
    { art: 'a-dach', lack: true, geo: RUND(1.04, 0.1, 1.08, 0.04), mat: LACK, orte: [[0, 1.18, -0.12]], halb: [0.52, 0.05, 0.54], masse: 0.008 },
    { art: 'a-rad', lack: false, geo: new THREE.CylinderGeometry(0.26, 0.26, 0.2, 14).rotateZ(Math.PI / 2), mat: GUMMI, orte: [[-0.58, 0.26, 0.72], [0.58, 0.26, 0.72], [-0.58, 0.26, -0.72], [0.58, 0.26, -0.72]], rad: true, masse: 0.008 },
  ];
  {
    const zusammen = (mat) => { const g = AUTOTEILE.filter((a) => a.mat === mat).flatMap((a) => a.orte.map((o) => { const x = a.geo.clone().translate(...o); return x.index ? x.toNonIndexed() : x; })); return [mergeGeometries(g), mat]; };
    sorte('auto', [LACK, GLAS, GUMMI, BLECH].map(zusammen), 12);
    for (const a of AUTOTEILE) sorte(a.art, [[a.geo, a.mat]], 12 * a.orte.length);
  }
  // Form je Badteil: [halbe Breite, halbe Höhe, halbe Tiefe, Masse, Punktgewicht]
  const BADTEILE = {
    toilet: [0.24, 0.42, 0.3, 0.05, 1], bathtub: [0.65, 0.23, 0.35, 0.16, 1.5], boiler: [0.3, 0.5, 0.23, 0.09, 1.2],
    tank: [0.3, 0.72, 0.3, 0.12, 1.4], radiator: [0.5, 0.37, 0.12, 0.05, 1],
  };
  for (const id of Object.keys(BADTEILE)) {
    const g = new THREE.Group(); g.add(makeProduct(id)); g.scale.setScalar(BAD);
    const huelle = new THREE.Group(); huelle.add(g); mergeByMaterial(huelle);
    const netze = []; huelle.updateMatrixWorld(true);
    huelle.traverse((o) => { if (o.isMesh) { const geo = o.geometry.clone().applyMatrix4(o.matrixWorld); geo.translate(0, -BADTEILE[id][1] * BAD, 0); netze.push([geo, o.material]); } });
    sorte(id, netze, 12);
  }

  let teile = [], feste = [], panzer = [], keile = [];
  const stand = new Map(STATIONEN.map((s) => [s.id, { ...s, gesamt: 0, gewicht: 0, um: 0, geraeumt: false }]));
  const weiss1 = new THREE.Color('#ffffff'), farbe = new THREE.Color();

  function teil(station, art, p, q, form, masse, { gewicht = 1, reibung = 0.6, rollen = 0.3, farbig = null } = {}) {
    const k = welt.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setRotation(q).setLinearDamping(0.1).setAngularDamping(rollen));
    const f = welt.createCollider(form.setCollisionGroups(art === 'auto' ? GRUPPE.auto : GRUPPE.teil).setMass(masse * MASSE).setFriction(reibung).setRestitution(0.12), k);
    const s = sorten.get(art), o = { position: p.clone(), quaternion: q.clone() };
    const t = { k, f, o, s, art, weg: false, unten: false, i: s.n++, station: stand.get(station), gewicht, heim: p.clone(), heimQ: q.clone(), um: false };
    if (farbig || art === 'kiste') s.ims[0].setColorAt(t.i, farbig ?? weiss1);
    t.station.gesamt++; t.station.gewicht += gewicht;
    teile.push(t); takt.dazu(o, k);
    return t;
  }
  const wand = (b, h, t, p) => { const c = welt.createCollider(R.ColliderDesc.cuboid(b / 2, h / 2, t / 2).setTranslation(p.x, p.y, p.z).setCollisionGroups(GRUPPE.fest).setFriction(0.3)); feste.push(c); return c; };

  // Rauer Asphalt: kleine Unebenheiten, an denen lose Teile hängen bleiben und kippen. Der LKW rollt auf der glatten Platte darunter.
  // Unter allem, was aufgestellt ist, bleibt der Boden eben, sonst stehen Mauern und Stapel schief.
  let strasse = null;
  function baueStrasse() {
    const c = BODEN.zelle, nx = Math.round(KURS.breite / c), nz = Math.round(L / c), z0 = ort(0, 0, KURS.laenge).z, rng = mulberry32(4711);
    const h = new Float32Array((nx + 1) * (nz + 1)).map(() => (rng() < 0.45 ? 0 : rng() * BODEN.hoehe));
    for (const t of teile) if (t.heim.y < 0.8) {
      const rx = t.art === 'rohr' ? 2.4 : 1.3, rz = 1.5;
      for (let j = Math.max(0, Math.floor((t.heim.z - rz - z0) / c)); j <= Math.min(nz, (t.heim.z + rz - z0) / c); j++)
        for (let i = Math.max(0, Math.floor((t.heim.x - rx - KURS.x + HALB) / c)); i <= Math.min(nx, (t.heim.x + rx - KURS.x + HALB) / c); i++) h[j * (nx + 1) + i] = 0;
    }
    const pos = new Float32Array(h.length * 3), farben = new Float32Array(h.length * 3), idx = [], f = new THREE.Color();
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const n = j * (nx + 1) + i, rand = i && j && i < nx && j < nz; // innere Punkte leicht verschieben, sonst sieht man das Raster
      pos[n * 3] = KURS.x - HALB + (i + (rand ? (rng() - 0.5) * 0.6 : 0)) * c; pos[n * 3 + 1] = h[n] + 0.016; pos[n * 3 + 2] = z0 + (j + (rand ? (rng() - 0.5) * 0.6 : 0)) * c;
      f.set('#565c66').multiplyScalar(0.86 + h[n] / BODEN.hoehe * 0.3 + rng() * 0.08); farben.set([f.r, f.g, f.b], n * 3);
      if (i < nx && j < nz) { const a = n, b = n + 1, d = n + nx + 1; idx.push(a, d, b, b, d, d + 1); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(farben, 3)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.97 }));
    m.receiveShadow = true; gruppe.add(m);
    strasse = { pos: pos.map((v, i) => (i % 3 === 1 ? v - 0.016 : v)), idx: new Uint32Array(idx) };
  }

  function baueAuf() {
    const rng = mulberry32(615);
    const box = (a) => R.ColliderDesc.cuboid(a / 2, a / 2, a / 2);
    // Begrenzung und Boden
    const boden = wand(KURS.breite + 40, 2, L + 40, ort(0, -1, mitte)); boden.setFriction(0.8);
    for (const v of [-1, 1]) wand(1, 12, L + 4, ort(v * (HALB + 0.55), 6, mitte));
    wand(KURS.breite + 4, 12, 1, ort(0, 6, -12.3)); wand(KURS.breite + 4, 12, 1, ort(0, 6, KURS.laenge + 0.3));
    { // Rampe als Keil
      const { von, bis, breite: b, hoehe: h } = RAMPE, e = [];
      for (const q of [-b / 2, b / 2]) for (const [s, y] of [[von, 0], [bis, 0], [bis, h]]) { const p = ort(q, y, s); e.push(p.x, p.y, p.z); }
      feste.push(welt.createCollider(R.ColliderDesc.convexHull(new Float32Array(e)).setCollisionGroups(GRUPPE.fest).setFriction(0.8)));
    }
    { // Räumschild und Unterbodenschutz, ohne eigenes Gewicht
      const e = []; for (const y of [0.11, 0.95]) for (const [x, z] of KEIL) e.push(x, y, z);
      for (const d of [R.ColliderDesc.convexHull(new Float32Array(e)), R.ColliderDesc.cuboid(0.95, 0.2, 1.85).setTranslation(0, 0.32, 0)]) {
        panzer.push(welt.createCollider(d.setDensity(0).setCollisionGroups(GRUPPE.schild).setFriction(0.35).setRestitution(0.1), lkw.koerper));
      }
      lkw.radGruppen = GRUPPE.raeder; lkw.form.setCollisionGroups(GRUPPE.lkw);
      lkw.koerper.enableCcd(false); lkw.koerper.setSoftCcdPrediction(0.6); // Durchschlagschutz hält den LKW sonst bei jedem berührten Teil an (60 % Wegverlust gemessen) raeumschild.visible = true;
    }
    for (const s of MAUERN) for (const v of [-1, 1]) wand(pfeilerB, 3, 0.9, ort(v * (HALB - pfeilerB / 2), 1.5, s));

    // 1. Kistenlager
    // kleine Haufen, versetzt über die Fahrbahn verteilt: [quer, Strecke, unterste Reihe]
    const haufen = [[-6, 24, 3], [2, 27, 2], [7.5, 31, 3], [-2.5, 34, 3], [-8, 39, 2], [4, 40, 3], [-4.5, 46, 3], [8, 47, 2], [1, 51, 3], [-7.5, 54, 3], [6, 56, 3]];
    for (const [q, s, n] of MOBILE ? haufen.filter((_, i) => i % 3 !== 1) : haufen) {
      for (let y = 0; y < n; y++) for (let i = 0; i < n - y; i++) for (let j = 0; j < (y ? 1 : 2); j++) {
        teil('kisten', 'kiste', ort(q + (i - (n - y - 1) / 2) * 0.96, K / 2 + y * K, s + (y ? 0 : (j - 0.5) * 0.94)), GERADE, box(K), 0.012);
      }
    }
    // 2. Rohrlager: kleine Pyramiden, versetzt, unten zwischen Keilen
    for (const [q0, s0] of MOBILE ? [[-4, 68], [4.5, 77]] : [[-5, 67], [4.5, 72], [-3.5, 79], [6, 84]]) {
      const unten = 3, d = ROHR.r * 2 + 0.005;
      // Keile halten den Stapel, bis der LKW kommt
      for (const v of [-1, 1]) for (const q of [-1.2, 1.2]) {
        const p = ort(q0 + q, 0.1, s0 + v * ((unten - 1) / 2 * d + 0.325 + 0.15));
        keile.push(welt.createCollider(R.ColliderDesc.cuboid(0.3, 0.1, 0.15).setTranslation(p.x, p.y, p.z).setCollisionGroups(GRUPPE.keil).setFriction(1)));
        const m = new THREE.Mesh(keilGeo, gelb); m.position.copy(p); gruppe.add(m); keilNetze.push(m);
      }
      for (let r = 0; r < unten; r++) for (let i = 0; i < unten - r; i++) {
        teil('rohre', 'rohr', ort(q0, ROHR.r + r * d * 0.868, s0 + (i - (unten - r - 1) / 2) * d), QUER, R.ColliderDesc.cylinder(ROHR.l / 2, ROHR.r), 0.022, { rollen: 0.15, reibung: 0.7 });
      }
    }
    // 3. Durchbruch: zwei zugemauerte Öffnungen
    const reihen = MOBILE ? 5 : 7, spalten = Math.floor(OEFFNUNG / (ZB + 0.01));
    for (const s of MAUERN) for (let y = 0; y < reihen; y++) {
      const versetzt = y % 2, n = spalten - versetzt;
      for (let i = 0; i < n; i++) {
        farbe.setHSL(0.03 + rng() * 0.015, 0.5 + rng() * 0.1, 0.36 + rng() * 0.12);
        teil('mauer', 'ziegel', ort((i - (n - 1) / 2) * (ZB + 0.01), ZH / 2 + y * ZH, s), GERADE, R.ColliderDesc.cuboid(ZB / 2, ZH / 2, 0.2), 0.01, { farbig: farbe });
      }
    }
    // 4. Badausstellung: versetzte Reihen
    const arten = Object.keys(BADTEILE), dreh = new THREE.Quaternion(), hoch = new THREE.Vector3(0, 1, 0);
    for (let r = 0; r < (MOBILE ? 4 : 6); r++) for (let i = 0; i < 5; i++) {
      const id = arten[(i + r * 2) % arten.length], [b, h, t, m, g] = BADTEILE[id];
      dreh.setFromAxisAngle(hoch, (rng() - 0.5) * 0.7);
      teil('bad', id, ort((i - 2) * 3.8 + (r % 2 ? 1 : -1), h * BAD, 126 + r * 4.5), dreh, id === 'tank' ? R.ColliderDesc.cylinder(h * BAD, b * BAD) : R.ColliderDesc.cuboid(b * BAD, h * BAD, t * BAD), m * 0.6, { gewicht: g });
    }
    // 5. Schanze: alte Autos quer hinter der Rampe
    const lack = ['#7fb8d6', '#e8b931', '#c0c6cc', '#57a65b', '#e2682b', '#9b59b6', '#f2f2f2', '#3d7dd8'];
    dreh.setFromAxisAngle(hoch, Math.PI / 2);
    for (let r = 0; r < 4; r++) for (const v of [-1, 1]) {
      teil('autos', 'auto', ort(v * 1.5 + (r % 2 ? 0.6 : -0.6), 0.02, 185 + r * 2.4), dreh, R.ColliderDesc.roundCuboid(0.5, 0.36, 1.0, 0.1).setTranslation(0, 0.47, 0), 0.3, { farbig: farbe.set(lack[r * 2 + (v > 0 ? 1 : 0)]), reibung: 0.45, rollen: 0.8 });
    }
    // 6. Kistentürme: schlank und verteilt
    for (const [q, s, n] of MOBILE ? [[-5, 238, 6], [4, 247, 7]] : [[-6, 234, 6], [1, 240, 8], [7, 246, 6], [-4, 251, 7]]) {
      for (let y = 0; y < n; y++) for (let i = 0; i < 4; i++) teil('turm', 'kiste', ort(q + (i % 2 - 0.5) * 0.93, K / 2 + y * K, s + ((i >> 1) - 0.5) * 0.93), GERADE, box(K), 0.012);
    }
    if (!strasse) baueStrasse();
    feste.push(welt.createCollider(R.ColliderDesc.trimesh(strasse.pos, strasse.idx).setCollisionGroups(GRUPPE.rau).setFriction(BODEN.reibung)));
    for (const s of sorten.values()) for (const im of s.ims) { im.count = s.n; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
  }

  const keilGeo = new THREE.BoxGeometry(0.6, 0.2, 0.3), keilNetze = [];
  function keileWeg() { for (const c of keile) welt.removeCollider(c, true); for (const m of keilNetze) gruppe.remove(m); keile = []; keilNetze.length = 0; }
  function raeumeAb() {
    keileWeg();
    for (const c of panzer) welt.removeCollider(c, false);
    panzer = []; lkw.radGruppen = undefined; lkw.form.setCollisionGroups(GRUPPE.alles); lkw.koerper.enableCcd(true); lkw.koerper.setSoftCcdPrediction(0); raeumschild.visible = false;
    for (const t of teile) if (!t.weg) { takt.weg(t.o); welt.removeRigidBody(t.k); }
    for (const c of feste) welt.removeCollider(c, false);
    teile = []; feste = [];
    for (const s of sorten.values()) { s.n = 0; for (const im of s.ims) im.count = 0; }
    for (const s of stand.values()) { s.gesamt = s.gewicht = s.um = 0; s.geraeumt = false; }
  }

  // ---------- Ablauf ----------
  const m4 = new THREE.Matrix4(), EINS = new THREE.Vector3(1, 1, 1), NICHTS = new THREE.Vector3(0, 0, 0);
  const Z = {}; // Zustand der laufenden Runde
  function anzeigen() {
    for (const t of teile) { m4.compose(t.o.position, t.o.quaternion, t.weg ? NICHTS : EINS); for (const im of t.s.ims) im.setMatrixAt(t.i, m4); }
    for (const s of sorten.values()) for (const im of s.ims) if (im.count) im.instanceMatrix.needsUpdate = true;
  }
  // Auto zerlegen, sobald es kräftig getroffen wird oder der LKW darauf landet
  const vv = new THREE.Vector3(), vp = new THREE.Vector3(), vq = new THREE.Quaternion();
  function zerlege(t) {
    const l = t.k.linvel(), a = t.k.translation(), oben = lkw.koerper.translation().y - a.y;
    vp.set(a.x, a.y, a.z); vq.copy(t.k.rotation());
    const auf = Math.hypot(a.x - truck.pos.x, a.z - truck.pos.y) < 2.4 && oben > 0.3;
    t.weg = true; takt.weg(t.o); welt.removeRigidBody(t.k); t.k = null;
    const farbeT = new THREE.Color(); t.s.ims[0].getColorAt(t.i, farbeT);
    for (const b of AUTOTEILE) for (const o of b.orte) {
      vv.set(...o).applyQuaternion(vq);
      const p = vv.clone().add(vp), form = b.rad ? R.ColliderDesc.cylinder(0.1, 0.26).setRotation(QUER) : R.ColliderDesc.cuboid(...b.halb);
      const n = teil('autos', b.art, p, vq, form, b.masse, { gewicht: 0, rollen: b.rad ? 0.1 : 0.5, farbig: b.lack ? farbeT : null });
      n.um = true; // gezählt wird das ganze Auto
      pruefeUnten(n, false);
      // auseinanderfliegen: vom Auto weg, unter dem LKW seitlich heraus
      const w = auf ? 5 : 2.5, z = () => (Math.random() - 0.5) * 3;
      n.k.setLinvel({ x: l.x * 0.8 + vv.x * w + z(), y: Math.max(0, l.y) + (auf ? 1 : 2) + Math.random() * 2, z: l.z * 0.8 + vv.z * w + z() }, true);
      n.k.setAngvel({ x: z() * 2, y: z() * 2, z: z() * 2 }, true);
      for (const im of n.s.ims) { im.count = n.s.n; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
    }
    hooks.zerlegt(vp);
  }
  // Flache Teile unter dem LKW tragen ihn nicht, sonst liegt er mit dem Boden auf und die Räder hängen in der Luft.
  // Kommt er trotz Gas nicht voran, gilt das für alles, was an ihm eingeklemmt ist, nicht aber für Teile vor dem Schild.
  const FLACH = new Set(['ziegel', ...AUTOTEILE.map((a) => a.art)]);
  function pruefeUnten(t, sitztFest) {
    if (!t.k || t.art === 'auto') return;
    const p = t.k.translation(), dx = p.x - truck.pos.x, dz = p.z - truck.pos.y;
    let unten = false;
    if (dx * dx + dz * dz < 10) {
      const f = truck.forward, vor = dx * f.x + dz * f.y, laengs = Math.abs(vor), quer = Math.abs(dx * f.y - dz * f.x), y = p.y - lkw.koerper.translation().y;
      unten = t.unten ? laengs < 2.7 && quer < 1.7 // erst wieder fest, wenn der LKW ganz weg ist
        : vor < 2 && laengs < 2.6 && quer < (y < 0.35 ? 1.8 : 1.35) && ((FLACH.has(t.art) && y < 0.62) || (sitztFest && y < 1.4));
    }
    if (unten !== t.unten) { t.unten = unten; t.f.setCollisionGroups(unten ? GRUPPE.unten : GRUPPE.teil); if (unten) t.k.wakeUp(); }
  }
  function getroffen(t) {
    const v = t.k.linvel(), a = t.k.translation(), h = lkw.koerper.translation().y - a.y;
    if (Math.hypot(a.x - t.heim.x, a.z - t.heim.z) > 0.3) return true; // weggedrückt
    if (Z.haengt > 0.4 && Math.hypot(a.x - truck.pos.x, a.z - truck.pos.y) < 3.6) return true; // LKW lehnt darauf oder drückt dagegen
    return Math.hypot(v.x, v.z) > 2 || (h > 0.3 && h < 1.6 && Math.hypot(a.x - truck.pos.x, a.z - truck.pos.y) < 2.4);
  }
  const api = {
    aktiv: false, Z, stand, gruppe,
    get teile() { return teile; },
    /** Strecke aufbauen und LKW an den Start setzen */
    starte() {
      raeumeAb();
      api.aktiv = true; gruppe.visible = true;
      Object.assign(Z, { punkte: 0, serie: 0, serieT: 0, besteSerie: 0, mult: 1, teileUm: 0, sprung: null, weit: 0, sammel: 0, sammelT: 0, zeitbonus: 0, turbo: TURBO.map(() => 0), krach: 0, haengt: 0 });
      baueAuf();
      truck.reset(KURS.x, 6, Math.PI);
      anzeigen();
    },
    beende() { if (!api.aktiv) return; raeumeAb(); api.aktiv = false; gruppe.visible = false; },
    get abriss() { let g = 0, p = 0; for (const s of stand.values()) { p += s.punkte; if (s.gewicht) g += s.um / s.gewicht * s.punkte; } return Math.min(100, Math.round(g / p * 100)); },
    rang(prozent) { return RAENGE.filter((r) => prozent >= r[0]).pop(); },
    /** Einmal je Bild nach der Physik. Liefert true, wenn die Runde vorbei ist. */
    schritt(dt, spielt, restzeit, gas = 0) {
      if (!api.aktiv) return false;
      anzeigen();
      if (!spielt) return false;
      Z.krach = Math.max(0, Z.krach - dt);
      // umgeworfene Teile zählen
      Z.haengt = gas && Math.abs(truck.speed) < 1 ? Z.haengt + dt : Math.max(0, Math.min(Z.haengt, 1) - dt);
      for (const t of teile) pruefeUnten(t, Z.haengt > 0.4);
      if (Z.haengt > 0.6 && lkw.bodenkontakt < 4) { // aufgesetzt, z. B. auf der Rampenkante: kleiner Anschub in Fahrtrichtung
        const v = lkw.koerper.linvel(), f = truck.forward, g = Math.sign(gas) * 3.5;
        lkw.koerper.setLinvel({ x: v.x + f.x * g, y: v.y + 1.5, z: v.z + f.y * g }, true); Z.haengt = 0.41;
      }
      if (Z.haengt > 1) { // Haufen vor dem Schild zu schwer oder verkeilt: auflockern
        const f = truck.forward, r = Math.sign(gas); Z.haengt = 0.6;
        for (const t of teile) {
          if (!t.k) continue;
          const p = t.k.translation(), dx = p.x - truck.pos.x, dz = p.z - truck.pos.y, vor = (dx * f.x + dz * f.y) * r;
          if (vor < 1 || vor > 6 || Math.abs(dx * f.y - dz * f.x) > 2.2) continue;
          // nach vorn, hoch und zur Seite weg, sonst verkeilt es sich an Pfeilern gleich wieder
          const v = t.k.linvel(), s = Math.sign(dx * f.y - dz * f.x) * 3;
          t.k.setLinvel({ x: v.x + f.x * r * 2.5 + f.y * s, y: v.y + 3, z: v.z + f.y * r * 2.5 - f.x * s }, true);
        }
      }
      let neu = 0, laut = 0;
      for (const t of teile.slice()) {
        if (t.weg || t.um) continue;
        const kaputt = t.art === 'auto' && getroffen(t);
        if (!kaputt && t.k.isSleeping()) continue;
        const p = t.k.translation(), q = t.k.rotation();
        const weg = Math.hypot(p.x - t.heim.x, p.y - t.heim.y, p.z - t.heim.z), gedreht = Math.abs(q.x * t.heimQ.x + q.y * t.heimQ.y + q.z * t.heimQ.z + q.w * t.heimQ.w);
        if (t.art === 'auto' ? !kaputt : weg < 0.4 && gedreht > 0.96) continue;
        if (kaputt) zerlege(t);
        t.um = true; neu++; Z.teileUm++;
        const s = t.station; s.um += t.gewicht;
        if (s.id === 'rohre' && keile.length) keileWeg();
        Z.serie++; Z.serieT = SERIE_PAUSE;
        Z.mult = SERIE.filter(([n]) => Z.serie >= n).pop()[1];
        const wert = s.punkte / s.gewicht * t.gewicht * Z.mult;
        Z.punkte += wert; Z.sammel += wert; laut = Math.max(laut, t.gewicht);
        if (s.id === 'bad' && Z.krach <= 0) hooks.klirren();
        if (!s.geraeumt && s.um >= s.gewicht * GERAEUMT) { s.geraeumt = true; Z.punkte += GERAEUMT_BONUS; hooks.geraeumt(s, GERAEUMT_BONUS); }
      }
      if (neu && Z.krach <= 0) { hooks.treffer(neu); Z.krach = 0.09; }
      Z.besteSerie = Math.max(Z.besteSerie, Z.serie);
      Z.serieT -= dt; if (Z.serieT <= 0) { Z.serie = 0; Z.mult = 1; }
      // Punkte gebündelt einblenden, sonst flackert es
      Z.sammelT -= dt;
      if (Z.sammel >= 1 && Z.sammelT <= 0) { hooks.punkte(Math.round(Z.sammel)); Z.sammel = 0; Z.sammelT = 0.45; }

      // Turbofelder
      const s = -truck.pos.y, q = truck.pos.x - KURS.x;
      TURBO.forEach((von, i) => { Z.turbo[i] = Math.max(0, Z.turbo[i] - dt); if (!Z.turbo[i] && Math.abs(q) < 3 && s > von - 1 && s < von + 5) { Z.turbo[i] = 6; hooks.turbo(TURBO_DAUER); } });
      // Sprungweite
      if (lkw.bodenkontakt === 0) { if (!Z.sprung) Z.sprung = { x: truck.pos.x, z: truck.pos.y }; }
      else if (Z.sprung) {
        const w = Math.hypot(truck.pos.x - Z.sprung.x, truck.pos.y - Z.sprung.z); Z.sprung = null;
        if (w > 4) { const p = Math.round(w * FLUG_PUNKTE); Z.punkte += p; Z.weit = Math.max(Z.weit, w); hooks.sprung(w, p); }
      }
      // Alles abgeräumt: Schluss, die Restzeit wird zum Bonus
      if (api.abriss >= ZIEL) { Z.zeitbonus = Math.round(Math.max(0, restzeit) * ZEITBONUS); Z.punkte += Z.zeitbonus; hooks.alles(Z.zeitbonus); return true; }
      return false;
    },
  };
  return api;
}
