import { bindPlayerMenu, partyPlayers, playerButton } from './party-players.js';
import { bindPartyPreview } from './status-preview.js';
import { LEGACY_ID, MODULE_ID, baseActorId, canUseActor, nativeItemVisible, portraitColor, slotPools, useCount, values } from './model.js';
import { portraitConditions } from './conditions.js';
import { hpView } from './view-model.js';
import { append, button, el, icon, image } from './ui.js';
import { dasCombatState } from './das.js';

const panelWidth = 248;
const minPanelWidth = 224;
const handleHeight = 28;
const directions = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function partyHint(node, label) {
  if (globalThis.game?.tooltip) {
    const text = document.createElement('span');
    text.textContent = label;
    node.dataset.tooltip = text.innerHTML;
    node.dataset.tooltipClass = 'pw-party-tooltip';
  } else node.title = label;
}

function around(area, obstacle) {
  if (area.left >= obstacle.right || area.right <= obstacle.left
    || area.top >= obstacle.bottom || area.bottom <= obstacle.top) return [area];
  return [
    { ...area, right: obstacle.left }, { ...area, left: obstacle.right },
    { ...area, bottom: obstacle.top }, { ...area, top: obstacle.bottom }
  ].filter(rect => rect.right > rect.left && rect.bottom > rect.top);
}

export function partyPlacement(bounds, obstacles, preferred, wantedHeight) {
  const free = obstacles.reduce((areas, rect) => areas.flatMap(area => around(area, rect)), [bounds]);
  const candidates = (compact, minWidth, minHeight) => free.filter(area =>
    area.right - area.left >= minWidth && area.bottom - area.top >= minHeight
  ).map(area => {
    const width = Math.min(compact ? 146 : panelWidth, area.right - area.left);
    const height = Math.min(compact ? handleHeight : wantedHeight, area.bottom - area.top);
    const left = clamp(preferred.x, area.left, area.right - width);
    const top = clamp(preferred.y, area.top, area.bottom - height);
    return {
      left, top, width, height, compact,
      distance: Math.hypot(left - preferred.x, top - preferred.y) + (compact ? 0 : (wantedHeight - height) * .18)
    };
  }).sort((a, b) => a.distance - b.distance);
  return candidates(false, minPanelWidth, Math.min(104, wantedHeight))[0]
    || candidates(true, 100, handleHeight)[0] || null;
}

function canRead(actor, user) {
  return Boolean(actor && (user?.isGM || canUseActor(actor, user) || actor.testUserPermission?.(user, 'OBSERVER')));
}

export function partyActors(game, canvas, selectedToken) {
  const { user } = game;
  const users = values(game.users);
  const readablePC = actor => actor?.type === 'character' && canRead(actor, user);
  const members = values(game.actors?.party?.system?.members).map(member => member?.actor).filter(readablePC);
  if (!canvas?.ready) return [];
  // Fog and walls affect control, not membership. Scene documents also cover
  // tokens whose placeable has not been drawn on this client yet.
  const scenePCs = new Map();
  const documents = canvas.scene?.tokens;
  for (const entry of values(documents ?? canvas.tokens?.placeables)) {
    const doc = documents ? entry : entry.document;
    if ((doc?.parent && doc.parent !== canvas.scene) || (!user.isGM && doc?.hidden)) continue;
    // Reading TokenDocument.actor may construct an unlinked actor and all its items.
    // Check the cheap world record before touching either the placeable or its actor.
    const base = doc?.actorId && game.actors?.get?.(doc.actorId);
    if (base && base.type !== 'character') continue;
    const token = documents ? doc.object : entry;
    if (token?.isPreview) continue;
    const visible = token && (user.isGM || token.visible !== false);
    const actor = (!visible && base) || doc?.actor || token?.actor;
    if (!readablePC(actor)) continue;
    const key = doc?.actorId ?? baseActorId(actor);
    if (!scenePCs.has(key)) scenePCs.set(key, { actor, tokens: [] });
    if (visible) scenePCs.get(key).tokens.push(token);
  }
  // Preserve party and assignment order, then append other readable scene PCs.
  const candidates = [...members, ...users.map(entry => entry.character), user.character].filter(readablePC);
  const roster = new Map();
  for (const actor of candidates) {
    const key = baseActorId(actor);
    if (scenePCs.has(key) && !roster.has(key)) roster.set(key, actor);
  }
  for (const key of [...scenePCs.keys()].sort()) {
    if (!roster.has(key)) roster.set(key, scenePCs.get(key).actor);
  }
  return [...roster].map(([key, actor]) => {
    const matching = scenePCs.get(key).tokens;
    const token = matching.find(entry => entry === selectedToken || entry.controlled)
      ?? matching.find(entry => entry.actor.uuid === actor.uuid)
      ?? (matching.length === 1 ? matching[0] : null);
    const displayActor = token?.actor ?? actor;
    const players = partyPlayers(users, displayActor, key);
    return {
      id: key,
      actor: displayActor,
      token: token && canUseActor(token.actor, user) ? token : null,
      offline: players.length > 0 && players.every(entry => !entry.active)
    };
  });
}

