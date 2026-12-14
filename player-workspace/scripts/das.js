import { canUseActor, manualActivities, nativeItemVisible, values } from './model.js';

export const DAS_ID = 'dnd5e-combat';
const gmBasics = new Set(['dash', 'disengage', 'dodge']);
const assistedBasics = new Set(['hide', 'search', 'help', 'ready', 'grapple']);

export function dasStatus(game = globalThis.game) {
  const module = game?.modules?.get(DAS_ID);
  if (!module?.active) return { api: null, label: 'dnd5e 原生' };
  if (game.modules.get('midi-qol')?.active) return { api: null, label: 'DAS 待机 · Midi-QOL 已启用' };
  const api = module.api;
  if (api?.active !== true || !api.ui) return { api: null, label: 'DAS 接口未就绪' };
  const level = read(api, 'level');
  const name = { full: '完整', assisted: '辅助', essentials: '基础' }[level];
  return { api, label: name ? 'DAS · ' + name : 'DAS' };
}

// These are optional read-only UI contracts. An absent or incompatible method
// leaves the relevant UI on the native path and never retries an action.
function read(surface, method, ...args) {
  try { return surface?.[method]?.(...args); }
  catch { return undefined; }
}

function subjectCombatant(actor, token, combat) {
  if (!actor || !combat?.started) return null;
  const matches = values(combat.combatants ?? combat.turns)
    .filter(entry => entry.actor?.uuid === actor.uuid);
  const exact = token ? matches.filter(entry => entry.tokenId === token.id) : matches;
  if (!exact.length || (!token && matches.length > 1)) return null;
  // DAS also selects the current entry first if one token has two initiatives.
  const chosen = exact.find(entry => entry.id === combat.combatant?.id) ?? exact[0];
  const sameToken = matches.every(entry => entry.tokenId === chosen.tokenId);
  return { chosen, sameToken };
}

export function dasCombatState(api, actor, token, game = globalThis.game) {
  if (!api || !canUseActor(actor, game?.user)) return {};
  const match = subjectCombatant(actor, token, game.combat);
  if (!match) return {};
  const budget = read(api.ui, 'budget', match.chosen);
  const movement = token && match.sameToken ? read(api.ui, 'movement', token) : undefined;
  return {
    budget: budget && typeof budget.action === 'boolean' ? budget : undefined,
    movement: Number.isFinite(movement?.left) ? movement : undefined,
    multiattack: match.sameToken ? read(api.ui, 'multiattackLeft', actor) : undefined
  };
}

export function dasPending(api, actor, token) {
  if (!api) return '';
  // The public targeting state is local to this client. While it is open, the
  // next canvas click belongs to DAS, even if the user has changed selection.
  if (read(api.ui, 'targeting')) return 'DAS 正在选择目标或区域。请在地图完成，或按 Esc 取消。';
  const waiting = read(api.ui, 'awaiting');
  if (Array.isArray(waiting) && waiting.some(entry =>
    entry.actor && entry.actor === actor?.uuid
    && (!entry.token || !token?.document?.uuid || entry.token === token.document.uuid))) {
    return 'DAS 正在等待该角色的结算选择。请先处理当前窗口。';
  }
  return '';
}

export function dasCell(api, activity) {
  const cell = read(api?.ui, 'cell', activity);
  if (!cell) return null;
  return { cost: cell.cost, issues: Array.isArray(cell.issues) ? cell.issues.filter(line => typeof line === 'string') : [] };
}

export function dasRitual(api, activity) {
  if (read(api, 'level') !== 'full') return null;
  const mode = read(api.ui, 'ritual', activity);
  return ['ritual', 'ask'].includes(mode) ? mode : null;
}

export function dasAttackRule(api, item) {
  if (!api || !['spell', 'feat'].includes(item?.type)) return null;
  const full = read(api, 'level') === 'full';
  let rule = read(api.content, 'of', item)?.entry;
  // DAS suppresses effective per-item content below full. The catalogue identifies
  // which items belong to that workflow so we can explain why it is unavailable.
  if (!rule && !full) {
    const id = read(api.content, 'identifierOf', item)?.id;
    const known = api.content?.shipped;
    if (id && known && Object.hasOwn(known, id)) rule = known[id];
  }
  if (!rule) return null;
  const ownAttack = phase => ({ phase, full });
  if (rule.commandStrike) return { phase: 'replace', full, activityId: rule.commandStrike.activity };
  if (rule.sneakAttack || rule.cunningStrikes || rule.cunningStrikeMax) return ownAttack('sneak');
  if (rule.smite || rule.hitRider || rule.sweep) return ownAttack('hit');
  if (rule.rollBonus?.on?.includes('attack')) return ownAttack('miss');
  if (rule.triggers?.some(trigger => ['isMissed', 'isHit'].includes(trigger.on)
    && trigger.do?.some(step => step.type === 'use'))) return ownAttack('reaction');
  return null;
}

export function dasBasicActivity(api, actor, kind) {
  if (!api) return null;
  const level = read(api, 'level');
  if (!gmBasics.has(kind) && (!assistedBasics.has(kind) || !['assisted', 'full'].includes(level))) return null;
  const key = kind === 'grapple' ? 'unarmed' : kind;
  for (const item of values(actor.items)) {
    if (item.getFlag?.(DAS_ID, 'basicAction') !== key || !nativeItemVisible(item, actor)) continue;
    const activity = manualActivities(item).find(entry => entry.type === (kind === 'grapple' ? 'save' : 'utility'));
    if (activity) return { item, activity };
  }
  return null;
}

export function dasCanTakeBasic(api, actor, token, kind, game = globalThis.game) {
  return typeof api?.basics?.take === 'function' && gmBasics.has(kind)
    && game?.user?.isGM && game.users?.activeGM?.isSelf === true
    && canUseActor(actor, game.user) && subjectCombatant(actor, token, game.combat)?.sameToken === true;
}
