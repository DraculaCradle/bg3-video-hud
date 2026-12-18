const handlers = new Map();
function hook(name, handler, once = false) {
  const entries = handlers.get(name) ?? [];
  handlers.set(name, [...entries, { handler, once }]);
}
function emit(name, ...args) {
  const entries = handlers.get(name) ?? [];
  handlers.set(name, entries.filter(entry => !entry.once));
  for (const { handler } of entries) handler(...args);
}

const params = new URLSearchParams(location.search);
const dasMode = params.get('das');
const reportedUI = params.get('reported-ui') === '1';
const partyDesign = params.has('party-resources');
const unassignedGM = params.get('solo-gm') === '1';
const systemVersion = params.get('system') ?? '6.1.2';
const spellCount = Number(params.get('spells') ?? 120);
const flagsKey = 'player-workspace-fixture';
const calls = [];
const warnings = [];
const dialogs = [];
let held, dasTargeting, dasAwaiting = [];
let remainingMovement = 14;
const dasReady = () => ['full', 'assisted', 'essentials'].includes(dasMode);
function record(name, actor, item, activity) {
  calls.push({ name, actor: actor?.id, item: item?.id, activity: activity?.id });
  if (dasReady() && name === 'item.use' && item?.id === 'rapier') {
    setDasTargeting({ token: 'Scene.fixture.Token.mage-token', kind: 'target' });
  }
  if (held) return held.promise;
  return Promise.resolve(undefined);
}
const avatar = '/tests/fixture/portrait.webp';

function setDasTargeting(target) {
  dasTargeting = target;
  emit('dnd5e-combat.targeting', target);
}

await document.fonts.load('900 16px "Font Awesome 6 Free"');
function art(glyph, hue) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(28, 16, 0, 35, 32, 44);
  gradient.addColorStop(0, 'hsl(' + hue + ' 48% 44%)');
  gradient.addColorStop(1, 'hsl(' + hue + ' 34% 12%)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = '#fff2c957';
  ctx.strokeRect(4.5, 4.5, 55, 55);
  ctx.font = '900 30px "Font Awesome 6 Free"';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#f4dfb6';
  ctx.fillText(String.fromCodePoint(glyph), 32, 33);
  return canvas.toDataURL();
}

const arts = [
  [0xf06d, 13], [0xf2dc, 195], [0xf0e7, 42], [0xf186, 270], [0xf0c2, 207], [0xf0d0, 157],
  [0xf6d7, 146], [0xf6cf, 17], [0xf121, 287], [0xf140, 181], [0xf521, 38], [0xf043, 202]
].map(([glyph, hue]) => art(glyph, hue));
const weaponArt = art(0xf024, 35);
const featureArt = art(0xf3a5, 135);
const potionArt = art(0xf0c3, 354);
const summonArt = art(0xf1b0, 153);
const guardArt = art(0xf132, 2);
const conditionArt = art(0xf005, 208);

function item(actor, id, name, type, system = {}, activation = 'action', img = featureArt, options = {}) {
  const part = {
    id, name, type, img, actor, system: { ...system },
    use(config) { return record('item.use', actor, part, config?.event); },
    sheet: { render() { calls.push({ name: 'item.sheet', actor: actor.id, item: id }); } }
  };
  const ability = {
    id: options.activityId ?? 'activity-' + id,
    name: options.activityName ?? '',
    type: options.activityType ?? 'utility', activation: { type: activation, condition: options.trigger },
    actor, item: part, requiresSpellSlot: options.slot, consumption: options.consumption ?? { targets: [] },
    attack: options.attack, labels: options.labels, canUse: true,
    use() { return record('activity.use', actor, part, ability); }
  };
  part.system.activities = new Map(options.passive ? [] : [[ability.id, ability]]);
  return part;
}

