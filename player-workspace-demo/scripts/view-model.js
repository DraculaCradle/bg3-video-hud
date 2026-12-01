import {
  activationTypes, editableGroupFor, groupFor, hasActiveUse, manualActivities, nativeItemVisible,
  slotPools, spellLevel, spellPreparedForHUD, useCount, usesLabel, values
} from './model.js';
import { canRecharge } from './actions.js';
import { dasAttackRule } from './das.js';
import { checkRows, unarmedActivity, utilityRows } from './checks.js';

export const categories = {
  all: '全部', action: '动作', bonus: '附赠动作', reaction: '反应', none: '无额外动作',
  special: '特殊', other: '未知', legendary: '传奇动作', lair: '巢穴动作', mythic: '神话动作',
  Favorites: '常用', Weapons: '手持武器', Spells: '法术', Features: '特性', Resources: '资源',
  Utility: '通用动作', Checks: '检定', Items: '物品', linked: '攻击附加'
};

export const tabs = ['Favorites', 'Weapons', 'Spells', 'Features', 'Resources', 'Utility', 'Checks', 'Items', 'linked'];
export const economyTabs = ['action', 'bonus', 'reaction', 'none', 'special', 'other'];
const economies = ['action', 'bonus', 'reaction', 'none', 'special', 'legendary', 'lair', 'mythic',
  'minute', 'hour', 'day', 'crew'];
const methodLabels = { spell: '普通法术位', pact: '契约法术位', atwill: '随意施法', innate: '天生施法', ritual: '仪式施法' };
const periods = { minute: '分钟', hour: '小时', day: '天' };
export const spellSchools = {
  abj: '防护系', con: '咒法系', div: '预言系', enc: '惑控系',
  evo: '塑能系', ill: '幻术系', nec: '死灵系', trs: '变化系'
};

export function hpView(actor) {
  const hp = actor?.system?.attributes?.hp ?? {};
  const num = n => Math.max(0, Number(n) || 0);
  const current = num(hp.value), max = num(hp.max), temp = num(hp.temp);
  return { current, max, temp, percent: max ? Math.min(100, current / max * 100) : 0 };
}

export function hpText(h) {
  return h.current + ' / ' + h.max + (h.temp ? ' · 临时 ' + h.temp : '');
}

export function spellFlags(item) {
  const properties = item.system?.properties;
  const has = key => properties?.has?.(key) || (Array.isArray(properties) && properties.includes(key));
  return { ritual: Boolean(has('ritual')), concentration: Boolean(has('concentration')) };
}

export function ammunitionCount(weapon, actor) {
  const properties = weapon.system?.properties;
  if (weapon.type !== 'weapon' || !(properties?.has?.('amm') || properties?.includes?.('amm'))) return null;
  // The native attack dialog supplies the compatible stacks. Read their current quantities directly.
  return (weapon.system.ammunitionOptions ?? []).reduce((total, { item }) => {
    if (!nativeItemVisible(item, actor)) return total;
    const quantity = Number(item.system?.quantity);
    return total + (Number.isFinite(quantity) && quantity > 0 ? quantity : 0);
  }, 0);
}

function spellDetails(item, actor, activities, level) {
  const system = item.system ?? {};
  const method = system.method ?? system.preparation?.mode;
  const linked = system.linkedActivity;
  const sourceItem = actor.identifiedItems?.get?.(system.sourceItem)?.first?.();
  const source = linked?.item?.name ?? sourceItem?.name ?? system.source?.book ?? '';
  const casting = linked ? '物品 / 能力施法' : level === 0 ? '戏法'
    : methodLabels[method] ?? '原生施法';
  const models = globalThis.CONFIG?.DND5E?.spellcasting;
  const compatible = pools => pools.filter(pool => pool.level >= level && (
    !(models?.[method]?.exclusive?.spells || models?.[pool.key === 'pact' ? 'pact' : 'spell']?.exclusive?.slots)
    || method === (pool.key === 'pact' ? 'pact' : 'spell')
  ));
  const needsSlot = activities.length > 0 && activities.every(a => a.requiresSpellSlot === true
    && a.consumption?.spellSlot !== false);
  return {
    school: system.school,
    schoolLabel: spellSchools[system.school] ?? globalThis.CONFIG?.DND5E?.spellSchools?.[system.school]?.label,
    castingTimes: [...new Set(activities.map(activity => activity.activation?.type)
      .filter(Boolean).map(type => type.startsWith('reaction') ? 'reaction' : type))],
    method: linked ? 'linked' : level === 0 ? 'cantrip' : method,
    source, casting, free: ['atwill', 'innate', 'ritual'].includes(method)
      || activities.some(a => a.requiresSpellSlot === true && a.consumption?.spellSlot === false),
    noSlot: !linked && level > 0 && needsSlot && !compatible(slotPools(actor)).some(pool => pool.value > 0)
  };
}

