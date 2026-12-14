import { previewFacts } from './action-preview.js';
import { useOwnedItem } from './actions.js';
import { portraitConditions } from './conditions.js';
import { signed } from './checks.js';
import { DAS_ID, dasStatus } from './das.js';
import { MODULE_ID, nativeItemVisible, slotPools, values } from './model.js';
import { el, icon } from './ui.js';
import { actionLabel, makeRows, resourceRows } from './view-model.js';

const sheetState = new WeakMap();
const favoriteWrites = new WeakMap();
const actionFilters = [['all', '全部'], ['action', '动作'], ['bonus', '附赠'], ['reaction', '反应'], ['favorites', '收藏']];

export function registerWorkspaceActorSheet() {
  const NativeCharacterSheet = globalThis.dnd5e?.applications?.actor?.CharacterActorSheet;
  const sheetConfig = globalThis.foundry?.applications?.apps?.DocumentSheetConfig;
  if (!NativeCharacterSheet || !sheetConfig || !globalThis.Actor) return;

  class WorkspaceCharacterSheet extends NativeCharacterSheet {
    constructor(options) {
      // The registered choice keeps its ID, while add-ons receive an actual native sheet and its normal hooks.
      const sheet = new NativeCharacterSheet(options);
      const renderFrame = sheet._renderFrame;
      sheet._renderFrame = async function (options) {
        const frame = await renderFrame.call(this, options);
        // Apply the theme before Foundry inserts and measures the frame.
        frame.classList.add('pw-character-sheet', 'pw-sheet-opening');
        return frame;
      };

      const render = sheet.render;
      sheet.render = async function (...args) {
        try {
          return await render.apply(this, args);
        } finally {
          const frame = this.element;
          if (frame?.classList.contains('pw-sheet-opening')) {
            // Commit the final layout while transitions are suppressed, then reveal it.
            frame.getBoundingClientRect();
            frame.classList.remove('pw-sheet-opening');
          }
        }
      };

      const close = sheet.close;
      sheet.close = function (options) {
        const themed = this.element?.matches(
          'body.pw-workspace-theme:not(.dnd5e-flag-high-contrast) .pw-character-sheet:not(.dnd5e-flag-high-contrast)'
        );
        // Closing with the native size animation can briefly reflow the themed layout.
        return close.call(this, themed ? { ...options, animate: false } : options);
      };

      sheet.addEventListener('render', () => {
        const frame = sheet.element;
        try {
          ensureSheetHeaderActions(sheet);
          renderActorSheetOverview(sheet, frame);
        } catch (error) {
          console.error(`${MODULE_ID} | Could not render the workspace character sheet`, error);
        }
      });
      return sheet;
    }
  }

  sheetConfig.registerSheet(globalThis.Actor, MODULE_ID, WorkspaceCharacterSheet, {
    types: ['character'], label: 'D&D 5e · 战术工作台人物卡', makeDefault: false
  });
}

function ensureSheetHeaderActions(app) {
  if (!app.isEditable) return;
  const header = app.element.querySelector(':scope > .window-content > .sheet-header > .right');
  // D&D5e omits the rest group when players are forbidden to rest. Keep its add-on mount available.
  if (!header || header.querySelector('.sheet-header-buttons')) return;
  const nativeGroup = header.querySelector(':scope > div:not([class])');
  (nativeGroup ?? header).prepend(el('div', 'sheet-header-buttons'));
}

function isGeneratedBasicAction(item) {
  if (item.type !== 'feat') return false;
  const kind = item.getFlag?.(DAS_ID, 'basicAction') ?? item.flags?.[DAS_ID]?.basicAction;
  // DAS assigns this identifier to its embedded copies, even when a copy has lost the flag.
  return Boolean(kind || item.system?.identifier?.startsWith(`${DAS_ID}-`));
}

function favoriteId(favorites, document, actor, type) {
  if (!favorites.size || !document.uuid) return null;
  const relative = foundry.utils.buildRelativeUuid(document.uuid, actor.uuid);
  if (favorites.get(relative) === type) return relative;
  return favorites.get(document.uuid) === type ? document.uuid : null;
}

