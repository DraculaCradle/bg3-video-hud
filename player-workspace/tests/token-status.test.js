import { test } from 'node:test';
import assert from 'node:assert/strict';
import { statusArc } from '../scripts/token-status.js';
import { actorKey, LayoutStore } from '../scripts/persistence.js';

test('status arc stays centred with equal gaps on small, large and rectangular tokens', () => {
  for (const [w, h] of [[50,50], [100,100], [200,200], [200,100], [100,200]]) {
    for (const n of [0,1,2,3,4,5,8,12,24]) for (const das of [true,false]) {
      const points = statusArc(w, h, n, 100, das);
      assert.equal(points.length, n);
      points.forEach(({ x, y, diameter }, i) => {
        const other = points[n-1-i];
        assert(Math.abs(x + other.x - w) < 1e-6 && Math.abs(y - other.y) < 1e-6);
        assert(diameter > 0 && y < h/2);
        if (i) {
          const distance = Math.hypot(x - points[i-1].x, y - points[i-1].y);
          const gap = distance - diameter * (1 + 3 * 0.055);
          assert(gap >= diameter * 0.09 && gap <= diameter * 0.10);
        }
        if (das && Math.min(w, h) >= 100) assert(Math.hypot(x-7.8, y-7.8) > diameter/2 + 15);
      });
    }
  }
});

test('legacy layouts are read per actor, edits only touch the official ID', async () => {
  const actor = { uuid: 'Actor.test' }, other = { uuid: 'Actor.other' };
  const old = { [actorKey(actor)]: { pinned: ['one'] }, [actorKey(other)]: { pinned: ['two'] } };
  const current = {};
  const store = new LayoutStore({
    flags: { 'player-workspace-demo': { layouts: old } },
    getFlag(scope) { assert.equal(scope, 'player-workspace'); return current; },
    async setFlag(scope, path, layout) {
      assert.equal(scope, 'player-workspace');
      current[path.split('.')[1]] = layout;
    }
  });
  assert.deepEqual(store.read(actor).pinned, ['one']);
  await store.update(actor, layout => ({ ...layout, pinned: [] }));
  assert.deepEqual(store.read(actor).pinned, []);
  assert.deepEqual(old[actorKey(actor)].pinned, ['one']);
  assert.deepEqual(store.read(other).pinned, ['two']);
});
