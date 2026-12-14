export const MODULE_ID = 'player-workspace';
export const LEGACY_ID = 'player-workspace-demo';
export const GROUPS = ['Weapons', 'Items', 'Features', 'Spells'];
export const DEFAULT_RATIOS = [2, 2, 3, 5];

export function values(collection) {
  if (!collection) return [];
  if (typeof collection.values === 'function') return [...collection.values()];
  return Object.values(collection);
}

export function canUseActor(actor, user) {
  if (!actor || !user) return false;
  return typeof actor.testUserPermission === 'function'
    ? Boolean(actor.testUserPermission(user, 'OWNER')) : actor.isOwner === true;
}

export function baseActorId(actor) {
  return actor?.token?.actorId ?? actor?.id ?? actor?.uuid;
}

export function portraitColor(actor, game) {
  const key = baseActorId(actor);
  if (!key) return;
  const users = values(game.users);
  const assigned = users.find(user => baseActorId(user.character) === key);
  const owner = assigned ?? users.find(user => !user.isGM && actor.testUserPermission?.(user, 'OWNER'))
    ?? users.find(user => user.isGM && user.active) ?? users.find(user => user.isGM);
  const color = owner?.color;
  return typeof color === 'string' ? color : color?.css;
}

export function selectActor(tokens, user, canvasReady = true) {
  if (!canvasReady) return null;
  const controlled = values(tokens);
  // A selected unowned token must never silently use the assigned PC instead.
  if (controlled.length) return controlled.find(t => canUseActor(t.actor, user))?.actor ?? null;
  return canUseActor(user?.character, user) ? user.character : null;
}

const idList = value => [...new Set(Array.isArray(value) ? value.filter(v => typeof v === 'string' && v.length) : [])];
export const attackTimings = {
  before: '攻击前', miss: '未命中后', hit: '命中后', replace: '替换一次攻击',
  reaction: '被攻击后 / 反击', damage: '伤害前后', custom: '按能力或 GM 裁定'
};
const workspaceTabs = ['Favorites', 'Weapons', 'Spells', 'Features', 'Resources', 'Utility', 'Checks', 'Items', 'linked'];

export function normalizeLayout(data = {}) {
  return {
    version: 1, order: idList(data?.order), hidden: idList(data?.hidden),
    ...(data?.shown !== undefined ? { shown: idList(data.shown) } : {}),
    ...(workspaceTabs.includes(data?.initialTab) ? { initialTab: data.initialTab } : {}),
    attackTiming: Object.fromEntries(Object.entries(data?.attackTiming ?? {})
      .filter(([id, timing]) => id && Object.hasOwn(attackTimings, timing))),
    pinned: idList(data?.pinned), attackLinked: idList(data?.attackLinked), pinnedOnly: data?.pinnedOnly === true,
    ...(data?.columnSizing === 'manual' && (validRatios(data?.ratios) || validRatios(data?.ratios, 3)) ? { columnSizing: 'manual' } : {}),
    ...(validRatios(data?.ratios) ? { ratios: [...data.ratios] }
      : validRatios(data?.ratios, 3) ? { ratios: [data.ratios[0] / 2, data.ratios[0] / 2, ...data.ratios.slice(1)] } : {})
  };
}

export function validRatios(ratios, length = GROUPS.length) {
  return Array.isArray(ratios) && ratios.length === length
    && ratios.every(n => Number.isFinite(n) && n > 0 && n <= 10000);
}

export function resizeColumns(widths, index, delta, minimum = 56) {
  if (!validRatios(widths) || ![0, 1, 2].includes(index) || !Number.isFinite(delta)) return [...DEFAULT_RATIOS];
  const result = [...widths], sum = widths[index] + widths[index + 1];
  const floor = Math.min(minimum, sum / 3);
  result[index] = Math.max(floor, Math.min(sum - floor, widths[index] + delta));
  result[index + 1] = sum - result[index];
  return result;
}

