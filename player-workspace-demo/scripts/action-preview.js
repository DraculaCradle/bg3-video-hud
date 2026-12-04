import { signed } from './checks.js';
import { actionLabel, categories } from './view-model.js';
import { append, el, plainText } from './ui.js';

const commonIssues = [
  ['incapacitated', 'Incapacitated: no action, Bonus Action or Reaction can be taken.', '角色失能，当前无法行动'],
  ['incapacitatedCasting', 'Incapacitated: no spell can be cast nor long activity carried out (Ritual, casting time of 1 minute or more).', '角色失能，当前无法施法'],
  ['notYourTurn', 'It is not your turn.', '尚未轮到此角色'],
  ['noAction', 'You already used your action this turn.', '本回合动作已用'],
  ['noBonus', 'You already used your Bonus Action this turn.', '本回合附赠动作已用'],
  ['noReaction', 'You already used your Reaction.', '反应已用'],
  ['silenced', "Silenced: a spell with a Verbal component can't be cast.", '处于沉默，无法使用言语成分'],
  ['rage', "While raging, you can't cast spells.", '狂暴期间无法施法']
];
const unknownIssue = '当前条件不满足，请查看使用选项';

export function playerIssues(issues, localize = value => value) {
  if (!issues?.length) return [];
  const labels = new Set(issues.map(line => {
    const rule = commonIssues.find(([key, english]) => line === english
      || line === localize('DND5ECOMBAT.Souci.' + key));
    return rule?.[2] ?? unknownIssue;
  }));
  return [...labels];
}

export function visibleDescription(row, isGM = false) {
  const system = row.item?.system;
  if (!system) return row.guidance ?? '';
  const unidentified = system.identified === false && !isGM;
  const html = unidentified ? system.unidentified?.description : system.description?.value;
  return plainText(html, { secrets: isGM });
}

export function actionRange(row) {
  if (row.activities?.length > 1) return '';
  const activity = row.activities?.[0];
  return plainText(activity?.labels?.range || activity?.range?.labels?.html || row.item?.labels?.range, { secrets: false });
}

export function previewFacts(row, { isGM = false } = {}) {
  if (row.check) return Number.isFinite(row.modifier) ? ['调整值 ' + signed(row.modifier)] : [];
  if (row.item?.system?.identified === false && !isGM) return [];
  const activity = row.activities?.length === 1 ? row.activities[0] : undefined;
  const labels = activity?.labels ?? {};
  const damage = Array.isArray(labels.damages) ? labels.damages[0]?.label : null;
  const range = actionRange(row);
  const hit = plainText(labels.toHit == null ? '' : String(labels.toHit), { secrets: false });
  const damageLabel = plainText(damage, { secrets: false });
  return [
    row.spell && (row.level ? row.level + ' 环' : '戏法'),
    hit && '命中 ' + hit,
    damageLabel && '伤害 ' + damageLabel,
    range && '射程 ' + range,
    row.uses && '剩余 ' + row.uses,
    ...(row.resourceLabels ?? []),
    row.ritual && '仪式',
    row.concentration && '专注'
  ].filter(Boolean);
}

export function actionPreview(root, row, cell, { localize, isGM } = {}) {
  const panel = el('div', 'pw-action-tooltip');
  panel.id = root.id + '-action-tooltip';
  panel.setAttribute('role', 'tooltip');
  const kind = cell?.cost === 'free' ? 'none' : cell?.cost;
  const label = (kind && Object.hasOwn(categories, kind) && categories[kind]) || actionLabel(row);
  const issues = playerIssues(cell?.issues, localize);
  const reason = issues.find(line => line !== unknownIssue)
    ?? (row.spell && !row.prepared ? '法术未准备' : row.noSlot ? '可用法术位不足'
      : /^0\//.test(row.uses ?? '') ? '次数已用完' : issues[0]);
  const rich = row.spell && (isGM || row.item?.system?.identified !== false);
  const range = rich ? actionRange(row) : '';
  const text = rich ? visibleDescription(row, isGM).replace(/\s+/g, ' ') : '';
  const summary = text.length > 160 ? text.slice(0, 159).trimEnd() + '…' : text;
  const facts = [label, range && '射程 ' + range, row.schoolLabel && (localize?.(row.schoolLabel) ?? row.schoolLabel)].filter(Boolean);
  return append(panel, append(el('div', 'pw-preview-head'), el('strong', '', row.name),
    el('span', rich ? 'pw-level-tag' : 'pw-preview-type', rich ? (row.level ? row.level + ' 环' : '戏法') : label)),
    rich && el('p', 'pw-preview-facts', facts.join(' · ')),
    summary && el('p', 'pw-preview-summary', summary),
    reason && el('p', 'pw-availability', reason));
}

export function clearActionPreview(root) {
  const current = root.querySelector('.pw-action-tooltip');
  if (!current) return;
  root.querySelector('[aria-describedby="' + current.id + '"]')?.removeAttribute('aria-describedby');
  current.remove();
}

export function bindActionPreview(node, root, row, readCell, options) {
  const hide = () => {
    const current = root.querySelector('.pw-action-tooltip');
    if (current && node.getAttribute('aria-describedby') === current.id) clearActionPreview(root);
  };
  const show = () => {
    if (!node.isConnected) return;
    clearActionPreview(root);
    const preview = actionPreview(root, row, readCell(), options);
    root.append(preview);
    node.setAttribute('aria-describedby', preview.id);
    const anchor = node.getBoundingClientRect(), bounds = root.getBoundingClientRect();
    const { width, height } = preview.getBoundingClientRect();
    const left = anchor.left - bounds.left + (anchor.width - width) / 2;
    const above = anchor.top - bounds.top - height - 6;
    preview.style.left = Math.max(0, Math.min(bounds.width - width, left)) + 'px';
    const top = above >= 0 ? above : anchor.bottom - bounds.top + 6;
    preview.style.top = Math.max(0, Math.min(bounds.height - height, top)) + 'px';
  };
  node.onpointerenter = show;
  node.onpointerleave = hide;
  node.onfocus = () => { if (node.matches(':focus-visible')) show(); };
  node.onblur = hide;
  node.onpointerdown = hide;
}
