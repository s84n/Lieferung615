// Alle Stellschrauben des Physik-Versuchs. Maße in Metern der Spielwelt, Massen in Tonnen.
export const SCHWERKRAFT = 22;       // höher als echt: Die Welt ist verkleinert, sonst wirkt alles schwebend
export const LKW = {
  masse: 3.5, schwerpunkt: 0.42,     // tiefer = kippt schwerer
  halb: { x: 0.9, y: 0.75, z: 1.9 }, mitte: 1.15,
  radstand: 2.4, spur: 1.5, radius: 0.38, federweg: 0.28,
  feder: 62, daempfung: 5.5, zug: 7,  // Federung: kleiner = weicher, mehr Wanken
  haftung: 1.25, haftungHandbremse: 0.42, seitlich: 1,
  bremse: 17, rollen: 2.2, handbremse: 8,
  lenkung: 10,
  wanken: 0.8, nicken: 0.4,          // wie stark Kurven und Bremsen den Aufbau neigen
};
export const AUTO = { masse: 1.1, halb: { x: 0.62, y: 0.48, z: 1.15 }, mitte: 0.49, reibung: 0.4 };
export const KEGEL_MASSE = 0.012, KARTON_MASSE = 0.02;
export const VERHALTEN = {
  vMax: 15, rueckwaerts: 6, zugRueckwaerts: 6,
  autoLos: 2.5,        // so lange liegt ein gerammtes Auto mindestens frei (s)
  autoHoechstens: 9,   // danach kehrt es auf jeden Fall in seine Spur zurück (s)
  aufraeumen: 15,      // Kegel und Kartons stehen nach dieser Zeit wieder (s), wenn der LKW weg ist
};