// Fill the fixed deck with whole columns, then fit one shared square tile size.
// Empty capacity is whole slots, never a fractional strip beside the grid.
export function autoColumnWidths(counts, { width, cell, gap = 0, frame = [0, 0, 0, 0], rows = 2, minimumColumns = [1, 1, 1, 1] }) {
  const n = GROUPS.length;
  if (![width, cell, gap, rows].every(Number.isFinite) || width <= 0 || cell <= 0 || gap < 0 || rows < 1
    || !Array.isArray(frame) || frame.length !== n || frame.some(v => !Number.isFinite(v) || v < 0)
    || !Array.isArray(minimumColumns) || minimumColumns.length !== n || minimumColumns.some(v => !Number.isInteger(v) || v < 1 || v > 100)) {
    throw new Error('Invalid automatic column geometry');
  }
  const load = GROUPS.map((_, i) => Number.isFinite(counts?.[i]) ? Math.max(0, Math.floor(counts[i])) : 0);
  const columns = load.map((count, i) => Math.max(count >= 3 ? 2 : 1, minimumColumns[i]));
  const minimum = columns.reduce((sum, count) => sum + count, 0);
  const room = Math.max(0, width - gap * (n - 1));
  const space = room - frame.reduce((a, b) => a + b, 0) + n * gap;
  if (space <= minimum * gap) {
    const widths = columns.map(count => room * count / minimum);
    return { columns, widths, cell: 1, used: widths.reduce((a, b) => a + b, 0) + gap * (n - 1) };
  }
  // Round up, so fitting the width never grows tiles past the viewport's size
  // (and never pushes the second row out of the fixed-height dock).
  const limit = Math.max(minimum, Math.min(10000, Math.ceil(space / (cell + gap))));
  for (let allocated = minimum; allocated < limit; allocated++) {
    let best = -1;
    for (let i = 0; i < n; i++) {
      if (best < 0 || Math.max(1, load[i]) / columns[i] > Math.max(1, load[best]) / columns[best]) best = i;
    }
    if (best < 0) break;
    columns[best]++;
  }
  const fittedCell = space / limit - gap;
  const widths = columns.map((count, i) => frame[i] + count * fittedCell + (count - 1) * gap);
  return { columns, widths, cell: fittedCell, used: widths.reduce((a, b) => a + b, 0) + gap * (n - 1) };
}

// Prepared native activities and optional automation visibility are read only.
export function manualActivities(item) {
  const premades = item?.flags?.['chris-premades'] ?? {};
  const hidden = new Set((Array.isArray(premades.hiddenActivities) ? premades.hiddenActivities : [])
    .map(key => premades.activityIdentifiers?.[key]).filter(Boolean));
  return values(item?.system?.activities).filter(a => a && a.canUse !== false && a.isHidden !== true
    && a.midiProperties?.automationOnly !== true && !hidden.has(a.id));
}

// D&D5e 6.1 prepares magic availability and hidden/canUse on each activity.
export function magicUseBlocked(item) {
  if (item?.system?.magicAvailable !== false) return false;
  const activities = values(item.system.activities);
  return activities.some(activity => activity?.visibility?.requireMagic === true)
    && manualActivities(item).length === 0;
}

export function hasActiveUse(item) {
  if (item?.canUse === false || item?.isHidden === true) return false;
  const activeType = type => ['none', 'special', 'action', 'bonus', 'minute', 'hour', 'day',
    'legendary', 'mythic', 'lair', 'crew'].includes(type) || String(type ?? '').startsWith('reaction');
  const activities = values(item?.system?.activities);
  if (activities.length) return manualActivities(item).some(a => ['attack', 'cast'].includes(a.type)
    || activeType(a.activation?.type) || (!a.activation?.type && values(a.consumption?.targets).length > 0));
  // Legacy activation data is used only when no modern activities are present.
  return activeType(item?.system?.activation?.type);
}

// Follow the native sheet's visibility rules, not names: cached CastActivity
// spells can be real spellbook entries or internal-only implementation items.
export function nativeItemVisible(item, actor = item?.actor) {
  if (!item || item.isHidden === true || actor?.hiddenItems?.has?.(item.id)
    || item.dependentOrigin?.active === false) return false;
  return item.type !== 'spell' || !item.flags?.dnd5e?.cachedFor
    || item.system?.linkedActivity?.displayInSpellbook === true;
}

