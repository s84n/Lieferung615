// Versuch: Fahren, Unfälle, Leitkegel und Kartons mit echter Physik (Rapier). Nur aktiv mit ?physik=1.
// Verkehr, Aufträge und Punkte bleiben unverändert. Diese Datei verbindet sie mit der Physikwelt.
import * as THREE from 'three';
import { N } from '../config.js';
import { clamp, damp } from '../util.js';
import { Takt } from './takt.js';
import { erzeugeFahrzeug } from './fahrzeug.js';
import { AUTO, KARTON_MASSE, KEGEL_MASSE, LKW, SCHWERKRAFT, VERHALTEN as V } from './werte.js';

const GANG_ZUG = [0, 7.5, 6.4, 5.4, 4.6, 3.8];
const HOCH = new THREE.Vector3(0, 1, 0);
const richtung = (q) => Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));

// Überlappen sich zwei gedrehte Rechtecke (Draufsicht)? Liefert die Achse der geringsten Überlappung von a nach b.
const achse = { x: 0, z: 0 };
function trifft(ax, az, ah, ahx, ahz, bx, bz, bh, bhx, bhz) {
  const dx = bx - ax, dz = bz - az;
  if (dx * dx + dz * dz > 25) return null;
  const as = Math.sin(ah), ac = Math.cos(ah), bs = Math.sin(bh), bc = Math.cos(bh);
  let best = Infinity;
  for (let i = 0; i < 4; i++) {
    const x = i === 0 ? as : i === 1 ? ac : i === 2 ? bs : bc, z = i === 0 ? ac : i === 1 ? -as : i === 2 ? bc : -bs;
    const ra = ahz * Math.abs(as * x + ac * z) + ahx * Math.abs(ac * x - as * z);
    const rb = bhz * Math.abs(bs * x + bc * z) + bhx * Math.abs(bc * x - bs * z);
    const d = dx * x + dz * z, tief = ra + rb - Math.abs(d);
    if (tief <= 0) return null;
    if (tief < best) { best = tief; achse.x = d < 0 ? -x : x; achse.z = d < 0 ? -z : z; }
  }
  return achse;
}

