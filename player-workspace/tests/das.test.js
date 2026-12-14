import assert from 'node:assert/strict';
import { test } from 'node:test';
import { useOwnedItem } from '../scripts/actions.js';
import { dasAttackRule, dasBasicActivity, dasCanTakeBasic, dasCombatState, dasPending, dasRitual, dasStatus } from '../scripts/das.js';
import { makeRows } from '../scripts/view-model.js';

const fixtureGame = api => ({ modules: new Map([['dnd5e-combat', { active: true, api }]]), user: {} });

test('DAS is optional, and Midi-QOL or upstream standby suppresses integration', () => {
  assert.equal(dasStatus({ modules: new Map() }).api, null);
  const api = { active: true, ui: {}, level: () => 'full' };
  const game = fixtureGame(api);
  assert.equal(dasStatus(game).api, api);
  api.active = false;
  assert.equal(dasStatus(game).api, null);
  api.active = true;
  game.modules.set('midi-qol', { active: true });
  assert.equal(dasStatus(game).api, null);
});

test('movement and budget are read only for the selected owned token and never borrow a linked token movement', () => {
  const actor = { isOwner: true, uuid: 'Actor.owned' };
  const one = { id: 'one', actor, tokenId: 'one-token' };
  const two = { id: 'two', actor, tokenId: 'two-token' };
  const combat = { started: true, combatant: two, combatants: [one, two] };
  const reads = [];
  const api = { ui: { budget: entry => { reads.push(entry.id); return { action: true }; },
    movement: () => { reads.push('movement'); return { left: 7 }; } } };
  const game = { user: {}, combat };
  assert.deepEqual(dasCombatState(api, actor, { id: one.tokenId }, game),
    { budget: { action: true }, movement: undefined, multiattack: undefined });
  assert.deepEqual(dasCombatState(api, actor, null, game), {});
  combat.combatants = [one];
  assert.equal(dasCombatState(api, actor, { id: one.tokenId }, game).movement.left, 7);
  actor.isOwner = false;
  assert.deepEqual(dasCombatState(api, actor, { id: one.tokenId }, game), {});
  assert.deepEqual(reads, ['one', 'one', 'movement']);
});

test('DAS targeting blocks overlapping launches and pending choices are scoped by actor and token', () => {
  const actor = { uuid: 'Actor.owned' };
  const token = { document: { uuid: 'Scene.s.Token.owned' } };
  const pending = [{ actor: actor.uuid, token: token.document.uuid }];
  let targeting = { kind: 'area' };
  const api = { ui: { targeting: () => targeting, awaiting: () => pending } };
  assert.match(dasPending(api, actor, token), /目标/);
  targeting = null;
  assert.match(dasPending(api, actor, token), /结算选择/);
  assert.equal(dasPending(api, actor, { document: { uuid: 'Scene.s.Token.other' } }), '');
  assert.equal(dasPending(api, { uuid: 'Actor.other' }, token), '');
  pending.length = 0;
  assert.equal(dasPending(api, actor, token), '');
});

test('DAS content determines workflow without localized name matching, and works for passive entries', () => {
  const actor = { items: [{ id: 'passive', type: 'feat', name: '任意名称', system: {} }] };
  let level = 'full';
  const shipped = { passive: { cunningStrikes: {} } };
  const api = { level: () => level, content: {
    of: item => ({ entry: level === 'full' && Object.hasOwn(shipped, item.id) ? shipped[item.id] : null }),
    identifierOf: item => ({ id: item.id, from: 'item' }), shipped
  } };
  assert.equal(makeRows(actor, {}).length, 0);
  const [row] = makeRows(actor, {}, api);
  assert.equal(row.linked, true);
  assert.deepEqual(row.managed, { phase: 'sneak', full: true });
  level = 'assisted';
  assert.deepEqual(dasAttackRule(api, actor.items[0]), { phase: 'sneak', full: false });
  assert.equal(dasAttackRule(api, { type: 'feat', name: 'Sneak Attack' }), null);
  assert.equal(dasAttackRule({ content: { of() { throw Error(); } } }, actor.items[0]), null);
});

