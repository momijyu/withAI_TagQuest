import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from '../node_modules/vite/dist/node/index.js';

const root = fileURLToPath(new URL('../..', import.meta.url));
const out = mkdtempSync(join(tmpdir(), 'tq-region-encounters-'));
try {
  await build({ configFile: false, logLevel: 'silent', build: {
    lib: { entry: Object.fromEntries([
      ['presets', 'editor/adventure-presets'], ['model', 'editor/model'], ['url', 'codec/nfc-url'],
      ['locations', 'game/location-names'], ['world', 'game/world'], ['config', 'data/encounters/combat-config'],
    ].map(([name, file]) => [name, join(root, `web/src/${file}.ts`)])), formats: ['es'], fileName: (_, name) => `${name}.mjs` }, outDir: out,
  } });
  const read = name => import(pathToFileURL(join(out, `${name}.mjs`)).href);
  const { createAdventurePreset, appendAdventurePreset } = await read('presets');
  const { encodeWorld, initialWorld } = await read('model');
  const { nfcBudget, readGameHash, defaultPublicBase } = await read('url');
  const { sceneRecommendation } = await read('locations');
  const { createWorldGame } = await read('world');
  const { enemyCatalog } = await read('config');
  const source = JSON.parse(readFileSync(join(root, 'compiler/maps/adventure-large.json')));
  const world = createAdventurePreset('large');
  const scenes = readGameHash(new URL(nfcBudget(encodeWorld(world).bytes, defaultPublicBase(), 496, 5).url).hash);
  const profiles = [
    { ids: [2], rate: 4, level: [1, 6], enemies: [[1, 50], [2, 30], [3, 20]] },
    { ids: [6, 8], rate: 5, level: [7, 12], enemies: [[6, 40], [7, 30], [18, 20], [3, 10]] },
    { ids: [9, 10], rate: 6, level: [13, 18], enemies: [[8, 40], [19, 35], [7, 20], [10, 5]] },
    { ids: [11], rate: 8, level: [18, 24], enemies: [[8, 50], [19, 30], [14, 20]] },
    { ids: [5], rate: 8, level: [20, 26], enemies: [[8, 60], [14, 40]] },
    { ids: [15, 16, 17], rate: 7, level: [25, 35], enemies: [[20, 45], [21, 35], [13, 20]] },
  ];
  for (const { ids, rate, level: [min, max], enemies } of profiles) {
    const encounter = { enabled: true, enemyId: enemies[0][0], rate, enemies: enemies.map(([enemyId, weight]) => ({ enemyId, weight })) };
    for (const id of ids) {
      for (const stages of [source.stages, world.stages, scenes]) assert.deepEqual(stages.find(stage => stage.id === id).encounter, encounter, `stage ${id}: authored/editor/URL rates and weights`);
      const scene = scenes.find(scene => scene.id === id);
      assert.deepEqual(sceneRecommendation(scene), { min, max });
      // Names and source IDs are absent or remapped in URLs. Equivalent ratios still identify the level range.
      assert.deepEqual(sceneRecommendation({ ...scene, id: 200, name: undefined, encounter: { ...encounter, enemies: [...encounter.enemies].reverse().map(entry => ({ ...entry, weight: entry.weight / 5 })) } }), { min, max });
    }
    let roll = 0, cursor = 0;
    const fixture = { id: 0, width: 4, height: 4, spawn: { x: 16, y: 16 }, tiles: new Uint8Array(16).fill(7), entities: [], encounter };
    // One real successful walking step triggers the configured rate, then weighted enemy selection.
    for (const [enemyId, weight] of enemies) {
      for (const selection of [cursor / 100, (cursor + weight - 0.0001) / 100]) {
        const rolls = [(rate - 0.0001) / 100, selection];
        const game = createWorldGame([fixture], 0, () => rolls.shift() ?? .99);
        assert.equal(game.move('right'), true); assert.equal(game.encounter.enemyId, enemyId); assert.equal(rolls.length, 0);
      }
      cursor += weight; assert.ok(enemyCatalog.some(enemy => enemy.id === enemyId));
    }
    for (const chance of [rate / 100, .999999]) {
      const game = createWorldGame([fixture], 0, () => { roll++; return chance; });
      assert.equal(game.move('right'), true); assert.equal(game.encounter, null);
    }
    assert.equal(roll, 2, 'failed encounter rolls do not draw a species');
  }
  const appended = initialWorld(), offset = appended.stages.length;
  appendAdventurePreset(appended, 'large');
  const replay = readGameHash(new URL(nfcBudget(encodeWorld(appended).bytes, defaultPublicBase(), 496, 5).url).hash);
  for (const profile of profiles) for (const originalId of profile.ids) {
    const index = world.stages.findIndex(stage => stage.id === originalId), scene = replay[index + offset];
    assert.notEqual(scene.id, originalId); assert.deepEqual(scene.encounter, world.stages[index].encounter);
    assert.deepEqual(sceneRecommendation(scene), { min: profile.level[0], max: profile.level[1] });
  }
  const prior = JSON.parse(readFileSync(join(root, 'art/adventure/world.json')));
  assert.deepEqual(createAdventurePreset('normal'), prior, 'normal authored data matches its exports');
  for (const id of [1, 7, 12, 13, 14]) assert.equal(world.stages.find(stage => stage.id === id).encounter, undefined, 'towns and safe sanctuaries remain safe');
  for (const scene of scenes.filter(scene => !scene.entities.length && !scene.encounter)) assert.equal(sceneRecommendation(scene), null);
  const lock = JSON.parse(readFileSync(join(root, 'web/scripts/small-world-lock.json')));
  for (const [file, hash] of Object.entries(lock)) assert.equal(createHash('sha256').update(readFileSync(join(root, file))).digest('hex'), hash, file);
  console.log('Regional encounters: ten large-world stages, exact rates/weighted boundaries, Vercel replay/remapped level ranges, safe towns, synchronized normal data and immutable small data passed.');
} finally { rmSync(out, { recursive: true, force: true }); }
