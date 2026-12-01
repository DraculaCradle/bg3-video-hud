import { portraitConditions } from './conditions.js';
import { signed } from './checks.js';
import { slotPools } from './model.js';
import { el } from './ui.js';

function renderAbilitySaves(content, actor) {
  const nativeSaves = content.querySelector('.tab[data-tab="details"] .saves');
  for (const row of nativeSaves?.querySelectorAll('[data-pw-inline-save]') ?? []) {
    row.removeAttribute('data-pw-inline-save');
  }
  for (const ability of content.querySelectorAll('.ability-scores .ability-score[data-ability]')) {
    ability.querySelector(':scope > .pw-sheet-save')?.remove();
    const key = ability.dataset.ability;
    const data = actor?.system?.abilities?.[key];
    if (!Number.isFinite(data?.save?.value)) continue;

    const check = ability.querySelector(':scope > .label');
    const rollable = check?.classList.contains('rollable');
    const value = signed(data.save.value);
    const save = el(rollable ? 'button' : 'span', 'pw-sheet-save', `豁免 ${value}`);
    if (data.proficient > 0) save.classList.add('proficient');
    save.title = `${check?.textContent.trim() ?? ''}豁免 ${value}`;
    if (rollable) {
      save.type = 'button';
      save.classList.add('rollable', 'saving-throw');
      save.dataset.action = 'roll';
      save.dataset.type = 'ability';
      save.setAttribute('aria-label', save.title);
    }
    ability.append(save);
    nativeSaves?.querySelector(`li[data-ability="${CSS.escape(key)}"]`)?.setAttribute('data-pw-inline-save', '');
  }
}

export function renderActorSheetOverview(app, html) {
  if (!html.matches('.dnd5e2.sheet.actor.character')) return;
  const content = html.querySelector(':scope > .window-content');
  const sidebar = content?.querySelector(':scope > .sheet-body > .main-content > .sidebar');
  const tabs = content?.querySelector(':scope > nav.tabs');
  if (!sidebar || !tabs) return;
  tabs.style.setProperty('--pw-sheet-tab-count', Math.max(1, tabs.querySelectorAll(':scope > .item:not([hidden])').length));

  sidebar.querySelector(':scope > .pw-sheet-glance')?.remove();
  const actor = app.document;
  const canObserve = !html.classList.contains('limited') && actor?.testUserPermission(game.user, 'OBSERVER');
  renderAbilitySaves(content, canObserve ? actor : null);
  if (!canObserve) return;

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

  const exhaustionGroups = sidebar.querySelectorAll('.stats > .top > .pips[data-prop="system.attributes.exhaustion"]');
  if (exhaustionGroups.length) {
    const exhaustion = el('div', 'pw-sheet-exhaustion');
    const pips = exhaustionGroups[0].cloneNode(false);
    for (const group of exhaustionGroups) for (const button of group.querySelectorAll('button[data-action="togglePip"]')) {
      const pip = button.cloneNode(true);
      pip.disabled ||= !app.isEditable;
      pips.append(pip);
    }
    exhaustion.append(el('h3', '', '力竭'), pips);
    glance.append(exhaustion);
  }
  if (glance.childElementCount) sidebar.append(glance);
}
