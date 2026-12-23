/* ================= persistent storage =================
 * localStorage wrapper with an in-memory fallback (private/headless modes),
 * plus best-score / settings / lifetime helpers (F6, F9).
 * Moved verbatim from the original single-file implementation. */
import { BEST_KEY, SETTINGS_KEY, LIFETIME_KEY } from './config.js';

/* re-exported so lifecycle/UI modules can use the keys without reaching into config */
export { BEST_KEY, SETTINGS_KEY, LIFETIME_KEY };

const memStore = {};
export const store = {
  get(k) { try { const v = localStorage.getItem(k); return (v === null && k in memStore) ? memStore[k] : v; } catch (e) { return k in memStore ? memStore[k] : null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { } memStore[k] = v; },
  del(k) { try { localStorage.removeItem(k); } catch (e) { } delete memStore[k]; },
};

export function loadBest() { const v = store.get(BEST_KEY); return parseInt(v) || 0; }

/* F6: settings persist across loads. Validates every field against the
   original allow-lists; the caller applies the side effects (audio, renderer,
   UI labels) after this returns. */
export function loadSettings(settings) {
  let j = null;
  const raw = store.get(SETTINGS_KEY);
  if (raw) { try { j = JSON.parse(raw); } catch (e) { } }
  if (j && typeof j === 'object') {
    if (typeof j.sound === 'boolean') settings.sound = j.sound;
    if (j.quality === 'auto' || j.quality === 'high' || j.quality === 'low') settings.quality = j.quality;
    if (j.weather === 'auto' || j.weather === 'calm' || j.weather === 'snowfall' || j.weather === 'blizzard') settings.weather = j.weather;
    if (typeof j.hints === 'boolean') settings.hints = j.hints;
    if (typeof j.invertY === 'boolean') settings.invertY = j.invertY;
  }
}
export function saveSettings(settings) { store.set(SETTINGS_KEY, JSON.stringify(settings)); }

/* F9: lifetime totals across sessions */
export function loadLifetime() {
  try { const j = JSON.parse(store.get(LIFETIME_KEY)); return { runs: j.runs | 0, gifts: j.gifts | 0, dist: j.dist | 0 }; }
  catch (e) { return { runs: 0, gifts: 0, dist: 0 }; }
}
export function saveLifetime(l) { store.set(LIFETIME_KEY, JSON.stringify(l)); }
