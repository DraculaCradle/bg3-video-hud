import {
  MODULE_ID, attackTimings, canUseActor, reorder, selectActor, slotPools, toggleId, values
} from './model.js';
import { endTurn, canEndTurn, rechargeOwned, restActor, useOwnedItem } from './actions.js';
import { DAS_ID, dasBasicActivity, dasCanTakeBasic, dasCell, dasCombatState, dasPending, dasRitual, dasStatus } from './das.js';
import { LayoutStore } from './persistence.js';
import { portraitConditions } from './conditions.js';
import { TurnLedger } from './turn-ledger.js';
import { rollCheck, signed, unarmedActivity } from './checks.js';
import { actorWorkflows, attackChoices } from './combat-log.js';
import { actionLabel, categories, economyTabs, filterRows, tabs, workspaceRows } from './view-model.js';
import { bindActionPreview, clearActionPreview, playerIssues, previewFacts, visibleDescription } from './action-preview.js';
import { attackPreview, combatHistory, rowList, sheetBody, sheetTabs, spellFilters } from './panels.js';
import { append, button, categoryIcons, el, field, formatDistance, health, icon, image, labelIcon, plainText, stat } from './ui.js';

const ledger = new TurnLedger();
const defaultFilters = () => ({
  level: 'all', prepared: 'all', source: 'all', school: 'all', time: 'all', ritual: false, concentration: false
});
const glyph = { action: 'A', bonus: 'B', reaction: 'R', none: '·', special: '!', other: '?' };
const movementNames = { walk: '步行', fly: '飞行', climb: '攀爬', swim: '游泳', burrow: '掘进' };
const rollModes = [['normal', '正常'], ['advantage', '优势'], ['disadvantage', '劣势']];
const utilityIcons = {
  dash: 'person-running', dodge: 'shield', disengage: 'arrow-right-from-bracket',
  help: 'handshake', hide: 'eye-slash', search: 'magnifying-glass', ready: 'hourglass-start',
  influence: 'comments', study: 'book-open', utilize: 'hand', grapple: 'arrows-to-circle', unarmed: 'fist-raised'
};
const checkIcons = {
  initiative: 'stopwatch', ability: 'dice-d20', save: 'shield-halved', skill: 'dice', tool: 'screwdriver-wrench',
  toolItem: 'screwdriver-wrench', death: 'skull'
};

const state = {
  active: true, tab: 'Weapons', page: 0, popup: '', sheet: '', minimized: false, sheetPinned: false,
  byEconomy: false, economyTab: 'action',
  query: '', globalQuery: '', filters: defaultFilters(), rollMode: 'normal', pending: null, busy: false, sheetWidth: 0, sheetHeight: 0
};
let root, dock, panel, float, actor, token, store, currentKey, dockPage, sidebarObserver, watching = [];
let queued = false, focusNext;

const localize = text => game.i18n?.localize?.(text) || text;
const warn = error => globalThis.ui?.notifications?.warn?.('战术工作台：' + (error?.message ?? error));
const refresh = () => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    try { render(); }
    catch (error) { clear(); console.error(MODULE_ID, error); warn(error); }
  });
};

function selectedSubject() {
  if (!globalThis.canvas?.ready) return {};
  const controlled = values(canvas.tokens?.controlled);
  const eligible = game.user.isGM ? controlled : controlled.filter(entry => !entry.document?.hidden && entry.visible !== false);
  if (controlled.length && !eligible.length) return {};
  const selected = selectActor(eligible, game.user);
  return { selected, selectedToken: eligible.find(entry => entry.actor === selected) ?? null };
}

function stillSelected(subject, subjectToken) {
  const { selected, selectedToken } = selectedSubject();
  return selected?.uuid === subject?.uuid && selectedToken?.id === subjectToken?.id
    && canUseActor(selected, game.user);
}

function clear() {
  root?.remove();
  root = dock = panel = float = dockPage = null;
  currentKey = null;
  sidebarObserver?.disconnect();
  sidebarObserver = null;
  watching = [];
  document.body.classList.remove('pw-workspace-active');
}

function visibleRect(node) {
  if (!node || node.getClientRects().length === 0) return null;
  const style = getComputedStyle(node);
  if (style.visibility === 'hidden' || style.display === 'none') return null;
  return node.getBoundingClientRect();
}

