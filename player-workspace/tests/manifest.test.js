import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

test('the install manifest declares support for both requested dnd5e patch versions', async () => {
  const manifest = JSON.parse(await readFile(new URL('../module.json', import.meta.url), 'utf8'));
  const system = manifest.relationships.systems.find(system => system.id === 'dnd5e');
  assert.equal(system.type, 'system');
  assert.deepEqual(system.compatibility, {
    minimum: '6.1.1', verified: '6.1.2', maximum: '6.1.2'
  });
});

test('official module uses a distinct install and update channel', async () => {
  const m = JSON.parse(await readFile(new URL('../module.json', import.meta.url), 'utf8'));
  assert.equal(m.id, 'player-workspace');
  assert(m.manifest.endsWith('/refs/heads/player-workspace/player-workspace/module.json'));
  assert(m.download.endsWith('/player-workspace-v' + m.version + '/player-workspace-foundry-v' + m.version + '.zip'));
  assert(m.relationships.conflicts.some(entry => entry.id === 'player-workspace-demo'));
});