export function actionLabel(row) {
  if (row.check) return '原生掷骰';
  if (row.pool) return row.recharge ? '资源池 · 可掷再充能' : '资源池';
  if (row.attackReplacement) return '替换一次攻击';
  if (row.multipleCosts) return '依所选活动';
  const economy = row.rawKind ?? row.kind;
  const names = periods[economy] ? (row.activationValue ?? 1) + ' ' + periods[economy]
    : categories[economy] ?? (economy === 'crew' ? '船员动作' : '未知');
  return names;
}

export function makeRows(actor, layout = {}, das) {
  const pinned = new Set(layout.pinned ?? []);
  const linked = new Set(layout.attackLinked ?? []);
  const order = new Map((layout.order ?? []).map((id, index) => [id, index]));
  return values(actor.items).filter(item => item.id && nativeItemVisible(item, actor)).flatMap(item => {
    const managed = dasAttackRule(das, item);
    const group = groupFor(item) ?? ((managed || linked.has(item.id)) ? editableGroupFor(item) : null);
    if (!group) return [];
    const spell = group === 'Spells', level = spell ? spellLevel(item) : null;
    const activities = manualActivities(item);
    const types = activationTypes(item);
    const distinct = [...new Set(types.map(type => type.startsWith('reaction') ? 'reaction' : type))];
    const rawKind = distinct.length > 1 ? 'special' : distinct.find(type => economies.includes(type)) ?? 'other';
    const kind = ['action', 'bonus', 'reaction', 'none', 'other'].includes(rawKind) ? rawKind : 'special';
    const triggers = [...new Set(activities.map(a => a.activation?.condition).filter(Boolean))];
    const activationValue = activities.find(a => a.activation?.type === rawKind)?.activation?.value;
    return {
      item, id: item.id, name: String(item.name ?? ''), group, spell, level, types, rawKind, kind, triggers,
      activationValue, multipleCosts: distinct.length > 1, uses: usesLabel(item),
      ammunition: ammunitionCount(item, actor), ...spellFlags(item),
      prepared: !spell || spellPreparedForHUD(item, actor),
      ...(spell ? spellDetails(item, actor, activities, level) : {}),
      pinned: pinned.has(item.id), linked: Boolean(managed) || linked.has(item.id), managed,
      timing: layout.attackTiming?.[item.id] ?? '',
      active: hasActiveUse(item), activities
    };
  }).sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity)
    || a.name.localeCompare(b.name, 'zh-CN') || a.id.localeCompare(b.id));
}

export function filterRows(rows, {
  tab = 'all', mode = 'type', query = '', level = 'all', prepared = 'ready',
  ritual = false, concentration = false, pinned = false, source = 'all', school = 'all', time = 'all'
} = {}) {
  const q = query.trim().toLocaleLowerCase();
  return rows.filter(row => {
    if (pinned && !row.pinned) return false;
    if (q && ![row.name, row.source, row.casting, row.schoolLabel].some(value => value?.toLocaleLowerCase().includes(q))) return false;
    if (tab === 'linked' && !row.linked) return false;
    if (tab !== 'all' && tab !== 'linked') {
      if (mode === 'economy') {
        if (tab === 'other' ? row.types?.some(t => economies.includes(t)) : !row.types?.includes(tab)) return false;
      } else if (row.group !== tab) return false;
    }
    if (!row.spell) return true;
    if (level !== 'all' && row.level !== Number(level)) return false;
    if (prepared === 'ready' && !row.prepared) return false;
    if (prepared === 'unprepared' && row.prepared) return false;
    if (ritual && !row.ritual) return false;
    if (concentration && !row.concentration) return false;
    if (school !== 'all' && school !== row.school) return false;
    if (time !== 'all' && !row.castingTimes?.includes(time)) return false;
    return source === 'all' || (source === 'free' ? row.free : row.method === source);
  });
}

const resourceLabels = { legact: '传奇动作', legres: '传奇抗性', lair: '巢穴动作' };