function fit() {
  if (!root) return;
  const leftNodes = [...document.querySelectorAll('#controls, #scene-controls, #ui-left .main-controls, #ui-left .sub-controls')];
  const rightNodes = [...document.querySelectorAll('#sidebar, #sidebar-content, #sidebar-tabs')];
  const nextWatched = [...leftNodes, ...rightNodes];
  if (watching.length !== nextWatched.length || watching.some((node, i) => node !== nextWatched[i])) {
    sidebarObserver.disconnect();
    nextWatched.forEach(node => sidebarObserver.observe(node));
    watching = nextWatched;
  }
  const left = Math.max(16, ...leftNodes.map(visibleRect).filter(r => r && r.width > 0 && r.left < 140
    && r.right < innerWidth / 2).map(r => r.right + 12));
  const right = Math.max(16, ...rightNodes.map(visibleRect).filter(r => r && r.width > 0
    && r.left > innerWidth / 2 && r.left < innerWidth).map(r => innerWidth - r.left + 12));
  root.style.setProperty('--pw-left', Math.ceil(left) + 'px');
  root.style.setProperty('--pw-right', Math.ceil(right) + 'px');
  const activeTab = dock.querySelector('.pw-tab[aria-pressed="true"]');
  if (activeTab && activeTab.parentElement.scrollWidth > activeTab.parentElement.clientWidth) {
    activeTab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  layoutDeck();
}

function create() {
  root = el('section', 'pw-root');
  root.id = MODULE_ID;
  root.setAttribute('aria-label', 'D&D 战术工作台');
  dock = el('div', 'pw-dock');
  panel = el('div', 'pw-panel-slot');
  float = el('div', 'pw-float-slot');
  root.append(dock, panel, float);
  document.body.append(root);
  document.body.classList.add('pw-workspace-active');
  sidebarObserver = new ResizeObserver(fit);
}

function focus(key) {
  return [...root.querySelectorAll('[data-focus]')].find(node => node.dataset.focus === key);
}

function setPopup(which, target) {
  state.pending = null;
  state.popup = state.popup === which ? '' : which;
  focusNext = state.popup ? target : which;
  refresh();
}

function dismiss(key) {
  state.popup = '';
  state.pending = null;
  focusNext = key;
  refresh();
}

function setTab(tab) {
  if (state.byEconomy) state.economyTab = tab;
  else state.tab = tab;
  state.page = 0;
  refresh();
}

function openNative(subject = actor) {
  if (!stillSelected(subject, token)) return;
  if (typeof subject.sheet?.render === 'function') subject.sheet.render(true);
}

function openItem(item) {
  if (!stillSelected(actor, token)) return;
  if (typeof item.sheet?.render === 'function') item.sheet.render(true);
  else openNative();
}

async function run(action, subject = actor, subjectToken = token) {
  if (state.busy || !stillSelected(subject, subjectToken)) return;
  const pending = dasPending(dasStatus().api, subject, subjectToken);
  if (pending) return warn(pending);
  state.busy = true;
  try { return await action(subject, subjectToken); }
  catch (error) { warn(error); }
  finally { state.busy = false; refresh(); }
}

function editLayout(transform) {
  const subject = actor, subjectToken = token;
  if (!stillSelected(subject, subjectToken)) return;
  return store.update(subject, transform).then(refresh).catch(warn);
}

function toggleStar(row) {
  return editLayout(layout => ({
    ...layout, pinned: toggleId(layout.pinned, row.id)
  }));
}

function reorderStars(source, target, displayed) {
  const ids = displayed.map(row => row.id);
  if (!ids.includes(source) || !ids.includes(target)) return;
  editLayout(layout => {
    const known = new Set(ids);
    const live = new Set(layout.pinned);
    const current = [...new Set([...layout.order.filter(id => known.has(id)), ...ids])].filter(id => live.has(id));
    return { ...layout, order: [...layout.order.filter(id => !current.includes(id)), ...reorder(current, source, target)] };
  });
}

function openSheet(tab = 'combat') {
  state.sheet = tab;
  state.minimized = false;
  refresh();
}

function selectedTargets() {
  return values(game.user.targets).filter(target => target.visible !== false && (game.user.isGM || !target.document?.hidden))
    .map(target => [target.id, target.name ?? target.document?.name ?? '当前目标']);
}

function setPending(row, key, returnTo = '') {
  const targets = selectedTargets();
  state.pending = { row, origin: key, returnTo,
    selection: { attack: '', target: targets.length === 1 ? targets[0][0] : '' } };
  state.popup = 'context';
  focusNext = 'context-attack';
  refresh();
}

function showDetails(node, row) {
  const open = event => {
    event.preventDefault();
    event.stopPropagation();
    setPending(row, node.dataset.focus, state.popup === 'context' ? '' : state.popup);
  };
  node.oncontextmenu = open;
  node.onkeydown = event => {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) open(event);
  };
}

function bindRowDetails(node, row, readCell = () => row.activities?.length === 1 ? dasCell(dasStatus().api, row.activities[0]) : null) {
  node.removeAttribute('title');
  bindActionPreview(node, root, row, readCell, { localize, isGM: game.user.isGM });
  showDetails(node, row);
}

const groupLabel = category => category === 'other' ? '其他' : categories[category];

function useRow(row, event) {
  if (state.busy || !stillSelected(actor, token)) return;
  if (event.detail > 1 && dasStatus().api) return;
  if (row.check) return run(subject => rollCheck(subject, game.user, row, state.rollMode));
  if (row.inventory) return openItem(row.item);
  if (row.pool) return row.recharge ? setPending(row, event.currentTarget?.dataset.focus) : openSheet('combat');
  if (row.utility) {
    if (row.utility === 'unarmed') {
      const entry = unarmedActivity(actor);
      if (entry) return run(subject => useOwnedItem(subject, entry.item.id, game.user, event, entry.activity.id));
    }
    return setPending(row, event.currentTarget?.dataset.focus);
  }
  if (row.linked || row.ritual || row.noSlot || (row.spell && !row.prepared) || row.activities?.length > 1
    || !row.active || /^0\//.test(row.uses ?? '')) {
    return setPending(row, event.currentTarget?.dataset.focus);
  }
  return run(subject => useOwnedItem(subject, row.id, game.user, event));
}

function speedFor(subject) {
  const movement = subject.system?.attributes?.movement ?? {};
  const amounts = Object.entries(movementNames).filter(([key]) => Number(movement[key]) > 0)
    .map(([key, label]) => label + ' ' + movement[key]);
  return amounts.length ? amounts.join(' / ') + ' ' + (movement.units || 'ft') : '—';
}

