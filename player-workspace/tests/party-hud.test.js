import { partyPlayers, openPlayerSettings } from '../scripts/party-players.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { partyActors, partyPlacement, partyResources } from '../scripts/party-hud.js';

test('party presence prefers assigned users, handles shared owners and keeps GM-only actors neutral', () => {
  const gm = { id: 'gm', isGM: true, active: true };
  const offline = { id: 'offline', active: false };
  const online = { id: 'online', active: true };
  const character = (id, owners) => ({ id, type: 'character', testUserPermission: user => owners.includes(user.id) });
  const assigned = character('assigned', [offline.id, online.id]);
  const shared = character('shared', [offline.id, online.id]);
  const gmOnly = character('gm-only', [gm.id]);
  offline.character = assigned;
  const game = { user: gm, users: [gm, offline, online], actors: {
    party: { system: { members: [assigned, shared, gmOnly].map(actor => ({ actor })) } }
  } };
  const canvas = { ready: true, tokens: { placeables: [assigned, shared, gmOnly].map(actor => ({ actor })) } };
  const presence = () => partyActors(game, canvas).map(({ actor, offline }) => [actor.id, offline]);
  assert.deepEqual(presence(), [['assigned', true], ['shared', false], ['gm-only', false]]);
  online.active = false;
  assert.deepEqual(presence(), [['assigned', true], ['shared', true], ['gm-only', false]]);
  online.character = assigned;
  online.active = true;
  assert.deepEqual(presence(), [['assigned', false], ['shared', false], ['gm-only', false]]);
});

test('party characters require a readable token on the viewed scene, even if assigned or in the main party', () => {
  const scene = { id: 'viewed' };
  const otherScene = { id: 'other' };
  const user = { id: 'player', isGM: false };
  const pc = (id, allowsRead = true) => ({ id, uuid: 'Actor.' + id, type: 'character',
    testUserPermission: (viewer, level) => viewer.isGM || (allowsRead && level === 'OBSERVER') });
  const [here, away, hidden, fog, privatePC] = [pc('here'), pc('away'), pc('hidden'), pc('fog'), pc('private', false)];
  user.character = away;
  const token = (actor, parent = scene, hidden = false) => ({ actor, document: { actorId: actor.id, parent, hidden } });
  const tokens = [token(here), token(here), token(away, otherScene), token(hidden, scene, true),
    { ...token(fog), visible: false }, token(privatePC)];
  const canvas = { ready: true, scene, tokens: { placeables: tokens } };
  const members = [away, fog, here, hidden, privatePC].map(actor => ({ actor }));
  const game = { user, users: [user, { character: here }], actors: { party: { system: { members } } } };
  const names = () => partyActors(game, canvas).map(({ actor }) => actor.id);
  assert.deepEqual(names(), ['here']);
  user.isGM = true;
  assert.deepEqual(names(), ['fog', 'here', 'hidden', 'private']);
  user.isGM = false;
  game.actors.party = null;
  assert.deepEqual(names(), ['here']);
  canvas.scene = otherScene;
  assert.deepEqual(names(), ['away']);
  tokens.splice(2, 1);
  assert.deepEqual(names(), []);
});

test('party resources prefer the named native pools and use legacy counters only as a fallback', () => {
  const feat = (name, identifier, uses) => ({ type: 'feat', name, system: { identifier, uses } });
  const actor = {
    system: { resources: {
      primary: { label: '专注点', max: 6, value: 4 },
      superiorityDice: { label: '旧卓越骰', max: 4, value: 4 },
      channelDivinity: { label: '旧神力', max: 2, value: 1 }
    } },
    items: [
      feat('战技共享池', 'combat-superiority', { max: 4, spent: 1 }),
      { ...feat('不可见', 'channel-divinity-paladin', { max: 2, value: 2 }), isHidden: true },
      { ...feat('未辨认', 'channel-divinity-cleric', { max: 2, value: 2 }),
        system: { identifier: 'channel-divinity-cleric', uses: { max: 2, value: 2 }, identified: false } }
    ]
  };
  assert.deepEqual(partyResources(actor), [
    { name: '战技共享池', kind: 'superiority', max: 4, remaining: 3 },
    { name: '旧神力', kind: 'divinity', max: 2, remaining: 1 }
  ]);
  actor.items.push(feat('引导神力', 'channel-divinity-cleric', { max: 2, value: 0 }));
  assert.deepEqual(partyResources(actor).map(resource => [resource.kind, resource.remaining]), [['superiority', 3], ['divinity', 0]]);
  assert.equal(partyResources({ system: { resources: { primary: actor.system.resources.primary } } })[0].name, '专注点');
});

test('party placement avoids the toolbar and drawer with the full roster', () => {
  const bounds = { left: 12, top: 54, right: 541, bottom: 365 };
  const tools = { left: 12, top: 53, right: 63, bottom: 260 };
  const drawer = { left: 300, top: 135, right: 541, bottom: 365 };
  const placed = partyPlacement(bounds, [tools, drawer], { x: 310, y: 240 }, 172);
  assert.equal(placed.compact, false);
  assert(placed.left >= tools.right);
  assert(placed.left + placed.width <= drawer.left);
  assert(placed.top + placed.height <= bounds.bottom);
});

test('party placement reduces to the handle in tight gaps and has no target when the map is covered', () => {
  const bounds = { left: 12, top: 54, right: 252, bottom: 154 };
  const drawer = { left: 12, top: 88, right: 252, bottom: 154 };
  const placed = partyPlacement(bounds, [drawer], { x: 190, y: 130 }, 170);
  assert.equal(placed.compact, true);
  assert(placed.top + placed.height <= drawer.top);
  assert.equal(partyPlacement(bounds, [bounds], { x: 12, y: 54 }, 170), null);
});

test('player settings resolve assigned PCs, then shared owners, never a GM or observer', () => {
  const gm = { id: 'gm', isGM: true, character: { id: 'pc' } };
  const owner = { id: 'owner', active: true };
  const assigned = { id: 'offline', active: false, character: { id: 'pc' } };
  const observer = { id: 'observer' };
  const users = [gm, owner, assigned, observer];
  const actor = { id: 'synthetic', token: { actorId: 'pc' },
    testUserPermission: (user, level) => user !== observer && level === 'OWNER' };
  assert.deepEqual(partyPlayers(users, actor), [assigned]);
  owner.character = { id: 'pc' };
  assert.deepEqual(partyPlayers(users, actor), [owner, assigned]);
  owner.character = assigned.character = null;
  assert.deepEqual(partyPlayers(users, actor), [owner, assigned]);
  assert.deepEqual(partyPlayers([gm, observer], actor), []);
});

test('player settings recheck the caller and target before invoking the native user sheet', async () => {
  const rendered = [];
  const gm = { id: 'gm', isGM: true };
  const player = { id: 'pc', sheet: { render: options => rendered.push(options) } };
  const game = { user: player, users: new Map([['gm', gm], ['pc', player]]) };
  await openPlayerSettings(game, 'pc');
  game.user = gm;
  await openPlayerSettings(game, 'gm');
  await openPlayerSettings(game, 'missing');
  player.canUserModify = () => false;
  await openPlayerSettings(game, 'pc');
  assert.deepEqual(rendered, []);
  player.canUserModify = (user, action) => user === gm && action === 'update';
  await openPlayerSettings(game, 'pc');
  assert.deepEqual(rendered, [{ force: true }]);
});
