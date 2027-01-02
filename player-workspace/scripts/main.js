import { bindCanvasPreviews, hideStatusPreview } from './status-preview.js';
import {
  LEGACY_ID, MODULE_ID, attackTimings, canUseActor, portraitColor, reorder, selectActor, slotPools, toggleId, values
} from './model.js';
import { endTurn, canEndTurn, rechargeOwned, useOwnedItem } from './actions.js';
import { dasBasicActivity, dasCanTakeBasic, dasCell, dasCombatState, dasPending, dasRitual, dasStatus } from './das.js';
import { LayoutStore } from './persistence.js';
import { TurnLedger } from './turn-ledger.js';
import { rollCheck, signed, unarmedActivity } from './checks.js';
import { actorWorkflows, attackChoices } from './combat-log.js';
import { actionLabel, categories, economyTabs, filterRows, tabs, workspaceRows } from './view-model.js';
import { bindActionPreview, clearActionPreview, playerIssues, previewFacts, visibleDescription } from './action-preview.js';
import { PartyHud } from './party-hud.js';
import { InitiativeBar } from './initiative-bar.js';
import { SceneBar } from './scene-bar.js';
import { styleSceneControls } from './scene-control-icons.js';
import { ChatSidebar } from './chat-sidebar.js';
import { TokenHover } from './token-hover.js';
import { STATUS_ARC_SETTING, TokenStatus } from './token-status.js';
import { CIRCULAR_TOKENS_SETTING, CircularTokens } from './circular-tokens.js';
import { registerWorkspaceActorSheet } from './actor-sheet.js';
import { attackPreview, combatHistory, rowList, spellFilters } from './panels.js';
import { append, button, categoryIcons, el, field, formatDistance, health, icon, image, labelIcon, plainText, stat } from './ui.js';

const ledger = new TurnLedger();
const defaultFilters = () => ({
  level: 'all', prepared: 'all', source: 'all', school: 'all', time: 'all', ritual: false, concentration: false, pinned: false
});
const costKinds = new Set(['action', 'bonus', 'reaction', 'none', 'special', 'other']);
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
  active: true, tab: 'Weapons', page: 0, popup: '',
  byEconomy: false, economyTab: 'action', advancedFilters: false,
  query: '', globalQuery: '', spellQuery: '', filters: defaultFilters(), rollMode: 'normal', pending: null, busy: false
};
let root, dock, float, actor, token, store, party, sceneBar, initiativeBar, chatSidebar, tokenHover, currentKey, dockPage, sidebarObserver, watching = [];
let circularTokens, tokenStatus;
let queued = false, focusNext, documentTimer, lastRender = -Infinity;
let panelQueued = false;

const localize = text => game.i18n?.localize?.(text) || text;
const warn = error => globalThis.ui?.notifications?.warn?.('战术工作台：' + (error?.message ?? error));
const refresh = () => {
  if (queued || !state.active) return;
  clearTimeout(documentTimer);
  documentTimer = undefined;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    lastRender = performance.now();
    try { render(); }
    catch (error) { clear(); console.error(MODULE_ID, error); warn(error); }
  });
};

// A single use may spend a slot, create effects and advance combat in separate
// frames. Bound background work without postponing direct input or losing the last update.
function documentsChanged() {
  if (!store || !state.active || queued || documentTimer !== undefined) return;
  const delay = 80 - (performance.now() - lastRender);
  if (delay <= 0) refresh();
  else documentTimer = setTimeout(refresh, delay);
}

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

function clearDock() {
  focusNext = null;
  root?.remove();
  root = dock = float = dockPage = null;
  currentKey = null;
  document.body.classList.remove('pw-workspace-active');
}

function clearCanvasUi() {
  clearTimeout(documentTimer);
  documentTimer = undefined;
  hideStatusPreview();
  clearDock();
  party?.hide();
  initiativeBar?.hide();
  tokenHover?.hide();
  circularTokens?.clear();
  tokenStatus?.clear();
  sidebarObserver?.disconnect();
  sidebarObserver = null;
  watching = [];
}

function clear() {
  circularTokens?.setActive(false);
  tokenStatus?.setActive(false);
  sceneBar?.hide();
  chatSidebar?.hide();
  clearCanvasUi();
}

function visibleRect(node) {
  if (!node || node.getClientRects().length === 0) return null;
  const style = getComputedStyle(node);
  if (style.visibility === 'hidden' || style.display === 'none') return null;
  return node.getBoundingClientRect();
}