function favoriteIndex(actor) {
  return new Map(values(actor?.system?.favorites).map(({ id, type }) => [id, type]));
}

function renderItemFavorites(app, content, favorites, canObserve) {
  const names = content.querySelectorAll(
    '.tab:is([data-tab="features"], [data-tab="spells"], [data-tab="inventory"]) .item[data-item-id] > .item-row > .item-name'
  );
  if (!names.length) return;
  const actor = app.document;
  const canEdit = item => canObserve && app.isEditable && actor.system?.addFavorite && actor.system.removeFavorite
    && item?.uuid && item.isOwner !== false && nativeItemVisible(item, actor);
  for (const name of names) {
    const row = name.parentElement;
    const existing = row.querySelector(':scope > .pw-sheet-item-favorite');
    const itemId = row.parentElement.dataset.itemId;
    const item = actor?.items?.get?.(itemId);
    if (!canEdit(item)) {
      existing?.remove();
      continue;
    }
    const button = existing ?? el('button', 'unbutton pw-sheet-item-favorite');
    const bookmark = button.firstElementChild ?? icon('bookmark');
    button.type = 'button';
    button.setAttribute('aria-label', `收藏 ${item.name}`);
    const updateButton = index => {
      const selected = Boolean(favoriteId(index, item, actor, 'item'));
      button.setAttribute('aria-pressed', String(selected));
      button.title = selected ? '取消收藏' : '收藏';
      bookmark.classList.toggle('fa-solid', selected);
      bookmark.classList.toggle('fa-regular', !selected);
    };
    updateButton(favorites);
    if (!existing) {
      button.append(bookmark);
      name.after(button);
    }
    button.onclick = async () => {
      button.disabled = true;
      let queue = favoriteWrites.get(actor);
      if (!queue) favoriteWrites.set(actor, queue = new foundry.utils.Semaphore());
      try {
        await queue.add(async () => {
          const currentItem = actor.items.get(itemId);
          if (!canEdit(currentItem)) return;
          const id = favoriteId(favoriteIndex(actor), currentItem, actor, 'item');
          if (id) await actor.system.removeFavorite(id);
          else await actor.system.addFavorite({ type: 'item', id: foundry.utils.buildRelativeUuid(currentItem.uuid, actor.uuid) });
        });
      } catch (error) {
        globalThis.ui?.notifications?.warn?.(error.message);
      } finally {
        updateButton(favoriteIndex(actor));
        button.disabled = false;
      }
    };
  }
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

function renderDetails(app, details, rows, resources, favorites) {
  const right = details?.querySelector(':scope > .right');
  if (!right) return;

  const { attributes, skills } = app.document.system;
  const stats = el('dl', 'pw-sheet-skill-stats');
  for (const [label, value, format] of [
    ['熟练加值', attributes?.prof, signed], ['被动察觉', skills?.prc?.passive, String]
  ]) {
    if (!Number.isFinite(value)) continue;
    const entry = el('div');
    entry.append(el('dt', '', label), el('dd', '', format(value)));
    stats.append(entry);
  }
  if (stats.childElementCount) details.querySelector('.skills')?.prepend(stats);

  const traitGroups = right.querySelectorAll(':scope > .pills-group');
  if (traitGroups.length) {
    const traits = right.querySelector(':scope > .pw-sheet-traits') ?? el('div', 'pw-sheet-traits');
    traits.append(...traitGroups);
    if (!traits.parentElement) right.append(traits);
  }

  const state = sheetState.get(app) ?? { filters: new Set(), query: '', busy: false };
  sheetState.set(app, state);
  const actor = app.document;
  const resourceActions = new Map(resources.actions.map(row => [row.id, row]));
  const order = { Weapons: 0, Spells: 1, Features: 2, Items: 3 };
  const entries = rows.filter(row => row.active && !row.linked && !isGeneratedBasicAction(row.item) && (!row.spell || row.prepared))
    .sort((a, b) => order[a.group] - order[b.group] || (a.level ?? 0) - (b.level ?? 0))
    .map(row => ({
      ...row, searchName: row.name.normalize('NFKC').toLowerCase(),
      favorite: Boolean(favoriteId(favorites, row.item, actor, 'item')),
      favoriteActivities: row.activities.filter(activity => favoriteId(favorites, activity, actor, 'activity'))
    }));
  const actions = el('section', 'pw-sheet-actions');
  const header = el('header');
  const title = el('h3', '', '行动与施法');
  const filters = el('div', 'pw-sheet-action-filters');
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', '行动与施法筛选');
  const searchField = el('label', 'pw-sheet-action-search-field');
  const search = el('input', 'pw-sheet-action-search');
  search.type = 'search';
  search.placeholder = '搜索名称';
  search.setAttribute('aria-label', '搜索行动与施法名称');
  search.value = state.query;
  const list = el('ul', 'pw-sheet-action-list');
  const renderRows = () => {
    const terms = state.query.normalize('NFKC').toLowerCase().match(/\S+/gu) ?? [];
    const types = [...state.filters].filter(filter => filter !== 'favorites');
    const favoritesOnly = state.filters.has('favorites');
    const visible = entries.filter(row => {
      if (!terms.every(term => row.searchName.includes(term))) return false;
      if (favoritesOnly && !row.favorite) return row.favoriteActivities.some(activity => {
        const type = activity.activation?.type;
        return !types.length || types.includes(type?.startsWith('reaction') ? 'reaction' : type);
      });
      return !types.length || types.some(type => row.types.includes(type));
    });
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
    if (!visible.length) list.append(el('li', 'pw-sheet-action-empty', terms.length ? '未找到匹配的名称' : '暂无可用项目'));
  };
  search.oninput = () => {
    state.query = search.value;
    renderRows();
  };
  // The native sheet submits its actor form on change.
  search.onchange = event => event.stopPropagation();
  search.onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing) event.preventDefault();
  };
  const renderFilters = () => {
    for (const button of filters.children) {
      const { filter } = button.dataset;
      const selected = filter === 'all' ? state.filters.size === 0 : state.filters.has(filter);
      button.setAttribute('aria-pressed', String(selected));
    }
  };
  for (const [value, label] of actionFilters) {
    const filter = el('button', '', label);
    filter.type = 'button';
    filter.dataset.filter = value;
    filter.onclick = () => {
      if (value === 'all') state.filters.clear();
      else if (!state.filters.delete(value)) state.filters.add(value);
      renderFilters();
      renderRows();
    };
    filters.append(filter);
  }
  header.append(title, filters);
  searchField.append(icon('magnifying-glass'), search);
  actions.append(header, searchField, list);
  renderFilters();
  renderRows();
  let column = right.querySelector('.pw-sheet-detail-column');
  if (!column) {
    column = el('div', 'pw-sheet-detail-column');
    const saves = right.querySelector('.saves');
    if (saves) {
      // Move the original panel with its native controls and listeners.
      saves.before(column);
      column.append(saves);
    } else {
      right.append(column);
    }
  }
  column.append(actions);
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
  const favorites = favoriteIndex(actor);
  renderItemFavorites(app, content, favorites, canObserve);
  const details = content.querySelector('.tab[data-tab="details"]');
  details?.querySelector('.pw-sheet-detail-column > .pw-sheet-actions')?.remove();
  details?.querySelector('.pw-sheet-skill-stats')?.remove();
  if (!canObserve) return;
  const rows = makeRows(actor, {}, dasStatus().api);
  const resources = resourceRows(actor, rows, { includeAllItems: true });
  const abilityPools = resources.pools.filter(pool => !['Items', 'Weapons'].includes(pool.sourceGroup));
  if (abilityPools.length) sidebar.append(renderResourcePools(abilityPools));
  renderDetails(app, details, rows, resources, favorites);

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
