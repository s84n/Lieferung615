// Touch-Steuerung fürs Smartphone (ändert am PC nichts)
//
// Wie am PC, nur auf zwei Daumen verteilt:
//  - linke Bildschirmhälfte: Lenken (Daumen aufsetzen, nach links/rechts ziehen, stufenlos)
//  - rechte Bildschirmhälfte: Gas (nach oben ziehen) bzw. Bremse/Rückwärts (nach unten ziehen)
// Beide "Sticks" erscheinen dort, wo der Daumen aufsetzt.
import { clamp } from './util.js';

const R = 56;            // Stick-Weg in px
const DEAD = 0.15;       // Totzone (Anteil des Wegs)

export function isTouch() { return document.body.classList.contains('touch'); }

// Ein schwebender Stick auf einer Achse ('x' = Lenken, 'y' = Gas)
class AxisStick {
  constructor(zone, axis) {
    this.zone = zone;
    this.axis = axis;
    this.base = zone.querySelector('.t-base');
    this.knob = zone.querySelector('.t-knob');
    this.id = null;
    this.value = 0;      // -1 … 1 (x: rechts positiv, y: oben positiv)
    zone.addEventListener('pointerdown', (e) => {
      if (this.id !== null) return;
      e.preventDefault();
      zone.setPointerCapture?.(e.pointerId);
      this.id = e.pointerId;
      this.ox = e.clientX; this.oy = e.clientY;
      this.value = 0;
      const r = zone.getBoundingClientRect();
      this.base.style.transform = `translate(${e.clientX - r.left}px, ${e.clientY - r.top}px)`;
      this.knob.style.transform = 'translate(0px, 0px)';
      zone.classList.add('on');
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.id) return;
      let d = axis === 'x' ? e.clientX - this.ox : this.oy - e.clientY;
      // Basis wandert mit, wenn der Daumen über den Weg hinaus zieht
      if (Math.abs(d) > R * 1.4) {
        const over = d - Math.sign(d) * R * 1.4;
        if (axis === 'x') this.ox += over; else this.oy -= over;
        d -= over;
        const r = zone.getBoundingClientRect();
        this.base.style.transform = `translate(${this.ox - r.left}px, ${this.oy - r.top}px)`;
      }
      const v = clamp(d / R, -1, 1);
      this.value = v;
      this.knob.style.transform = axis === 'x' ? `translate(${v * R}px, 0px)` : `translate(0px, ${-v * R}px)`;
    });
    const end = (e) => { if (e.pointerId === this.id) this.release(); };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
  }
  release() {
    this.id = null;
    this.value = 0;
    this.zone.classList.remove('on');
  }
  get active() { return this.id !== null; }
  // Wert ohne Totzone, neu auf 0 … 1 skaliert (Vorzeichen bleibt)
  get v() {
    const a = Math.abs(this.value);
    return a < DEAD ? 0 : Math.sign(this.value) * (a - DEAD) / (1 - DEAD);
  }
}

export class TouchControls {
  constructor({ onModeChange } = {}) {
    this.onModeChange = onModeChange;

    // Gerät mit Touch als Hauptzeiger -> Touch-Modus. Berührung schaltet ihn ein, eine Fahrtaste aus
    // (z. B. Laptop mit Touchscreen an einer Event-Station).
    if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
    window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') this.setMode(true); }, true);
    window.addEventListener('keydown', (e) => {
      if (!e.target?.matches?.('input') && /^(Key[WASD]|Arrow|Space|Enter)/.test(e.code)) this.setMode(false);
    }, true);

    this.root = document.getElementById('touch-ui');
    this.steerStick = new AxisStick(this.root.querySelector('.t-steer'), 'x');
    this.gasStick = new AxisStick(this.root.querySelector('.t-gas'), 'y');
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  setMode(on) {
    if (isTouch() === on) return;
    document.body.classList.toggle('touch', on);
    if (!on) this.reset();
    this.onModeChange?.(on);
  }

  reset() {
    this.steerStick?.release();
    this.gasStick?.release();
  }

  // Liefert { throttle, steer } für truck.update() oder null, wenn nichts berührt wird.
  // steer ist stufenlos (positiv = links wie Taste A). throttle bleibt -1/0/1 (Getriebe wie mit
  // Tastatur); halb nach oben gezogen hält der LKW ein niedrigeres Tempo (feinfühliges Rangieren).
  drive(truck) {
    if (!this.steerStick.active && !this.gasStick.active) return null;
    const steer = clamp(-this.steerStick.v * 1.15, -1, 1);
    const g = this.gasStick.v;
    const v = truck.speed;
    let throttle = 0;
    if (g > 0) throttle = g > 0.9 || v < 1.5 + 13.5 * g * g ? 1 : 0;
    else if (g < 0) throttle = v > 0.5 || v > -(1.5 + 4.5 * -g) ? -1 : 0;
    return { throttle, steer };
  }
}
