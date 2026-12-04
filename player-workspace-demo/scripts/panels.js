import { attackTimings } from './model.js';
import { logLabel, logSummary } from './combat-log.js';
import { signed } from './checks.js';
import { actionLabel, spellSchools } from './view-model.js';
import { actionRange } from './action-preview.js';
import { append, button, el, field, icon, image, plainText } from './ui.js';

const spellLevels = [['all', '全部'], ...Array.from({ length: 10 }, (_, i) => [String(i), i ? i + '环' : '戏法'])];
const spellSources = [
  ['all', '全部来源'], ['spell', '普通法术位'], ['pact', '契约法术位'], ['linked', '物品 / 能力'],
  ['free', '无需消耗法术位'], ['cantrip', '戏法']
];
const castingTimes = [['all', '全部时间'], ['action', '动作'], ['bonus', '附赠动作'], ['reaction', '反应'],
  ['none', '无额外动作'], ['minute', '分钟'], ['hour', '小时'], ['day', '天'], ['special', '特殊']];

export function spellFilters(filters, set, expanded, toggle) {
  const { level, prepared, ritual, concentration, source, school, time, pinned } = filters;
  const levels = el('div', 'pw-filter-pills');
  levels.setAttribute('role', 'group');
  levels.setAttribute('aria-label', '法术环位');
  for (const [value, label] of spellLevels) {
    levels.append(button(label, () => set('level', value), { pressed: level === value, key: 'level:' + value }));
  }
  const tags = el('div', 'pw-filter-pills pw-filter-tags');
  append(tags, button('已准备', () => set('prepared', prepared === 'ready' ? 'all' : 'ready'),
    { pressed: prepared === 'ready', key: 'prepared' }),
  button('仪式', () => set('ritual', !ritual), { pressed: ritual, key: 'ritual' }),
  button('专注', () => set('concentration', !concentration), { pressed: concentration, key: 'concentration' }),
  button('收藏', () => set('pinned', !pinned), { pressed: pinned, key: 'pinned', iconName: 'star' }));
  const more = button('更多筛选', toggle, { iconName: 'sliders', key: 'spell-filters' });
  more.setAttribute('aria-expanded', String(expanded));
  const active = prepared === 'unprepared' || [source, school, time].some(value => value !== 'all');
  if (active) more.classList.add('pw-filter-active');
  return append(el('div', 'pw-spell-filters'),
    levels, append(tags, more), expanded && append(el('div', 'pw-advanced-filters'),
      field('准备', [['all', '全部'], ['ready', '已准备 / 可用'], ['unprepared', '未准备']], prepared, value => set('prepared', value)),
      field('来源', spellSources, source, value => set('source', value)),
      field('施法时间', castingTimes, time, value => set('time', value)),
      field('学派', [['all', '全部学派'], ...Object.entries(spellSchools)], school, value => set('school', value))));
}

function facts(row) {
  if (row.check) return Number.isFinite(row.modifier) ? signed(row.modifier) : '原生掷骰';
  if (!row.spell) return [actionLabel(row), row.uses, row.resourceLabels?.join('、')].filter(Boolean).join(' · ');
  const range = actionRange(row);
  return [
    actionLabel(row), row.schoolLabel, range && '射程 ' + range, row.source || row.casting,
    !row.prepared && '未准备',
    row.noSlot && '可用法术位不足', row.uses
  ].filter(Boolean).join(' · ');
}

export function rowList(rows, use, star, context = 'list', reorder, details) {
  const list = el('div', 'pw-list');
  if (!rows.length) list.append(el('p', 'pw-empty', '没有匹配项目'));
  for (const row of rows) {
    const hasItem = row.item && !row.pool && !row.utility && !row.check;
    const go = button('', event => use(row, event), { className: 'pw-list-main', key: context + ':' + row.id });
    const title = append(el('span', 'pw-list-title'), el('strong', '', row.name),
      row.spell && el('span', 'pw-level-tag', row.level ? row.level + ' 环' : '戏法'),
      row.spell && row.concentration && el('span', 'pw-level-tag pw-concentration-tag', '专注'),
      row.spell && row.ritual && el('span', 'pw-level-tag', '仪式'));
    const text = append(el('span', 'pw-list-name'), title, el('small', '', facts(row)));
    const art = row.item?.img ?? row.img;
    if (art) go.prepend(image(art, 'pw-list-art'));
    else go.prepend(icon(row.pool ? 'hourglass-half' : row.check ? 'dice-d20' : 'compass', 'pw-list-art'));
    go.append(text);
    go.setAttribute('aria-label', row.name);
    go.removeAttribute('title');
    details?.(go, row);
    const line = append(el('div', 'pw-list-row'), go);
    if (row.spell && context === 'library') {
      const cast = button('施放', event => use(row, event), { className: 'pw-cast', key: 'cast:' + row.id });
      cast.setAttribute('aria-label', '施放 ' + row.name);
      line.append(cast);
    }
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

export function combatHistory(log, openChat, key) {
  if (!log.length) return el('p', 'pw-empty', '本角色暂无可显示的战斗记录');
  return append(el('div', 'pw-list'), ...log.map(workflow => {
    const action = button(logLabel(workflow.message) || '查看记录', () => openChat(workflow.id), {
      className: 'pw-log-open', key: key + ':' + workflow.id, iconName: 'comment-dots'
    });
    const summary = logSummary(workflow);
    return append(action, summary && el('small', '', summary));
  }));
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
