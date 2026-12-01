import { previewFacts } from './action-preview.js';
import { useOwnedItem } from './actions.js';
import { portraitConditions } from './conditions.js';
import { signed } from './checks.js';
import { DAS_ID, dasStatus } from './das.js';
import { MODULE_ID, slotPools } from './model.js';
import { el } from './ui.js';
import { actionLabel, filterRows, makeRows, resourceRows } from './view-model.js';

const sheetState = new WeakMap();
const actionFilters = [['all', '全部'], ['action', '动作'], ['bonus', '附赠'], ['reaction', '反应']];
const pendingLevelFocus = new WeakSet();

export function registerWorkspaceActorSheet() {
  const NativeCharacterSheet = globalThis.dnd5e?.applications?.actor?.CharacterActorSheet;
  const sheetConfig = globalThis.foundry?.applications?.apps?.DocumentSheetConfig;
  if (!NativeCharacterSheet || !sheetConfig || !globalThis.Actor) return;

  class WorkspaceCharacterSheet extends NativeCharacterSheet {
    static *inheritanceChain() {
      // Keep the native options and dispatch each native sheet hook once.
      yield* NativeCharacterSheet.inheritanceChain();
    }

    async _onRender(context, options) {
      await super._onRender(context, options);
      this.element.classList.add('pw-character-sheet');
      renderLevelShortcut(this);
      renderActorSheetOverview(this, this.element);
    }
  }

  sheetConfig.registerSheet(globalThis.Actor, MODULE_ID, WorkspaceCharacterSheet, {
    types: ['character'], label: 'D&D 5e · 战术工作台人物卡', makeDefault: false
  });
  // Foundry captures the sheet ID on registration. Add-ons such as Actor Studio check the runtime name.
  Object.defineProperty(WorkspaceCharacterSheet, 'name', { value: NativeCharacterSheet.name });
}

function focusLevelSelector(app) {
  const features = app.element.querySelector('.tab[data-tab="features"].active');
  const selector = [...(features?.querySelectorAll('.classes select.level-selector:enabled') ?? [])]
    .find(select => [...select.options].some(option => !option.disabled && Number(option.value) > 0));
  if (selector) {
    selector.scrollIntoView({ block: 'nearest' });
    selector.focus({ preventScroll: true });
    return true;
  }
  const addClass = features?.querySelector('.classes [data-action="findItem"][data-item-type="class"]');
  addClass?.click();
  return Boolean(addClass);
}

function renderLevelShortcut(app) {
  const header = app.element.querySelector(':scope > .window-content > .sheet-header > .right');
  const existing = header?.querySelector('.pw-sheet-level-up');
  if (pendingLevelFocus.has(app) && (!app.isEditable || (app.isEditMode && focusLevelSelector(app)))) {
    pendingLevelFocus.delete(app);
  }
  const level = app.document.system.details?.level ?? 0;
  if (!header || !app.isEditable || level >= (CONFIG.DND5E?.maxLevel ?? 20)) {
    existing?.remove();
    return;
  }
  if (existing) return;

  const button = el('button', 'pw-sheet-level-up', '升级');
  const icon = el('i', 'fa-solid fa-arrow-up');
  icon.setAttribute('aria-hidden', 'true');
  button.prepend(icon);
  button.type = 'button';
  button.dataset.tooltip = '前往特性页调整职业等级';
  button.onclick = async () => {
    if (!app.isEditable) return;
    app.changeTab('features', 'primary');
    if (app.isEditMode) return focusLevelSelector(app);
    pendingLevelFocus.add(app);
    try { await app.changeMode(app.constructor.MODES.EDIT); }
    catch (error) {
      pendingLevelFocus.delete(app);
      globalThis.ui?.notifications?.warn?.(error.message);
    }
  };
  // D&D5e omits the rest group when players are forbidden to rest. Keep its add-on mount available.
  let buttons = header.querySelector('.sheet-header-buttons');
  if (!buttons) {
    const nativeGroup = header.querySelector(':scope > div:not([class])');
    buttons = el('div', 'sheet-header-buttons');
    (nativeGroup ?? header).prepend(buttons);
  }
  buttons.append(button);
}

function isGeneratedBasicAction(item) {
  if (item.type !== 'feat') return false;
  const kind = item.getFlag?.(DAS_ID, 'basicAction') ?? item.flags?.[DAS_ID]?.basicAction;
  // DAS assigns this identifier to its embedded copies, even when a copy has lost the flag.
  return Boolean(kind || item.system?.identifier?.startsWith(`${DAS_ID}-`));
}

function renderResourcePools(pools) {
  const section = el('section', 'pw-sheet-resources');
  section.append(el('h3', '', '消耗资源'));
  const list = el('ul', 'pw-sheet-resource-list');
  for (const { name, count: { remaining, max } } of pools) {
    const item = el('li');
    const value = `${remaining ?? '—'}/${max}`;
    const meter = el('span', 'pw-sheet-resource-meter');
    if (Number.isInteger(max) && max <= 10 && Number.isInteger(remaining) && remaining <= max) {
      const pips = el('span', 'pw-sheet-charges');
      pips.setAttribute('aria-hidden', 'true');
      for (let index = 0; index < max; index++) pips.append(el('span', index < remaining ? 'available' : ''));
      meter.append(pips);
    }
    meter.append(el('span', '', value));
    item.append(el('span', '', name), meter);
    list.append(item);
  }
  section.append(list);
  return section;
}

