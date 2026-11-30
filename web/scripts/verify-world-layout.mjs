import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from '../node_modules/vite/dist/node/index.js';
const root = fileURLToPath(new URL('../..', import.meta.url)), out = mkdtempSync(join(tmpdir(), 'tq-world-layout-'));
try {
  await build({ configFile: false, logLevel: 'silent', build: { lib: {
    entry: Object.fromEntries([['presets','editor/adventure-presets'],['model','editor/model'],['validation','editor/validation'],['url','codec/nfc-url'],['walking','game/walking'],['world','game/world'],['exits','data/stage-exits'],['config','data/encounters/combat-config'],['dialogues','data/interactions']].map(([name,file])=>[name,join(root,`web/src/${file}.ts`)])),
    formats: ['es'], fileName: (_, name) => `${name}.mjs`,
  }, outDir: out } });
  const read = name => import(pathToFileURL(join(out,`${name}.mjs`)).href);
  const { createAdventurePreset } = await read('presets'), { encodeWorld, toSceneData } = await read('model'), { validateWorld } = await read('validation');
  const { nfcBudget, defaultPublicBase, readGameHash } = await read('url'), { canStand } = await read('walking'), { createWorldGame } = await read('world');
  const { exitArrival } = await read('exits'), { playerConfig } = await read('config'), { dialogueTemplates } = await read('dialogues');
  const moves = [['back',0,-16],['front',0,16],['left',-16,0],['right',16,0]];
  const pass = (scene,p,dx,dy) => Array.from({length:16},(_,i)=>({x:p.x+dx*(i+1)/16,y:p.y+dy*(i+1)/16})).every(point=>canStand(scene,point));
  function reach(scene,start) {
    const queue=[start],seen=new Set();
    for(let i=0;i<queue.length;i++) {
      const p=queue[i],key=`${p.x},${p.y}`;if(seen.has(key)||!canStand(scene,p))continue;seen.add(key);
      for(const [,dx,dy]of moves)if(pass(scene,p,dx,dy))queue.push({x:p.x+dx,y:p.y+dy});
    }
    return seen;
  }
  const danger = JSON.parse(readFileSync(join(root,'compiler/maps/danger-regions.json')));
  for(const [size,count]of [['normal',16],['large',28]]) {
    const world=createAdventurePreset(size);assert.equal(world.stages.length,count);
    assert.deepEqual(validateWorld(world).filter(issue=>!issue.text.includes('開始位置なし')),[]);
    const scenes=readGameHash(new URL(nfcBudget(encodeWorld(world).bytes,defaultPublicBase(),496,5).url).hash);
    const regionIds=world.stages.filter(stage=>danger.stages.some(region=>region.name===stage.name)).map(stage=>stage.id);
    for(const [index,entry]of danger.worldEntrances[size].entries()) {
      const host=scenes.find(scene=>scene.id===entry.stageId),outgoing=host.exits.find(exit=>exit.x===entry.x&&exit.y===entry.y);
      assert.equal(outgoing.targetStageId,regionIds[index*2]);
      const region=scenes.find(scene=>scene.id===outgoing.targetStageId),back=region.exits.find(exit=>exit.targetStageId===host.id);
      assert.deepEqual([back.targetX,back.targetY],[entry.x,entry.y+1]);
      assert.ok(host.entities.some(entity=>entity.kind==='signpost'&&entity.x===entry.warningX*16&&entity.y===entry.warningY*16));
      const arrival=exitArrival(back);assert.ok(canStand(host,arrival));
      assert.ok(moves.some(([,dx,dy])=>pass(host,arrival,dx,dy)&&!host.exits.some(exit=>exit.x*16===arrival.x+dx&&exit.y*16-16===arrival.y+dy)), 'a return arrival must have a way off the portal, beyond a blocking sign or sea');
    }
    const starter=scenes.find(scene=>scene.id===2),town=starter.exits.find(exit=>exit.targetStageId===1);
    if(size==='normal')for(const entry of danger.worldEntrances.normal)assert.ok(Math.abs(town.x-entry.x)+Math.abs(town.y-entry.y)>=15,'advanced entrances are far from the initial town');
    else {
      assert.ok(!starter.exits.some(exit=>regionIds.includes(exit.targetStageId)));
      assert.deepEqual(danger.worldEntrances.large.map(entry=>entry.stageId),[10,15,15]);
      assert.ok(!scenes.find(scene=>scene.id===6).exits.some(exit=>exit.targetStageId===15),'the frontier is reached after the eastern continent');
      assert.ok(scenes.find(scene=>scene.id===10).exits.some(exit=>exit.targetStageId===15));
      const east=scenes.find(scene=>scene.id===10),guard=east.entities.find(entity=>entity.kind==='demon-guard');
      assert.ok(guard);assert.ok(!scenes.find(scene=>scene.id===15).entities.some(entity=>entity.kind==='demon-guard'));
      const entrance=east.exits.find(exit=>exit.targetStageId===5),target={x:entrance.x*16,y:entrance.y*16-16};
      const start=exitArrival(scenes.find(scene=>scene.id===6).exits.find(exit=>exit.targetStageId===10));
      assert.equal(reach(east,start).has(`${target.x},${target.y}`),false,'the castle has no detour around the living guard');
      assert.equal(reach({...east,entities:east.entities.filter(entity=>entity!==guard)},start).has(`${target.x},${target.y}`),true,'victory opens the only castle crossing');
      assert.match(dialogueTemplates[guard.dialogue.id].text,/魔王城へ続く唯一の橋.*侵入者/s);
      const hero={...playerConfig,initialExperience:97020,stats:{hp:9999,attack:9999,defense:9999,magic:10}};
      const fixture=scenes.map(scene=>scene.id===east.id?{...scene,spawn:{x:guard.x,y:guard.y+16}}:scene);
      const game=createWorldGame(fixture,east.id,()=>.999999,{player:hero});
      const talk=()=>{assert.equal(game.move('back'),false);for(let i=0;!game.encounter;i++){assert.ok(i<10);game.interact();}};
      talk();game.battle.escape();game.finishEncounter('escape');assert.ok(game.visibleEntities.some(entity=>entity.kind==='demon-guard'));
      talk();game.battle.attack();assert.equal(game.battle.phase,'victory');game.finishEncounter('victory');
      for(let i=0;game.message;i++){assert.ok(i<10);game.interact();}
      assert.equal(game.cleared,false);assert.ok(!game.visibleEntities.some(entity=>entity.kind==='demon-guard'));
      assert.ok(reach({...game.scene,entities:game.visibleEntities},game.position).has(`${target.x},${target.y}`));
      for(const kind of ['world-town','world-forest-entrance','world-cave'])assert.ok(starter.entities.some(entity=>entity.kind===kind));
    }
  }
  const lock=JSON.parse(readFileSync(join(root,'web/scripts/small-world-lock.json')));
  for(const [file,hash]of Object.entries(lock))assert.equal(createHash('sha256').update(readFileSync(join(root,file))).digest('hex'),hash,file);
  console.log('World layout: remote staged danger routes, paired returns/no trapped arrivals, all routes and inspection points, unique castle guard crossing/escape/victory and immutable small files passed.');
} finally { rmSync(out,{recursive:true,force:true}); }