function renderIdentity(conditions, automation, log) {
  const attrs = actor.system?.attributes ?? {};
  const node = el('div', 'pw-identity');
  const portrait = button('打开人物卡', () => openSheet(), { iconOnly: true, className: 'pw-portrait-button', key: 'portrait' });
  portrait.append(image(token?.document?.texture?.src || actor.img, 'pw-portrait'));
  const name = el('strong', 'pw-actor-name', actor.name);
  name.title = actor.name;
  const statuses = el('div', 'pw-badges');
  for (const status of conditions.slice(0, 3)) {
    const badge = el('span', 'pw-badge');
    if (status.img) badge.append(image(status.img));
    else badge.append(icon('circle-exclamation'));
    badge.title = status.name;
    badge.setAttribute('aria-label', status.name);
    statuses.append(badge);
  }
  if (conditions.length > 3) {
    statuses.append(button('状态 +' + (conditions.length - 3), () => openSheet(), {
      iconName: 'ellipsis', iconOnly: true, key: 'more-status'
    }));
  }
  const battle = game.combat?.started;
  const status = labelIcon(battle ? 'crosshairs' : 'compass', 'pw-mode-indicator', battle ? '第 ' + game.combat.round + ' 轮' : '探索');
  if (battle) status.title = canEndTurn(actor, token, game.user, game.combat) ? '当前角色的回合' : '其他角色的回合';
  const ac = labelIcon('shield', 'pw-ac', String(attrs.ac?.value ?? '—'));
  ac.title = '护甲等级';
  const movement = automation.movement;
  const move = labelIcon('shoe-prints', 'pw-move',
    movement ? '余 ' + formatDistance(movement.left) + ' ' + (movement.units ?? '') : (attrs.movement?.walk ?? '—') + ' ' + (attrs.movement?.units || 'ft'));
  move.title = '速度 · ' + speedFor(actor) + (movement ? '。剩余移动 ' + formatDistance(movement.left) + ' ' + (movement.units ?? '')
    : '。剩余移动由原生测距工具核对。');
  const economy = el('div', 'pw-economy');
  for (const [type, label] of [['action', '动作'], ['bonus', '附赠'], ['reaction', '反应']]) {
    const used = ledger.state(actor, type, game.combat).used;
    const available = automation.budget?.[type];
    const indicator = typeof available === 'boolean' ? (available ? '✓' : '×') : used ?? '—';
    const shape = append(el('span', 'pw-mark'), el('b', '', glyph[type]));
    const mark = append(el('span', 'pw-economy-label pw-' + type), shape,
      el('span', '', indicator));
    mark.title = label + (typeof available === 'boolean' ? (available ? ' · 可用' : ' · 已用尽')
      : battle ? ' · 本机记录的使用次数' : ' · 探索中');
    mark.setAttribute('aria-label', mark.title);
    economy.append(mark);
  }
  return append(node,
    append(el('div', 'pw-character'), portrait, append(el('div', 'pw-character-text'), name, health(actor))),
    append(el('div', 'pw-summary'), ac, move, statuses),
    append(el('div', 'pw-summary pw-at-turn'), status, economy),
    append(el('div', 'pw-dock-links'),
      button('资源', () => setPopup('resources', 'close-resources'), {
        iconName: 'hourglass-half', pressed: state.popup === 'resources', key: 'resources'
      }),
      button('战斗记录', () => setPopup('combat-log', 'close-combat-log'), {
        iconName: 'list-ul', pressed: state.popup === 'combat-log', key: 'combat-log'
      }),
      log.length > 0 && el('span', 'pw-count', log.length)));
}

function renderTabs(groups) {
  const nav = el('div', 'pw-tabs');
  nav.setAttribute('role', 'group');
  const choices = state.byEconomy ? economyTabs : tabs;
  nav.setAttribute('aria-label', state.byEconomy ? '行动消耗' : '能力分类');
  for (const [i, tab] of choices.entries()) {
    const label = groupLabel(tab);
    const count = groups[tab].length;
    const active = (state.byEconomy ? state.economyTab : state.tab) === tab;
    const tabButton = button(label + ' ' + count + ' 项', () => setTab(tab), {
      iconName: categoryIcons[tab], iconOnly: true, pressed: active, key: 'tab:' + tab, className: 'pw-tab'
    });
    tabButton.dataset.tab = tab;
    if (active) tabButton.append(el('span', 'pw-tab-title', label));
    tabButton.append(el('span', 'pw-count', count));
    tabButton.onkeydown = event => {
      const offsets = { ArrowLeft: (i + choices.length - 1) % choices.length, ArrowRight: (i + 1) % choices.length,
        Home: 0, End: choices.length - 1 };
      if (!Object.hasOwn(offsets, event.key)) return;
      event.preventDefault();
      const next = choices[offsets[event.key]];
      focusNext = 'tab:' + next;
      setTab(next);
    };
    nav.append(tabButton);
  }
  return nav;
}

function tile(row, displayed) {
  const key = 'tile:' + row.id;
  const api = dasStatus().api;
  const cell = row.activities?.length === 1 && dasCell(api, row.activities[0]);
  const cost = (cell?.cost === 'free' ? 'none' : cell?.cost);
  const knownCost = typeof cost === 'string' && Object.hasOwn(glyph, cost);
  const kind = knownCost ? cost : row.kind;
  const node = button(row.name, event => useRow(row, event), { className: 'pw-tile pw-' + kind, key, iconOnly: true });
  bindRowDetails(node, row, () => cell);
  const face = el('span', 'pw-art');
  const src = row.item?.img ?? row.img;
  if (src) face.append(image(src));
  else face.append(icon(utilityIcons[row.utility] ?? checkIcons[row.check] ?? 'hourglass-half'));
  if (!row.check && !row.pool) {
    const mark = el('span', 'pw-mark', glyph[kind]);
    if (kind === 'reaction') mark.firstChild.replaceWith(el('b', '', glyph[kind]));
    mark.setAttribute('aria-hidden', 'true');
    face.append(mark);
  }
  if (row.pinned) face.append(icon('star', 'pw-favorite-mark'));
  const meta = row.pool ? row.uses : row.check ? signed(row.modifier) : '';
  append(node, face, el('span', 'pw-tile-name', row.name), meta && el('small', 'pw-tile-fact', meta));
  if (!state.byEconomy && state.tab === 'Favorites') {
    node.draggable = true;
    node.ondragstart = event => event.dataTransfer.setData('application/x-player-workspace-row', row.id);
    node.ondragover = event => event.preventDefault();
    node.ondrop = event => {
      event.preventDefault();
      reorderStars(event.dataTransfer.getData('application/x-player-workspace-row'), row.id, displayed);
    };
  }
  return node;
}

