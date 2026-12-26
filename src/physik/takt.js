// Fester Rechentakt mit geglätteter Anzeige (aus dem Skill „spieleentwicklung“).
// Objekte brauchen nur position (Vector3) und quaternion, dazu kommt ihr Körper aus der Physikwelt.
import { Quaternion, Vector3 } from 'three';

export class Takt {
  constructor(hz = 60) { this.schrittweite = 1 / hz; this.rest = 0; this.lagen = new Map(); }
  dazu(o, koerper) { this.lagen.set(o, { koerper, p0: o.position.clone(), p1: o.position.clone(), q0: new Quaternion().copy(o.quaternion), q1: new Quaternion().copy(o.quaternion) }); }
  weg(o) { this.lagen.delete(o); }
  laufe(dt, rechne, lies) {
    this.rest += Math.min(dt, 0.1);
    // kleine Toleranz: bei genau 60 Hz sonst abwechselnd null und zwei Schritte
    while (this.rest >= this.schrittweite - 1e-4) {
      rechne(this.schrittweite); this.rest = Math.max(0, this.rest - this.schrittweite);
      for (const [o, l] of this.lagen) { l.p0.copy(l.p1); l.q0.copy(l.q1); lies(l.koerper, l.p1, l.q1); }
    }
    const t = Math.min(1, this.rest / this.schrittweite);
    for (const [o, l] of this.lagen) { o.position.lerpVectors(l.p0, l.p1, t); o.quaternion.slerpQuaternions(l.q0, l.q1, t); }
  }
}
