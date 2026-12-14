import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rechargeOwned, useOwnedItem } from '../scripts/actions.js';
import { attackChoices, actorWorkflows, logSummary } from '../scripts/combat-log.js';
import { checkRows, rollCheck } from '../scripts/checks.js';
import { normalizeLayout, reorder } from '../scripts/model.js';
import { LayoutStore, actorKey } from '../scripts/persistence.js';
import { ammunitionCount, makeRows, resourceRows } from '../scripts/view-model.js';

test('ammunition counters follow the native weapon options and ignore hidden stock', () => {
  const ammo = (id, quantity) => ({ id, type: 'consumable', system: { quantity } });
  const weapon = {
    type: 'weapon', system: { properties: new Set(['amm']), ammunitionOptions: [
      { item: ammo('standard', 13) }, { item: ammo('magic', '3') }, { item: ammo('empty', 0), disabled: true },
      { item: { ...ammo('hidden', 20), isHidden: true } }, { item: ammo('invalid', Infinity) },
      { value: '' }
    ] }
  };
  assert.equal(ammunitionCount(weapon, {}), 16);
  assert.equal(ammunitionCount({ ...weapon, system: { ...weapon.system, ammunitionOptions: [] } }, {}), 0);
  assert.equal(ammunitionCount({ ...weapon, system: { properties: new Set(['thr']) } }, {}), null);
  assert.equal(ammunitionCount({ ...weapon, type: 'feat' }, {}), null);
});

test('an activity cannot bypass native visibility, ownership or manual eligibility', async () => {
  const user = {}, actor = { isOwner: true, items: new Map() };
  const resource = { value: 1 };
  let calls = 0;
  const eligible = { id: 'visible', async use() { calls++; return null; } };
  const hidden = { id: 'hidden', isHidden: true, async use() { calls++; } };
  const automatic = { id: 'auto', midiProperties: { automationOnly: true }, async use() { calls++; } };
  const item = { id: 'spell', type: 'spell', system: {
    activities: new Map([eligible, hidden, automatic].map(activity => [activity.id, activity])), uses: resource
  } };
  actor.items.set(item.id, item);
  await assert.rejects(useOwnedItem(actor, item.id, user, null, hidden.id), /无法使用/);
  await assert.rejects(useOwnedItem(actor, item.id, user, null, automatic.id), /无法使用/);
  assert.equal(await useOwnedItem(actor, item.id, user, null, eligible.id), null);
  actor.isOwner = false;
  await assert.rejects(useOwnedItem(actor, item.id, user, null, eligible.id), /权限/);
  assert.equal(calls, 1);
  assert.equal(resource.value, 1);
});

test('shared passive resource pool and its consuming activity remain separate rows', () => {
  const pool = { id: 'dice', name: '优势骰', type: 'feat', system: { uses: { value: 2, max: 5 } } };
  const ability = { id: 'trip', name: '绊摔攻击', type: 'feat', system: { activities: [
    { id: 'after-hit', activation: { type: 'none', condition: '命中后' },
      consumption: { targets: [{ type: 'itemUses', target: 'feat:superiority-dice' }] } }
  ] } };
  const actor = { items: [pool, ability], system: {}, identifiedItems: new Map([['feat:superiority-dice', new Set([pool])]]) };
  const rows = makeRows(actor, { attackLinked: [ability.id], attackTiming: { trip: 'hit' } });
  const { pools: [counter], actions: [action] } = resourceRows(actor, rows);
  assert.equal(counter.name, pool.name);
  assert.equal(counter.uses, '2/5 次');
  assert.equal(counter.pool, true);
  assert.deepEqual(action.resourceKeys, [pool.id]);
  assert.equal(action.resourceCount, '2/5 次');
  assert.equal(action.rawKind, 'none');
  assert.equal(action.timing, 'hit');
  const staff = { id: 'staff', name: '法杖充能', type: 'equipment', system: { uses: { spent: 2, max: 5 } } };
  const hiddenPool = { ...staff, id: 'hidden', isHidden: true };
  const withEquipment = { ...actor, items: [...actor.items, staff, hiddenPool] };
  const sheetResources = resourceRows(withEquipment, rows, { includeAllItems: true });
  assert.deepEqual(sheetResources.pools.map(({ id, count }) => [id, count.remaining, count.max]), [
    ['pool:dice', 2, 5], ['pool:staff', 3, 5]
  ]);
});

