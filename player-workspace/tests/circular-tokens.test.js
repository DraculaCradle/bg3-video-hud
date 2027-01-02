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
    addChild(child) { return this.addChildAt(child, this.children.length); },
    addChildAt(child, index) { child.parent = this; this.children.splice(index, 0, child); return child; },
    getChildIndex(child) { return this.children.indexOf(child); } };
}

test('circular token artwork follows native scale, visibility and owner color, then restores native rendering', t => {
  globalThis.PIXI = { Graphics };
  t.after(() => { delete globalThis.PIXI; });
  const character = { id: 'pc', type: 'character' };
  const owner = { character, color: { css: '#678abc' } };
  const game = { users: [owner, { isGM: true, active: true, color: '#bb3355' }], user: { isGM: false } };
  const token = Object.assign(display(), {
    actor: character, mesh: { ...display(), scale: point(-2, 4), mask: null },
    border: { visible: false, renderable: true },
    document: { alpha: 0.7, getSize: () => ({ width: 120, height: 80 }) }
  });
  token.position.set(25, 35);
  token.mesh.position.set(85, 75);
  token.voidMesh = token.addChild({ zIndex: 0 });
  token.detectionFilterMesh = token.addChild({ zIndex: 0 });
  const bars = token.bars = token.addChild({ zIndex: 0, visible: true });
  const canvas = { ready: true, tokens: { placeables: [token] } };
  const circles = new CircularTokens(game);
  circles.setActive(true, canvas);
  const ring = token.children.find(child => child instanceof Graphics);
  assert.deepEqual(token.children.slice().sort((a, b) => a.zIndex - b.zIndex),
    [token.voidMesh, token.detectionFilterMesh, ring, bars]);
  const mask = token.mesh.mask;
  assert.equal(mask.eventMode, "none");
  assert.equal(mask.circles[0].radius, 40);
  assert.deepEqual([mask.scale.x, mask.scale.y], [-0.5, 0.25]);
  assert.deepEqual([ring.position.x, ring.position.y, ring.alpha], [60, 40, 0.7]);
  assert.equal(ring.circles.at(-1).color, '#678abc');
  assert.equal(token.border.renderable, false);

  owner.color.css = '#33cc77';
  token.border.visible = true;
  token.mesh.visible = false;
  circles.refresh(token);
  assert.equal(token.children.length, 4);
  assert.equal(ring.visible, false);
  assert.deepEqual(ring.circles.at(-1), { x: 0, y: 0, radius: 36.5, width: 7, color: '#33cc77' });

  token.document.hidden = true;
  circles.refresh(token);
  assert.equal(token.mesh.mask, null);
  assert.equal(token.border.renderable, true);
  assert(mask.destroyed && ring.destroyed);
  assert.equal(bars.parent, token);
  assert.equal(bars.zIndex, 0);
  assert.equal(bars.visible, true);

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
    actor: { id: 'pc', type: 'character' }, mesh: { ...display(), scale: point(1, 1), mask: originalMask },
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

test('only PC tokens allocate artwork and movement reuses the owner color and native dimensions', t => {
  globalThis.PIXI = { Graphics };
  t.after(() => { delete globalThis.PIXI; });
  let sizeReads = 0;
  let userReads = 0;
  let width = 100;
  const makeToken = type => Object.assign(display(), {
    actor: { id: type, type }, mesh: { ...display(), scale: point(1, 1), mask: null },
    border: { renderable: true },
    document: { getSize() { sizeReads++; return { width, height: 100 }; } }
  });
  const pc = makeToken('character');
  const otherTokens = ['npc', 'npc', 'vehicle', 'group', undefined].map(makeToken);
  const canvas = { ready: true, tokens: { placeables: [pc, ...otherTokens] } };
  const owner = { character: pc.actor, color: '#225588' };
  const circles = new CircularTokens({ user: owner, get users() { userReads++; return [owner]; } });
  circles.setActive(true, canvas);

  assert(otherTokens.every(token => !token.children.length && token.mesh.mask === null && token.border.renderable));
  const [ring] = pc.children;
  assert.equal(ring.circles.at(-1).width, 5);
  const originalGeometry = ring.circles;
  for (let frame = 1; frame <= 60; frame++) {
    pc.position.set(frame, 0);
    pc.mesh.position.set(frame + 50, 50);
    circles.refresh(pc, { refreshPosition: true });
  }
  assert.equal(sizeReads, 1);
  assert.equal(userReads, 1);
  assert.equal(ring.circles, originalGeometry);

  width = 80;
  circles.refresh(pc, { refreshSize: true });
  assert.equal(pc.mesh.mask.circles[0].radius, 40);
  assert.equal(sizeReads, 2);
  assert.equal(userReads, 1);
  owner.color = '#ee6622';
  circles.sync(canvas, pc.actor);
  assert.equal(ring.circles.at(-1).color, '#ee6622');

  pc.actor = { id: 'npc', type: 'npc' };
  circles.refresh(pc, { refreshPosition: true });
  assert(pc.border.renderable && ring.destroyed);
  assert.equal(pc.mesh.mask, null);
});

test('PC ring and outline scale with scene grid pixels and fit fractional tokens', t => {
  globalThis.PIXI = { Graphics };
  t.after(() => { delete globalThis.PIXI; });
  const grid = { size: 100 };
  let gridReads = 0;
  let tokenSize = 1;
  const token = Object.assign(display(), {
    actor: { id: 'pc', type: 'character' }, mesh: { ...display(), scale: point(1, 1), mask: null },
    border: { visible: false, renderable: true },
    document: {
      parent: { get grid() { gridReads++; return grid; } },
      getSize: () => ({ width: grid.size * tokenSize, height: grid.size * tokenSize })
    }
  });
  const circle = new CircularTokens({ user: { isGM: true }, users: [] });
  circle.setActive(true, { ready: true, tokens: { placeables: [token] } });
  const [ring] = token.children;
  const widths = () => ring.circles.map(({ width }) => width);
  assert.deepEqual(widths(), [7, 5]);

  grid.size = 200;
  circle.refresh(token, { refreshSize: true });
  assert.deepEqual(widths(), [14, 10]);
  assert.equal(token.mesh.mask.circles[0].radius, 100);
  const geometry = ring.circles;
  circle.refresh(token, { refreshPosition: true });
  assert.equal(ring.circles, geometry);
  assert.equal(gridReads, 2);

  token.border.visible = true;
  circle.refresh(token, { refreshState: true });
  assert.deepEqual(widths(), [18, 14]);
  grid.size = 50;
  circle.refresh(token, { refreshShape: true });
  assert.deepEqual(widths(), [4.5, 3.5]);
  assert.equal(token.mesh.mask.circles[0].radius, 25);

  tokenSize = 0.25;
  circle.refresh(token, { refreshSize: true });
  assert.equal(ring.circles.at(-1).width, 6.25 / 3);
});
