import { writable } from 'svelte/store';

/** Expert tools carry `data-advanced` and are hidden (app.css) until the user asks for them. */
const KEY = 'planMaison.allTools';
const read = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };

export const allTools = writable(typeof window !== 'undefined' && read());
if (typeof window !== 'undefined') allTools.subscribe(all => {
  document.documentElement.classList.toggle('simple-ui', !all);
  try { localStorage.setItem(KEY, all ? '1' : '0'); } catch { /* the choice lasts for this page */ }
});