function partyHealth(hp, wounded) {
  const track = el('span', 'pw-party-hp' + (wounded ? ' pw-party-wounded' : ''));
  if (!hp) {
    track.title = '生命值未知';
    return track;
  }
  const total = Math.max(hp.max, hp.current + hp.temp);
  track.title = '生命值 ' + hp.current + '/' + hp.max + (hp.temp ? '（临时 +' + hp.temp + '）' : '');
  for (const [value, cls] of [[hp.current, 'pw-party-hp-base'], [hp.temp, 'pw-party-hp-temp']]) {
    if (!value || !total) continue;
    const fill = el('span', cls);
    fill.style.width = value / total * 100 + '%';
    track.append(fill);
  }
  return track;
}

function spellMatrix(pools) {
  if (!pools.length) return null;
  const row = el('div', 'pw-party-slots');
  const description = pools.map(pool => pool.label + ' ' + (pool.value ?? '—') + '/' + (pool.max ?? '—')).join(' · ');
  row.setAttribute('aria-label', description);
  partyHint(row, description);
  for (const [index, pool] of pools.entries()) {
    if (pool.level >= 6 && pools[index - 1]?.level < 6) row.append(el('span', 'pw-party-slot-separator'));
    const ratio = pool.max > 0 ? clamp((pool.value ?? 0) / pool.max, 0, 1) : 0;
    const cell = el('span', 'pw-party-slot');
    cell.dataset.slot = pool.key;
    if (!pool.value) cell.classList.add('pw-party-slot-empty');
    if (pool.level >= 6) cell.classList.add('pw-party-major');
    const fill = el('span', 'pw-party-slot-fill');
    fill.style.width = ratio * 100 + '%';
    const amount = el('small', '', pool.value ?? '—');
    row.append(append(cell, append(el('span', 'pw-party-slot-bar'), fill), amount));
  }
  return row;
}

function resourceKind(value) {
  if (typeof value !== 'string') return;
  const key = value.toLowerCase().replace(/[\s_-]/g, '');
  if (['combatsuperiority', 'superioritydice', 'superiority', '卓越骰', '战斗卓越'].includes(key)) return 'superiority';
  if (['channeldivinity', 'channeldivinitycleric', 'channeldivinitypaladin', '引导神力', '导引神力', '神力'].includes(key)) return 'divinity';
}

export function partyResources(actor) {
  const items = [];
  const generic = [];
  for (const item of values(actor.items)) {
    if (item.type !== 'feat' || item.system?.identified === false || !nativeItemVisible(item, actor)) continue;
    const count = useCount(item.system?.uses);
    if (!count) continue;
    const kind = resourceKind(item.system?.identifier) ?? resourceKind(item.name);
    if (kind) items.push({ name: item.name, kind, ...count });
    else if (item.system?.type?.value === 'class') generic.push({ name: item.name, ...count });
  }
  const legacy = Object.entries(actor.system?.resources ?? {}).flatMap(([key, resource]) => {
    const count = useCount(resource);
    if (!count) return [];
    const kind = resourceKind(key) ?? resourceKind(resource.label);
    return kind || resource.label ? [{ name: resource.label, kind, ...count }] : [];
  });
  const named = [...items, ...legacy.filter(resource => resource.kind && !items.some(item => item.kind === resource.kind))];
  return named.length ? named : [...legacy, ...generic].slice(0, 1);
}

