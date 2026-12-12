// Touch-Steuerung fürs Smartphone (ändert am PC nichts)
//
// Linker Daumen: schwebender Joystick. In der Draufsicht zeigt er die Richtung auf dem Bildschirm,
// in die der LKW fahren soll ("fahr dahin, wo ich zeige"): Das Spiel lenkt selbst dorthin, die
// Auslenkung bestimmt das Tempo. Zeigt der Stick bei langsamer Fahrt deutlich nach hinten, setzt
// der LKW zurück (fürs Profi-Andocken). Im Cockpit klassisch: links/rechts lenken, vor/zurück Gas/Bremse.
// Rechter Daumen: Handbremse (halten) und Hupe.
import { clamp } from './util.js';

const R = 62;            // Stick-Radius in px
const DEAD = 0.18;       // Totzone (Anteil des Radius)
const TAU = Math.PI * 2;
const wrap = (a) => ((a % TAU) + TAU + Math.PI) % TAU - Math.PI;

export function isTouch() { return document.body.classList.contains('touch'); }

export class TouchControls {
  constructor({ onHorn, onModeChange } = {}) {
    this.onHorn = onHorn;
    this.onModeChange = onModeChange;
    this.stick = null;     // { id, ox, oy, jx, jy } (jy > 0 = nach oben)
    this.brake = false;
    this.brakeId = null;
    this.reverse = false;

    // Gerät mit Touch als Hauptzeiger -> Touch-Modus. Berührung schaltet ihn ein, eine Fahrtaste aus
    // (z. B. Laptop mit Touchscreen an einer Event-Station).
    if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
    window.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') this.setMode(true); }, true);
    window.addEventListener('keydown', (e) => {
      if (!e.target?.matches?.('input') && /^(Key[WASD]|Arrow|Space|Enter)/.test(e.code)) this.setMode(false);
    }, true);

    this.root = document.getElementById('touch-ui');
    this.zone = this.root.querySelector('.t-zone');
    this.base = this.root.querySelector('.t-base');
    this.knob = this.root.querySelector('.t-knob');
    const brakeBtn = this.root.querySelector('.t-brake');
    const hornBtn = this.root.querySelector('.t-horn');

    // Joystick
    this.zone.addEventListener('pointerdown', (e) => {
      if (this.stick) return;
      e.preventDefault();
      this.zone.setPointerCapture?.(e.pointerId);
      this.stick = { id: e.pointerId, ox: e.clientX, oy: e.clientY, jx: 0, jy: 0 };
      this.base.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      this.knob.style.transform = 'translate(0px, 0px)';
      this.root.classList.add('stick-on');
    });
    this.zone.addEventListener('pointermove', (e) => {
      const s = this.stick;
      if (!s || e.pointerId !== s.id) return;
      let dx = e.clientX - s.ox, dy = e.clientY - s.oy;
      const d = Math.hypot(dx, dy);
      // Basis wandert mit, wenn der Daumen weit über den Rand hinaus zieht
      if (d > R * 1.6) {
        const k = (d - R * 1.6) / d;
        s.ox += dx * k; s.oy += dy * k; dx -= dx * k; dy -= dy * k;
        this.base.style.transform = `translate(${s.ox}px, ${s.oy}px)`;
      }
      const m = Math.min(1, Math.hypot(dx, dy) / R);
      const a = Math.atan2(dy, dx);
      s.jx = Math.cos(a) * m; s.jy = -Math.sin(a) * m;
      this.knob.style.transform = `translate(${s.jx * R}px, ${-s.jy * R}px)`;
    });
    const endStick = (e) => {
      if (!this.stick || e.pointerId !== this.stick.id) return;
      this.stick = null;
      this.reverse = false;
      this.root.classList.remove('stick-on');
    };
    this.zone.addEventListener('pointerup', endStick);
    this.zone.addEventListener('pointercancel', endStick);

    // Handbremse (halten)
    brakeBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      brakeBtn.setPointerCapture?.(e.pointerId);
      this.brake = true; this.brakeId = e.pointerId;
      brakeBtn.classList.add('on');
    });
    const endBrake = (e) => {
      if (e.pointerId !== this.brakeId) return;
      this.brake = false; this.brakeId = null;
      brakeBtn.classList.remove('on');
    };
    brakeBtn.addEventListener('pointerup', endBrake);
    brakeBtn.addEventListener('pointercancel', endBrake);

    hornBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      hornBtn.classList.add('on');
      this.onHorn?.();
    });
    const hornUp = () => hornBtn.classList.remove('on');
    hornBtn.addEventListener('pointerup', hornUp);
    hornBtn.addEventListener('pointercancel', hornUp);

    // kein Kontextmenü / Markieren bei langem Drücken
    this.root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  setMode(on) {
    if (isTouch() === on) return;
    document.body.classList.toggle('touch', on);
    if (!on) this.reset();
    this.onModeChange?.(on);
  }

  reset() {
    this.stick = null;
    this.brake = false;
    this.brakeId = null;
    this.reverse = false;
    this.root?.classList.remove('stick-on');
    this.root?.querySelector('.t-brake')?.classList.remove('on');
  }

  // Liefert { throttle, steer, brake } für truck.update() oder null, wenn nichts berührt wird.
  // throttle bleibt -1/0/1 (Getriebe und Zugkraft wie mit Tastatur), das Tempo wird über eine
  // Zielgeschwindigkeit je Auslenkung geregelt. steer ist stufenlos (-1 … 1, positiv = links).
  drive(truck, pov) {
    const brake = this.brake;
    const s = this.stick;
    if (!s) return brake ? { throttle: 0, steer: 0, brake } : null;
    const mag = Math.hypot(s.jx, s.jy);
    const m = clamp((mag - DEAD) / (1 - DEAD), 0, 1);
    if (m <= 0) return { throttle: 0, steer: 0, brake };
    const v = truck.speed;
    const fwdThrottle = (k) => (k > 0.92 || v < 1.5 + 13 * k * k ? 1 : 0);
    const revThrottle = (k) => (v > -(1.5 + 4.5 * k) ? -1 : 0);

    if (pov) {
      const steer = clamp(-s.jx * 1.3, -1, 1);
      const ky = clamp((Math.abs(s.jy) - 0.25) / 0.75, 0, 1);
      const throttle = s.jy > 0.25 ? fwdThrottle(ky) : s.jy < -0.25 ? (v > 0.5 ? -1 : revThrottle(ky)) : 0;
      return { throttle, steer, brake };
    }

    // Bildschirmrichtung -> Weltrichtung. Die Iso-Kamera schaut entlang -(1, 1.05, 1):
    // "oben" auf dem Bildschirm = Welt (-1, 0, -1), "rechts" = Welt (1, 0, -1).
    const wx = (s.jx - s.jy) * Math.SQRT1_2;
    const wz = (-s.jx - s.jy) * Math.SQRT1_2;
    const target = Math.atan2(wx, wz);           // Fahrtrichtung: forward = (sin h, cos h)
    const d = wrap(target - truck.heading);
    const ad = Math.abs(d);

    // Rückwärts mit Hysterese: nur aus dem Stand bzw. langsamer Fahrt einlegen
    if (this.reverse) { if (ad < Math.PI * 0.45 || v > 2) this.reverse = false; }
    else if (ad > 2.3 && v < 1.5) this.reverse = true;

    if (this.reverse) {
      // Heck zeigt in Stick-Richtung; rückwärts dreht die Lenkung um
      const dr = wrap(target - truck.heading - Math.PI);
      return { throttle: revThrottle(m), steer: clamp(-dr * 2.2, -1, 1), brake };
    }
    // Starkes Wenden: Gas weg, damit der Bogen enger wird
    let throttle = fwdThrottle(m);
    if (ad > 1.6 && v > 6) throttle = 0;
    return { throttle, steer: clamp(d * 2.2, -1, 1), brake };
  }
}