function actor(id, name, owned, img = avatar) {
  const actor = {
    id, name, uuid: 'Actor.' + id, type: owned ? 'character' : 'npc', img,
    testUserPermission(user) { return user.isGM || (owned && user.id === 'fixture-user'); },
    system: {
      attributes: {
        hp: { value: 86, max: 104, temp: 18 }, ac: { value: 18 },
        movement: { walk: 30, fly: 60, units: 'ft' }, init: { total: 4 },
        death: { success: 0, failure: 0 }, spell: { attack: 9, dc: 17 }, inspiration: true
      },
      abilities: Object.fromEntries(['str', 'dex', 'con', 'int', 'wis', 'cha'].map((key, n) => [key,
        { value: 10 + n * 2, mod: n, check: { value: n }, save: { value: n + (n === 4 ? 5 : 0) } }])),
      skills: Object.fromEntries(['acr','ani','arc','ath','dec','his','ins','itm','inv','med','nat','prc','prf','per','rel','slt','ste','sur']
        .map((key, n) => [key, { total: n % 8 }])),
      tools: { thief: { total: 7 } },
      resources: { focus: { label: '专注点', value: 4, max: 6 } },
      spells: Object.fromEntries([...Array.from({ length: 9 }, (_, i) => [
        'spell' + (i + 1), { type: 'spell', level: i + 1, value: i < 4 ? 2 : 1, max: i === 0 ? 4 : i < 4 ? 3 : 1 }
      ]), ['pact', { type: 'pact', level: 5, value: 1, max: 2 }]]),
      details: { level: 15, biography: { value: '<p>追踪修道院中庭的符文，找到北门通道。</p>' } }
    },
    statuses: new Set(), items: new Map(), temporaryEffects: [],
    sheet: { render(options) { calls.push({ name: 'actor.sheet', actor: id, options }); } }
  };
  for (const method of [
    'rollInitiativeDialog', 'rollAbilityCheck', 'rollSavingThrow', 'rollSkill', 'rollToolCheck', 'rollDeathSave',
    'shortRest', 'longRest'
  ]) actor[method] = (config, dialog) => {
    calls.push({ name: method, actor: id, config, dialog });
    return Promise.resolve(null);
  };
  return actor;
}

