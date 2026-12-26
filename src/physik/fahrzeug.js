// LKW als Starrkörper mit gefederten Rädern (Rapier). Ohne three.js, damit er allein testbar bleibt.
import { LKW as W, SCHWERKRAFT } from './werte.js';

export function erzeugeFahrzeug(R, welt) {
  const k = welt.createRigidBody(R.RigidBodyDesc.dynamic().setCanSleep(false).setLinearDamping(0.02).setAngularDamping(0.6).setCcdEnabled(true));
  const m = W.masse, bx = W.halb.x * 2, by = 1.6, bz = W.halb.z * 2;
  // Masse getrennt von der Form: tiefer Schwerpunkt, Trägheit wie ein voller Quader
  k.setAdditionalMassProperties(m, { x: 0, y: W.schwerpunkt, z: 0 },
    { x: m / 12 * (by * by + bz * bz), y: m / 12 * (bx * bx + bz * bz), z: m / 12 * (bx * bx + by * by) }, { x: 0, y: 0, z: 0, w: 1 }, true);
  const r = 0.12;
  const form = welt.createCollider(R.ColliderDesc.roundCuboid(W.halb.x - r, W.halb.y - r, W.halb.z - r, r)
    .setTranslation(0, W.mitte, 0).setDensity(0).setFriction(0.15).setRestitution(0.1), k);
  const v = welt.createVehicleController(k);
  v.indexUpAxis = 1; v.setIndexForwardAxis = 2;
  const oben = W.radius + W.federweg - SCHWERKRAFT / (4 * W.feder) + 0.01; // Einfedern durch das Eigengewicht ausgleichen
  for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
    v.addWheel({ x: x * W.spur / 2, y: oben, z: z * W.radstand / 2 }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, W.federweg, W.radius);
  }
  for (let i = 0; i < 4; i++) {
    v.setWheelSuspensionStiffness(i, W.feder);
    v.setWheelSuspensionCompression(i, W.daempfung);
    v.setWheelSuspensionRelaxation(i, W.zug);
    v.setWheelMaxSuspensionTravel(i, W.federweg);
    v.setWheelMaxSuspensionForce(i, 200);
    v.setWheelSideFrictionStiffness(i, W.seitlich);
  }
  let vorher = 0;
  const keinLkw = (c) => c.handle !== form.handle;
  return {
    koerper: k, form, regler: v,
    radGruppen: undefined, // Kollisionsgruppen, die die Räder als Boden sehen (undefined = alles)
    setze(x, z, richtung) {
      k.setTranslation({ x, y: 0.02, z }, true);
      k.setRotation({ x: 0, y: Math.sin(richtung / 2), z: 0, w: Math.cos(richtung / 2) }, true);
      k.setLinvel({ x: 0, y: 0, z: 0 }, true); k.setAngvel({ x: 0, y: 0, z: 0 }, true); vorher = 0;
    },
    /** zug = gewünschte Beschleunigung in m/s² (negativ rückwärts), bremse = Verzögerung in m/s² */
    schritt(dt, zug, bremse, lenkung, handbremse) {
      for (let i = 0; i < 4; i++) {
        const hinten = i > 1;
        v.setWheelSteering(i, hinten ? 0 : lenkung);
        v.setWheelEngineForce(i, hinten ? zug * m / 2 : 0);
        v.setWheelBrake(i, (bremse * m / 4 + (handbremse && hinten ? W.handbremse * m / 2 : 0)) * dt);
        v.setWheelFrictionSlip(i, hinten && handbremse ? W.haftungHandbremse : W.haftung);
      }
      // Der Regler setzt Reifenkräfte fast auf Schwerpunkthöhe an, der Aufbau bliebe starr. Kippmoment deshalb selbst ergänzen.
      const q = k.rotation(), l = k.linvel(), w = k.angvel();
      const fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y);
      const vf = l.x * fx + l.z * fz, a = Math.max(-20, Math.min(20, (vf - vorher) / dt)); vorher = vf;
      if (this.bodenkontakt > 2) {
        const quer = Math.max(-26, Math.min(26, w.y * vf)) * m * W.wanken * dt, laengs = -a * m * W.nicken * dt;
        k.applyTorqueImpulse({ x: fx * quer + fz * laengs, y: 0, z: fz * quer - fx * laengs }, true);
      }
      v.updateVehicle(dt, undefined, this.radGruppen, keinLkw);
    },
    get bodenkontakt() { let n = 0; for (let i = 0; i < 4; i++) if (v.wheelIsInContact(i)) n++; return n; },
  };
}