// All supported document types can be opted into the HUD, but native hidden
// documents and internal spell caches never become usable through preferences.
export function editableGroupFor(item) {
  if (!nativeItemVisible(item)) return null;
  if (item?.type === 'spell') return 'Spells';
  if (item?.type === 'weapon') return 'Weapons';
  if (item?.type === 'feat') return 'Features';
  return ['equipment', 'consumable', 'tool', 'loot', 'container'].includes(item?.type) ? 'Items' : null;
}

export function groupFor(item) {
  const group = editableGroupFor(item);
  const subtype = item?.system?.type?.value ?? item?.system?.consumableType;
  if (subtype === 'ammo') return null;
  if (group === 'Weapons' && item.system?.equipped === false) return null;
  if (group === 'Items' || group === 'Features') return hasActiveUse(item) ? group : null;
  return group;
}

// Resolve this spell's own source, never infer all spells from any one class.
function spellClass(item, actor) {
  const system = item.system ?? {};
  const identifier = system.classIdentifier;
  if (identifier && actor?.spellcastingClasses?.[identifier]) return actor.spellcastingClasses[identifier];
  const source = actor?.identifiedItems?.get?.(system.sourceItem)?.first?.();
  if (source?.type === 'class' || source?.type === 'subclass') return source;
  const [type, key] = String(system.sourceItem ?? '').split(':');
  return values(actor?.items).find(i => (identifier && i.type === 'class' && (i.identifier ?? i.system?.identifier) === identifier)
    || (['class', 'subclass'].includes(type) && i.type === type && (i.identifier ?? i.system?.identifier) === key));
}

export function spellPreparedForHUD(item, actor = item?.actor) {
  if (item?.type !== 'spell' || spellLevel(item) === 0) return true;
  const system = item.system ?? {};
  if (system.linkedActivity?.item || item.flags?.dnd5e?.cachedFor) return true;
  const source = spellClass(item, actor);
  // NPC spellbooks need no player-class preparation assumptions.
  if (actor?.type === 'npc' && !source) return true;
  const casting = source?.spellcasting ?? source?.system?.spellcasting;
  const config = globalThis.CONFIG?.DND5E;
  const method = system.method || casting?.type || config?.spellProgression?.[casting?.progression]?.type;
  const prepares = typeof system.canPrepare === 'boolean' ? system.canPrepare
    : config?.spellcasting?.[method]?.prepares ?? (['spell', 'pact'].includes(method) ? true : undefined);
  if (prepares === true) {
    // Native v6 states: 0 unprepared, 1 prepared, 2 always prepared.
    return system.prepared !== 0 && system.prepared !== false;
  }
  // Old documents may not have passed through the v6 migration in fixtures.
  return system.preparation?.mode !== 'prepared' || system.preparation.prepared !== false;
}

export function itemDisplayed(item, layout, actor = item?.actor) {
  if (!nativeItemVisible(item, actor) || !editableGroupFor(item)) return false;
  const prefs = normalizeLayout(layout);
  return !prefs.hidden.includes(item.id) && (prefs.shown?.includes(item.id)
    || Boolean(groupFor(item) && spellPreparedForHUD(item, actor)));
}

export function toggleVisibility(layout, item, actor) {
  const prefs = normalizeLayout(layout), visible = itemDisplayed(item, prefs, actor);
  return normalizeLayout({ ...prefs,
    hidden: visible ? [...new Set([...prefs.hidden, item.id])] : prefs.hidden.filter(id => id !== item.id),
    shown: visible ? (prefs.shown ?? []).filter(id => id !== item.id) : [...new Set([...(prefs.shown ?? []), item.id])]
  });
}

export function activationTypes(item) {
  const types = manualActivities(item).map(a => a.activation?.type).filter(Boolean);
  if (!values(item.system?.activities).length && item.system?.activation?.type) types.push(item.system.activation.type);
  return [...new Set(types.flatMap(type => type.startsWith('reaction') ? [type, 'reaction'] : [type]))];
}

export function spellLevel(item) {
  const n = Number(item.system?.level);
  return Number.isInteger(n) && n >= 0 && n <= 9 ? n : 0;
}