const longName = '璃安娜·银梧桐守望者与群星档案院第七席';
const mage = actor('mage', longName, true);
mage.classes = { primary: { name: spellCount === 120 ? '法师' : '牧师' } };
mage.temporaryEffects.push({ id: 'fx1', name: '防护结界', description:'<p>魔法结界在下一次受击时抵挡伤害。</p><span class="secret">秘密</span>', img: conditionArt, active: true });
mage.temporaryEffects[0].duration = { label: '2 轮' };
mage.concentration = { effects: new Set(['fx1']) };
const familiar = actor('familiar', '灰羽 · 魔宠', true, summonArt);
familiar.type = 'npc';
familiar.system.attributes.hp = { value: 5, max: 5, temp: 0 };
familiar.system.resources = { legact: { value: 2, max: 3 }, legres: { value: 1, max: 3 } };
familiar.system.spells = {};
familiar.items.set('lair', item(familiar, 'lair', '巢穴动作', 'feat', {}, 'lair'));
const recharge = item(familiar, 'breath', '再充能吐息', 'feat', { uses: {
  value: 0, max: 1, recovery: [{ period: 'recharge' }],
  rollRecharge(config) {
    calls.push({ name: 'rollRecharge', actor: 'familiar', apply: config.apply });
    return Promise.resolve(null);
  }
} });
familiar.items.set(recharge.id, recharge);
const guard = actor('guard', '中庭石卫', false, guardArt);
const missing = actor('hidden', '不可见石卫', false, guardArt);
// The player can inspect the allied actor, but cannot control it.
const ally = actor('ally', '巡林盟友', false, summonArt);
ally.type = 'character';
ally.testUserPermission = (user, level) => user.isGM || user.id === 'fixture-ally' || level === 'OBSERVER';
ally.system.attributes.hp = { value: 5, max: 24, temp: 3 };
ally.system.spells = {};
ally.temporaryEffects = [{ id: 'poison', name: '中毒', statuses: new Set(['poisoned']), duration: { label: '1 轮' } }];
const cleric = partyDesign ? actor('party-cleric', '布鲁娜·牧师', false, guardArt) : null;
if (cleric) {
  const slots = (current, max) => Object.fromEntries(current.map((value, index) =>
    ['spell' + (index + 1), { value, max: max[index] }]));
  mage.system.spells = slots([4, 3, 2, 3, 2, 2, 1, 0, 1], [4, 3, 3, 3, 3, 2, 2, 1, 1]);
  ally.name = '芬恩·斥候';
  ally.system.attributes.hp = { value: 52, max: 58 };
  ally.items.set('superiority-pool', item(ally, 'superiority-pool', 'Combat Superiority', 'feat', {
    identifier: 'combat-superiority', type: { value: 'class' }, uses: { max: 4, spent: 1 }
  }, '', featureArt, { passive: true }));
  cleric.type = 'character';
  cleric.testUserPermission = (user, level) => user.isGM || level === 'OBSERVER';
  cleric.system.attributes.hp = { value: 26, max: 68 };
  cleric.system.spells = slots([3, 2, 1, 0], [4, 3, 3, 1]);
  cleric.items.set('divinity-pool', item(cleric, 'divinity-pool', 'Channel Divinity', 'feat', {
    identifier: 'channel-divinity-cleric', type: { value: 'class', subtype: 'channelDivinity' }, uses: { max: 2, spent: 1 }
  }, '', featureArt, { passive: true }));
}
const spellNames = [
  '火焰箭', '魔法飞弹', '迷踪步', '火球术', '高等隐形术', '力场墙', '连锁闪电', '传送术', '迷宫术', '时间停止',
  '霜噬', '护盾术', '镜影术', '反制法术', '放逐术', '传送法阵', '解离术', '虹光喷射', '心灵屏障', '预警术',
  '照明术', '侦测魔法', '隐形术', '飞行术', '任意门', '寒冰锥', '真知术', '以太化', '反魔法力场', '星界投射'
];
const reportedSpells = ['Blade Ward', 'Bless', 'Charm Person', 'Dancing Lights'];
for (let i = 0; i < spellCount; i++) {
  const level = reportedUI ? [0, 1, 1, 0][i] : i % 10;
  const method = i === 12 ? 'pact' : i === 25 ? 'atwill' : 'spell';
  const id = 'spell-' + i;
  const knownNames = reportedUI ? reportedSpells : spellNames;
  const name = i === 39 ? '恒星仪礼：月影回响与无垠天空之门' : (knownNames[i] ?? '秘典法术 ' + String(i).padStart(3, '0'));
  const prepared = i === 1 || (reportedUI && i === 2) ? 0 : i % 7 === 0 ? 2 : 1;
  const activation = reportedUI ? 'action'
    : i === 2 ? 'bonus' : [11, 13].includes(i) ? 'reaction' : i === 21 ? 'minute' : 'action';
  mage.items.set(id, item(mage, id, name, 'spell', {
    level, method, school: i === 2 ? 'con' : 'evo', canPrepare: method !== 'atwill', prepared,
    source: { book: reportedUI ? 'Sorcerer' : i < 30 ? '奥术研习' : '修道院秘典' },
    description: i === 0 ? { value: '<p>选择射程内的可见目标。</p><section class="secret">私有法术便笺</section>' } : undefined,
    properties: new Set([i === 21 ? 'ritual' : '', (reportedUI ? i !== 2 : i === 4) ? 'concentration' : ''])
  }, activation, arts[i % arts.length], {
    slot: level > 0 && method !== 'atwill', consumption: { targets: [], spellSlot: i !== 26 },
    labels: i === 0 ? { range: '30 ft' } : undefined
  }));
}
mage.items.set('rapier', item(mage, 'rapier', '精锻细剑', 'weapon', {
  equipped: true, description: { value: '<p>轻巧的单手刺击武器。</p><section class="secret">只有 GM 可见的段落</section>' }
}, 'action', weaponArt, {
  activityType: 'attack', labels: { toHit: '+7', damages: [{ label: '1d8 + 4 穿刺' }], range: '5 ft' }
}));
mage.items.set('unarmed', item(mage, 'unarmed', '徒手打击', 'weapon', { equipped: true }, 'action', art(0xf255, 26), {
  activityId: 'X96HnXRaVti0SXqJ', activityType: 'attack', attack: { type: { classification: 'unarmed' } }
}));
const unarmed = mage.items.get('unarmed');
unarmed._stats = { compendiumSource: 'Compendium.dnd5e.equipment24.Item.phbUnarmedStrike' };
unarmed.system.activities.set('Z288a0QXgaNbdZmP', {
  id: 'Z288a0QXgaNbdZmP', name: '擒抱 / 推撞', type: 'save', activation: { type: 'action' },
  use() { return record('activity.use', mage, unarmed, this); }
});
if (params.has('weapon-ammo')) {
  for (const [id, name, subtype, quantity] of [
    ['bullet', '火器弹丸', 'firearmBullet', 20], ['bolt', '弩矢', 'crossbowBolt', 0],
    ['arrow', '箭矢', 'arrow', 13], ['arrow-magical', '魔法箭矢', 'arrow', 3]
  ]) {
    mage.items.set(id, item(mage, id, name, 'consumable', { type: { value: 'ammo', subtype }, quantity }));
  }
  for (const [id, name, ammoType, glyph] of [
    ['musket', '火枪 Musket', 'firearmBullet', 0xf6de], ['hand-crossbow', '手弩 Hand Crossbow', 'crossbowBolt', 0xf061],
    ['longbow', '长弓 Longbow', 'arrow', 0xf124]
  ]) {
    const gun = item(mage, id, name, 'weapon', {
      equipped: true, type: { value: 'martialR' }, properties: new Set(['amm']), ammunition: { type: ammoType }
    }, 'action', art(glyph, 29), { activityType: 'attack' });
    Object.defineProperty(gun.system, 'ammunitionOptions', {
      get() {
        return [...mage.items.values()].filter(entry => entry.type === 'consumable' && entry.system.type?.value === 'ammo'
          && entry.system.type.subtype === ammoType).map(entry => ({ value: entry.id, item: entry, disabled: !entry.system.quantity }));
      }
    });
    mage.items.set(id, gun);
  }
}
mage.items.set('focus', item(mage, 'focus', '优势骰', 'feat', { uses: { value: 3, max: 5 } }, '', featureArt, { passive: true }));
if (reportedUI) {
  const pool = item(mage, 'divinity', 'Channel Divinity', 'feat', { uses: { value: 2, max: 3 } }, '', featureArt, { passive: true });
  const preserve = item(mage, 'preserve-life', 'Preserve Life', 'feat', {}, 'action', arts[7], {
    activityType: 'heal', consumption: { targets: [{ type: 'itemUses', target: 'feat:channel-divinity-cleric' }] }
  });
  mage.items.set(pool.id, pool);
  mage.items.set(preserve.id, preserve);
  mage.identifiedItems = new Map([['feat:channel-divinity-cleric', new Set([pool])]]);
}
mage.items.set('maneuver', item(mage, 'maneuver', '精准攻击', 'feat', {}, 'none', featureArt, {
  trigger: '攻击掷骰未命中后', consumption: { targets: [{ type: 'itemUses', target: 'focus' }] }
}));
mage.items.set('sneak', item(mage, 'sneak', '偷袭', 'feat', {}, 'none', arts[3], { trigger: '符合资格的攻击命中后，每个 turn 一次' }));
mage.items.set('riposte', item(mage, 'riposte', '反击', 'feat', {}, 'reaction', arts[2], { trigger: '被近战攻击且未命中后' }));
mage.items.set('smite', item(mage, 'smite', '神圣斩', 'feat', {}, 'bonus', arts[10], { trigger: '近战武器或徒手打击命中后' }));
mage.items.set('potion', item(mage, 'potion', '高等治疗药水', 'consumable', { quantity: 3, uses: { value: 1, max: 1 } }, 'bonus', potionArt));
mage.items.set('rope', item(mage, 'rope', '丝绳', 'loot', { quantity: 1 }, '', potionArt, { passive: true }));
mage.items.set('internal', item(mage, 'internal', '隐藏法术缓存', 'spell', { level: 1 }, 'action', potionArt));
mage.items.get('internal').flags = { dnd5e: { cachedFor: '.Item.hidden.Activity.hidden' } };
if (dasMode) {
  if (reportedUI) {
    const innate = item(mage, 'innate', 'Innate Sorcery', 'feat', { uses: { value: 2, max: 2 } }, 'bonus', arts[5]);
    mage.items.set(innate.id, innate);
  }
  const dash = item(mage, 'das-dash', '疾走原生活动', 'feat');
  dash.getFlag = (scope, path) => scope === 'dnd5e-combat' && path === 'basicAction' ? 'dash' : undefined;
  mage.items.set(dash.id, dash);
  const replacement = item(mage, 'das-command', '指挥官强袭', 'feat');
  mage.items.set(replacement.id, replacement);
  const unpreparedRitual = mage.items.get('spell-21');
  if (unpreparedRitual) unpreparedRitual.system.prepared = 0;
}

