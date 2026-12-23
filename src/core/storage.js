/* ================= persistent storage =================
 * localStorage wrapper with an in-memory fallback (private/headless modes),
 * plus best-score / settings / lifetime helpers (F6, F9).
 * 2026-12-23 polish pass: settings grew audio mixing sliders (master / music /
 * sfx), control sensitivity and the accessibility flags (reduced shake /
 * particles / flashing, larger UI, high-contrast HUD). Every field is still
 * validated against its allow-list, and unknown/legacy payloads load safely. */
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
   allow-lists; the caller applies the side effects (audio, renderer, UI
   labels, body classes) after this returns. */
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
    /* 2026-12-23 polish pass: audio mixing (0-100) + sensitivity (0.5-2) */
    if (typeof j.master === 'number' && isFinite(j.master)) settings.master = Math.min(100, Math.max(0, j.master));
    if (typeof j.music === 'number' && isFinite(j.music)) settings.music = Math.min(100, Math.max(0, j.music));
    if (typeof j.sfx === 'number' && isFinite(j.sfx)) settings.sfx = Math.min(100, Math.max(0, j.sfx));
    if (typeof j.sensitivity === 'number' && isFinite(j.sensitivity)) settings.sensitivity = Math.min(2, Math.max(0.5, j.sensitivity));
    /* accessibility flags */
    if (typeof j.reduceShake === 'boolean') settings.reduceShake = j.reduceShake;
    if (typeof j.reduceParticles === 'boolean') settings.reduceParticles = j.reduceParticles;
    if (typeof j.reduceFlashing === 'boolean') settings.reduceFlashing = j.reduceFlashing;
    if (typeof j.largeUI === 'boolean') settings.largeUI = j.largeUI;
    if (typeof j.highContrast === 'boolean') settings.highContrast = j.highContrast;
  }
}
export function saveSettings(settings) { store.set(SETTINGS_KEY, JSON.stringify(settings)); }

/* F9: lifetime totals across sessions */
export function loadLifetime() {
  try { const j = JSON.parse(store.get(LIFETIME_KEY)); return { runs: j.runs | 0, gifts: j.gifts | 0, dist: j.dist | 0 }; }
  catch (e) { return { runs: 0, gifts: 0, dist: 0 }; }
}
export function saveLifetime(l) { store.set(LIFETIME_KEY, JSON.stringify(l)); }
