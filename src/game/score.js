// Lokale Bestenliste (localStorage, robust gegen Fehler)
// Seit v1.21 fährt der LKW mit echter Physik: neue Liste, weil alte Ergebnisse nicht vergleichbar sind.
// Die bisherige bleibt unter 'lieferung615.highscores.v1' im Browser erhalten.
const KEYS = { liefertour: 'lieferung615.highscores.physik', crashkurs: 'lieferung615.highscores.crashkurs' };

export function loadScores(modus = 'liefertour') {
  try {
    const raw = localStorage.getItem(KEYS[modus]);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}

export function saveScore(entry, modus = 'liefertour') {
  const list = loadScores(modus);
  entry.id = Date.now() + Math.random();
  list.push(entry);
  list.sort((a, b) => b.score - a.score);
  const trimmed = list.slice(0, 300);
  try { localStorage.setItem(KEYS[modus], JSON.stringify(trimmed)); } catch { /* ignorieren */ }
  return { list: trimmed, id: entry.id };
}

// Spieler = Nickname + Handwerksbetrieb (ohne Groß-/Kleinschreibung)
export const playerKey = (e) => `${String(e.name || '').trim().toUpperCase()}|${String(e.company || '').trim().toUpperCase()}`;

// Bestenliste mit nur dem besten Ergebnis je Spieler: Wer oft spielt, belegt nicht mehrere Plätze
export function bestPerPlayer(list) {
  const seen = new Set();
  return list.filter((e) => {
    const k = playerKey(e);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function rankFor(score, modus = 'liefertour') {
  return bestPerPlayer(loadScores(modus)).filter((e) => e.score > score).length + 1;
}

export function bestScore() {
  const l = loadScores();
  return l.length ? l[0].score : 0;
}