function renderDetails(app, details, rows, resources) {
  const right = details?.querySelector(':scope > .right');
  if (!right) return;

  const traitGroups = right.querySelectorAll(':scope > .pills-group');
  if (traitGroups.length) {
    const traits = right.querySelector(':scope > .pw-sheet-traits') ?? el('div', 'pw-sheet-traits');
    traits.append(...traitGroups);
    if (!traits.parentElement) right.append(traits);
  }

  const state = sheetState.get(app) ?? { filter: 'all', busy: false };
  sheetState.set(app, state);
  const resourceActions = new Map(resources.actions.map(row => [row.id, row]));
  const order = { Weapons: 0, Spells: 1, Features: 2, Items: 3 };
  const entries = rows.filter(row => row.active && !row.linked && !isGeneratedBasicAction(row.item) && (!row.spell || row.prepared))
    .sort((a, b) => order[a.group] - order[b.group] || (a.level ?? 0) - (b.level ?? 0));
  const actions = el('section', 'pw-sheet-actions');
  const nativeSaves = right.querySelector('.saves');
  const concentration = nativeSaves?.querySelector('li[data-ability="concentration"]');
  if (concentration) {
    // Preserve the original save panel styling and the row's native actions.
    const panel = nativeSaves.cloneNode(false);
    panel.classList.add('pw-sheet-concentration');
    const heading = nativeSaves.querySelector(':scope > h3');
    if (heading) panel.append(heading.cloneNode(true));
    const list = concentration.parentElement.cloneNode(false);
    list.append(concentration.cloneNode(true));
    panel.append(list);
    actions.append(panel);
  }
  const header = el('header');
  const title = el('h3');
  const actionIcon = el('i', 'fa-solid fa-wand-sparkles');
  actionIcon.setAttribute('aria-hidden', 'true');
  title.append(actionIcon, el('span', '', '行动与施法'));
  const filters = el('div', 'pw-sheet-action-filters');
  const list = el('ul', 'pw-sheet-action-list');
  const renderRows = () => {
    const visible = filterRows(entries, { tab: state.filter, mode: 'economy' });
    list.replaceChildren();
    for (const row of visible) {
      const entry = el('li');
      const summary = el('div');
      summary.append(el('strong', 'pw-sheet-action-name', row.name));
      const facts = previewFacts(resourceActions.get(row.id) ?? row, { isGM: game.user.isGM });
      const dc = row.activities.length === 1 ? row.activities[0].save?.dc?.value : null;
      if (Number.isFinite(dc) && (game.user.isGM || row.item.system?.identified !== false)) facts.push(`豁免 DC ${dc}`);
      summary.append(el('div', 'pw-sheet-action-facts', [actionLabel(row), ...facts].join(' · ')));
      entry.append(summary);
      if (app.isEditable) {
        const launch = el('button', 'pw-sheet-action-use', row.spell ? '施放' : row.group === 'Weapons' ? '攻击' : '使用');
        launch.type = 'button';
        launch.setAttribute('aria-label', `${launch.textContent} ${row.name}`);
        launch.onclick = async event => {
          if (state.busy) return;
          state.busy = launch.disabled = true;
          try { await useOwnedItem(app.document, row.id, game.user, event); }
          catch (error) { globalThis.ui?.notifications?.warn?.(error.message); }
          finally { state.busy = launch.disabled = false; }
        };
        entry.append(launch);
      }
      list.append(entry);
    }
    if (!visible.length) list.append(el('li', 'pw-sheet-action-empty', '暂无可用项目'));
  };
  for (const [value, label] of actionFilters) {
    const filter = el('button', '', label);
    filter.type = 'button';
    filter.setAttribute('aria-pressed', String(value === state.filter));
    filter.onclick = () => {
      state.filter = value;
      for (const button of filters.children) button.setAttribute('aria-pressed', String(button === filter));
      renderRows();
    };
    filters.append(filter);
  }
  header.append(title, filters);
  actions.append(header, list);
  renderRows();
  details.append(actions);
}

function renderAbilitySaves(content, actor) {
  const nativeSaves = content.querySelector('.tab[data-tab="details"] .right .saves');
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
  if (!html.matches('.dnd5e2.sheet.actor.character.pw-character-sheet')) return;
  const content = html.querySelector(':scope > .window-content');
  const sidebar = content?.querySelector(':scope > .sheet-body > .main-content > .sidebar');
  const tabs = content?.querySelector(':scope > nav.tabs');
  if (!sidebar || !tabs) return;
  tabs.style.setProperty('--pw-sheet-tab-count', Math.max(1, tabs.querySelectorAll(':scope > .item:not([hidden])').length));

  sidebar.querySelector(':scope > .pw-sheet-glance')?.remove();
  sidebar.querySelector(':scope > .pw-sheet-resources')?.remove();
  const actor = app.document;
  const canObserve = !html.classList.contains('limited') && actor?.testUserPermission(game.user, 'OBSERVER');
  renderAbilitySaves(content, canObserve ? actor : null);
  const details = content.querySelector('.tab[data-tab="details"]');
  details?.querySelector(':scope > .pw-sheet-actions')?.remove();
  if (!canObserve) return;
  const rows = makeRows(actor, {}, dasStatus().api);
  const resources = resourceRows(actor, rows, { includeAllItems: true });
  if (resources.pools.length) sidebar.append(renderResourcePools(resources.pools));
  renderDetails(app, details, rows, resources);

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