export function resourceRows(actor, rows, { includeAllItems = false } = {}) {
  const pools = new Map();
  const consumers = new Map();
  const add = (key, name, uses, img, recharge, sourceGroup = null) => {
    const count = useCount(uses);
    if (count) pools.set(key, { id: 'pool:' + key, name, kind: 'other', pool: true, img,
      uses: `${count.remaining ?? '?'}/${count.max} 次`, count, recharge, sourceGroup });
  };
  const items = values(actor.items).filter(item => nativeItemVisible(item, actor));
  const owned = new Map(items.map(item => [item.id, item]));
  const findResource = target => {
    if (owned.has(target)) return owned.get(target);
    const candidates = actor.sourcedItems?.get?.(target) ?? actor.identifiedItems?.get?.(target);
    const item = candidates?.first?.() ?? values(candidates)[0];
    return owned.get(item?.id);
  };
  const itemRecharge = item => canRecharge(item.system?.uses) ? { item: item.id } : undefined;
  const addItem = item => add(item.id, item.name, item.system?.uses, item.img, itemRecharge(item), editableGroupFor(item));
  for (const item of items.filter(item => includeAllItems || item.type === 'feat')) {
    addItem(item);
  }
  for (const [key, resource] of Object.entries(actor.system?.resources ?? {})) {
    if (!resource || Number(resource.max) <= 0 || !resource.max) continue;
    add('resources.' + key, resource.label || resourceLabels[key] || key, resource);
  }
  for (const row of rows) {
    if (row.spell && !includeAllItems) continue;
    const keys = new Set();
    for (const activity of row.activities) {
      for (const target of values(activity.consumption?.targets)) {
        if (target.type === 'itemUses') {
          const resource = target.target ? findResource(target.target) : row.item;
          if (!resource) continue;
          addItem(resource);
          keys.add(resource.id);
        }
        if (target.type === 'activityUses') {
          const key = row.id + ':' + activity.id;
          const recharge = canRecharge(activity.uses) ? { item: row.id, activity: activity.id } : undefined;
          add(key, activity.name || row.name, activity.uses, row.item.img, recharge, editableGroupFor(row.item));
          keys.add(key);
        }
        if (target.type === 'attribute' && target.target) keys.add(target.target.replace(/\.value$/, ''));
      }
      if (['legendary', 'mythic'].includes(activity.activation?.type)) keys.add('resources.legact');
    }
    if (row.active && (row.uses || keys.size)) consumers.set(row.id, { ...row, resourceKeys: [...keys] });
  }
  const actions = [...consumers.values()].map(row => {
    const sources = row.resourceKeys.flatMap(key => pools.has(key) ? [pools.get(key)] : []);
    const primary = row.uses ? pools.get(row.id) : sources.length === 1 ? sources[0] : null;
    return {
      ...row,
      resourceCount: row.uses || (sources.length === 1 ? sources[0].uses : ''),
      resourceRecharge: primary?.recharge,
      resourceLabels: sources.filter(pool => pool.id !== 'pool:' + row.id || !row.uses)
        .map(pool => pool.name + ' ' + pool.uses)
    };
  });
  return { pools: [...pools.values()], actions };
}

export function workspaceRows(actor, layout, localize, das) {
  const items = makeRows(actor, layout, das);
  const unarmed = unarmedActivity(actor);
  const weapon = {
    id: 'unarmed', name: '徒手打击', kind: 'action', utility: 'unarmed',
    guidance: '可从原生装备 2024 规则合集中添加「徒手打击」，或由 GM 裁定。',
    item: unarmed?.item
  };
  const weapons = items.filter(row => row.group === 'Weapons' && row.id !== unarmed?.item.id);
  const resources = resourceRows(actor, items);
  const groups = {
    Favorites: items.filter(row => row.pinned),
    Weapons: [...weapons, weapon],
    Spells: items.filter(row => row.spell).sort((a, b) => a.level - b.level
      || a.name.localeCompare(b.name, 'zh-CN') || a.id.localeCompare(b.id)),
    Features: items.filter(row => row.group === 'Features' && (row.active || row.linked)),
    Resources: resources.actions,
    Utility: utilityRows(),
    Checks: checkRows(actor, globalThis.CONFIG?.DND5E, localize),
    Items: items.filter(row => row.group === 'Items'),
    linked: items.filter(row => row.linked)
  };
  const searchable = [...new Map(tabs.flatMap(tab => groups[tab]).map(row => [row.id, row])).values()];
  const economy = Object.fromEntries(economyTabs.map(kind => [kind, searchable.filter(row => row.kind === kind)]));
  return { items, searchable, economy, groups, resourcePools: resources.pools };
}