function resourceBadge(resource, hasSpellSlots) {
  const { name, kind, remaining, max } = resource;
  const label = kind === 'superiority' ? '卓越骰' : kind === 'divinity' ? '神力' : name;
  const count = (remaining ?? '—') + '/' + max;
  const badge = el('span', 'pw-party-resource');
  if (kind) badge.dataset.resource = kind;
  const tooltip = (kind === 'divinity' ? '引导神力' : label) + ' ' + count;
  partyHint(badge, name && name !== label ? tooltip + ' · ' + name : tooltip);
  if (remaining !== null && (kind === 'superiority' || (!kind && !hasSpellSlots))) {
    const pips = el('span', 'pw-party-resource-pips');
    pips.setAttribute('aria-hidden', 'true');
    for (let index = 0; index < Math.min(8, max); index++) {
      pips.append(el('span', 'pw-party-resource-pip' + (index >= remaining ? ' pw-party-resource-spent' : '')));
    }
    badge.append(pips);
  }
  return append(badge, el('small', 'pw-party-resource-label', label + ' ' + count));
}

function resourceRow(actor) {
  const pools = slotPools(actor);
  const standard = spellMatrix(pools.filter(pool => pool.key !== 'pact'));
  const pact = spellMatrix(pools.filter(pool => pool.key === 'pact'));
  if (pact) pact.classList.add('pw-party-pact-slots');
  const row = el('div', 'pw-party-resources');
  if (standard) row.append(standard);
  if (pact) row.append(pact);
  row.append(...partyResources(actor).map(resource => resourceBadge(resource, pools.length > 0)));
  return row.children.length ? row : null;
}

function unit(member, selected, selectedToken, api, game, canvas, ledger) {
  const { actor, token, offline } = member;
  const dom = el(token ? 'button' : 'div', 'pw-party-unit');
  dom.dataset.actor = actor.id;
  bindPlayerMenu(dom, game, member);
  if (offline) dom.classList.add('pw-party-offline');
  if (token) {
    dom.type = 'button';
    dom.setAttribute('aria-label', '选择 ' + actor.name);
    dom.onclick = () => {
      const live = values(canvas?.tokens?.placeables).find(entry => entry === token);
      if (live?.visible !== false && !live?.document?.hidden && canUseActor(live?.actor, game.user)) {
        live.control({ releaseOthers: true });
      }
    };
  }
  if (actor.uuid === selected?.uuid && (!selectedToken || !token || selectedToken.id === token.id)) {
    dom.setAttribute('aria-current', 'true');
  }
  const attributes = actor.system?.attributes;
  const hp = Number.isFinite(attributes?.hp?.value) && Number.isFinite(attributes.hp.max) ? hpView(actor) : null;
  const wounded = hp?.percent <= 40;
  const face = append(el('span', 'pw-party-face'),
    image(token?.document?.texture?.src || actor.img || 'icons/svg/mystery-man.svg'),
    el('small', 'pw-party-ac', attributes?.ac?.value ?? '—'));
  face.lastChild.title = '护甲等级 ' + face.lastChild.textContent;
  const color = portraitColor(actor, game);
  if (color) face.style.setProperty('--pw-portrait-color', color);

  const name = el('strong', '', actor.name);
  name.title = offline ? actor.name + ' · 玩家离线' : actor.name;
  if (offline && token) dom.setAttribute('aria-description', '玩家离线');
  const count = el('span', 'pw-party-hp-number' + (wounded ? ' pw-party-wounded' : ''), hp ? hp.current + '/' + hp.max : '—');
  const budget = dasCombatState(api, actor, token, game).budget;
  const economy = el('span', 'pw-party-economy');
  for (const [type, label] of [['action', '动作'], ['bonus', '附赠动作'], ['reaction', '反应']]) {
    const pip = el('span', 'pw-party-pip pw-party-pip-' + type);
    const used = ledger?.state(actor, type, game.combat).used;
    const state = budget?.[type];
    pip.dataset.state = state === false || (state == null && used > 0) ? 'spent' : state === true ? 'ready' : 'unknown';
    pip.title = label + ' · ' + ({ spent: '已用', ready: '可用', unknown: '未确认' })[pip.dataset.state];
    economy.append(pip);
  }
  const effects = portraitConditions(actor, token);
  const flags = el('div', 'pw-party-effects');
  for (const effect of effects.slice(0, 4)) {
    const badge = el('span', 'pw-party-effect' + (effect.harmful ? ' pw-party-debuff' : ''));
    const description = [effect.name, effect.duration].filter(Boolean).join(' · ');
    badge.setAttribute('aria-label', description);
    bindPartyPreview(badge, effect, actor, token);
    badge.append(effect.img ? image(effect.img) : icon('circle-exclamation'));
    flags.append(badge);
  }
  if (effects.length > 4) {
    const rest = el('small', '', '+' + (effects.length - 4));
    partyHint(rest, effects.slice(4).map(effect => [effect.name, effect.duration].filter(Boolean).join(' · ')).join(' / '));
    flags.append(rest);
  }

  return append(dom, face, append(el('div', 'pw-party-unit-body'),
    append(el('div', 'pw-party-name-row'), name, append(el('span', 'pw-party-top-right'), count, economy)),
    partyHealth(hp, wounded), resourceRow(actor), flags.children.length && flags));
}

