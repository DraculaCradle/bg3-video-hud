import { attackTimings, slotPools } from './model.js';
import { logLabel, logSummary } from './combat-log.js';
import { signed } from './checks.js';
import { actionLabel, categories, filterRows } from './view-model.js';
import { append, button, el, field, formatDistance, health, icon, image, plainText, section, stat } from './ui.js';

export const sheetTabs = {
  combat: ['战斗', 'crosshairs'], features: ['特性', 'gem'], spells: ['法术', 'wand-magic-sparkles'],
  inventory: ['库存', 'briefcase'], notes: ['笔记', 'feather']
};

const spellLevels = [['all', '全部环位'], ...Array.from({ length: 10 }, (_, i) => [String(i), i ? i + ' 环' : '戏法'])];
const spellSources = [
  ['all', '全部来源'], ['spell', '普通法术位'], ['pact', '契约法术位'], ['linked', '物品 / 能力'],
  ['free', '无需消耗法术位'], ['cantrip', '戏法']
];
const spellSchools = [['all', '全部学派'], ['abj', '防护系'], ['con', '咒法系'], ['div', '预言系'],
  ['enc', '惑控系'], ['evo', '塑能系'], ['ill', '幻术系'], ['nec', '死灵系'], ['trs', '变化系']];
const castingTimes = [['all', '全部时间'], ['action', '动作'], ['bonus', '附赠动作'], ['reaction', '反应'],
  ['none', '无额外动作'], ['minute', '分钟'], ['hour', '小时'], ['day', '天'], ['special', '特殊']];

export function spellFilters(filters, set, prefix = '') {
  const { level, prepared, ritual, concentration, source, school, time } = filters;
  return append(el('div', 'pw-spell-filters'),
    field('环位', spellLevels, level, value => set('level', value), prefix + '环位'),
    field('准备', [['all', '全部'], ['ready', '已准备 / 可用'], ['unprepared', '未准备']], prepared, value => set('prepared', value), prefix + '准备'),
    field('来源', spellSources, source, value => set('source', value), prefix + '来源'),
    field('施法时间', castingTimes, time, value => set('time', value), prefix + '施法时间'),
    field('学派', spellSchools, school, value => set('school', value), prefix + '学派'),
    button('仪式', () => set('ritual', !ritual), { pressed: ritual, key: prefix + 'ritual' }),
    button('专注', () => set('concentration', !concentration), { pressed: concentration, key: prefix + 'concentration' }));
}

function facts(row) {
  if (row.check) return Number.isFinite(row.modifier) ? signed(row.modifier) : '原生掷骰';
  if (!row.spell) return [actionLabel(row), row.uses, row.resourceLabels?.join('、')].filter(Boolean).join(' · ');
  return [
    row.level ? row.level + ' 环' : '戏法', actionLabel(row), row.casting, row.source,
    row.ritual && '仪式', row.concentration && '专注', !row.prepared && '未准备',
    row.noSlot && '可用法术位不足', row.uses
  ].filter(Boolean).join(' · ');
}

export function rowList(rows, use, star, context = 'list', reorder, details) {
  const list = el('div', 'pw-list');
  if (!rows.length) list.append(el('p', 'pw-empty', '没有匹配项目'));
  for (const row of rows) {
    const hasItem = row.item && !row.pool && !row.utility && !row.inventory && !row.check;
    const go = button('', event => use(row, event), { className: 'pw-list-main', key: context + ':' + row.id });
    const text = append(el('span', 'pw-list-name'), el('strong', '', row.name), el('small', '', facts(row)));
    const art = row.item?.img ?? row.img;
    if (art) go.prepend(image(art, 'pw-list-art'));
    else go.prepend(icon(row.pool ? 'hourglass-half' : row.check ? 'dice-d20' : 'compass', 'pw-list-art'));
    go.append(text);
    go.setAttribute('aria-label', row.name);
    go.removeAttribute('title');
    details?.(go, row);
    const line = append(el('div', 'pw-list-row'), go);
    if (hasItem) {
      line.append(button(row.pinned ? '取消收藏 ' + row.name : '收藏 ' + row.name, () => star(row), {
        iconName: 'star', iconOnly: true, pressed: row.pinned, className: 'pw-star', key: context + ':star:' + row.id
      }));
    }
    if (row.pinned && reorder) {
      line.append(button('上移 ' + row.name, () => reorder(row.id, -1), {
        iconName: 'chevron-up', iconOnly: true, key: context + ':up:' + row.id
      }), button('下移 ' + row.name, () => reorder(row.id, 1), {
        iconName: 'chevron-down', iconOnly: true, key: context + ':down:' + row.id
      }));
    }
    list.append(line);
  }
  return list;
}

