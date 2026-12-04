import { values } from './model.js';

const types = { usage: '使用', attack: '攻击', damage: '伤害', save: '豁免', healing: '治疗', recharge: '充能' };
const readable = message => message.isContentVisible === true && message.visible !== false;
const sameActor = (message, actor, tokenId, sceneId) => message.speaker?.actor === actor.id
  && (!tokenId || (message.speaker?.token === tokenId && message.speaker?.scene === sceneId));

export function actorWorkflows(messages, actor, token, sceneId) {
  const visible = values(messages).filter(message => readable(message) && types[message.type]);
  const belongs = message => sameActor(message, actor, token?.id, sceneId);
  const groups = new Map();
  for (const message of visible.filter(belongs).slice(-40)) {
    const origin = originId(message);
    if (origin) continue;
    groups.set(message.id, { id: message.id, message, entries: [] });
  }
  // Follow native message references, including older records with an
  // originatingMessage flag. Ungrouped messages keep their own ID.
  for (const message of visible) {
    const group = groups.get(originId(message));
    if (group) group.entries.push(message);
  }
  return [...groups.values()].slice(-12).reverse();
}

function originId(message) {
  const origin = message.getOriginatingMessage?.() ?? message.system?.origin;
  const id = typeof origin === 'string' ? origin : origin?.id;
  return id !== message.id ? id : undefined;
}

export function logLabel(message) {
  const name = message.system?.item?.name ?? message.title;
  return name || types[message.type];
}

export function logSummary(group) {
  const counts = new Map();
  for (const entry of group.entries) counts.set(entry.type, (counts.get(entry.type) ?? 0) + 1);
  return [...counts].map(([type, count]) => types[type] + ' ×' + count).join(' · ');
}

export function attackChoices(messages, actor, tokenUuid, sceneId, tokenId) {
  return values(messages).filter(message => {
    if (!readable(message) || message.type !== 'attack') return false;
    if (sameActor(message, actor, tokenId, sceneId)) return true;
    return values(message.system?.targets).some(target => tokenUuid ? target.token === tokenUuid : target.actor === actor.uuid);
  }).slice(-12).reverse();
}
