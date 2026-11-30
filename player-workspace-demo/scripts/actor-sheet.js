import { portraitConditions } from './conditions.js';
import { slotPools } from './model.js';
import { el } from './ui.js';

export function renderActorSheetOverview(app, html) {
  if (!html.matches('.dnd5e2.sheet.actor.character')) return;
  const content = html.querySelector(':scope > .window-content');
  const sidebar = content?.querySelector(':scope > .sheet-body > .main-content > .sidebar');
  const tabs = content?.querySelector(':scope > nav.tabs');
  if (!sidebar || !tabs) return;
  tabs.style.setProperty('--pw-sheet-tab-count', Math.max(1, tabs.querySelectorAll(':scope > .item:not([hidden])').length));

  sidebar.querySelector(':scope > .pw-sheet-glance')?.remove();
  const actor = app.document;
  if (html.classList.contains('limited') || !actor?.testUserPermission(game.user, 'OBSERVER')) return;

  const glance = el('div', 'pw-sheet-glance');
  const slots = slotPools(actor);
  if (slots.length) {
    const pools = el('div', 'pw-sheet-pools');
    for (const { label, value, max } of slots) {
      const pool = el('span', 'pw-sheet-pool', label);
      pool.title = `${label} ${value ?? '—'}/${max ?? '—'}`;
      pool.setAttribute('role', 'img');
      pool.setAttribute('aria-label', pool.title);
      const count = Math.max(value ?? 0, max ?? 0);
      // Native slot overrides can be much larger than a standard spellcasting pool.
      if (count > 9 || value == null) pool.append(el('span', '', `${value ?? '—'}/${max ?? '—'}`));
      else for (let i = 0; i < count; i++) {
        pool.append(el('span', i < value ? 'pw-sheet-orb available' : 'pw-sheet-orb'));
      }
      pools.append(pool);
    }
    glance.append(el('h3', '', '法术位'), pools);
  }

  const conditions = portraitConditions(actor);
  if (conditions.length) {
    const list = el('div', 'pw-sheet-statuses');
    for (const condition of conditions) list.append(el('span', '', condition.name));
    glance.append(el('h3', '', '状态'), list);
  }
  if (glance.childElementCount) sidebar.append(glance);
}