function layoutDeck() {
  if (!dockPage?.lane.isConnected) return;
  const { lane, rows, previous, next, counter } = dockPage;
  const css = getComputedStyle(lane);
  const cell = parseFloat(css.getPropertyValue('--pw-cell')) || 65;
  const gap = parseFloat(css.getPropertyValue('--pw-gap')) || 6;
  const capacity = Math.max(1, Math.floor((lane.clientWidth + gap) / (cell + gap)));
  const pages = Math.max(1, Math.ceil(rows.length / capacity));
  state.page = Math.max(0, Math.min(pages - 1, state.page));
  const visible = rows.slice(state.page * capacity, (state.page + 1) * capacity);
  const key = document.activeElement?.dataset.focus;
  if (dockPage.capacity !== capacity || dockPage.page !== state.page) {
    clearActionPreview(root);
    dockPage.capacity = capacity;
    dockPage.page = state.page;
    lane.replaceChildren(...visible.map(row => tile(row, rows)));
    if (!visible.length) lane.append(el('span', 'pw-empty pw-empty-quick',
      !state.byEconomy && state.tab === 'Favorites' && !state.query ? '从能力库收藏项目' : '没有匹配项目'));
    if (key?.startsWith('tile:')) focus(key)?.focus({ preventScroll: true });
  }
  previous.disabled = state.page === 0;
  next.disabled = state.page >= pages - 1;
  counter.textContent = (state.page + 1) + '/' + pages;
  lane.dataset.pageSize = String(capacity);
  lane.dataset.resultCount = String(rows.length);
  lane.dataset.pageCount = String(pages);
}

function renderDeck(data) {
  const actions = el('div', 'pw-actions');
  const groups = state.byEconomy ? data.economy : data.groups;
  actions.append(append(el('div', 'pw-tab-rail'), renderTabs(groups),
    button(state.byEconomy ? '按能力分类' : '按行动消耗分组', () => {
      state.byEconomy = !state.byEconomy;
      state.page = 0;
      refresh();
    }, { iconName: 'layer-group', iconOnly: true, pressed: state.byEconomy, key: 'group-mode' })));
  const row = el('div', 'pw-action-row');
  const lane = el('div', 'pw-lane');
  lane.setAttribute('aria-label', '快捷能力');
  const movePage = offset => {
    state.page += offset;
    layoutDeck();
    if (document.activeElement === document.body || document.activeElement?.disabled) {
      focus(offset > 0 ? 'previous' : 'next')?.focus();
    }
  };
  const previous = button('上一页', () => movePage(-1), { iconName: 'chevron-left', iconOnly: true, key: 'previous' });
  const next = button('下一页', () => movePage(1), { iconName: 'chevron-right', iconOnly: true, key: 'next' });
  const counter = el('span', 'pw-pages');
  counter.setAttribute('aria-live', 'polite');
  const paginator = append(el('div', 'pw-paginator'), previous, next, counter);
  const category = state.byEconomy ? state.economyTab : state.tab;
  const rows = filterRows(groups[category], { query: state.query, ...(category === 'Spells' ? state.filters : { prepared: 'all' }) });
  dockPage = { lane, previous, next, counter, rows };
  lane.onkeydown = event => {
    if (!['PageUp', 'PageDown'].includes(event.key)) return;
    event.preventDefault();
    movePage(event.key === 'PageUp' ? -1 : 1);
    lane.querySelector('.pw-tile')?.focus();
  };
  lane.onwheel = event => {
    if (!event.deltaX && !event.shiftKey) return;
    event.preventDefault();
    const direction = Math.sign(event.deltaX || event.deltaY);
    if (direction && !(direction > 0 ? next.disabled : previous.disabled)) movePage(direction);
  };
  append(row, lane, paginator);
  return append(actions, row);
}

function renderTools(layout) {
  const rail = el('div', 'pw-tools');
  const buttons = el('div', 'pw-tool-buttons');
  const openLibrary = () => setPopup('library', 'library-search');
  const fixed = layout.initialTab === state.tab;
  append(buttons,
    button('搜索当前分类', () => setPopup('search', 'quick-search'), {
      iconName: 'magnifying-glass', iconOnly: true, pressed: state.popup === 'search', key: 'search'
    }),
    button(fixed ? '取消固定当前分类' : '固定为默认分类', () => editLayout(prefs => ({
      ...prefs, initialTab: fixed ? undefined : state.tab
    })), { iconName: 'thumbtack', iconOnly: true, disabled: state.byEconomy, pressed: !state.byEconomy && fixed, key: 'pin' }),
    button('更多操作', () => setPopup('more', 'open-library'), {
      iconName: 'ellipsis', iconOnly: true, pressed: state.popup === 'more', key: 'more'
    }),
    button('展开能力库', openLibrary, {
      iconName: 'grip', iconOnly: true, pressed: state.popup === 'library', key: 'library'
    })
  );
  append(rail, buttons, game.combat?.started && button('结束回合', () => run((subject, selectedToken) =>
    endTurn(subject, selectedToken, game.user, game.combat)), {
    disabled: !canEndTurn(actor, token, game.user, game.combat), className: 'pw-end-turn', key: 'end-turn'
  }));
  return rail;
}

function searchInput(key, global = false) {
  const input = el('input', 'pw-search');
  input.type = 'text';
  input.placeholder = '按名称或来源搜索';
  input.value = global ? state.globalQuery : state.query;
  input.autocomplete = 'off';
  input.setAttribute('aria-label', '搜索能力');
  input.dataset.focus = key;
  let composing = false;
  const update = () => {
    if (global) state.globalQuery = input.value;
    else { state.query = input.value; state.page = 0; }
    refresh();
  };
  input.oncompositionstart = () => { composing = true; };
  input.oninput = () => { if (!composing) update(); };
  input.oncompositionend = () => { composing = false; update(); };
  return append(el('label', 'pw-search-box'), icon('magnifying-glass'), input);
}