export async function erzeugePhysik({ map, scene, truck, traffic, hazards, unfall }) {
  const { default: R } = await import('@dimforge/rapier3d-compat');
  await R.init();
  const welt = new R.World({ x: 0, y: -SCHWERKRAFT, z: 0 });
  const takt = new Takt();
  welt.timestep = takt.schrittweite;
  hazards.physik = true;

  // ---------- Stadt ----------
  const wand = (x0, z0, x1, z1) => welt.createCollider(R.ColliderDesc.cuboid((x1 - x0) / 2, 4, (z1 - z0) / 2).setTranslation((x0 + x1) / 2, 4, (z0 + z1) / 2).setFriction(0.2));
  const kachel = (x, z) => { const c = map.tileCenter(x, z), h = map.tileHalf(x, z); return [c.x - h.x, c.z - h.z, c.x + h.x, c.z + h.z]; };
  const [minX, minZ] = kachel(0, 0), [, , maxX, maxZ] = kachel(N - 1, N - 1);
  welt.createCollider(R.ColliderDesc.cuboid(200, 1, 200).setTranslation(0, -1, 0).setFriction(0.8));
  wand(minX - 4, minZ - 4, minX, maxZ + 4); wand(maxX, minZ - 4, maxX + 4, maxZ + 4);
  wand(minX, minZ - 4, maxX, minZ); wand(minX, maxZ, maxX, maxZ + 4);
  // Feste Kacheln zu großen Quadern zusammenfassen: weniger Körper und keine Stoßkanten an den Fugen
  const fertig = new Set();
  const fest = (x, z) => x < N && z < N && !fertig.has(z * N + x) && !map.blocked.has(z * N + x) && map.isSolid(x, z);
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    if (!fest(x, z)) continue;
    let b = 1, h = 1;
    while (fest(x + b, z)) b++;
    const reihe = (zz) => { for (let i = 0; i < b; i++) if (!fest(x + i, zz)) return false; return true; };
    while (reihe(z + h)) h++;
    for (let j = 0; j < h; j++) for (let i = 0; i < b; i++) fertig.add((z + j) * N + x + i);
    const a = kachel(x, z), e = kachel(x + b - 1, z + h - 1);
    wand(a[0], a[1], e[2], e[3]);
  }
  // Straßensperren kommen und gehen
  const sperren = new Map();
  function gleicheSperrenAb() {
    for (const [i, c] of sperren) if (!map.blocked.has(i)) { welt.removeCollider(c, true); sperren.delete(i); }
    for (const i of map.blocked) if (!sperren.has(i)) sperren.set(i, wand(...kachel(i % N, Math.floor(i / N))));
  }

  // ---------- LKW ----------
  const lkw = erzeugeFahrzeug(R, welt);
  const lkwLage = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const eul = new THREE.Euler(), qGier = new THREE.Quaternion(), qRest = new THREE.Quaternion();
  let autoKontakt = 0, gekippt = 0;

  // ---------- Lose Teile: Kegel und Kartons ----------
  const lose = [];
  function loserKoerper(o, form, masse, daempfung) {
    const k = welt.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(o.position.x, o.position.y, o.position.z).setRotation(o.quaternion)
      .setLinearDamping(0.15).setAngularDamping(daempfung).setCcdEnabled(true));
    for (const f of form) welt.createCollider(f.setMass(masse / form.length).setFriction(0.6).setRestitution(0.15), k);
    // Kein k.sleep() direkt nach dem Anlegen: Dann fehlen die Kontakte und Stapel sacken durch. Sie schlafen von selbst ein.
    const t = { o, k, heim: o.position.clone(), heimQ: o.quaternion.clone(), zeit: 0, bewegt: false, kegel: false };
    lose.push(t); takt.dazu(o, k);
    return t;
  }
  const KANTE = 0.7;
  const kartonNetz = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#c99a62'; g.fillRect(0, 0, 64, 64);
    g.strokeStyle = '#a87b46'; g.lineWidth = 3; g.strokeRect(1, 1, 62, 62);
    g.fillStyle = '#e3c493'; g.fillRect(26, 0, 12, 64);
    const map2 = new THREE.CanvasTexture(c); map2.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.InstancedMesh(new THREE.BoxGeometry(KANTE, KANTE, KANTE), new THREE.MeshStandardMaterial({ map: map2, roughness: 0.85 }), 96);
    m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.count = 0;
    scene.add(m);
    return m;
  })();
  let kartons = [];
  function stelleAuf() {
    for (const t of lose) { takt.weg(t.o); welt.removeRigidBody(t.k); }
    lose.length = 0; kartons = [];
    for (const c of hazards.cones) {
      const t = loserKoerper(c.mesh, [R.ColliderDesc.cone(0.35, 0.24).setTranslation(0, 0.4, 0), R.ColliderDesc.cuboid(0.3, 0.03, 0.3).setTranslation(0, 0.03, 0)], KEGEL_MASSE, 0.8);
      t.kegel = true;
    }
    // Kartonpyramiden an einer vorderen Ecke der Kunden-Vorplätze (Baustellen haben dort Kegel)
    for (const c of map.customers) {
      if (c.type === 'site' || kartons.length + 6 > 96) continue;
      const ax = c.nx !== 0 ? 0 : 1, az = c.nx !== 0 ? 1 : 0;
      for (let reihe = 0; reihe < 3; reihe++) for (let i = 0; i < 3 - reihe; i++) {
        const s = 3.6 + (i + reihe / 2) * (KANTE + 0.03);
        const o = { position: new THREE.Vector3(c.x + c.nx * 4.4 + ax * s, KANTE * (reihe + 0.5), c.z + c.nz * 4.4 + az * s), quaternion: new THREE.Quaternion() };
        const kc = map.worldToTile(o.position.x, o.position.z);
        if (map.isSolid(kc.x, kc.z)) continue;
        kartons.push(loserKoerper(o, [R.ColliderDesc.cuboid(KANTE / 2, KANTE / 2, KANTE / 2)], KARTON_MASSE, 0.3));
      }
    }
    kartonNetz.count = kartons.length;
  }
  function pruefeLose(dt) {
    for (const t of lose) {
      if (!t.bewegt) {
        if (t.k.isSleeping()) continue;
        const p = t.k.translation();
        if (Math.hypot(p.x - t.heim.x, p.y - t.heim.y, p.z - t.heim.z) < 0.15) continue;
        t.bewegt = true; t.zeit = 0;
        if (t.kegel) hazards.hooks.onCone?.(t.o.position);
      }
      t.zeit += dt;
      if (t.zeit > V.aufraeumen && Math.hypot(truck.pos.x - t.heim.x, truck.pos.y - t.heim.z) > 18) {
        t.k.setTranslation(t.heim, true); t.k.setRotation(t.heimQ, true);
        t.k.setLinvel({ x: 0, y: 0, z: 0 }, true); t.k.setAngvel({ x: 0, y: 0, z: 0 }, true);
        t.o.position.copy(t.heim); t.o.quaternion.copy(t.heimQ); takt.dazu(t.o, t.k);
        t.bewegt = false;
      }
    }
  }

  // ---------- Autos ----------
  // Im Verkehr geführte Körper. Ein getroffenes Auto wird frei beweglich und kehrt später in seine Spur zurück.
  const autos = new Map();
  const autoQ = new THREE.Quaternion();
  function autoKoerper(car) {
    const k = welt.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(car.pos.x, 0.02, car.pos.z).setLinearDamping(0.3).setAngularDamping(1.2).setCcdEnabled(true));
    const f = welt.createCollider(R.ColliderDesc.roundCuboid(AUTO.halb.x - 0.1, AUTO.halb.y - 0.1, AUTO.halb.z - 0.1, 0.1).setTranslation(0, AUTO.mitte, 0).setMass(AUTO.masse).setFriction(AUTO.reibung).setRestitution(0.15), k);
    const a = { car, k, f, lage: { position: new THREE.Vector3(car.pos.x, 0, car.pos.z), quaternion: new THREE.Quaternion() }, frei: null };
    autos.set(car, a);
    return a;
  }
  function lassLos(a) {
    const { car, k } = a, h = car.heading ?? 0;
    k.setTranslation({ x: car.pos.x, y: 0.12, z: car.pos.z }, true);
    autoQ.setFromAxisAngle(HOCH, h);
    k.setRotation(autoQ, true);
    k.setBodyType(R.RigidBodyType.Dynamic, true);
    k.setLinvel({ x: Math.sin(h) * car.speed, y: 0, z: Math.cos(h) * car.speed }, true);
    k.setAngvel({ x: 0, y: 0, z: 0 }, true);
    a.lage.position.set(car.pos.x, 0, car.pos.z); a.lage.quaternion.copy(autoQ);
    a.frei = { zeit: 0, ruhe: 0, zurueck: -1, h };
    car.frei = { q: a.lage.quaternion, y: 0 };
    car.speed = 0; car.hop = car.hopV = 0;
    takt.dazu(a.lage, k);
  }
  function holeZurueck(a) {
    a.frei.zurueck = 0; a.frei.vonP = a.lage.position.clone(); a.frei.vonQ = a.lage.quaternion.clone();
    takt.weg(a.lage);
    a.f.setEnabled(false); a.k.setBodyType(R.RigidBodyType.KinematicPositionBased, true);
    a.car.ghost = 3;
  }
  function pruefeAutos(dt) {
    for (const [car, a] of autos) if (!traffic.cars.includes(car)) { takt.weg(a.lage); welt.removeRigidBody(a.k); autos.delete(car); }
    const lp = lkw.koerper.translation(), lv = lkw.koerper.linvel(), lh = richtung(lkw.koerper.rotation());
    for (const car of traffic.cars) {
      const a = autos.get(car) ?? autoKoerper(car);
      if (a.frei) {
        const fr = a.frei;
        if (fr.zurueck >= 0) continue;
        fr.zeit += dt;
        const v = a.k.linvel(), tempo = Math.hypot(v.x, v.y, v.z);
        fr.ruhe = tempo < 0.5 ? fr.ruhe + dt : 0;
        const weg = Math.hypot(truck.pos.x - a.lage.position.x, truck.pos.y - a.lage.position.z);
        if (fr.zeit > V.autoHoechstens || (fr.zeit > V.autoLos && fr.ruhe > 1 && weg > 3.2) || a.lage.position.y < -2) { holeZurueck(a); continue; }
        // Kettenunfall: Ein rutschendes Auto reißt andere mit
        if (tempo > 2) for (const o of traffic.cars) {
          const b = autos.get(o);
          if (!b || b.frei || o.ghost > 0) continue;
          if (trifft(a.lage.position.x, a.lage.position.z, richtung(a.lage.quaternion), AUTO.halb.x + 0.12, AUTO.halb.z + 0.12, o.pos.x, o.pos.z, o.heading ?? 0, AUTO.halb.x, AUTO.halb.z)) lassLos(b);
        }
        continue;
      }
      const fest2 = car.ghost <= 0;
      if (a.f.isEnabled() !== fest2) a.f.setEnabled(fest2);
      const h = car.heading ?? 0;
      autoQ.setFromAxisAngle(HOCH, h);
      a.k.setNextKinematicTranslation({ x: car.pos.x, y: 0.02, z: car.pos.z }); a.k.setNextKinematicRotation(autoQ);
      if (!fest2) continue;
      // Kurz vor der Berührung freigeben, damit sich LKW und Auto mit ihrem echten Gewicht treffen
      const rand = 0.08 + Math.hypot(lv.x, lv.z) * dt * 1.5;
      const n = trifft(lp.x, lp.z, lh, LKW.halb.x + rand, LKW.halb.z + rand, car.pos.x, car.pos.z, h, AUTO.halb.x, AUTO.halb.z);
      if (!n) continue;
      const wucht = (lv.x - Math.sin(h) * car.speed) * n.x + (lv.z - Math.cos(h) * car.speed) * n.z;
      if (wucht <= 0.05) continue;
      lassLos(a);
      autoKontakt = 0.35;
      unfall(car, wucht);
      car.hop = car.hopV = 0;
    }
  }
  function zeigeAutos(dt) {
    for (const [car, a] of autos) {
      const fr = a.frei;
      if (!fr) continue;
      if (fr.zurueck >= 0) {
        fr.zurueck = Math.min(1, fr.zurueck + dt / 0.9);
        const t = fr.zurueck * fr.zurueck * (3 - 2 * fr.zurueck);
        autoQ.setFromAxisAngle(HOCH, fr.h);
        a.lage.quaternion.slerpQuaternions(fr.vonQ, autoQ, t);
        a.lage.position.set(fr.vonP.x + (car.base.x - fr.vonP.x) * t, fr.vonP.y * (1 - t) + Math.sin(t * Math.PI) * 0.8, fr.vonP.z + (car.base.z - fr.vonP.z) * t);
      }
      car.pos.x = a.lage.position.x; car.pos.z = a.lage.position.z; car.frei.y = a.lage.position.y;
      car.heading = richtung(a.lage.quaternion);
      if (fr.zurueck >= 1) {
        car.off.x = car.off.z = 0; car.pushed = 0; car.wait = 0; car.stunned = 0; car.hop = car.hopV = 0;
        car.heading = fr.h; car.frei = null; car.ghost = 0.5; a.frei = null; // fest wird es erst wieder, wenn nichts überlappt
      }
    }
  }

  // ---------- Ein Rechenschritt ----------
  function rechne(dt, inp, events) {
    const k = lkw.koerper, T = truck;
    let q = k.rotation(), v = k.linvel();
    let h = richtung(q);
    T.speed = v.x * Math.sin(h) + v.z * Math.cos(h);
    const boostMul = (T.boost > 0 ? 1.35 : 1) * (T.chef > 0 ? 1.2 : 1);
    let gas = inp ? inp.throttle ?? (inp.up ? 1 : 0) - (inp.down ? 1 : 0) : 0;
    const lenk = inp ? inp.steer ?? (inp.left ? 1 : 0) - (inp.right ? 1 : 0) : 0;
    const hand = !!inp?.brake;
    if (T.stun > 0) gas *= 0.25;
    const schaltet = T.updateGearbox(dt, gas, boostMul);
    const vMax = V.vMax * boostMul;
    let zug = 0, bremse = 0;
    if (gas > 0) {
      if (T.speed < -0.3) bremse = LKW.bremse;
      else if (!schaltet && T.speed < vMax) {
        const moment = 1 - Math.max(0, (T.rpm - 1900) / 500) * 0.75;
        zug = GANG_ZUG[T.gear] * boostMul * moment * gas * (1 - T.speed / vMax * 0.35);
      }
    } else if (gas < 0) {
      if (T.speed > 0.5) bremse = LKW.bremse * -gas;
      else if (T.speed > -V.rueckwaerts) zug = V.zugRueckwaerts * gas;
    } else bremse = LKW.rollen + Math.abs(T.speed) * 0.35 + (inp ? 0 : 5);
    if (T.speed > vMax) bremse = Math.max(bremse, 3);
    T.steer = damp(T.steer, lenk * 0.62 / (1 + Math.abs(T.speed) / 16), LKW.lenkung, dt);
    lkw.schritt(dt, zug, bremse, T.steer, hand);
    pruefeAutos(dt);

    const vorX = k.linvel().x, vorZ = k.linvel().z;
    welt.step();
    v = k.linvel(); q = k.rotation(); h = richtung(q);
    // Aufprall an Haus oder Sperre: plötzliche Tempoänderung in diesem Schritt
    autoKontakt = Math.max(0, autoKontakt - dt);
    const stoss = Math.hypot(v.x - vorX, v.z - vorZ);
    if (stoss > 4 && T.lastImpact <= 0 && autoKontakt <= 0) { events?.push({ type: 'bump', strength: stoss }); T.lastImpact = 0.4; }
    // Notfall: umgekippt oder aus der Welt gefallen
    const auf = 1 - 2 * (q.x * q.x + q.z * q.z), p = k.translation();
    gekippt = auf < 0.6 ? gekippt + dt : 0;
    if (gekippt > 1.2 || p.y < -2 || p.y > 12) { lkw.setze(p.x, p.z, h); gekippt = 0; }

    T.speed = v.x * Math.sin(h) + v.z * Math.cos(h);
    T.vel.set(v.x, v.z);
    T.yawRate = k.angvel().y;
    // Rutschen quer zur Fahrt, gemessen an der Hinterachse
    const quer = Math.abs(v.x * Math.cos(h) - v.z * Math.sin(h) - T.yawRate * LKW.radstand / 2);
    T.drift = quer;
    T.handbrake = hand;
    T.skid = (hand && Math.abs(T.speed) > 1.5) || quer > 1.6 || (gas < 0 && T.speed > 9) ? Math.min(1, 0.35 + Math.abs(T.speed) / 15 + quer * 0.12) : 0;
    T.braking = (gas < 0 || hand) && T.speed > 0.5;
    T.ud.tailMat.emissiveIntensity = gas < 0 && T.speed > 0.5 ? 3.5 : 0.8;
    T.wheelSpin += T.speed / LKW.radius * dt;
    for (const n of ['boost', 'chef', 'stun', 'lastImpact']) T[n] = Math.max(0, T[n] - dt);
    pruefeLose(dt);
  }

  const m4 = new THREE.Matrix4(), eins = new THREE.Vector3(1, 1, 1);
  const api = {
    welt, lkw, autos, lose, V,
    /** Nach jedem Neustart: LKW an seinen Startplatz, Kegel und Kartons aufstellen */
    neu() {
      lkw.setze(truck.pos.x, truck.pos.y, truck.heading);
      lkwLage.position.set(truck.pos.x, 0, truck.pos.y); lkwLage.quaternion.setFromAxisAngle(HOCH, truck.heading);
      takt.dazu(lkwLage, lkw.koerper);
      stelleAuf();
    },
    schritt(dt, inp, events) {
      gleicheSperrenAb();
      takt.laufe(dt, (s) => rechne(s, inp, events), (k, p, q) => {
        if (k.isSleeping()) return;
        p.copy(k.translation()); q.copy(k.rotation());
      });
      // LKW: Gierwinkel an das Modell, Neigung nur an den Aufbau, damit die Räder am Boden bleiben
      truck.pos.set(lkwLage.position.x, lkwLage.position.z);
      truck.heading = richtung(lkwLage.quaternion);
      qGier.setFromAxisAngle(HOCH, -truck.heading);
      eul.setFromQuaternion(qRest.multiplyQuaternions(qGier, lkwLage.quaternion), 'XYZ');
      truck.pitch = clamp(eul.x, -0.6, 0.6); truck.roll = clamp(eul.z, -0.6, 0.6);
      truck.sync(dt);
      truck.mesh.position.y = Math.max(0, lkwLage.position.y - 0.05);
      zeigeAutos(dt);
      kartons.forEach((t, i) => kartonNetz.setMatrixAt(i, m4.compose(t.o.position, t.o.quaternion, eins)));
      kartonNetz.instanceMatrix.needsUpdate = true;
    },
  };
  api.neu();
  return api;
}