function unassignedUnit(user, game) {
  const dom = el('div', 'pw-party-unit pw-party-user');
  dom.dataset.user = user.id;
  bindPlayerMenu(dom, game, { userId: user.id });
  const name = el('strong', '', user.name);
  name.title = user.name;
  const status = el('span', 'pw-party-presence pw-party-online');
  status.setAttribute('role', 'img');
  status.setAttribute('aria-label', '在线，未分配角色');
  return append(dom, append(el('span', 'pw-party-user-icon'), icon('user')),
    append(el('div', 'pw-party-unit-body'), append(el('div', 'pw-party-name-row'), name, status)));
}

export class PartyHud {
  #tokenVisibility = new WeakMap();

  constructor(game, requestFit) {
    this.game = game;
    this.requestFit = requestFit;
    this.storageKey = MODULE_ID + '.party.' + (game.world?.id ?? 'world') + '.' + game.user.id;
    try {
      const value = JSON.parse(localStorage.getItem(this.storageKey)
        ?? localStorage.getItem(this.storageKey.replace(MODULE_ID, LEGACY_ID)));
      if (Number.isFinite(value?.x) && Number.isFinite(value?.y)) this.position = value;
    } catch { /* Browser storage is optional. */ }

    this.node = el('section', 'pw-party-hud');
    this.node.setAttribute('aria-label', '组队 HUD');
    this.handle = button('移动组队 HUD（方向键移动，Home 复位）', () => {}, { iconOnly: true, className: 'pw-party-drag' });
    this.presence = el('span', 'pw-party-presence');
    this.label = el('span', 'pw-party-title');
    this.handle.append(this.presence, this.label);
    this.list = el('div', 'pw-party-list');
    this.list.tabIndex = 0;
    this.list.setAttribute('role', 'group');
    this.list.setAttribute('aria-label', '队员');
    this.footer = append(el('div', 'pw-party-footer'), this.handle);
    this.settings = playerButton(this.node, game);
    this.node.append(this.list, this.footer);
    this.bindDrag();
  }