function token(subject, id, x, y, hidden = false) {
  const node = document.createElement('button');
  node.type = 'button';
  node.className = 'map-token' + (subject === guard ? ' enemy' : '');
  node.dataset.token = id;
  node.hidden = hidden;
  node.style.left = x + '%';
  node.style.top = y + '%';
  const img = document.createElement('img');
  const label = document.createElement('b');
  label.textContent = subject === mage ? '璃安娜' : subject.name;
  img.src = subject.img;
  img.alt = '';
  node.append(img, label);
  document.querySelector('#board').append(node);
  const token = {
    id, name: subject.name, actor: subject, visible: !hidden,
    document: { hidden, uuid: 'Scene.fixture.Token.' + id, texture: { src: subject.img } },
    get bounds() { return node.getBoundingClientRect(); },
    control() {
      canvas.tokens.controlled = [token];
      document.querySelectorAll('[data-token]').forEach(entry => entry.setAttribute('aria-pressed', String(entry === node)));
      emit('controlToken', token, true);
    }
  };
  node.onclick = event => {
    event.stopPropagation();
    token.control();
  };
  node.onpointerenter = () => emit('hoverToken', token, true);
  node.onpointerleave = () => emit('hoverToken', token, false);
  return token;
}

const mageToken = token(mage, 'mage-token', 34, 59);
const familiarToken = token(familiar, 'familiar-token', 41, 52);
const guardToken = token(guard, 'guard-token', 57, 42);
const hiddenToken = token(missing, 'hidden-token', 62, 45, true);
const tokens = [mageToken, familiarToken, guardToken, hiddenToken];
if (!unassignedGM || params.has('roster')) tokens.push(token(ally, 'ally-token', 47, 65));
if (cleric) tokens.push(token(cleric, 'cleric-token', 49, 66));
function combatant(subject, token, initiative, disposition, isOwner) {
  token.center = { x: 410, y: 280 };
  return {
    id: 'combatant-' + subject.id, actor: subject, tokenId: token.id, sceneId: 'fixture', name: subject.name, img: subject.img,
    token: { object: token, disposition, parent: { id: 'fixture' } },
    initiative, hidden: token.document.hidden, isOwner, isDefeated: false,
    async update({ defeated }) {
      calls.push({ name: 'combatant.update', id: this.id, defeated });
      this.isDefeated = defeated;
      emit('updateCombatant', this);
    }
  };
}
const mageCombatant = combatant(mage, mageToken, 18, 1, true);
const guardCombatant = combatant(guard, guardToken, 12, -1, false);
const initiativeMode = params.get('initiative');
if (initiativeMode === 'setup') guardCombatant.initiative = null;
const combat = {
  id: 'combat', started: initiativeMode !== 'setup', round: initiativeMode === 'setup' ? 0 : 3, turn: 0, combatant: mageCombatant,
  turns: [mageCombatant, guardCombatant],
  async nextTurn() {
    calls.push({ name: 'nextTurn' });
    if (held) await held.promise;
    if (this.turn === this.turns.length - 1) this.round++;
    this.turn = (this.turn + 1) % this.turns.length;
    this.combatant = this.turns[this.turn];
    emit('updateCombat', this);
  },
  async previousTurn() {
    calls.push({ name: 'previousTurn' });
    if (this.turn === 0) this.round = Math.max(1, this.round - 1);
    this.turn = (this.turn + this.turns.length - 1) % this.turns.length;
    this.combatant = this.turns[this.turn];
    emit('updateCombat', this);
  },
  async setInitiative(id, value) {
    calls.push({ name: 'setInitiative', id, value });
    const subject = this.turns.find(entry => entry.id === id);
    subject.initiative = value;
    this.turns.sort((a, b) => (b.initiative ?? -Infinity) - (a.initiative ?? -Infinity));
    this.turn = this.turns.indexOf(this.combatant);
    emit('updateCombatant', subject);
  },
  async rollInitiative(ids) {
    calls.push({ name: 'rollInitiative', ids });
    for (const id of ids) await this.setInitiative(id, 15);
  },
  async endCombat() {
    calls.push({ name: 'endCombat' });
    if (!window.confirm('结束当前战斗？')) return;
    game.combat = null;
    emit('deleteCombat', this);
  }
};
if (initiativeMode) {
  combat.turns.push(combatant(familiar, familiarToken, null, 1, true), combatant(missing, hiddenToken, 4, -1, false));
  guard.toggleStatusEffect = async (status, options) => {
    calls.push({ name: 'toggleStatusEffect', status, ...options });
  };
}
const messages = new Map();
const speaker = { actor: mage.id, token: mageToken.id, scene: 'fixture' };
messages.set('usage-example', {
  id: 'usage-example', type: 'usage', title: '火焰箭', speaker, isContentVisible: true, visible: true,
  getOriginatingMessage() { return this; }
});
messages.set('attack-example', {
  id: 'attack-example', type: 'attack', title: '火焰箭 · 攻击', speaker, isContentVisible: true, visible: true,
  ...(systemVersion === '6.1.1' ? { system: { origin: messages.get('usage-example') } } : {
    flags: { dnd5e: { originatingMessage: 'usage-example' } }
  }),
  getOriginatingMessage() {
    return this.system?.origin ?? messages.get(this.flags?.dnd5e?.originatingMessage) ?? this;
  }
});
messages.set('private-example', {
  id: 'private-example', type: 'attack', title: '不可显示的私人攻击', speaker, isContentVisible: false, visible: false
});
globalThis.Hooks = { once: (name, handler) => hook(name, handler, true), on: hook, callAll: emit };
globalThis.Actor = class Actor { static documentName = 'Actor'; };
class ActorSheetV2 extends EventTarget {
  constructor(options) {
    super();
    Object.assign(this, options);
  }
  static *inheritanceChain() {
    for (let cls = this; cls !== ActorSheetV2; cls = Object.getPrototypeOf(cls)) yield cls;
    yield ActorSheetV2;
  }
  async _renderFrame() { return this.element; }
  async _onRender() {}
  async close(options) {
    this.lastCloseOptions = options;
    this.element.remove();
    this.rendered = false;
  }
  async render({ position } = {}) {
    const firstRender = !this.rendered;
    const visibility = { opacityProperty: true, visibilityProperty: true };
    if (firstRender) {
      const frame = await this._renderFrame();
      document.body.append(frame);
      this.initialFrameVisible = frame.checkVisibility(visibility);
      this.rendered = true;
    }
    await this._onRender();
    this.dispatchEvent(new Event('render'));
    for (const cls of this.constructor.inheritanceChain()) emit('render' + cls.name, this, this.element);
    if (firstRender) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      this.frameBeforePosition = {
        width: this.element.getBoundingClientRect().width,
        visible: this.element.checkVisibility(visibility)
      };
    }
    if (position?.width) this.element.style.width = `${position.width}px`;
    return this;
  }
}
class CharacterActorSheet extends ActorSheetV2 {}
const actorSheetChoices = new Map([['dnd5e.CharacterActorSheet', { cls: CharacterActorSheet, makeDefault: true }]]);
globalThis.dnd5e = { applications: { actor: { CharacterActorSheet } } };
globalThis.foundry = { utils: {
  buildRelativeUuid: (target, origin) => target.startsWith(`${origin}.`) ? target.slice(origin.length) : target,
  Semaphore: class {
    pending = Promise.resolve();
    add(operation) {
      const result = this.pending.then(operation);
      this.pending = result.catch(() => {});
      return result;
    }
  }
}, applications: { apps: { DocumentSheetConfig: {
  registerSheet(documentClass, scope, cls, options) {
    if (documentClass.documentName === 'Actor') actorSheetChoices.set(`${scope}.${cls.name}`, { cls, ...options });
  }
} } } };
globalThis.canvas = { ready: true, scene: { id: 'fixture' }, clientCoordinatesFromCanvas: point => point, async animatePan(position) {
  calls.push({ name: 'animatePan', position });
}, tokens: {
  controlled: [], placeables: tokens, get: id => tokens.find(token => token.id === id)
} };
globalThis.CONFIG = {
  DND5E: { tools: { thief: { label: '盗贼工具' } } },
  specialStatusEffects: { DEFEATED: 'dead' }
};
globalThis.ui = {
  notifications: { warn: message => warnings.push(message) },
  chat: {
    activate() {},
    async renderPopout() { calls.push({ name: 'chat.popout' }); },
    async processMessage(content) {
      const mode = document.querySelector('#message-modes [aria-pressed="true"]')?.dataset.mode;
      calls.push({ name: 'chat.processMessage', content, mode });
    }
  }
};
const user = {
  id: 'fixture-user', character: mage, isGM: false, active: true, targets: new Set([guardToken, hiddenToken]),
  color: { css: '#438ac4' },
  getFlag() { return JSON.parse(localStorage.getItem(flagsKey) ?? '{}'); },
  async setFlag(scope, path, data) {
    const flags = user.getFlag();
    flags[path.split('.')[1]] = data;
    localStorage.setItem(flagsKey, JSON.stringify(flags));
    emit('updateUser', user);
  }
};
const scenes = new Map([
  { id: 'fixture', name: params.get('active-scene-name') || '雨后修道院', active: true, navigation: true, visible: true, availableLevels: new Set([
    { id: 'b1', name: 'B1 墓室' }, { id: '1f', name: '1F 中庭' }, { id: '2f', name: '2F 钟廊' }
  ]) },
  { id: 'undercrypt', name: params.get('inactive-scene-name') || '地下圣骸厅', navigation: true, visible: true, availableLevels: new Set([
    { id: 'lower', name: '下层石廊' }
  ]) },
  { id: 'private', name: '隐藏场景', navigation: true, visible: false, availableLevels: new Set() }
].map(scene => {
  scene.view = async ({ level } = {}) => {
    calls.push({ name: 'scene.nativeView', scene: scene.id, level });
    emit('canvasTearDown', canvas);
    canvas.scene = scene;
    canvas.level = [...scene.availableLevels].find(entry => entry.id === level) ?? [...scene.availableLevels][0];
    emit('canvasReady', canvas);
  };
  scene.activate = async () => {
    if (!user.isGM) throw new Error('Only the GM can activate a scene');
    calls.push({ name: 'scene.nativeActivate', scene: scene.id });
    for (const entry of scenes.values()) entry.active = entry === scene;
    await scene.view();
    emit('updateScene', scene);
  };
  return [scene.id, scene];
}));
canvas.scene = scenes.get('fixture');
canvas.level = [...canvas.scene.availableLevels][1];
globalThis.game = {
  user, modules: new Map([['player-workspace', {}]]), combat: params.get('exploration') === '1' ? null : combat,
  settings: {
    storage: new Map([['world', { getItem: key => key === 'player-workspace-demo.circularTokens' ? 'false' : null }]]),
    entries: new Map(),
    register(scope, key, options) { this.entries.set(`${scope}.${key}`, { ...options, value: options.default }); },
    get(scope, key) { return this.entries.get(`${scope}.${key}`)?.value; },
    set(scope, key, value) {
      const entry = this.entries.get(`${scope}.${key}`);
      entry.value = value;
      entry.onChange?.(value);
    }
  },
  messages, version: '14.370', system: { id: 'dnd5e', version: systemVersion },
  world: { id: 'fixture' }, users: [
    user, { id: 'fixture-gm', isGM: true, active: true, color: '#9567c6' },
    { id: 'fixture-ally', isGM: false, active: true, color: '#699473' }
  ],
  actors: { party: { system: { members: [mage, familiar, ally, missing, cleric].filter(Boolean).map(actor => ({ actor })) } } },
  scenes: params.get('native-scene-nav') === '1' ? undefined : scenes,
  i18n: { localize: key => key }, keybindings: { register(scope, key, config) {
    window.addEventListener('keydown', event => {
      if (event.altKey && event.code === 'KeyW') { event.preventDefault(); config.onDown(); }
    });
  } }
};
if (initiativeMode === 'gm') {
  user.isGM = true;
  canvas.tokens.controlled = [mageToken];
}
if (unassignedGM) {
  user.isGM = true;
  user.character = null;
  game.actors.party = null;
  canvas.tokens.controlled = [mageToken];
  if (params.get('hidden-pc') === '1') mageToken.document.hidden = true;
}
document.querySelector('#board').onclick = () => {
  calls.push({ name: 'map.click' });
};
document.querySelector('#players').oncontextmenu = event => {
  const row = event.target.closest('.player');
  if (!row) return;
  event.preventDefault();
  calls.push({ name: 'players.context', user: row.dataset.userId, x: event.clientX, y: event.clientY });
};
document.querySelector('#left-toggle').onclick = event => {
  const expanded = event.currentTarget.closest('#scene-controls').classList.toggle('expanded');
  event.currentTarget.setAttribute('aria-expanded', String(expanded));
  event.currentTarget.setAttribute('aria-label', expanded ? '折叠左栏' : '展开左栏');
};
for (const control of document.querySelectorAll('#scene-controls [data-action="tool"]')) {
  control.onclick = () => {
    for (const tool of document.querySelectorAll('#scene-controls [data-action="tool"]')) {
      tool.setAttribute('aria-pressed', String(tool === control));
    }
    calls.push({ name: 'scene.tool', tool: control.dataset.tool });
  };
}
document.querySelector('#scene-navigation-expand').onclick = event => {
  const expanded = event.currentTarget.closest('#scene-navigation').classList.toggle('expanded');
  event.currentTarget.setAttribute('aria-expanded', String(expanded));
  emit('collapseSceneNavigation', null, !expanded);
};
for (const entry of document.querySelectorAll('#scene-navigation [data-scene-id], #scenes [data-entry-id] .entry-name')) {
  entry.onclick = event => {
    event.preventDefault();
    calls.push({ name: 'scene.view', scene: entry.dataset.sceneId ?? entry.closest('[data-entry-id]').dataset.entryId });
  };
}
const chatContent = document.getElementById('sidebar-content');
const notifications = document.getElementById('chat-notifications');
document.querySelector('.originate-create').onclick = () => calls.push({ name: 'originate.create' });
const composer = document.getElementById('chat-message');
const chatControls = document.getElementById('chat-controls');
function placeComposer() {
  const expanded = chatContent.classList.contains('expanded');
  const float = !chatContent.classList.contains('active-chat')
    || (!expanded && innerWidth >= 1024);
  const target = float ? notifications : document.querySelector('.chat-form');
  notifications.querySelector('.overflow').hidden = expanded || !float;
  const modes = document.getElementById('message-modes');
  modes.classList.toggle('vertical', float);
  chatControls.querySelector('.control-buttons').hidden = float;
  target.append(chatControls, composer);
  emit('renderChatInput');
}
for (const tab of document.querySelectorAll('#sidebar-tabs [data-tab]')) {
  if (!document.getElementById(tab.dataset.tab)) continue;
  tab.onclick = () => {
    for (const other of document.querySelectorAll('#sidebar-tabs [data-tab]')) {
      other.classList.toggle('active', other === tab);
      const panel = document.getElementById(other.dataset.tab);
      if (panel) panel.hidden = other !== tab;
    }
    chatContent.classList.toggle('active-chat', tab.dataset.tab === 'chat');
    placeComposer();
    emit('renderSidebar');
  };
}
document.querySelector('#right-toggle').onclick = event => {
  const expanded = chatContent.classList.toggle('expanded');
  event.currentTarget.setAttribute('aria-label', expanded ? '折叠右栏' : '展开右栏');
  placeComposer();
  emit('collapseSidebar');
};
chatControls.onclick = event => {
  const action = event.target.closest('[data-action]');
  if (!action) return;
  if (action.dataset.action !== 'messageMode') {
    calls.push({ name: 'chat.control', action: action.dataset.action });
    return;
  }
  for (const button of document.querySelectorAll('#chat-controls [data-action="messageMode"]')) {
    button.setAttribute('aria-pressed', String(button === action));
  }
};
composer.onkeydown = event => {
  const input = event.target.closest('[contenteditable="true"]');
  if (event.key !== 'Enter' || !input || !input.textContent.trim()) return;
  event.preventDefault();
  void ui.chat.processMessage(input.textContent);
  input.textContent = '';
};
document.querySelector('#combat').onclick = event => {
  const button = event.target.closest('[data-action="rollInitiative"]');
  if (!button) return;
  calls.push({ name: 'tracker.initiative', id: button.closest('[data-combatant-id]').dataset.combatantId });
};
if (dasMode) {
  const rules = {
    sneak: { sneakAttack: true },
    smite: { smite: { damage: 'dnd5eactivity200' } },
    riposte: { triggers: [{ on: 'isMissed', do: [{ type: 'use' }] }] },
    maneuver: { rollBonus: { on: ['attack'] } },
    'das-command': { commandStrike: { activity: 'activity-das-command' }, replacesAttack: true }
  };
  const api = {
    active: dasMode !== 'standby',
    level: () => dasReady() ? dasMode : 'full',
    ui: {
      budget: combatant => combatant.actor === mage ? {
        action: true, bonus: false, reaction: true, attacks: { used: 1, granted: 3, left: 2 }
      } : null,
      movement: token => token.actor === mage ? { left: remainingMovement, spent: 16, allowance: 30, units: 'ft' } : null,
      multiattackLeft: () => null,
      cell: activity => ({
        issues: activity.item.id === 'spell-2' ? ['You already used your Bonus Action this turn.']
          : activity.item.id === 'innate' ? ['Incapacitated: no action, Bonus Action or Reaction can be taken.', 'Internal-only target note']
            : [],
        cost: activity.activation.type
      }),
      ritual: activity => activity.item.id === 'spell-21' ? 'ritual' : 'none',
      targeting: () => dasTargeting,
      awaiting: () => dasAwaiting
    },
    content: {
      of: item => ({ entry: dasMode === 'full' ? rules[item.id] ?? null : null }),
      shipped: rules,
      identifierOf: item => ({ id: item.id, from: 'item' })
    },
    vanilla: { use: subject => record('das.vanilla.use', subject.actor, subject.item ?? subject) }
  };
  game.modules.set('dnd5e-combat', { active: true, api });
  if (dasMode === 'conflict') game.modules.set('midi-qol', { active: true });
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && dasTargeting) setDasTargeting(null);
  });
}
let extraPartyTokens = [];
globalThis.fixture = {
  calls, warnings, dialogs, mage, familiar, guard, ally, cleric, tokens, combat, emit, actorSheetChoices,
  setPartySize(size) {
    const members = [mage, ally];
    for (const entry of extraPartyTokens) document.querySelector('[data-token="' + entry.id + '"]').remove();
    const existingTokens = canvas.tokens.placeables.filter(entry => !extraPartyTokens.includes(entry));
    extraPartyTokens = [];
    while (members.length < size) {
      const index = members.length;
      const actor = { ...ally, id: 'ally-' + index, uuid: 'Actor.ally-' + index, name: '队员 ' + index };
      members.push(actor);
      extraPartyTokens.push(token(actor, actor.id + '-token', 47, 65 + index));
    }
    canvas.tokens.placeables = [...existingTokens, ...extraPartyTokens];
    game.actors.party.system.members = [...members, familiar, missing].map(actor => ({ actor }));
    emit('updateActor', mage);
  },
  setDasAwaiting(entries) {
    dasAwaiting = entries;
    emit('dnd5e-combat.awaiting', entries);
  },
  setMovement(left) {
    remainingMovement = left;
    emit('updateCombatant', mageCombatant);
  },
  setDivinityUses(value) {
    const pool = mage.items.get('divinity');
    pool.system.uses.value = value;
    emit('updateItem', pool);
  },
  hold() {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    held = { promise, resolve };
  },
  cancel() { held?.resolve(undefined); held = null; },
  setHp(value, max, temp) {
    mage.system.attributes.hp = { value, max, temp };
    emit('updateActor', mage);
  },
  clearSlots() {
    for (const pool of Object.values(mage.system.spells)) pool.value = 0;
    emit('updateActor', mage);
  }
};
await import('/scripts/main.js');
emit('init');
emit('ready');