test('recharge uses current native recharge API and refuses a stale cooldown', async () => {
  const item = { id: 'breath', type: 'feat', system: { uses: {
    value: 0, max: 1, recovery: [{ period: 'recharge' }],
    rollRecharge(config) { return Promise.resolve(config); }
  } } };
  const actor = { isOwner: true, items: [item] };
  assert.deepEqual(await rechargeOwned(actor, item.id, null, {}, 'event'), { apply: true, event: 'event' });
  item.system.uses.value = 1;
  assert.throws(() => rechargeOwned(actor, item.id, null, {}, {}), /再充能/);
});

test('checks use prepared native values and do not call actors without ownership', async () => {
  const actor = { isOwner: true, system: { abilities: { str: { check: { value: 5 }, save: { value: -1 } } } },
    rollAbilityCheck(config, dialog) { return [config, dialog]; },
    rollSavingThrow(config, dialog) { return [config, dialog]; }
  };
  const [check, save] = checkRows(actor);
  assert.equal(check.modifier, 5);
  assert.equal(save.modifier, -1);
  assert.deepEqual(rollCheck(actor, {}, save, 'advantage'), [
    { ability: 'str', advantage: true }, { configure: true }
  ]);
  actor.isOwner = false;
  assert.throws(() => rollCheck(actor, {}, check, 'normal'), /权限/);
});

test('chat groups by native origin, handles incoming attacks, omits private and other-token records', () => {
  const actor = { id: 'pc', uuid: 'Actor.pc' };
  const token = { id: 't1' }, tokenUuid = 'Scene.s1.Token.t1';
  const msg = (id, type, data = {}) => ({ id, type, isContentVisible: true, visible: true,
    speaker: { actor: actor.id, scene: 's1', token: token.id }, ...data });
  const usage = msg('usage', 'usage');
  const attack = msg('attack', 'attack', { system: { origin: usage } });
  const privateRoll = msg('private', 'attack', { isContentVisible: false, system: { origin: usage } });
  const incoming = msg('enemy', 'attack', { speaker: { actor: 'NPC', scene: 's1', token: 'npc' },
    system: { targets: [{ token: tokenUuid, actor: actor.uuid }] } });
  const otherToken = msg('other', 'attack', { speaker: { actor: actor.id, scene: 's1', token: 't2' } });
  const messages = [usage, attack, privateRoll, incoming, otherToken];
  const groups = actorWorkflows(messages, actor, token, 's1');
  assert.deepEqual(groups.map(group => group.id), ['usage']);
  assert.equal(logSummary(groups[0]), '攻击 ×1');
  assert.deepEqual(attackChoices(messages, actor, tokenUuid, 's1', token.id).map(message => message.id), ['enemy', 'attack']);
});

test('native chat origin links older rolls and preserves independent usage records', () => {
  const actor = { id: 'pc' };
  const speaker = { actor: actor.id };
  const origin = { id: 'usage', type: 'usage', speaker, isContentVisible: true };
  const legacyRoll = {
    id: 'roll', type: 'attack', speaker, isContentVisible: true,
    getOriginatingMessage() { return origin; }
  };
  const standalone = {
    id: 'later', type: 'usage', speaker, isContentVisible: true,
    system: { origin: { id: 'unrelated-data' } },
    getOriginatingMessage() { return this; }
  };
  const groups = actorWorkflows([origin, legacyRoll, standalone], actor);
  assert.deepEqual(groups.map(group => group.id), ['later', 'usage']);
  assert.deepEqual(groups[1].entries, [legacyRoll]);
});

test('old layout data and queued writes keep per-actor favorites and settings', async () => {
  const actor = { uuid: 'Scene.map.Token.pc' }, other = { uuid: 'Actor.pc' };
  const saved = { [actorKey(actor)]: { pinned: ['first'], order: ['first'], attackLinked: ['a'] } };
  const user = { getFlag: () => saved, async setFlag(module, path, layout) { saved[path.split('.')[1]] = layout; } };
  const store = new LayoutStore(user);
  assert.deepEqual(store.read(actor).attackLinked, ['a']);
  await Promise.all([
    store.update(actor, layout => ({ ...layout, pinned: [...layout.pinned, 'second'], initialTab: 'Spells' })),
    store.update(actor, layout => ({ ...layout, order: reorder(layout.pinned, 'first', 'second') }))
  ]);
  assert.deepEqual(store.read(actor).order, ['second', 'first']);
  assert.equal(store.read(actor).initialTab, 'Spells');
  assert.deepEqual(store.read(other).pinned, []);
  assert.equal(normalizeLayout({ initialTab: '__proto__' }).initialTab, undefined);
});
