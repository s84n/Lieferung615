// Lokale Bestenliste (localStorage, robust gegen Fehler)
const KEY = 'lieferung615.highscores.v1';

export function loadScores() {
  try {
    const raw = localStorage.getItem(KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}

export function saveScore(entry) {
  const list = loadScores();
  entry.id = Date.now() + Math.random();
  list.push(entry);
  list.sort((a, b) => b.score - a.score);
  const trimmed = list.slice(0, 300);
  try { localStorage.setItem(KEY, JSON.stringify(trimmed)); } catch { /* ignorieren */ }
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

export function rankFor(score) {
  return bestPerPlayer(loadScores()).filter((e) => e.score > score).length + 1;
}

export function bestScore() {
  const l = loadScores();
  return l.length ? l[0].score : 0;
}