function spellSlots(actor) {
  const grid = el('div', 'pw-slot-grid');
  for (const pool of slotPools(actor)) {
    const node = stat(pool.label, (pool.value ?? '—') + '/' + (pool.max ?? '—'), pool.key === 'pact' ? 'pw-pact' : '');
    node.dataset.slot = pool.key;
    grid.append(node);
  }
  return section('法术位', grid.children.length ? grid : el('p', 'pw-empty', '无可显示法术位'));
}

function checksSection(rows, mode, setMode, use) {
  const checks = section('检定与豁免',
    field('骰式', [['normal', '正常'], ['advantage', '优势'], ['disadvantage', '劣势']], mode, setMode, 'sheet-roll'));
  const groups = {
    ability: '属性检定', save: '属性豁免', skill: '技能检定', tool: '工具检定',
    toolItem: '携带的工具', death: '死亡豁免'
  };
  for (const [kind, label] of Object.entries(groups)) {
    const tiles = rows.filter(row => row.check === kind);
    if (!tiles.length) continue;
    const grid = el('div', 'pw-check-grid');
    for (const row of tiles) {
      const node = button(row.name, event => use(row, event), { className: 'pw-roll', key: 'sheet:' + row.id });
      node.append(el('b', '', signed(row.modifier)));
      grid.append(node);
    }
    append(checks, el('h4', '', label), grid);
  }
  const initiative = rows.find(row => row.check === 'initiative');
  if (initiative) checks.append(button('掷先攻', event => use(initiative, event), {
    key: 'sheet:initiative', iconName: 'dice-d20'
  }));
  return checks;
}

export function combatHistory(log, openChat, key = 'chat') {
  if (!log.length) return el('p', 'pw-empty', '本角色暂无可显示的战斗记录');
  return append(el('div', 'pw-list'), ...log.map(workflow => {
    const action = button(logLabel(workflow.message) || '查看记录', () => openChat(workflow.id), {
      className: 'pw-log-open', key: key + ':' + workflow.id, iconName: 'comment-dots'
    });
    const summary = logSummary(workflow);
    return append(action, summary && el('small', '', summary));
  }));
}

function combatPage(data) {
  const { actor, groups, conditions, rollMode, setRollMode, handle, star, log, openChat, speed, rest, automation } = data;
  const attributes = actor.system?.attributes ?? {};
  const status = el('div', 'pw-sheet-status');
  for (const entry of conditions) status.append(append(el('span', 'pw-tag'),
    entry.img && image(entry.img, 'pw-status-img'), el('span', '', entry.name)));
  const movement = automation?.movement;
  const attacks = automation?.budget?.attacks;
  const multi = automation?.multiattack?.names;
  const stats = append(el('div', 'pw-stat-grid'),
    append(el('div', 'pw-stat pw-sheet-hp'), el('span', '', '生命值'), health(actor)),
    stat('护甲等级', attributes.ac?.value), stat('先攻', signed(attributes.init?.total)),
    stat('速度', speed), stat('剩余移动', movement ? formatDistance(movement.left) + ' / ' + formatDistance(movement.allowance) + ' ' + (movement.units ?? '') : '查阅原生测距'),
    stat('灵感', attributes.inspiration == null ? '—' : attributes.inspiration ? '有' : '无'),
    stat('法术攻击', signed(attributes.spell?.attack)), stat('豁免 DC', attributes.spell?.dc)
  );
  const attackRows = [...groups.Weapons, ...groups.Features.filter(row => row.activities.some(a => a.type === 'attack'))];
  const limited = groups.Resources.filter(row => row.pool);
  const pools = el('div', 'pw-slot-grid');
  for (const row of limited) pools.append(stat(row.name, row.uses));
  const defs = globalThis.CONFIG?.DND5E?.damageTypes ?? {};
  const defenses = { dr: '抗性', di: '免疫', dv: '易伤', ci: '状态免疫' };
  const traits = el('div', 'pw-slot-grid');
  for (const [key, label] of Object.entries(defenses)) {
    const trait = actor.system?.traits?.[key];
    if (!trait) continue;
    const list = [...(trait.value ?? [])].map(type => defs[type]?.label ?? type);
    if (trait.custom) list.push(trait.custom);
    if (list.length) traits.append(stat(label, list.join('、')));
  }
  return [
    stats, status.children.length && status, traits.children.length && section('防御', traits), spellSlots(actor),
    section('有限资源', pools.children.length ? pools : el('p', 'pw-empty', '无独立资源池'),
      append(el('div', 'pw-rest'),
        typeof actor.shortRest === 'function' && button('短休', () => rest('short'), { key: 'rest:short' }),
        typeof actor.longRest === 'function' && button('长休', () => rest('long'), { key: 'rest:long' }))),
    section('攻击', attacks && stat('DAS 剩余攻击次数', attacks.left + ' / ' + attacks.granted),
      multi?.length && el('p', 'pw-muted', 'DAS 多重攻击待用：' + multi.join('、')),
      rowList(attackRows, handle, star, 'sheet-attacks')),
    checksSection(groups.Checks, rollMode, setRollMode, handle),
    section('战斗记录', combatHistory(log, openChat))
  ];
}