function visibleSceneControls(menus, toggle) {
  const rectangles = menus.flatMap(menu => {
    const outer = visibleRect(menu);
    if (!outer) return [];
    // The native navigation stretches vertically. Measure the rendered entries within each menu.
    const entries = [...menu.querySelectorAll('.scene, .scene-level, button')].map(visibleRect).filter(Boolean);
    if (!entries.length) return [];
    const rect = {
      left: Math.max(outer.left, Math.min(...entries.map(entry => entry.left))),
      top: Math.max(outer.top, Math.min(...entries.map(entry => entry.top))),
      right: Math.min(outer.right, Math.max(...entries.map(entry => entry.right))),
      bottom: Math.min(outer.bottom, Math.max(...entries.map(entry => entry.bottom)))
    };
    return rect.right > rect.left && rect.bottom > rect.top ? [rect] : [];
  });
  const button = visibleRect(toggle);
  if (button) rectangles.push(button);
  return rectangles;
}

function fit() {
  if (!root && !party?.visible && !sceneBar?.visible && !initiativeBar?.visible) return;
  sidebarObserver ??= new ResizeObserver(fit);
  const toolMenus = [...document.querySelectorAll('#scene-controls > menu, #ui-left .main-controls, #ui-left .sub-controls')];
  const leftNodes = [document.querySelector('#scene-controls, #controls'), ...toolMenus].filter(Boolean);
  const rightNodes = [...document.querySelectorAll('#sidebar-tabs, #sidebar-content')];
  const rightRail = document.getElementById('sidebar-tabs');
  const rightContent = document.getElementById('sidebar-content');
  const sceneMenus = sceneBar?.visible ? [sceneBar.head, sceneBar.menu]
    : [...document.querySelectorAll('#scene-navigation :is(.scene-navigation-menu, .scene-levels)')];
  const sceneToggle = sceneBar?.visible ? null : document.getElementById('scene-navigation-expand');
  const playersNode = document.getElementById('players');
  const floatingComposer = document.querySelector('#chat-notifications > #chat-message');
  const nextWatched = [...leftNodes, ...rightNodes, ...sceneMenus, ...[sceneToggle, playersNode, floatingComposer].filter(Boolean)];
  if (watching.length !== nextWatched.length || watching.some((node, i) => node !== nextWatched[i])) {
    sidebarObserver.disconnect();
    nextWatched.forEach(node => sidebarObserver.observe(node));
    watching = nextWatched;
  }
  // The V14 wrapper is normally full-height. Only its actual menus compete for map space.
  const tools = (toolMenus.length ? toolMenus : leftNodes).map(visibleRect).filter(r => r && r.width > 0 && r.height > 0);
  const popupLeft = Math.max(16, ...tools.map(rect => rect.right + 12));
  const right = Math.max(16, ...[rightRail, rightContent?.classList.contains('expanded') && rightContent]
    .map(visibleRect).filter(r => r && r.width > 0
    && r.right > 0 && r.left < innerWidth)
    .map(r => innerWidth - Math.max(0, r.left) + 12));
  root?.style.setProperty('--pw-popup-left', Math.ceil(popupLeft) + 'px');
  root?.style.setProperty('--pw-right', Math.ceil(right) + 'px');
  sceneBar?.node.style.setProperty('--pw-nav-right', Math.ceil(right) + 'px');
  const dockRect = visibleRect(dock);
  const sceneControls = visibleSceneControls(sceneMenus, sceneToggle);
  if (initiativeBar?.visible) {
    const mapRight = innerWidth - right;
    const centeredLeft = Math.max(12, ...sceneControls.map(rect => rect.right + 8));
    const top = mapRight - centeredLeft >= 265 ? 8 : Math.max(8, ...sceneControls.map(rect => rect.bottom + 8));
    const left = top === 8 ? centeredLeft : Math.max(12, ...tools.filter(rect =>
      rect.top < top + 90 && rect.bottom > top
    ).map(rect => rect.right + 8));
    initiativeBar.fit(left, mapRight, top);
  }
  if (party?.visible) {
    const bounds = {
      left: 12, top: 12, right: innerWidth - right,
      bottom: (dockRect?.top ?? innerHeight) - 8
    };
    const obstacles = [...tools, ...sceneControls, visibleRect(float?.firstElementChild), visibleRect(initiativeBar?.node)]
      .filter(Boolean).map(r => ({ left: r.left - 8, top: r.top - 8, right: r.right + 8, bottom: r.bottom + 8 }));
    const preferred = { x: bounds.left, y: Math.max(bounds.top, ...tools.map(r => r.bottom + 8)) };
    party.fit(bounds, obstacles, preferred);
  }
  if (!dockRect) return;
  const players = visibleRect(playersNode);
  const left = Math.max(16, ...[...tools, players].filter(rect =>
    rect && rect.top < dockRect.bottom && rect.bottom > dockRect.top
  ).map(rect => rect.right + 12));
  root.style.setProperty('--pw-left', Math.ceil(left) + 'px');
  const composer = visibleRect(floatingComposer);
  const composerOverlaps = composer && composer.width > 0 && composer.top < dockRect.bottom && composer.bottom > dockRect.top;
  if (composerOverlaps) {
    dock.style.setProperty('--pw-dock-clearance', Math.max(0, Math.floor(composer.left) - Math.ceil(left) - 12) + 'px');
  } else dock.style.removeProperty('--pw-dock-clearance');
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
  float = el('div', 'pw-float-slot');
  root.append(dock, float);
  document.body.append(root);
  document.body.classList.add('pw-workspace-active');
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
  subject.sheet?.render?.({ force: true });
}

