// Alle Stellschrauben des Crashkurses. Strecke in Metern ab Start, Massen in Tonnen.
export const KURS = { x: 400, breite: 24, laenge: 264, zeit: 90 };

// Punkte je umgeworfenem Teil. Handys bekommen weniger Teile, dafür zählt jedes mehr (gleiche Höchstpunktzahl).
export const STATIONEN = [
  { id: 'kisten', name: 'Kistenlager', icon: '📦', bei: 36, punkte: 1120 },
  { id: 'rohre', name: 'Rohrlager', icon: '🛢️', bei: 74, punkte: 700 },
  { id: 'mauer', name: 'Durchbruch', icon: '🧱', bei: 104, punkte: 1600 },
  { id: 'bad', name: 'Badausstellung', icon: '🛁', bei: 136, punkte: 1300 },
  { id: 'autos', name: 'Schanze', icon: '🚗', bei: 188, punkte: 1000 },
  { id: 'turm', name: 'Kistentürme', icon: '🗼', bei: 240, punkte: 1500 },
];
export const RAMPE = { von: 169, bis: 179, breite: 7, hoehe: 2.1 };
export const TURBO = [157, 216];           // Kaffee-Boost auf der Fahrbahn
export const TURBO_DAUER = 3;
export const GERAEUMT = 0.8, GERAEUMT_BONUS = 250;   // ab diesem Anteil gilt eine Station als abgeräumt
export const SERIE_PAUSE = 2.5;                       // so lange darf zwischen zwei Treffern liegen (s)
export const SERIE = [[0, 1], [15, 1.5], [40, 2], [90, 2.5], [160, 3]]; // Teile in Folge -> Multiplikator
export const ZEITBONUS = 10;                          // je Sekunde Restzeit, wenn alles abgeräumt ist
export const FLUG_PUNKTE = 20;                        // je Meter Sprungweite
export const ZIEL = 97;                               // Abrissgrad in %, ab dem die Runde vorzeitig endet
export const MASSE = 2;                               // Gewicht aller losen Teile; mehr = Treffer bremsen den LKW stärker

export const RAENGE = [
  [0, 'Kratzer im Lack', '🩹'], [15, 'Parkrempler', '🅿️'], [35, 'Baustellenschreck', '🚧'],
  [55, 'Abbruchhelfer', '⛏️'], [75, 'Abrissprofi', '💥'], [92, 'Abrissbirne', '👑'],
];

// Rauer Asphalt für lose Teile: Rasterweite, größte Höhe der Unebenheiten, Reibung. pfeil = wie spitz das Räumschild vorn ist (m)
export const BODEN = { zelle: 1, hoehe: 0.06, reibung: 0.9, pfeil: 0.35 };
