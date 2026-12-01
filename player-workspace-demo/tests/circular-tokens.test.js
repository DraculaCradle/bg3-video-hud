import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CircularTokens } from '../scripts/circular-tokens.js';

const point = (x, y) => ({ x, y, set(a, b) { this.x = a; this.y = b; } });

class Graphics {
  scale = point(1, 1);
  position = point(0, 0);
  circles = [];
  clear() { this.circles = []; return this; }
  beginFill() { return this; }
  endFill() { return this; }
  lineStyle(width, color) { this.stroke = { width, color }; return this; }
  drawCircle(x, y, radius) { this.circles.push({ x, y, radius, ...this.stroke }); return this; }
  destroy() { this.destroyed = true; }
}

function display() {
  return { position: point(0, 0), visible: true, renderable: true, children: [],
    addChild(child) { this.children.push(child); return child; } };
}

test('circular token artwork follows native scale, visibility and owner color, then restores native rendering', t => {
  globalThis.PIXI = { Graphics };
  t.after(() => { delete globalThis.PIXI; });
  const character = { id: 'pc' };
  const owner = { character, color: { css: '#678abc' } };
  const game = { users: [owner, { isGM: true, active: true, color: '#bb3355' }], user: { isGM: false } };
  const token = Object.assign(display(), {
    actor: character, mesh: { ...display(), scale: point(-2, 4), mask: null },
    border: { visible: false, renderable: true },
    document: { alpha: 0.7, getSize: () => ({ width: 120, height: 80 }) }
  });
  token.position.set(25, 35);
  token.mesh.position.set(85, 75);
  const canvas = { ready: true, tokens: { placeables: [token] } };
  const circles = new CircularTokens(game);
  circles.setActive(true, canvas);
  const [ring] = token.children;
  const mask = token.mesh.mask;
  assert.equal(mask.circles[0].radius, 40);
  assert.deepEqual([mask.scale.x, mask.scale.y], [-0.5, 0.25]);
  assert.deepEqual([ring.position.x, ring.position.y, ring.alpha], [60, 40, 0.7]);
  assert.equal(ring.circles.at(-1).color, '#678abc');
  assert.equal(token.border.renderable, false);

  owner.color.css = '#33cc77';
  token.border.visible = true;
  token.mesh.visible = false;
  circles.refresh(token);
  assert.equal(token.children.length, 1);
  assert.equal(ring.visible, false);
  assert.deepEqual(ring.circles.at(-1), { x: 0, y: 0, radius: 37.5, width: 5, color: '#33cc77' });

  token.document.hidden = true;
  circles.refresh(token);
  assert.equal(token.mesh.mask, null);
  assert.equal(token.border.renderable, true);
  assert(mask.destroyed && ring.destroyed);

  token.document.hidden = false;
  circles.refresh(token);
  const lastMask = token.mesh.mask;
  circles.setActive(false);
  assert.equal(token.mesh.mask, null);
  assert.equal(token.border.renderable, true);
  assert(lastMask.destroyed);
});

test('circular tokens leave an external mask intact and fall back to the GM color for an unassigned actor', t => {
  globalThis.PIXI = { Graphics };
  t.after(() => { delete globalThis.PIXI; });
  const game = { users: [{ isGM: true, active: true, color: '#bb3355' }], user: { isGM: true } };
  const originalMask = new Graphics();
  const token = Object.assign(display(), {
    actor: { id: 'npc' }, mesh: { ...display(), scale: point(1, 1), mask: originalMask },
    border: { renderable: true },
    document: { getSize: () => ({ width: 100, height: 100 }) }
  });
  const circles = new CircularTokens(game);
  circles.setActive(true, { ready: true, tokens: { placeables: [token] } });
  assert.equal(token.mesh.mask, originalMask);
  assert.equal(token.children.length, 0);
  assert.equal(token.border.renderable, true);

  token.mesh.mask = null;
  circles.refresh(token);
  assert.equal(token.children[0].circles.at(-1).color, '#bb3355');
  token.mesh.mask = originalMask;
  circles.refresh(token);
  assert.equal(token.mesh.mask, originalMask);
  assert.equal(token.border.renderable, true);
  assert.equal(originalMask.destroyed, undefined);
});
