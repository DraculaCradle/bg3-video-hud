import { test } from 'node:test';
import assert from 'node:assert/strict';
import { partyPlacement } from '../scripts/party-hud.js';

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
