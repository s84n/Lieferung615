import { bestPerPlayer } from '../game/score.js';

// Titel-, Tutorial- und Ergebnis-Screens
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function showScreen(name) {
  for (const s of ['title', 'garage', 'tutorial', 'results']) $(`screen-${s}`).classList.toggle('hidden', s !== name);
}

const row = (e, rank, cls = '') => `<li class="${cls}"><span class="r">${rank}</span><span class="n">${esc(e.name)}</span><span class="c">${esc(e.company || '–')}</span><span class="s">${e.score.toLocaleString('de-DE')}</span></li>`;

// Bestenliste: je Spieler (Nickname + Betrieb) nur das beste Ergebnis
export function renderBoard(el, list, highlightId = null, count = 10) {
  if (!list.length) {
    el.innerHTML = '<li class="empty">Noch keine Einträge – sei die/der Erste!</li>';
    return;
  }
  const best = bestPerPlayer(list);
  const hiIdx = highlightId ? best.findIndex((e) => e.id === highlightId) : -1;
  let html = best.slice(0, count).map((e, i) => row(e, i + 1, e.id === highlightId ? 'me' : '')).join('');
  if (highlightId && hiIdx >= count) html += row(best[hiIdx], hiIdx + 1, 'me extra');
  else if (highlightId && hiIdx < 0) {
    // neues Ergebnis ist schlechter als der eigene Bestwert -> unten zusätzlich zeigen
    const e = list.find((x) => x.id === highlightId);
    if (e) html += row(e, '–', 'me extra').replace('<span class="c">', '<span class="c"><small>dein Bestwert steht oben · </small>');
  }
  el.innerHTML = html;
}

export function showResults(stats, rank) {
  $('res-kopf').textContent = stats.kopf ?? 'Feierabend! 🍺';
  for (const [id, v] of Object.entries(stats.crash ?? {})) $(`res-${id}`).textContent = v;
  $('res-platz').textContent = rank;
  $('res-score').textContent = stats.score.toLocaleString('de-DE');
  $('res-deliveries').textContent = stats.deliveries;
  $('res-combo').textContent = `×${stats.maxMult.toLocaleString('de-DE')}`;
  $('res-crashes').textContent = stats.crashes;
  $('res-rank').textContent = rank;
  $('res-urgent').textContent = stats.urgent;
  $('res-docks').textContent = stats.docks;
  const [, title, icon] = stats.title;
  $('res-title').innerHTML = `<span class="ico">${icon}</span>Rang: <b>${title}</b>`;
  $('name-entry').classList.remove('hidden');
  $('res-board-wrap').classList.add('hidden');
  $('name-input').value = '';
  $('company-input').value = '';
  setHint();
  showScreen('results');
  setTimeout(() => $('name-input').focus(), 50);
}

function setHint(msg) {
  const h = $('entry-hint');
  const touch = document.body.classList.contains('touch');
  h.textContent = msg || (touch ? 'Beide Felder ausfüllen, dann Speichern' : 'ENTER = weiter · beide Felder ausfüllen');
  h.classList.toggle('warn', !!msg);
}

const clean = (id, n) => $(id).value.replace(/\s+/g, ' ').trim().toUpperCase().slice(0, n);

// ENTER in der Namenseingabe: Nickname -> Betrieb -> speichern. Liefert den Eintrag, sobald beide
// Felder ausgefüllt sind, sonst null (und setzt den Fokus auf das fehlende Feld).
export function submitEntry() {
  const name = clean('name-input', 14), company = clean('company-input', 26);
  const active = document.activeElement?.id;
  if (!name) { $('name-input').focus(); if (active === 'name-input' || company) setHint('Bitte einen Nickname eingeben'); return null; }
  if (!company) {
    if (active !== 'company-input') { $('company-input').focus(); setHint(); }
    else setHint('Bitte den Handwerksbetrieb eingeben');
    return null;
  }
  return { name, company };
}

export function showResultBoard(list, id) {
  $('name-entry').classList.add('hidden');
  $('res-board-wrap').classList.remove('hidden');
  renderBoard($('res-board'), list, id, 10);
  $('name-input').blur();
  $('company-input').blur();
}