test('only an owned, visible DAS basic activity or the active GM path can execute a basic action', () => {
  const activity = { id: 'dash', type: 'utility' };
  const item = { id: 'item', system: { activities: [activity] }, getFlag: () => 'dash' };
  const actor = { uuid: 'Actor.a', isOwner: true, items: [item] };
  const token = { id: 't' };
  const user = { isGM: true };
  const game = { user, users: { activeGM: { isSelf: true } }, combat: {
    started: true, combatants: [{ actor, tokenId: token.id }]
  } };
  const api = { basics: { take() {} } };
  assert.deepEqual(dasBasicActivity(api, actor, 'dash'), { item, activity });
  item.isHidden = true;
  assert.equal(dasBasicActivity(api, actor, 'dash'), null);
  assert.equal(dasCanTakeBasic(api, actor, token, 'dash', game), true);
  assert.equal(dasCanTakeBasic(api, actor, token, 'hide', game), false);
  game.users.activeGM.isSelf = false;
  assert.equal(dasCanTakeBasic(api, actor, token, 'dash', game), false);
});

test('managed attack effects use the DAS workflow once and unknown manual effects use DAS native mode', async t => {
  const previous = globalThis.game;
  t.after(() => { globalThis.game = previous; });
  const calls = [];
  const activity = { id: 'replace', use: () => calls.push('replace') };
  const items = [
    { id: 'smite', type: 'feat', system: { activities: [] }, use: () => calls.push('bad') },
    { id: 'command', type: 'feat', system: { activities: [activity] } },
    { id: 'custom', type: 'feat', system: { activities: [] }, use: () => calls.push('native') }
  ];
  const actor = { items, isOwner: true };
  const api = { active: true, ui: {}, content: { of: item => ({
    entry: { smite: { smite: {} }, command: { commandStrike: { activity: activity.id } } }[item.id]
  }) }, level: () => 'full', vanilla: { use: () => calls.push('vanilla') } };
  globalThis.game = fixtureGame(api);
  await assert.rejects(useOwnedItem(actor, 'smite', {}, null), /DAS 在攻击流程/);
  await assert.rejects(useOwnedItem(actor, 'command', {}, null, activity.id, { withoutDas: true }), /DAS 在攻击流程/);
  await useOwnedItem(actor, 'command', {}, null, activity.id);
  await useOwnedItem(actor, 'custom', {}, null, null, { withoutDas: true });
  assert.deepEqual(calls, ['replace', 'vanilla']);
});

test('unprepared ritual requires a live DAS full-mode verdict for the exact activity, and never sets consumption', async t => {
  const previous = globalThis.game;
  t.after(() => { globalThis.game = previous; });
  const calls = [];
  const activity = { id: 'cast', use: config => calls.push(config) };
  const spell = { id: 'ritual', type: 'spell', system: { level: 3, canPrepare: true, prepared: 0, activities: [activity] } };
  const actor = { items: [spell], isOwner: true };
  let level = 'full', mode = 'ritual';
  const api = { active: true, ui: { ritual: () => mode }, level: () => level };
  globalThis.game = fixtureGame(api);
  assert.equal(dasRitual(api, activity), 'ritual');
  await assert.rejects(useOwnedItem(actor, spell.id, {}, null, 'wrong'), /未准备/);
  await useOwnedItem(actor, spell.id, {}, 'click', 'cast');
  assert.deepEqual(calls, [{ event: 'click' }]);
  mode = 'ask';
  await assert.rejects(useOwnedItem(actor, spell.id, {}, null, 'cast'), /未准备/);
  mode = 'ritual';
  level = 'assisted';
  await assert.rejects(useOwnedItem(actor, spell.id, {}, null, 'cast'), /未准备/);
});