async function run(action, subject = actor, subjectToken = token) {
  if (state.busy || !stillSelected(subject, subjectToken)) return;
  const pending = dasPending(dasStatus().api, subject, subjectToken);
  if (pending) return warn(pending);
  state.busy = true;
  try { return await action(subject, subjectToken); }
  catch (error) {
    // A native use may already have spent its resource before a canvas
    // extension fails. Preserve the stack and never replay the action.
    if (error?.message?.includes('uvsFloat32')) {
      console.error(MODULE_ID, 'Action failed during texture update', error);
      warn('画布纹理更新失败，动作可能已结算。请先核对聊天记录和剩余次数。');
    } else warn(error);
  }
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
  if (row.pool) return row.recharge ? setPending(row, event.currentTarget?.dataset.focus) : openNative();
  if (row.utility) {
    const entry = row.utility === 'unarmed' ? unarmedActivity(actor) : dasBasicActivity(dasStatus().api, actor, row.utility);
    if (entry) return run(subject => useOwnedItem(subject, entry.item.id, game.user, event, entry.activity.id));
    return setPending(row, event.currentTarget?.dataset.focus);
  }
  if (row.linked || row.ritual || row.noSlot || (row.spell && !row.prepared) || row.activities?.length > 1
    || !row.active || row.resourceRecharge || /^0\//.test(row.uses ?? '')) {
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

function renderIdentity(automation) {
  const attrs = actor.system?.attributes ?? {};
  const node = el('div', 'pw-identity');
  const portrait = button('打开人物卡', () => openNative(), { iconOnly: true, className: 'pw-portrait-button', key: 'portrait' });
  const color = portraitColor(actor, game);
  if (color) portrait.style.setProperty('--pw-portrait-color', color);
  portrait.append(image(token?.document?.texture?.src || actor.img, 'pw-portrait'));
  const name = el('strong', 'pw-actor-name', actor.name.split('·')[0].trim() || actor.name);
  name.title = actor.name;
  const battle = game.combat?.started;
  const status = labelIcon(battle ? 'crosshairs' : 'compass', 'pw-mode-indicator', battle ? '第 ' + game.combat.round + ' 轮' : '探索');
  status.title = battle ? status.textContent + ' · ' + (canEndTurn(actor, token, game.user, game.combat)
    ? '当前角色的回合' : '其他角色的回合') : '探索';
  const ac = append(el('span', 'pw-ac'), el('span', '', String(attrs.ac?.value ?? '—')));
  ac.title = '护甲等级';
  const movement = automation.movement;
  const units = movement?.units || attrs.movement?.units || 'ft';
  const unitLabel = ({ ft: '尺', m: '米' })[units] ?? ' ' + units;
  const distance = movement ? '余 ' + formatDistance(movement.left) : attrs.movement?.walk ?? '—';
  const move = append(el('span', 'pw-move'), el('span', '', distance + unitLabel));
  move.title = '速度 · ' + speedFor(actor) + (movement ? '。剩余移动 ' + formatDistance(movement.left) + ' ' + (movement.units ?? '')
    : '。剩余移动由原生测距工具核对。');
  const economy = el('div', 'pw-economy');
  for (const [type, label] of [['action', '动作'], ['bonus', '附赠'], ['reaction', '反应']]) {
    const used = ledger.state(actor, type, game.combat).used;
    const available = automation.budget?.[type];
    const mark = append(el('span', 'pw-economy-label pw-' + type), el('span', 'pw-mark'),
      Number.isFinite(used) && used > 0 && typeof available !== 'boolean' && el('span', '', used));
    mark.dataset.budget = typeof available === 'boolean' ? (available ? 'ready' : 'spent') : 'untracked';
    mark.title = label + (typeof available === 'boolean' ? (available ? ' · 可用' : ' · 已用尽')
      : battle ? ' · 本机记录 ' + (used ?? 0) + ' 次' : ' · 探索中');
    mark.setAttribute('aria-label', mark.title);
    economy.append(mark);
  }
  return append(node, portrait, append(el('div', 'pw-character-text'), health(actor, name),
    append(el('div', 'pw-summary'), ac, economy, move, status)));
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

function visibleAmmunition(row) {
  return (game.user.isGM || row.item?.system?.identified !== false) ? row.ammunition ?? null : null;
}

function tile(row, displayed) {
  const key = 'tile:' + row.id;
  const api = dasStatus().api;
  const cell = row.activities?.length === 1 && dasCell(api, row.activities[0]);
  const cost = (cell?.cost === 'free' ? 'none' : cell?.cost);
  const kind = costKinds.has(cost) ? cost : row.kind;
  const node = button(row.name, event => useRow(row, event), { className: 'pw-tile pw-' + kind, key, iconOnly: true });
  bindRowDetails(node, row, () => cell);
  const face = el('span', 'pw-art');
  const src = row.item?.img ?? row.img;
  if (src) face.append(image(src));
  else face.append(icon(utilityIcons[row.utility] ?? checkIcons[row.check] ?? 'hourglass-half'));
  if (!row.check && !row.pool) {
    const mark = el('span', 'pw-mark');
    mark.setAttribute('aria-hidden', 'true');
    face.append(mark);
  }
  if (row.pinned) face.append(icon('star', 'pw-favorite-mark'));
  if (row.spell && (game.user.isGM || row.item?.system?.identified !== false)) {
    const level = el('span', 'pw-tile-level', row.level || '戏');
    level.setAttribute('aria-hidden', 'true');
    face.append(level);
    if (row.concentration) face.append(el('span', 'pw-tile-concentration'));
  }
  const meta = row.resourceCount?.split(' ')[0] ?? (row.check && Number.isFinite(row.modifier) ? signed(row.modifier) : '');
  if (meta && (game.user.isGM || row.item?.system?.identified !== false)) {
    const fact = el('small', 'pw-tile-fact', meta);
    if (row.resourceCount) {
      node.setAttribute('aria-label', row.name + ' · 剩余 ' + row.resourceCount);
    }
    fact.setAttribute('aria-hidden', 'true');
    face.append(fact);
  }
  const ammunition = visibleAmmunition(row);
  const counter = ammunition !== null && el('small', 'pw-tile-ammo', ammunition);
  if (counter) {
    counter.toggleAttribute('data-empty', ammunition === 0);
    counter.setAttribute('aria-hidden', 'true');
    counter.style.setProperty('--pw-ammo-digits', String(counter.textContent.length));
    node.setAttribute('aria-label', node.getAttribute('aria-label') + ' · 弹药 ' + ammunition);
    face.append(counter);
  }
  append(node, face, el('span', 'pw-tile-name', row.name));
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
  const { lane, rows, previous, next, counter, paginator } = dockPage;
  const css = getComputedStyle(lane);
  const cell = parseFloat(css.getPropertyValue('--pw-cell')) || 62;
  const gap = parseFloat(css.getPropertyValue('--pw-gap')) || 4;
  const capacityFor = width => Math.max(1, Math.floor((width + gap) / (cell + gap)));
  paginator.hidden = rows.length <= capacityFor(lane.parentElement.clientWidth);
  const capacity = capacityFor(lane.clientWidth);
  const pages = Math.max(1, Math.ceil(rows.length / capacity));
  state.page = Math.max(0, Math.min(pages - 1, state.page));
  const visible = rows.slice(state.page * capacity, (state.page + 1) * capacity);
  const key = dock.contains(document.activeElement) ? document.activeElement.dataset.focus : null;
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
    }, { iconOnly: true, pressed: state.byEconomy, key: 'group-mode' }),
    button('搜索当前分类', () => setPopup('search', 'quick-search'), {
      iconOnly: true, pressed: state.popup === 'search', key: 'search'
    })));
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
  lane.style.setProperty('--pw-lane-count', String(Math.max(1, rows.length)));
  lane.toggleAttribute('data-ammunition', rows.some(row => visibleAmmunition(row) !== null));
  dockPage = { lane, previous, next, counter, paginator, rows };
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