function setFilter(key, value) {
  state.filters[key] = value;
  state.page = 0;
  refresh();
}

function setRollMode(mode) {
  state.rollMode = mode;
  refresh();
}

function renderMore() {
  const node = el('section', 'pw-popup pw-more');
  node.setAttribute('aria-label', '更多操作');
  const ownTokens = values(canvas.tokens?.placeables).filter(entry => canUseActor(entry.actor, game.user)
    && (game.user.isGM || (entry.visible && !entry.document?.hidden)));
  const choices = ownTokens.map(entry => [entry.id, entry.name || entry.actor.name]);
  append(node,
    el('p', 'pw-muted pw-engine', dasStatus().label),
    button('完整能力库', () => setPopup('library', 'library-search'), { iconName: 'grip', key: 'open-library' }),
    button('编辑收藏与攻击附加', () => setPopup('edit', 'edit-items'), { iconName: 'star', key: 'edit' }),
    button('原生人物卡', () => openNative(), { iconName: 'arrow-up-right-from-square', key: 'native' }),
    button('收起工作台 · Alt+W', toggle, { iconName: 'chevron-down', key: 'hide' }),
    field('检定骰式', rollModes, state.rollMode, setRollMode, 'more-roll'));
  if (choices.length) node.append(field('切换 Token', [['', '当前 Token'], ...choices], token?.id ?? '', id => {
    const entry = ownTokens.find(entry => entry.id === id);
    if (entry && canUseActor(entry.actor, game.user)) entry.control({ releaseOthers: true });
  }, 'token-picker'));
  return node;
}

function renderLibrary(data, editing = false, global = false) {
  const node = el('section', 'pw-popup pw-library');
  node.setAttribute('aria-label', editing ? '编辑收藏与攻击附加' : '完整能力库');
  const category = state.byEconomy ? state.economyTab : state.tab;
  const byCategory = editing ? data.items : global ? data.searchable : (state.byEconomy ? data.economy : data.groups)[category];
  const spellLibrary = category === 'Spells' && !editing && !global;
  const rows = filterRows(byCategory, {
    query: global ? state.globalQuery : state.query, ...(spellLibrary ? state.filters : { prepared: 'all' })
  });
  const title = editing ? '编辑收藏与攻击附加' : global ? '搜索全部能力' : groupLabel(category) + ' · 能力库';
  const head = append(el('div', 'pw-panel-heading'), el('h2', '', title),
    el('span', 'pw-library-count', rows.length + ' 项'), button('关闭', () => dismiss(editing ? 'more' : global ? 'search' : 'library'), {
      iconName: 'xmark', iconOnly: true, key: 'close-library'
    }));
  const scroll = el('div', 'pw-library-scroll');
  if (editing) {
    const favorites = data.groups.Favorites;
    scroll.append(el('h3', '', '常用排序'), rowList(favorites, useRow, toggleStar, 'edit-favorites', (id, offset) => {
      const index = favorites.findIndex(row => row.id === id);
      const target = favorites[index + offset];
      if (target) reorderStars(id, target.id, favorites);
    }), el('h3', '', '加入常用或标记为攻击附加'));
    for (const row of rows) {
      const select = field('触发时机', [['', '未指定'], ...Object.entries(attackTimings)], row.timing, value => {
        editLayout(prefs => ({ ...prefs, attackTiming: { ...prefs.attackTiming, [row.id]: value } }));
      }, 'timing:' + row.id);
      const linked = button('攻击附加', () => editLayout(prefs => ({
        ...prefs, attackLinked: toggleId(prefs.attackLinked, row.id)
      })), { pressed: row.linked, key: 'linked:' + row.id });
      scroll.append(append(el('div', 'pw-edit-row'), el('span', 'pw-edit-name', row.name),
        button(row.pinned ? '取消收藏 ' + row.name : '收藏 ' + row.name, () => toggleStar(row), {
          iconName: 'star', iconOnly: true, pressed: row.pinned, key: 'edit-star:' + row.id
        }), row.managed ? el('span', 'pw-muted', 'DAS 自动识别') : linked, row.linked && !row.managed && select));
    }
  } else {
    scroll.append(rowList(rows, useRow, toggleStar, 'library', null, bindRowDetails));
  }
  return append(node, head, searchInput(editing ? 'edit-items' : 'library-search', global),
    spellLibrary && spellFilters(state.filters, setFilter),
    !editing && !global && category === 'Checks' && field('骰式', rollModes, state.rollMode, setRollMode, 'library-roll'), scroll);
}

function renderQuickPanel(data, resources) {
  const key = resources ? 'resources' : 'combat-log';
  const title = resources ? '法术位与有限资源' : '战斗记录';
  const node = el('section', 'pw-popup pw-quick-resources');
  node.setAttribute('aria-label', title);
  node.append(append(el('div', 'pw-panel-heading'), el('h2', '', title),
    button('关闭', () => dismiss(key), { iconName: 'xmark', iconOnly: true, key: 'close-' + key })));
  if (resources) {
    const pools = data.groups.Resources.filter(row => row.pool);
    const slots = slotPools(actor).map(pool => stat(pool.label, (pool.value ?? '—') + '/' + (pool.max ?? '—')));
    if (slots.length) node.append(append(el('div', 'pw-resources-grid'), ...slots));
    if (pools.length) node.append(rowList(pools, useRow, toggleStar, 'resource', null, bindRowDetails));
    if (!slots.length && !pools.length) node.append(el('p', 'pw-empty', '暂无可显示的法术位或有限资源'));
  } else node.append(combatHistory(data.log, openChat, 'quick-chat'));
  return node;
}

