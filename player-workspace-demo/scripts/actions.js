import { dasAttackRule, dasRitual, dasStatus } from './das.js';
import { canUseActor, magicUseBlocked, manualActivities, nativeItemVisible, spellPreparedForHUD, values } from './model.js';

function requireOwner(actor, user) {
  if (!canUseActor(actor, user)) throw new Error('请先选择你拥有权限的角色，再使用此控件。');
}

export function resolveOwnedItem(actor, itemId, user) {
  requireOwner(actor, user);
  const item = actor.items?.get?.(itemId) ?? values(actor.items).find(i => i.id === itemId);
  if (!item || !nativeItemVisible(item, actor)) throw new Error('此物品已不属于当前角色，请重新选择。');
  return item;
}

export async function useOwnedItem(actor, itemId, user, event, activityId = null, { withoutDas = false } = {}) {
  const item = resolveOwnedItem(actor, itemId, user);
  if (item.canUse === false || item.isHidden === true || magicUseBlocked(item)) {
    throw new Error('此物品当前无法使用，请查看角色卡中的状态。');
  }
  const { api } = dasStatus();
  const managed = dasAttackRule(api, item);
  if (managed && !(managed.full && managed.phase === 'replace' && activityId && activityId === managed.activityId && !withoutDas)) {
    throw new Error('该附加能力由 DAS 在攻击流程中处理。请从原生攻击结算或由 GM 裁定。');
  }
  const launch = subject => {
    if (!withoutDas || !api) return subject.use({ event });
    if (typeof api.vanilla?.use !== 'function') throw new Error('当前 DAS 缺少原生使用接口，请由 GM 裁定。');
    return api.vanilla.use(subject, { event });
  };
  // Resolve from the current actor every time; never accept arbitrary dropped UUIDs.
  const activities = manualActivities(item);
  if (item.type === 'spell' && !spellPreparedForHUD(item, actor)) {
    const activity = activityId && activities.find(entry => entry.id === activityId);
    if (!activity || dasRitual(api, activity) !== 'ritual') {
      throw new Error('此法术未准备，请通过原生人物卡核对仪式或特殊施法资格。');
    }
  }
  if (!activityId && activities.length === 1 && values(item.system?.activities).some(a => a.canUse !== false && a !== activities[0])) {
    activityId = activities[0].id;
  }
  if (activityId) {
    const activity = activities.find(a => a.id === activityId);
    if (typeof activity?.use !== 'function') throw new Error('系统无法使用此活动。');
    return launch(activity);
  }
  if (!activities.length && values(item.system?.activities).length) {
    throw new Error('此物品没有可手动执行的活动，请由 GM 裁定。');
  }
  if (typeof item.use !== 'function') throw new Error('此物品没有可用的系统使用流程，请从角色卡操作。');
  // D&D5e Item5e.use selects activities, opens dialogs, consumes resources,
  // handles concentration/templates and creates chat cards. Do not duplicate it.
  return launch(item);
}

export function canRecharge(uses) {
  return typeof uses?.rollRecharge === 'function' && Number(uses.value) < 1
    && values(uses.recovery).some(entry => entry.period === 'recharge');
}

export function rechargeOwned(actor, itemId, activityId, user, event) {
  const item = resolveOwnedItem(actor, itemId, user);
  const uses = activityId ? manualActivities(item).find(activity => activity.id === activityId)?.uses : item.system?.uses;
  if (!canRecharge(uses)) throw new Error('当前资源没有可执行的再充能流程。');
  return uses.rollRecharge({ apply: true, event });
}

export async function restActor(actor, kind, user) {
  requireOwner(actor, user);
  if (!['short', 'long'].includes(kind)) throw new Error('不支持此休息类型。');
  const method = kind === 'short' ? 'shortRest' : 'longRest';
  if (typeof actor[method] !== 'function') throw new Error('此角色不支持休息操作。');
  return actor[method](); // Keep the system's confirmation and resource recovery.
}

export function canEndTurn(actor, token, user, combat) {
  if (!combat?.started || !combat.combatant || !canUseActor(actor, user)) return false;
  const turn = combat.combatant;
  return turn.actor?.uuid === actor.uuid && (!token || turn.tokenId === token.id)
    && (user.isGM || turn.isOwner === true);
}

export async function endTurn(actor, token, user, combat) {
  if (!canEndTurn(actor, token, user, combat) || typeof combat.nextTurn !== 'function') {
    throw new Error('只有当前回合角色的拥有者或 GM 能从此角色界面结束回合。');
  }
  return combat.nextTurn();
}