export function sheetBody(tab, data) {
  const { actor, groups, inventory, handle, star, query, filters, search, setFilter, openNative } = data;
  switch (tab) {
    case 'combat': return combatPage(data);
    case 'features': return [
      section('可用特性', rowList(groups.Features, handle, star, 'sheet-features')),
      section('攻击附加', rowList(groups.linked, handle, star, 'sheet-linked'))
    ];
    case 'spells': return [
      spellSlots(actor), search('sheet-search'), spellFilters(filters, setFilter, 'sheet:'),
      rowList(filterRows(groups.Spells, { ...filters, query }), handle, star, 'sheet-spells')
    ];
    case 'inventory': return [rowList(inventory.map(item => {
      const active = data.items.find(row => row.id === item.id);
      return active ?? { id: item.id, item, name: item.name, inventory: true, kind: 'other' };
    }), handle, star, 'sheet-inventory')];
    case 'notes': {
      const details = actor.system?.details ?? {};
      const content = [['履历', details.biography?.value], ['公开简介', details.biography?.public],
        ['私人笔记', details.notes]].map(([title, text]) => [title, plainText(text)])
        .filter(([, text]) => text);
      return [
        ...content.map(([title, text]) => section(title, el('p', 'pw-note', text))),
        !content.length && el('p', 'pw-empty', '暂无笔记'),
        button('在原生人物卡编辑', openNative, { key: 'edit-note', iconName: 'arrow-up-right-from-square' })
      ];
    }
  }
}

export function attackPreview(row, attacks, targets, selection, update, confirm, openChat, close, { dasActive, description, isGM }) {
  const node = el('section', 'pw-popup pw-attack-preview');
  node.setAttribute('aria-label', '攻击附加');
  const timings = row.timing ? attackTimings[row.timing] : '';
  const triggers = row.item?.system?.identified === false && !isGM ? []
    : row.triggers.map(html => plainText(html, { secrets: isGM }));
  const trigger = [timings, ...triggers].filter(Boolean).join(' · ');
  const readableAttacks = attacks.map(message => [
    message.id, (logLabel(message) || '攻击') + ' · ' + message.id.slice(-6)
  ]);
  const managed = row.managed;
  const phases = { sneak: '符合条件的攻击命中后', hit: '攻击命中后', miss: '攻击未命中时',
    reaction: '遭到攻击时，按能力触发', replace: '替换一次攻击' };
  append(node, el('h2', '', row.name),
    el('p', '', actionLabel(row) + ' · ' + (trigger || phases[managed?.phase] || '请按能力文字确认触发时机')),
    description && el('p', 'pw-detail-description', description),
    field('攻击上下文', [['', '由 GM 裁定 / 手动声明'], ...readableAttacks], selection.attack,
      value => update('attack', value), 'context-attack'),
    field('目标', [['', '由 GM 裁定 / 未选中'], ...targets], targets.some(([id]) => id === selection.target) ? selection.target : '',
      value => update('target', value), 'context-target'));
  const actions = el('div', 'pw-panel-actions');
  if (managed) {
    const replace = managed.full && managed.phase === 'replace' && row.activities.some(a => a.id === managed.activityId);
    node.append(el('p', 'pw-muted', !managed.full ? '此能力需要 DAS 完整档位。当前由 GM 裁定。'
      : replace ? '启动后由 DAS 选择目标并处理攻击替换与资源。'
        : '由 DAS 按实际攻击和目标处理触发。在 DAS 的反应、命中或伤害窗口中选择，已结算的攻击可在原生聊天查阅。'));
    if (replace) actions.append(button('由 DAS 发起攻击替换', event => confirm(event, managed.activityId), {
      key: 'linked-confirm', className: 'pw-primary'
    }));
    if (readableAttacks.some(([id]) => id === selection.attack)) {
      actions.append(button('查看原生攻击记录', () => openChat(selection.attack), { key: 'linked-record' }));
    }
  } else {
    node.append(el('p', 'pw-muted', dasActive
      ? '此能力没有可用的 DAS 攻击规则。经 GM 确认后，可以通过 DAS 的原生模式独立使用。'
      : '上下文供核对。请与 GM 确认次数、资源替代与触发资格。此入口独立发起原生活动，既有攻击由原生聊天卡或 GM 结算。'));
    if (!row.activities.length || row.prepared === false) node.append(el('p', '', '此能力暂无可执行的原生活动，请由 GM 裁定。'));
    else for (const [index, activity] of row.activities.entries()) {
      actions.append(button(row.activities.length > 1 ? activity.name || '原生活动 ' + (index + 1) : '手动调用原生活动',
        event => confirm(event, row.activities.length > 1 ? activity.id : undefined),
        { className: 'pw-primary', key: index ? 'linked:' + activity.id : 'linked-confirm' }));
    }
  }
  actions.append(button('取消', close, { key: 'linked-cancel' }));
  node.append(actions);
  return node;
}