  bindDrag() {
    bindPlayerMenu(this.handle, this.game);
    this.handle.onpointerdown = event => {
      if (event.button !== 0) return;
      const rect = this.node.getBoundingClientRect();
      this.drag = { id: event.pointerId, dx: event.clientX - rect.left, dy: event.clientY - rect.top };
      this.handle.setPointerCapture(event.pointerId);
      this.node.classList.add('pw-party-dragging');
      event.stopPropagation();
    };
    this.handle.onpointermove = event => {
      if (event.pointerId !== this.drag?.id) return;
      this.position = { x: event.clientX - this.drag.dx, y: event.clientY - this.drag.dy };
      this.requestFit();
    };
    this.handle.onlostpointercapture = () => {
      if (!this.drag) return;
      this.drag = null;
      this.node.classList.remove('pw-party-dragging');
      this.save();
    };
    this.handle.onkeydown = event => {
      const step = directions[event.key];
      if (event.key !== 'Home' && !step) return;
      event.preventDefault();
      event.stopPropagation();
      if (step) {
        const rect = this.node.getBoundingClientRect();
        const distance = event.shiftKey ? 48 : 16;
        this.position = { x: rect.left + step[0] * distance, y: rect.top + step[1] * distance };
      } else this.position = null;
      this.requestFit();
      this.save();
    };
  }

  save() {
    try {
      if (this.position) localStorage.setItem(this.storageKey, JSON.stringify(this.position));
      else localStorage.setItem(this.storageKey, 'null'); // Home also overrides a legacy position.
    } catch { /* Drag remains available without browser storage. */ }
  }

  get visible() { return this.node.isConnected; }

  visibilityChanged(token) {
    if (this.game.user.isGM || token.actor?.type !== 'character' || token.isPreview) return false;
    const visible = token.visible !== false;
    if (this.#tokenVisibility.get(token) === visible) return false;
    this.#tokenVisibility.set(token, visible);
    return true;
  }

  render(canvas, selected, selectedToken, api, ledger) {
    if (!canvas?.ready) return this.hide();
    const members = partyActors(this.game, canvas, selectedToken);
    const users = values(this.game.users);
    const unassigned = users.filter(user => !user.isGM && user.active && !user.character && user.name);
    const rosterSize = members.length + unassigned.length;
    if (!rosterSize) return this.hide();
    if (!this.visible) document.body.append(this.node);
    if (this.game.user.isGM) {
      if (!this.settings.isConnected) this.footer.append(this.settings);
    } else {
      this.settings.remove();
      this.node.querySelector('.pw-player-picker')?.remove();
    }
    const gmOnline = users.some(user => user.isGM && user.active);
    this.presence.classList.toggle('pw-party-online', gmOnline);
    this.handle.classList.toggle('pw-party-gm-offline', !gmOnline);
    this.label.textContent = (gmOnline ? 'GM 主持人在线' : 'GM 主持人离线') + ' · ' + rosterSize + ' 名队员';
    const focused = this.list.contains(document.activeElement) ? document.activeElement.dataset.actor : null;
    const scroll = this.list.scrollTop;
    this.list.replaceChildren(...members.map(member => unit(member, selected, selectedToken, api, this.game, canvas, ledger)),
      ...unassigned.map(user => unassignedUnit(user, this.game)));
    if (scroll) this.list.scrollTop = scroll;
    if (focused) [...this.list.children].find(node => node.dataset.actor === focused)?.focus({ preventScroll: true });
  }

  fit(bounds, obstacles, preferred) {
    if (!this.visible) return;
    const needed = Math.max(104, (this.list.scrollHeight || this.list.children.length * 86) + handleHeight);
    const place = partyPlacement(bounds, obstacles, this.position ?? preferred, needed);
    this.node.hidden = !place;
    document.body.classList.toggle('pw-party-active', Boolean(place));
    if (!place) return;
    const { left, top, width, height, compact } = place;
    this.node.dataset.compact = String(compact);
    Object.assign(this.node.style, { left: left + 'px', top: top + 'px', width: width + 'px', maxHeight: height + 'px' });
  }

  hide() {
    this.node.querySelector('.pw-player-picker')?.remove();
    this.node.remove();
    document.body.classList.remove('pw-party-active');
  }
}
