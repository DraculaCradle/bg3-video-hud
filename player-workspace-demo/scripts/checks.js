import { canUseActor, manualActivities, nativeItemVisible, values } from './model.js';

const abilities = { str: '力量', dex: '敏捷', con: '体质', int: '智力', wis: '感知', cha: '魅力' };
const skills = {
  acr: '体操', ani: '驯兽', arc: '奥秘', ath: '运动', dec: '欺瞒', his: '历史',
  ins: '洞悉', itm: '威吓', inv: '调查', med: '医药', nat: '自然', prc: '察觉',
  prf: '表演', per: '游说', rel: '宗教', slt: '巧手', ste: '隐匿', sur: '生存'
};

const checks = {
  initiative: ['rollInitiativeDialog'],
  ability: ['rollAbilityCheck', 'ability'],
  save: ['rollSavingThrow', 'ability'],
  skill: ['rollSkill', 'skill'],
  tool: ['rollToolCheck', 'tool'],
  death: ['rollDeathSave']
};

export const signed = n => typeof n === 'number' && Number.isFinite(n) ? (n >= 0 ? '+' : '') + n : '—';

export function checkRows(actor, config = globalThis.CONFIG?.DND5E ?? {}, localize = key => key) {
  const system = actor.system ?? {};
  const rows = [];
  const add = (kind, key, name, modifier) => {
    if (typeof actor[checks[kind][0]] === 'function') {
      rows.push({ id: 'check:' + kind + ':' + key, kind: 'other', check: kind, key, name, modifier });
    }
  };
  if (system.attributes?.init) add('initiative', '', '先攻', system.attributes.init.total);
  for (const key of [...new Set([...Object.keys(skills), ...Object.keys(system.skills ?? {})])]) {
    const skill = system.skills?.[key];
    if (!skill || (!skills[key] && !config.skills?.[key])) continue;
    add('skill', key, skills[key] ?? localize(config.skills[key].label), skill.total);
  }
  for (const [key, ability] of Object.entries(system.abilities ?? {})) {
    if (!abilities[key] && !config.abilities?.[key]) continue;
    const name = abilities[key] ?? localize(config.abilities[key].label);
    add('ability', key, name + '检定', ability.check?.value ?? ability.mod);
    add('save', key, name + '豁免', ability.save?.value);
  }
  for (const [key, tool] of Object.entries(system.tools ?? {})) {
    const definition = config.tools?.[key] ?? config.vehicleTypes?.[key];
    if (definition) add('tool', key, tool.label || localize(definition.label) || key, tool.total);
  }
  if (system.attributes?.death) add('death', '', '死亡豁免');
  // Untrained but carried tools can still use the item's native ability chooser.
  for (const item of values(actor.items)) {
    if (item.type !== 'tool' || !nativeItemVisible(item, actor) || typeof item.rollToolCheck !== 'function') continue;
    const base = item.system?.baseItem;
    if (base && rows.some(row => row.check === 'tool' && row.key === base)) continue;
    rows.push({ id: 'tool-item:' + item.id, kind: 'other', check: 'toolItem', key: item.id, name: item.name, item });
  }
  return rows;
}

export function rollCheck(actor, user, row, mode) {
  if (!canUseActor(actor, user)) throw new Error('当前角色没有掷骰权限。');
  // Item5e.rollToolCheck only accepts an event in dnd5e 6.1.x. Keep its native
  // chooser so mode and ability can both be set for a carried tool.
  if (row.check === 'toolItem') {
    const item = values(actor.items).find(item => item.id === row.key && nativeItemVisible(item, actor));
    if (!item) throw new Error('工具已不在当前角色的库存中。');
    return item.rollToolCheck();
  }
  const [method, key] = checks[row.check];
  const config = key ? { [key]: row.key } : {};
  if (mode === 'advantage') config.advantage = true;
  if (mode === 'disadvantage') config.disadvantage = true;
  return actor[method](config, { configure: true });
}

const utility = [
  ['hide', '躲藏', '请 GM 确认掩护、视线和可否进行隐匿检定。'],
  ['search', '搜索', '请 GM 指定搜索目标和适用技能。'],
  ['grapple', '擒抱 / 推撞', '用徒手打击替换一次攻击。请确认触及、体型及目标，并按原生豁免或由 GM 裁定。'],
  ['dodge', '闪避', '请 GM 确认闪避条件和持续时间。'],
  ['dash', '疾走', '请 GM 确认本回合可增加的移动距离。'],
  ['disengage', '撤离', '请 GM 裁定此次移动是否引发借机攻击。'],
  ['help', '协助', '请告知 GM 协助的对象、检定或攻击目标。'],
  ['ready', '准备', '请声明可感知的触发条件及准备的动作或移动。'],
  ['utilize', '使用物件', '请告知 GM 要使用的物件以及预期效果。'],
  ['influence', '影响', '请描述意图，由 GM 决定态度和检定。'],
  ['study', '研究', '请描述研究对象，由 GM 指定适用检定。']
];

export function utilityRows() {
  return utility.map(([id, name, guidance]) => ({
    id: 'utility:' + id, name, guidance, kind: id === 'grapple' ? 'special' : 'action', utility: id, attackReplacement: id === 'grapple'
  }));
}

const unarmedOrigin = 'Compendium.dnd5e.equipment24.Item.phbUnarmedStrike';
export function unarmedActivity(actor, grapple = false) {
  for (const item of values(actor.items)) {
    if (item.type !== 'weapon' || !nativeItemVisible(item, actor)) continue;
    const activities = manualActivities(item);
    const unarmed = activities.find(activity => activity.type === 'attack'
      && activity.attack?.type?.classification === 'unarmed');
    if (!grapple && unarmed) return { item, activity: unarmed };
    const source = item._stats?.compendiumSource ?? item.flags?.core?.sourceId;
    const save = activities.find(activity => activity.id === 'Z288a0QXgaNbdZmP' && activity.type === 'save');
    if (grapple && source === unarmedOrigin && save) return { item, activity: save };
  }
  return null;
}