export function itemsFor(actor, layout, { edit = false, level = 'all', action = 'all' } = {}) {
  const prefs = normalizeLayout(layout);
  const order = new Map(prefs.order.map((id, index) => [id, index]));
  const sorted = values(actor?.items).filter(item => {
    if (!item.id || !nativeItemVisible(item, actor) || !editableGroupFor(item)) return false;
    if (edit) return true; // Include default-hidden entries for an explicit per-user override.
    if (!itemDisplayed(item, prefs, actor)) return false;
    if (action !== 'all' && !activationTypes(item).includes(action)) return false;
    if (item.type === 'spell') {
      if (prefs.pinnedOnly && !prefs.pinned.includes(item.id)) return false;
      if (level !== 'all' && spellLevel(item) !== Number(level)) return false;
    }
    return true;
  }).sort((a, b) => {
    const rank = (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity);
    return (Number.isNaN(rank) ? 0 : rank) || (a.sort ?? 0) - (b.sort ?? 0)
      || String(a.name ?? '').localeCompare(String(b.name ?? '')) || a.id.localeCompare(b.id);
  });
  // Stable level grouping preserves the user's order within a level. Replace
  // spell positions only, so mixed-type layouts keep all other items in place.
  const spells = sorted.filter(item => item.type === 'spell').sort((a, b) => spellLevel(a) - spellLevel(b));
  let nextSpell = 0;
  return sorted.map(item => item.type === 'spell' ? spells[nextSpell++] : item);
}

export function reorder(order, sourceId, targetId) {
  const ids = idList(order);
  if (sourceId === targetId || !ids.includes(sourceId) || !ids.includes(targetId)) return ids;
  const targetIndex = ids.indexOf(targetId);
  ids.splice(ids.indexOf(sourceId), 1);
  ids.splice(targetIndex, 0, sourceId);
  return ids;
}

export function toggleId(ids, id) {
  const list = idList(ids);
  return list.includes(id) ? list.filter(i => i !== id) : [...list, id];
}

function numberOrNull(value) {
  return value !== null && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null;
}

export function slotPools(actor) {
  const pools = [];
  const spells = actor?.system?.spells ?? {};
  for (let level = 1; level <= 9; level++) {
    const slot = spells[`spell${level}`];
    if (!slot) continue;
    if ((numberOrNull(slot.max) ?? 0) <= 0 && (numberOrNull(slot.value) ?? 0) <= 0) continue;
    pools.push({ key: `spell${level}`, level, value: numberOrNull(slot.value), max: numberOrNull(slot.max), label: `${level}环` });
  }
  if (spells.pact && ((numberOrNull(spells.pact.max) ?? 0) > 0 || (numberOrNull(spells.pact.value) ?? 0) > 0)) {
    pools.push({ key: 'pact', level: numberOrNull(spells.pact.level), value: numberOrNull(spells.pact.value),
      max: numberOrNull(spells.pact.max), label: `契约${numberOrNull(spells.pact.level) ?? '?'}环` });
  }
  return pools;
}

export function spellLevels(actor, layout = {}) {
  const max = Math.max(0, ...itemsFor(actor, { ...layout, pinnedOnly: false }).filter(i => i.type === 'spell').map(spellLevel),
    ...slotPools(actor).filter(p => p.key !== 'pact').map(p => p.level ?? 0));
  return Array.from({ length: Math.min(9, max) + 1 }, (_, i) => i);
}

export function useCount(uses) {
  const max = numberOrNull(uses?.max);
  if (max === null || max <= 0) return null;
  const spent = numberOrNull(uses.spent);
  const remaining = numberOrNull(uses.value) ?? (spent === null ? null : max - spent);
  return { max, remaining: remaining === null ? null : Math.max(0, remaining) };
}

export function usesLabel(item) {
  const count = useCount(item.system?.uses);
  return count ? `${count.remaining ?? '?'}/${count.max} 次` : '';
}

export function actorStats(actor) {
  const attributes = actor?.system?.attributes ?? {};
  const resources = Object.values(actor?.system?.resources ?? {}).filter(r => r && (r.label || r.max));
  return {
    hp: attributes.hp?.value ?? '—', maxHp: attributes.hp?.max ?? '—', tempHp: attributes.hp?.temp ?? 0,
    ac: attributes.ac?.value ?? '—', resources
  };
}