function closeContext(pending) {
  dismiss(pending.origin);
  state.popup = pending.returnTo;
}

function renderContext() {
  const pending = state.pending;
  if (!pending) return null;
  const { row, origin, selection } = pending;
  const close = () => closeContext(pending);
  const { api } = dasStatus();
  const isGM = game.user.isGM;
  const description = visibleDescription(row, isGM);
  const confirmation = action => (event, id) => {
    const subject = actor, selectedToken = token;
    dismiss(origin);
    return run(() => action(subject, event, id), subject, selectedToken);
  };
  if (row.linked) {
    const attacks = attackChoices(game.messages, actor, token?.document?.uuid, canvas.scene?.id, token?.id)
      .filter(message => game.user.isGM || !message.speaker?.token || Boolean(canvas.tokens.get(message.speaker.token)?.visible));
    const targets = selectedTargets();
    const attack = attacks.find(message => message.id === selection.attack);
    const uuids = new Set(values(attack?.system?.targets).map(entry => entry.token));
    if (uuids.size) {
      for (const entry of values(canvas.tokens?.placeables)) {
        if (!uuids.has(entry.document?.uuid) || !entry.visible || (!game.user.isGM && entry.document?.hidden)) continue;
        if (!targets.some(([id]) => id === entry.id)) targets.push([entry.id, entry.name]);
      }
    }
    return attackPreview(row, attacks, targets, selection, (key, value) => {
      selection[key] = value;
      if (key === 'attack') refresh();
    }, confirmation((subject, event, activity) => useOwnedItem(subject, row.id, game.user, event, activity, {
      withoutDas: !row.managed
    })), id => openChat(id), close, { dasActive: Boolean(api), description, isGM });
  }
  const node = el('section', 'pw-popup pw-context');
  node.setAttribute('aria-label', '能力详情');
  append(node, el('h2', '', row.name), el('p', 'pw-muted', actionLabel(row)));
  const facts = previewFacts(row, { isGM });
  append(node, facts.length && el('p', 'pw-preview-facts', facts.join(' · ')),
    description && el('p', 'pw-detail-description', description));
  if (row.check) {
    node.append(button('掷骰', confirmation(subject => rollCheck(subject, game.user, row, state.rollMode)), {
      key: 'context-use', className: 'pw-primary'
    }));
  } else if (row.recharge) {
    node.append(el('p', '', row.uses + ' · 冷却中'), button('掷再充能', confirmation((subject, event) =>
      rechargeOwned(subject, row.recharge.item, row.recharge.activity, game.user, event)), {
      key: 'context-use', className: 'pw-primary'
    }));
  } else if (row.pool) {
    node.append(button('打开人物卡', () => { close(); openSheet(); }, { key: 'context-use' }));
  } else if (row.utility) {
    const kind = row.utility;
    const entry = dasBasicActivity(api, actor, kind) ?? (kind === 'grapple' ? unarmedActivity(actor, true) : null);
    const mayTake = !entry && dasCanTakeBasic(api, actor, token, kind);
    const activate = confirmation((subject, event) => useOwnedItem(subject, entry.item.id, game.user, event, entry.activity.id));
    const take = confirmation(async subject => {
      const liveApi = dasStatus().api;
      if (!dasCanTakeBasic(liveApi, subject, token, kind) || !await liveApi.basics.take(subject, kind)) {
        throw new Error('DAS 当前无法执行此动作，请核对回合与动作预算。');
      }
    });
    append(node,
      entry && button(kind === 'grapple' ? '调用原生擒抱 / 推撞活动' : '使用 DAS 动作', activate, {
        key: 'context-use', className: 'pw-primary'
      }),
      mayTake && button('使用 DAS 动作', take, { key: 'context-use', className: 'pw-primary' }),
      !entry && !mayTake && button('打开原生人物卡', () => { close(); openNative(); }, { key: 'context-use' }));
  } else {
    if (/^0\//.test(row.uses ?? '')) node.append(el('p', '', '有限次数已用完。原生对话框会核对消耗与例外。'));
    if (row.spell) {
      append(node, el('p', '', [row.casting, row.source, row.ritual && '仪式', row.concentration && '专注'].filter(Boolean).join(' · ')));
      if (!row.prepared) node.append(el('p', '', '未准备。请在原生人物卡核对仪式、来源和特殊施法资格。'));
      if (row.noSlot) node.append(el('p', '', '此环位或更高环位的可用法术位不足。原生施法对话框会验证适用来源与其他消耗方式。'));
    }
    const triggers = row.item?.system?.identified === false && !isGM ? []
      : (row.triggers ?? []).map(html => plainText(html, { secrets: isGM })).filter(Boolean);
    if (triggers.length) node.append(el('p', '', triggers.join(' · ')));
    const activities = (row.activities ?? []).map(activity => ({ activity, mode: dasRitual(api, activity) }))
      .filter(({ mode }) => row.prepared !== false || mode === 'ritual');
    for (const [index, { activity, mode }] of activities.entries()) {
      const cell = dasCell(api, activity);
      const issues = playerIssues(cell?.issues, localize);
      if (issues.length) node.append(el('p', 'pw-availability', issues.join(' · ')));
      const label = mode === 'ritual' ? '由 DAS 以仪式施放' : mode === 'ask' ? '由 DAS 选择仪式或法术位'
        : (isGM || row.item?.system?.identified !== false) && activity.name || '打开原生使用对话框';
      node.append(button(label, confirmation((subject, event) =>
        useOwnedItem(subject, row.id, game.user, event, activity.id)), {
        key: index === 0 ? 'context-use' : 'activity:' + activity.id, className: 'pw-primary'
      }));
    }
    if (!activities.length && row.prepared !== false) node.append(el('p', '', '当前能力没有可执行的原生活动。'));
    node.append(button('打开原生人物卡', () => { close(); openNative(); }, { key: 'context-native' }));
  }
  node.append(button('取消', close, { key: 'context-cancel' }));
  return node;
}

function openChat(id) {
  const message = game.messages?.get?.(id) ?? values(game.messages).find(entry => entry.id === id);
  if (message?.isContentVisible !== true || message.visible === false) return;
  // The native message remains in chat. Draw attention to it without creating
  // a second card or editing its content.
  globalThis.ui?.chat?.activate?.();
  globalThis.ui?.sidebar?.activateTab?.('chat');
  const entry = [...document.querySelectorAll('#chat-log [data-message-id]')].find(node => node.dataset.messageId === id);
  entry?.scrollIntoView({ block: 'nearest' });
  if (!entry) warn('请在原生聊天栏中查找这条记录。');
}

function renderSheet(data) {
  const card = el('section', 'pw-sheet' + (state.minimized ? ' pw-minimized' : ''));
  card.setAttribute('aria-label', '人物卡');
  card.dataset.pinned = String(state.sheetPinned);
  if (state.sheetWidth) card.style.setProperty('--pw-sheet-width', state.sheetWidth + 'px');
  if (state.sheetHeight) card.style.setProperty('--pw-sheet-height', state.sheetHeight + 'px');
  const level = actor.system?.details?.level;
  const classes = values(actor.classes).map(item => item.name).filter(Boolean).join(' / ');
  const type = actor.type === 'npc' ? '生物' : [level && level + ' 级', classes || '角色'].filter(Boolean).join(' · ');
  const title = append(el('div', 'pw-sheet-identity'), el('p', '', type), el('h2', '', actor.name));
  title.lastChild.title = actor.name;
  const tools = append(el('div', 'pw-sheet-tools'),
    button('原生人物卡', () => openNative(), { iconName: 'arrow-up-right-from-square', iconOnly: true, key: 'sheet-native' }),
    button(state.sheetPinned ? '解锁人物卡尺寸' : '固定人物卡尺寸', () => { state.sheetPinned = !state.sheetPinned; refresh(); }, {
      iconName: 'thumbtack', iconOnly: true, key: 'sheet-pin', pressed: state.sheetPinned
    }),
    button(state.minimized ? '还原人物卡' : '最小化人物卡', () => { state.minimized = !state.minimized; refresh(); }, {
      iconName: state.minimized ? 'window-maximize' : 'minus', iconOnly: true, key: 'sheet-minimize'
    }),
    button('关闭人物卡', () => { state.sheet = ''; focusNext = 'portrait'; refresh(); }, {
      iconName: 'xmark', iconOnly: true, key: 'sheet-close'
    }));
  card.append(append(el('header', 'pw-sheet-header'), image(actor.img, 'pw-sheet-art'), title, tools));
  if (state.minimized) return card;
  const nav = el('nav', 'pw-sheet-tabs');
  nav.setAttribute('aria-label', '人物卡页面');
  for (const [key, [label, iconName]] of Object.entries(sheetTabs)) {
    nav.append(button(label, () => openSheet(key), { iconName, pressed: state.sheet === key, key: 'sheet-tab:' + key }));
  }
  card.append(nav, append(el('div', 'pw-sheet-body'), ...sheetBody(state.sheet, {
    ...data, actor, rollMode: state.rollMode, query: state.query, filters: state.filters, setFilter, setRollMode,
    handle: useRow, star: toggleStar, search: searchInput, openNative, openChat, speed: speedFor(actor),
    rest: kind => run(subject => restActor(subject, kind, game.user))
  })));
  if (!state.sheetPinned) {
    const handle = el('span', 'pw-resize-sheet');
    handle.title = '拖拽调整人物卡尺寸';
    handle.onpointerdown = event => {
      handle.setPointerCapture(event.pointerId);
      const { width, height } = card.getBoundingClientRect();
      const { clientX, clientY, pointerId } = event;
      handle.onpointermove = move => {
        if (move.pointerId !== pointerId) return;
        state.sheetWidth = Math.max(340, Math.min(panel.clientWidth, width + clientX - move.clientX));
        state.sheetHeight = Math.max(240, Math.min(innerHeight - 178, height + clientY - move.clientY));
        card.style.setProperty('--pw-sheet-width', state.sheetWidth + 'px');
        card.style.setProperty('--pw-sheet-height', state.sheetHeight + 'px');
      };
      handle.onlostpointercapture = () => { handle.onpointermove = null; };
    };
    card.append(handle);
  }
  return card;
}

function render() {
  if (!state.active || game.system?.id !== 'dnd5e' || game.modules.get('bg3-video-hud')?.active) return clear();
  const { selected, selectedToken } = selectedSubject();
  if (!selected) return clear();
  actor = selected;
  token = selectedToken;
  const layout = store.read(actor);
  const key = actor.uuid + ':' + (token?.id ?? '');
  if (key !== currentKey) {
    Object.assign(state, {
      tab: layout.initialTab ?? 'Weapons', byEconomy: false, economyTab: 'action', page: 0, query: '', globalQuery: '',
      popup: '', filters: defaultFilters(),
      pending: null, rollMode: 'normal'
    });
    currentKey = key;
  }
  if (!root) create();
  const focused = document.activeElement;
  const focusKey = focused?.dataset.focus;
  const caret = focused?.tagName === 'INPUT' && [focused.selectionStart, focused.selectionEnd];
  const position = selector => root.querySelector(selector)?.scrollTop ?? 0;
  const libraryScroll = position('.pw-library-scroll'), sheetScroll = position('.pw-sheet-body');
  const { api } = dasStatus();
  const automation = dasCombatState(api, actor, token);
  const data = workspaceRows(actor, layout, localize, api);
  const conditions = portraitConditions(actor, token);
  if (actor.concentration?.effects?.size && !conditions.some(status => status.key === 'status.concentrating'
    || status.name === localize('DND5E.Concentrating'))) {
    conditions.unshift({ key: 'concentration', name: '专注' });
  }
  const log = actorWorkflows(game.messages, actor, token, canvas.scene?.id);
  for (const row of data.groups.Resources) {
    if (row.pool) continue;
    const pools = data.groups.Resources.filter(entry => entry.pool && row.resourceKeys.includes(entry.id.slice(5)));
    row.resourceLabels = pools.map(pool => pool.name + ' ' + pool.uses);
  }
  const context = { ...data, conditions, log, automation };
  clearActionPreview(root);
  dock.replaceChildren(renderIdentity(conditions, automation, log), renderDeck(data), renderTools(layout));
  if (state.popup === 'more') float.replaceChildren(renderMore());
  else if (['library', 'edit', 'global-library'].includes(state.popup)) {
    float.replaceChildren(renderLibrary(data, state.popup === 'edit', state.popup === 'global-library'));
  } else if (state.popup === 'resources' || state.popup === 'combat-log') {
    float.replaceChildren(renderQuickPanel(context, state.popup === 'resources'));
  }
  else if (state.popup === 'search') float.replaceChildren(append(el('section', 'pw-popup pw-quick-search'),
    searchInput('quick-search'), button('清空搜索', () => { state.query = ''; state.page = 0; refresh(); }, {
      iconName: 'eraser', iconOnly: true, key: 'clear-search'
    }), button('搜索全部分类', () => {
      state.globalQuery = state.query;
      setPopup('global-library', 'library-search');
    }, {
      iconName: 'globe', iconOnly: true, key: 'global-search'
    }), button('关闭搜索', () => dismiss('search'), { iconName: 'xmark', iconOnly: true, key: 'close-search' })));
  else if (state.popup === 'context') {
    const popup = renderContext();
    float.replaceChildren(...[popup].filter(Boolean));
  } else float.replaceChildren();
  panel.replaceChildren(...(state.sheet ? [renderSheet(context)] : []));
  fit();
  for (const [selector, scroll] of [['.pw-library-scroll', libraryScroll], ['.pw-sheet-body', sheetScroll]]) {
    const entry = root.querySelector(selector);
    if (entry && (selector !== '.pw-sheet-body' || !focusKey?.startsWith('sheet-tab:') || focusNext === focusKey)) {
      entry.scrollTop = scroll;
    }
  }
  const restore = focus(focusNext ?? focusKey)
    ?? (focusNext === 'context-attack' ? focus('context-use') ?? focus('context-cancel') : null);
  focusNext = null;
  if (restore) {
    restore.focus({ preventScroll: true });
    if (caret && restore === focus(focusKey) && restore.tagName === 'INPUT') restore.setSelectionRange(...caret);
  }
}

function toggle() {
  if (game.modules.get('bg3-video-hud')?.active) {
    warn('BG3 视频界面正在运行。请在测试世界启用其中一个工作台。');
    return;
  }
  state.active = !state.active;
  if (!state.active) clear();
  else refresh();
}

function autoSelect() {
  if (!globalThis.canvas?.ready || game.user.isGM || values(canvas.tokens?.controlled).length) return;
  const assigned = game.user.character;
  if (!canUseActor(assigned, game.user)) return;
  const owned = values(canvas.tokens?.placeables).filter(t => t.visible && !t.document?.hidden
    && t.actor?.id === assigned.id && canUseActor(t.actor, game.user));
  if (owned.length === 1) owned[0].control({ releaseOthers: true });
}

Hooks.once('init', () => game.keybindings.register(MODULE_ID, 'toggle', {
  name: '战术工作台 · 显示/隐藏', editable: [{ key: 'KeyW', modifiers: ['Alt'] }],
  onDown: () => { toggle(); return true; }
}));
Hooks.once('ready', () => {
  store = new LayoutStore(game.user);
  game.modules.get(MODULE_ID).api = { toggle, refresh };
  if (!game.modules.get('bg3-video-hud')?.active) {
    autoSelect();
    refresh();
  }
});
Hooks.on('canvasReady', () => { if (store) { autoSelect(); refresh(); } });
Hooks.on('canvasTearDown', clear);
for (const event of [
  'controlToken', 'updateToken', 'deleteToken', 'updateActor', 'deleteActor', 'createItem', 'updateItem', 'deleteItem',
  'createActiveEffect', 'updateActiveEffect', 'deleteActiveEffect', 'updateCombat', 'createCombat', 'deleteCombat',
  'updateUser', 'updateCombatant', 'createCombatant', 'deleteCombatant', 'createChatMessage', 'updateChatMessage',
  'deleteChatMessage', 'targetToken', DAS_ID + '.targeting', DAS_ID + '.awaiting'
]) Hooks.on(event, () => { if (store) refresh(); });
Hooks.on('dnd5e.postUseActivity', (activity, config, results) => {
  ledger.observe(activity, config, results, game.user, game.combat);
  if (store) refresh();
});
Hooks.on('renderSidebar', fit);
Hooks.on('collapseSidebar', fit);
window.addEventListener('resize', fit);
window.addEventListener('beforeunload', clear);
document.addEventListener('transitionend', event => {
  if (watching.some(node => node === event.target || node.contains(event.target))) fit();
});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !root?.contains(document.activeElement) || dasPending(dasStatus().api, actor, token)) return;
  if (root.querySelector('.pw-action-tooltip')) {
    event.preventDefault();
    event.stopPropagation();
    clearActionPreview(root);
    return;
  }
  if (state.popup) {
    event.stopPropagation();
    if (state.pending) closeContext(state.pending);
    else dismiss(({ edit: 'more', 'global-library': 'search' })[state.popup] ?? state.popup);
  }
});