function renderTools() {
  const rail = el('div', 'pw-tools');
  const quick = append(el('div', 'pw-tool-quick'),
    button('短休', () => run(subject => subject.shortRest()), {
      disabled: typeof actor.shortRest !== 'function', key: 'short-rest'
    }),
    button('长休', () => run(subject => subject.longRest()), {
      disabled: typeof actor.longRest !== 'function', key: 'long-rest'
    }),
    button('法术库', () => setPopup('spell-library', 'library-search'), { pressed: state.popup === 'spell-library', key: 'library' }),
    game.combat?.started && button('结束回合', () => run((subject, selectedToken) =>
      initiativeBar.run(game.combat, combat => endTurn(subject, selectedToken, game.user, combat))), {
      disabled: initiativeBar.busy(game.combat) || !canEndTurn(actor, token, game.user, game.combat), key: 'end-turn'
    }));
  return append(rail, quick);
}

function searchInput(key, property = 'query') {
  const input = el('input', 'pw-search');
  input.type = 'text';
  input.placeholder = '按名称、学派或来源搜索';
  input.value = state[property];
  input.autocomplete = 'off';
  input.setAttribute('aria-label', property === 'spellQuery' ? '搜索法术' : '搜索能力');
  input.dataset.focus = key;
  let composing = false;
  const update = () => {
    state[property] = input.value;
    if (property === 'query') state.page = 0;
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

function renderMore(layout) {
  const node = el('section', 'pw-popup pw-more');
  node.setAttribute('aria-label', '更多操作');
  const ownTokens = values(canvas.tokens?.placeables).filter(entry => canUseActor(entry.actor, game.user)
    && (game.user.isGM || (entry.visible && !entry.document?.hidden)));
  const choices = ownTokens.map(entry => [entry.id, entry.name || entry.actor.name]);
  const fixed = layout.initialTab === state.tab;
  append(node,
    el('p', 'pw-muted pw-engine', dasStatus().label),
    button('当前分类能力库', () => setPopup('library', 'library-search'), { iconName: 'grip', key: 'open-library' }),
    button('法术位与有限资源', () => setPopup('resources', 'close-resources'), { iconName: 'hourglass-half', key: 'resources' }),
    button('战斗记录', () => setPopup('combat-log', 'close-combat-log'), { iconName: 'list-ul', key: 'combat-log' }),
    button('编辑收藏与攻击附加', () => setPopup('edit', 'edit-items'), { iconName: 'star', key: 'edit' }),
    button(fixed ? '取消固定当前分类' : '固定为默认分类', () => editLayout(prefs => ({
      ...prefs, initialTab: fixed ? undefined : state.tab
    })), { disabled: state.byEconomy, pressed: !state.byEconomy && fixed, key: 'pin' }),
    button('原生人物卡', () => openNative(), { iconName: 'arrow-up-right-from-square', key: 'native' }),
    button('收起工作台 · Alt+W', toggle, { iconName: 'chevron-down', key: 'hide' }),
    field('检定骰式', rollModes, state.rollMode, setRollMode, 'more-roll'),
    button('关闭更多操作', () => dismiss('search'), { iconName: 'xmark', key: 'close-more' }));
  if (choices.length) node.append(field('切换 Token', [['', '当前 Token'], ...choices], token?.id ?? '', id => {
    const entry = ownTokens.find(entry => entry.id === id);
    if (entry && canUseActor(entry.actor, game.user)) entry.control({ releaseOthers: true });
  }, 'token-picker'));
  return node;
}

function renderLibrary(data, kind) {
  const editing = kind === 'edit';
  const global = kind === 'global-library';
  const spellsOnly = kind === 'spell-library';
  const node = el('section', 'pw-popup pw-library');
  const category = spellsOnly ? 'Spells' : state.byEconomy ? state.economyTab : state.tab;
  const byCategory = editing ? data.items : global ? data.searchable
    : (state.byEconomy && !spellsOnly ? data.economy : data.groups)[category];
  const spellLibrary = category === 'Spells' && !editing && !global;
  const query = global ? 'globalQuery' : spellsOnly ? 'spellQuery' : 'query';
  const returnFocus = editing || kind === 'library' || global ? 'search' : 'library';
  const rows = filterRows(byCategory, {
    query: state[query], ...(spellLibrary ? state.filters : { prepared: 'all' })
  });
  const title = editing ? '编辑收藏与攻击附加' : global ? '搜索全部能力'
    : spellsOnly ? '法术库' : groupLabel(category) + ' · 能力库';
  node.setAttribute('aria-label', title);
  const head = append(el('div', 'pw-panel-heading'), el('h2', '', title),
    el('span', 'pw-library-count', rows.length + ' 项'), button('关闭', () => dismiss(returnFocus), {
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
    if (!rows.length && spellsOnly) scroll.append(el('p', 'pw-empty', byCategory.length ? '没有匹配的法术' : '此角色没有法术'));
  }
  const controls = append(el('div', 'pw-library-controls'), searchInput(editing ? 'edit-items' : 'library-search', query),
    spellLibrary && spellFilters(state.filters, setFilter, state.advancedFilters, () => {
      state.advancedFilters = !state.advancedFilters;
      refresh();
    }),
    !editing && !global && category === 'Checks' && field('骰式', rollModes, state.rollMode, setRollMode, 'library-roll'));
  return append(node, head, controls, scroll);
}

function renderQuickPanel(data, resources) {
  const key = resources ? 'resources' : 'combat-log';
  const title = resources ? '法术位与有限资源' : '战斗记录';
  const node = el('section', 'pw-popup pw-quick-resources');
  node.setAttribute('aria-label', title);
  node.append(append(el('div', 'pw-panel-heading'), el('h2', '', title),
    button('关闭', () => dismiss('search'), { iconName: 'xmark', iconOnly: true, key: 'close-' + key })));
  if (resources) {
    const pools = data.resourcePools;
    const slots = slotPools(actor).map(pool => stat(pool.label, (pool.value ?? '—') + '/' + (pool.max ?? '—'),
      pool.key === 'pact' ? 'pw-pact' : ''));
    const attacks = data.automation.budget?.attacks;
    const movement = data.automation.movement;
    const multi = data.automation.multiattack?.names;
    const turn = [
      attacks && stat('DAS 剩余攻击次数', attacks.left + ' / ' + attacks.granted),
      movement && stat('剩余移动', formatDistance(movement.left) + ' / ' + formatDistance(movement.allowance)
        + ' ' + (movement.units ?? ''))
    ].filter(Boolean);
    if (turn.length) node.append(append(el('div', 'pw-resources-grid'), ...turn));
    if (multi?.length) node.append(el('p', 'pw-muted', '多重攻击待用 · ' + multi.join('、')));
    if (slots.length) node.append(append(el('div', 'pw-resources-grid'), ...slots));
    if (pools.length) node.append(rowList(pools, useRow, toggleStar, 'resource', null, bindRowDetails));
    if (!slots.length && !pools.length && !turn.length && !multi?.length) {
      node.append(el('p', 'pw-empty', '暂无可显示的法术位或有限资源'));
    }
  } else {
    const log = actorWorkflows(game.messages, actor, token, canvas.scene?.id);
    node.append(combatHistory(log, openChat, 'quick-chat'));
  }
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
  const recharge = row.recharge ?? row.resourceRecharge;
  append(node, facts.length && el('p', 'pw-preview-facts', facts.join(' · ')),
    description && el('p', 'pw-detail-description', description));
  if (row.check) {
    node.append(button('掷骰', confirmation(subject => rollCheck(subject, game.user, row, state.rollMode)), {
      key: 'context-use', className: 'pw-primary'
    }));
  } else if (recharge) {
    node.append(el('p', '', '冷却中'), button('掷再充能', confirmation((subject, event) =>
      rechargeOwned(subject, recharge.item, recharge.activity, game.user, event)), {
      key: 'context-use', className: 'pw-primary'
    }));
  } else if (row.pool) {
    node.append(button('打开人物卡', () => { close(); openNative(); }, { key: 'context-use' }));
  } else if (row.utility) {
    const kind = row.utility;
    const entry = dasBasicActivity(api, actor, kind)
      ?? (['unarmed', 'grapple'].includes(kind) ? unarmedActivity(actor, kind === 'grapple') : null);
    const mayTake = !entry && dasCanTakeBasic(api, actor, token, kind);
    const activate = confirmation((subject, event) => useOwnedItem(subject, entry.item.id, game.user, event, entry.activity.id));
    const take = confirmation(async subject => {
      const liveApi = dasStatus().api;
      if (!dasCanTakeBasic(liveApi, subject, token, kind) || !await liveApi.basics.take(subject, kind)) {
        throw new Error('DAS 当前无法执行此动作，请核对回合与动作预算。');
      }
    });
    append(node,
      entry && button(kind === 'grapple' ? '擒抱 / 推撞' : '使用动作', activate, {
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
  const entry = [...document.querySelectorAll('#sidebar #chat .chat-log [data-message-id], #chat-log [data-message-id]')]
    .find(node => node.dataset.messageId === id);
  entry?.scrollIntoView({ block: 'nearest' });
  if (!entry) warn('请在原生聊天栏中查找这条记录。');
}

function render() {
  hideStatusPreview();
  const enabled = state.active && game.system?.id === 'dnd5e' && !game.modules.get('bg3-video-hud')?.active;
  if (enabled && !document.body.classList.contains('pw-workspace-theme')) styleSceneControls();
  document.body.classList.toggle('pw-workspace-theme', enabled);
  if (!enabled) return clear();
  circularTokens?.setActive(game.settings.get(MODULE_ID, CIRCULAR_TOKENS_SETTING), globalThis.canvas);
  tokenStatus?.setActive(game.settings.get(MODULE_ID, STATUS_ARC_SETTING), globalThis.canvas);
  tokenHover?.render();
  chatSidebar?.render();
  sceneBar?.render(globalThis.canvas);
  initiativeBar?.render(globalThis.canvas);
  const { selected, selectedToken } = selectedSubject();
  const { api } = dasStatus();
  party?.render(globalThis.canvas, selected, selectedToken, api, ledger);
  if (!selected) {
    clearDock();
    return fit();
  }
  actor = selected;
  token = selectedToken;
  const layout = store.read(actor);
  const key = actor.uuid + ':' + (token?.id ?? '');
  if (key !== currentKey) {
    Object.assign(state, {
      tab: layout.initialTab ?? 'Weapons', byEconomy: false, economyTab: 'action', page: 0, query: '', globalQuery: '',
      popup: '', spellQuery: '', filters: defaultFilters(),
      pending: null, rollMode: 'normal', advancedFilters: false
    });
    currentKey = key;
  }
  if (!root) create();
  const focused = document.activeElement;
  const focusKey = root.contains(focused) ? focused.dataset.focus : null;
  const caret = focused?.tagName === 'INPUT' && [focused.selectionStart, focused.selectionEnd];
  const libraryScroll = root.querySelector('.pw-library-scroll')?.scrollTop ?? 0;
  const automation = dasCombatState(api, actor, token);
  const data = workspaceRows(actor, layout, localize, api);
  clearActionPreview(root);
  dock.replaceChildren(renderIdentity(automation), renderDeck(data), renderTools());
  if (state.popup === 'more') float.replaceChildren(renderMore(layout));
  else if (['library', 'spell-library', 'edit', 'global-library'].includes(state.popup)) {
    float.replaceChildren(renderLibrary(data, state.popup));
  } else if (state.popup === 'resources' || state.popup === 'combat-log') {
    float.replaceChildren(renderQuickPanel({ ...data, automation }, state.popup === 'resources'));
  }
  else if (state.popup === 'search') float.replaceChildren(append(el('section', 'pw-popup pw-quick-search'),
    searchInput('quick-search'), button('清空搜索', () => { state.query = ''; state.page = 0; refresh(); }, {
      iconName: 'eraser', iconOnly: true, key: 'clear-search'
    }), button('搜索全部分类', () => {
      state.globalQuery = state.query;
      setPopup('global-library', 'library-search');
    }, {
      iconName: 'globe', iconOnly: true, key: 'global-search'
    }), button('更多操作', () => setPopup('more', 'open-library'), { key: 'more' }),
    button('关闭搜索', () => dismiss('search'), { iconName: 'xmark', iconOnly: true, key: 'close-search' })));
  else if (state.popup === 'context') {
    const popup = renderContext();
    float.replaceChildren(...[popup].filter(Boolean));
  } else float.replaceChildren();
  fit();
  const libraryList = root.querySelector('.pw-library-scroll');
  if (libraryList) libraryList.scrollTop = libraryScroll;
  const restore = focus(focusNext ?? focusKey)
    ?? (focusNext === 'context-attack' ? focus('context-use') ?? focus('context-cancel') : null);
  focusNext = null;
  // A native roll dialog may have taken focus since the button queued this frame.
  if (restore && (document.activeElement === document.body || root.contains(document.activeElement))) {
    restore.focus({ preventScroll: true });
    if (caret && restore === focus(focusKey) && restore.tagName === 'INPUT') restore.setSelectionRange(...caret);
  }
}

// Chat and targeting data only feed the open history / linked attack chooser.
// Do not rebuild the party, action bar or DAS catalogue for every roll message.
function refreshPanel() {
  const linked = state.popup === 'context' && state.pending?.row.linked;
  if (!root || queued || panelQueued || (state.popup !== 'combat-log' && !linked)) return;
  panelQueued = true;
  requestAnimationFrame(() => {
    panelQueued = false;
    if (queued || !root || !stillSelected(actor, token)) return;
    const history = state.popup === 'combat-log';
    if (!history && !(state.popup === 'context' && state.pending?.row.linked)) return;
    const key = float.contains(document.activeElement) ? document.activeElement.dataset.focus : null;
    try {
      const panel = history ? renderQuickPanel(null, false) : renderContext();
      float.replaceChildren(panel);
    } catch (error) {
      console.error(MODULE_ID, error);
      warn(error);
      return dismiss('search');
    }
    if (key && document.activeElement === document.body) focus(key)?.focus({ preventScroll: true });
    fit();
  });
}

function toggle() {
  if (game.modules.get('bg3-video-hud')?.active) {
    warn('BG3 视频界面正在运行。请在测试世界启用其中一个工作台。');
    return;
  }
  state.active = !state.active;
  if (!state.active) {
    document.body.classList.remove('pw-workspace-theme');
    clear();
  }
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

Hooks.once('init', () => {
  registerWorkspaceActorSheet();
  const oldCircle = game.settings.storage?.get('world')?.getItem?.(LEGACY_ID + '.' + CIRCULAR_TOKENS_SETTING);
  game.settings.register(MODULE_ID, STATUS_ARC_SETTING, {
    name: 'Token 顶部环形状态',
    hint: '将场景 Token 的普通状态图标裁成圆形，在顶部沿弧线居中排列。保留战败等原生覆盖图。',
    scope: 'world', config: true, type: Boolean, default: true, onChange: refresh
  });
  game.settings.register(MODULE_ID, CIRCULAR_TOKENS_SETTING, {
    name: 'PC Token 强制圆形',
    hint: '将地图上的玩家角色 Token 裁切成圆形，边框采用所属用户的颜色。',
    scope: 'world', config: true, type: Boolean, default: oldCircle !== 'false', onChange: refresh
  });
  game.keybindings.register(MODULE_ID, 'toggle', {
    name: '战术工作台 · 显示/隐藏', editable: [{ key: 'KeyW', modifiers: ['Alt'] }],
    onDown: () => { toggle(); return true; }
  });
});
Hooks.once('ready', () => {
  store = new LayoutStore(game.user);
  party = new PartyHud(game, fit);
  sceneBar = new SceneBar(game, fit, refresh, warn);
  initiativeBar = new InitiativeBar(game, refresh, warn);
  chatSidebar = new ChatSidebar(() => selectedSubject().selected, warn);
  tokenHover = new TokenHover(game);
  bindCanvasPreviews();
  circularTokens = new CircularTokens(game);
  tokenStatus = new TokenStatus(game);
  game.modules.get(MODULE_ID).api = { toggle, refresh };
  if (!game.modules.get('bg3-video-hud')?.active) {
    autoSelect();
    refresh();
  }
});
Hooks.on('canvasReady', canvas => {
  circularTokens?.sync(canvas);
  tokenStatus?.sync(canvas);
  if (store) { autoSelect(); refresh(); }
});
Hooks.on('canvasTearDown', clearCanvasUi);
Hooks.on('drawToken', token => {
  circularTokens?.refresh(token);
  tokenStatus?.refresh(token);
});
Hooks.on('refreshToken', (token, flags) => {
  circularTokens?.refresh(token, flags);
  tokenStatus?.refresh(token, flags);
  if (store && flags?.refreshVisibility && party?.visibilityChanged(token)) refresh();
});
Hooks.on('destroyToken', token => {
  circularTokens?.remove(token);
  tokenStatus?.remove(token);
});
Hooks.on('updateActor', (actor, changes = {}) => {
  if (Object.hasOwn(changes, 'ownership')) circularTokens?.sync(globalThis.canvas, actor);
});
Hooks.on('updateUser', (_user, changes = {}) => {
  if (['color', 'character', 'role'].some(key => Object.hasOwn(changes, key))) circularTokens?.sync(globalThis.canvas);
});
for (const event of ['createUser', 'deleteUser', 'userConnected']) {
  Hooks.on(event, () => circularTokens?.sync(globalThis.canvas));
}
Hooks.on('hoverToken', (token, hovered) => {
  if (document.body.classList.contains('pw-workspace-theme')) tokenHover?.hover(token, hovered);
});
Hooks.on('canvasPan', canvas => tokenHover?.position(canvas));
for (const event of [
  'createToken', 'updateToken', 'deleteToken', 'createActor', 'updateActor', 'deleteActor',
  'createItem', 'updateItem', 'deleteItem', 'createScene', 'updateScene', 'deleteScene',
  'createLevel', 'updateLevel', 'deleteLevel',
  'createActiveEffect', 'updateActiveEffect', 'deleteActiveEffect', 'updateCombat', 'createCombat', 'deleteCombat',
  'createUser', 'updateUser', 'deleteUser', 'userConnected', 'updateCombatant', 'createCombatant', 'deleteCombatant',
  'renderCombatTracker', 'updateWorldTime'
]) Hooks.on(event, documentsChanged);
Hooks.on('controlToken', () => {
  if (!store || !state.active || queued) return;
  // A release and a control can occur in the same event. Compare the final
  // selection once Foundry has finished updating its controlled collection.
  queueMicrotask(() => {
    if (queued || !state.active) return;
    const { selected, selectedToken } = selectedSubject();
    if (!root || selected !== actor || selectedToken !== token) refresh();
  });
});
for (const event of ['createChatMessage', 'updateChatMessage', 'deleteChatMessage']) Hooks.on(event, refreshPanel);
Hooks.on('targetToken', user => {
  if (user?.id === game.user.id && state.pending?.row.linked) refreshPanel();
});
// Read DAS targeting/awaiting live in run() and the Escape handler. Neither
// flag contributes to the rendered HUD.
Hooks.on('dnd5e.postUseActivity', (activity, config, results) => {
  ledger.observe(activity, config, results, game.user, game.combat);
  documentsChanged();
});
Hooks.on('renderSidebar', fit);
Hooks.on('collapseSidebar', fit);
Hooks.on('renderChatLog', () => { if (document.body.classList.contains('pw-workspace-theme')) chatSidebar?.render(); });
for (const event of ['renderRollResolver', 'closeRollResolver']) {
  Hooks.on(event, () => chatSidebar?.updateResolvers());
}
Hooks.on('renderChatInput', () => {
  if (!document.body.classList.contains('pw-workspace-theme')) return;
  chatSidebar?.render();
  fit();
});
Hooks.on('renderSceneNavigation', () => { if (store) refresh(); });
Hooks.on('collapseSceneNavigation', fit);
Hooks.on('renderSceneControls', () => {
  if (document.body.classList.contains('pw-workspace-theme')) styleSceneControls();
  fit();
});
window.addEventListener('resize', () => {
  fit();
  tokenHover?.position();
});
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
    else dismiss(({ edit: 'search', library: 'search', 'spell-library': 'library', resources: 'search',
      'combat-log': 'search', more: 'search', 'global-library': 'search' })[state.popup] ?? state.popup);
  }
});
