import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {build} from '../node_modules/vite/dist/node/index.js';
const root=fileURLToPath(new URL('../..',import.meta.url)),out=mkdtempSync(join(tmpdir(),'tq-combat-update-'));
try {
  await build({configFile:false,logLevel:'silent',build:{lib:{entry:Object.fromEntries([
    ['battle','game/battle'],['world','game/world'],['player','game/player-state'],['config','data/encounters/combat-config'],['skills','data/skills'],['bounties','data/bounties'],['locations','game/location-names'],
  ].map(([name,file])=>[name,join(root,`web/src/${file}.ts`)])),formats:['es'],fileName:(_,name)=>`${name}.mjs`},outDir:out}});
  const read=name=>import(pathToFileURL(join(out,`${name}.mjs`)).href);
  const {createBattle}=await read('battle'),{createWorldGame}=await read('world'),{createPlayerState}=await read('player');
  const {playerConfig,enemyCatalog}=await read('config'),{findSkill,parseSkillCatalog}=await read('skills'),{bountyCatalog}=await read('bounties'),{sceneRecommendation}=await read('locations');
  const hero={...playerConfig,level:99,maxMp:1000,stats:{hp:1000,attack:10,defense:10,magic:50}};
  const physical={type:'attack',text:'連撃',power:1,hits:2},magic={type:'magic-attack',text:'魔弾',power:1,hits:2};
  const enemy={id:200,name:'試験敵',characterId:'leaf-gel',stats:{hp:9999,attack:100,defense:20,magic:100},actionsPerTurn:2,patterns:{beforeAttacked:[physical],afterAttacked:[physical]}};
  assert.equal(findSkill(22).effect.attackReduction,.3);assert.equal(findSkill(22).effect.freezeChance,.25);
  assert.doesNotMatch(findSkill(22).description,/\d|%|凍結|行動不能|封じ|確率/);assert.equal(findSkill(21).effect.drainFraction,.2);assert.equal(findSkill(21).effect.drainCap,25);
  assert.doesNotMatch(findSkill(21).description,/半分|50%/);
  const weakened=createBattle(enemy,{player:hero,random:()=>.5});weakened.useSkill(22);assert.equal(weakened.coldTurns,1);assert.equal(weakened.attackReduction,.3);assert.doesNotMatch(weakened.text,/凍りつき/);weakened.advance();assert.equal(weakened.playerHp,760,'four physical hits use 70 attack minus 10 defense');assert.equal(weakened.coldTurns,0);assert.equal(weakened.attackReduction,0);weakened.advance();weakened.guard();weakened.advance();assert.equal(weakened.playerHp,580,'next turn uses full attack and guard');
  for(const [roll,frozen]of [[0,true],[.249999,true],[.25,false],[.99,false]]){
    const battle=createBattle(enemy,{player:hero,random:()=>roll});battle.useSkill(22);assert.equal(/凍りつき/.test(battle.text),frozen);battle.advance();assert.equal(battle.playerHp,frozen?1000:760);assert.equal(battle.attackReduction,0,'cold is consumed even on a skipped turn');
  }
  const spellEnemy={...enemy,patterns:{beforeAttacked:[magic],afterAttacked:[magic]}};
  const unaffected=createBattle(spellEnemy,{player:hero,random:()=>.5});unaffected.useSkill(22);unaffected.advance();assert.equal(unaffected.playerHp,600,'attack reduction leaves independent enemy magic intact');
  const boosted=createBattle({...enemy,actionsPerTurn:2,patterns:{beforeAttacked:[physical],afterAttacked:[{type:'boost-attack',text:'強化',power:1.5,turns:2},{...physical,hits:1}]}},{player:hero,random:()=>.5});boosted.useSkill(22);boosted.advance();assert.equal(boosted.playerHp,905,'cold stacks with enemy attack buffs before defense');
  let draws=0;const killed=createBattle({...enemy,stats:{...enemy.stats,hp:1}},{player:hero,random:()=>{draws++;return .1;}});killed.useSkill(22);assert.equal(killed.phase,'victory');assert.equal(draws,1);assert.equal(killed.coldTurns,0);
  const depleted=createBattle(enemy,{player:hero,playerMp:0,random:()=>{throw new Error('ineligible action cannot roll');}});assert.equal(depleted.useSkill(22).ok,false);
  const drain=createBattle(enemy,{player:{...hero,stats:{...hero.stats,magic:9999}},playerHp:1,random:()=>.5});drain.useSkill(21);assert.equal(drain.playerHp,26,'huge magic never drains more than 25 HP');
  const overkill=createBattle({...enemy,stats:{...enemy.stats,hp:5}},{player:hero,playerHp:1,random:()=>.5});overkill.useSkill(21);assert.equal(overkill.playerHp,2);assert.equal(overkill.phase,'victory');assert.equal(overkill.useSkill(21).ok,false);assert.equal(overkill.playerHp,2);
  const hpCap=createBattle(enemy,{player:hero,playerHp:999,random:()=>.5});hpCap.useSkill(21);assert.equal(hpCap.playerHp,1000);
  for(const effect of [{attackReduction:1.1},{attackReduction:-.1},{freezeChance:2},{freezeChance:'25%'},{drainCap:-1},{drainCap:1.5}])assert.throws(()=>parseSkillCatalog([{...findSkill(22),effect:{...findSkill(22).effect,...effect}}]));
  for(const [id,hp,attack,level]of [[15,950,54,18],[16,1550,72,28],[17,3000,95,45]]){const boss=enemyCatalog.find(enemy=>enemy.id===id);assert.equal(boss.stats.hp,hp);assert.equal(boss.stats.attack,attack);assert.equal(bountyCatalog.find(bounty=>bounty.enemyId===id).recommendedLevel,level);assert.deepEqual(sceneRecommendation({id:0,width:1,height:1,tiles:new Uint8Array(1),entities:[{kind:'unique-monster',x:0,y:0,parameters:[],battleEvent:{enemyId:id,once:true}}]}),{min:level,max:level});}
  const dragon=enemyCatalog.find(enemy=>enemy.id===17);assert.equal(dragon.stats.magic,80);
  const novice=createPlayerState({...playerConfig,initialExperience:6000});assert.equal(novice.level,25);const danger=createBattle(dragon,{player:novice.definition,random:()=>.5});danger.attack();danger.advance();assert.equal(danger.playerHp,20);danger.advance();danger.attack();danger.advance();assert.equal(danger.phase,'defeat','unprepared Lv25 cannot survive the breath then tail');
  const scene={id:0,width:6,height:6,spawn:{x:16,y:16},tiles:new Uint8Array(36).fill(7),entities:[{kind:'corral-keeper',x:64,y:0,parameters:[]}],encounter:{enabled:true,rate:100,enemies:[{enemyId:1,weight:1},{enemyId:3,weight:1}]}};
  const weak=[1,3].map(id=>({...enemyCatalog.find(enemy=>enemy.id===id),stats:{hp:1,attack:1,defense:0,magic:0},reward:null}));
  const disk=new Map(),storage={getItem:key=>disk.get(key)??null,setItem:(key,value)=>disk.set(key,value),removeItem:key=>disk.delete(key)};let roll=0;
  let world=createWorldGame([scene],0,()=>roll,{storage,enemies:weak,encounterGraceSteps:0,player:{...playerConfig,initialExperience:97020}});
  for(const [index,id]of [1,3].entries()){roll=index? .9:0;world.move(index?'left':'right');assert.equal(world.battle.enemy.id,id);assert.equal(world.setCompanion(null).ok,false);world.battle.attack();roll=0;world.finishEncounter('victory');assert.equal(world.recruitMonster(true).ok,true);world.interact();}
  assert.deepEqual(world.status.monsters,[1,3]);assert.equal(world.status.companion,1);assert.equal(world.shop,null);assert.equal(world.setCompanion(3).ok,true);assert.equal(world.status.companion,3);
  const before=world.status;assert.equal(world.setCompanion(7).ok,false);assert.deepEqual(world.status,before);
  world=createWorldGame([scene],0,()=>0,{storage,enemies:weak,encounterGraceSteps:0});assert.equal(world.status.companion,3);world.move('right');assert.equal(world.battle.support.name,'森オオカミ');assert.equal(world.setCompanion(1).ok,false);world.battle.escape();world.finishEncounter('escape');assert.equal(world.setCompanion(null).ok,true);world.move('left');assert.equal(world.battle.support,undefined);
  const locks=JSON.parse(readFileSync(join(root,'web/scripts/small-world-lock.json'),'utf8'));for(const[file,sha]of Object.entries(locks))assert.equal(createHash('sha256').update(readFileSync(join(root,file))).digest('hex'),sha,file);
  console.log('Combat update: one-turn physical reduction/proc boundaries/expiry/magic separation, capped drain/overkill, boss danger/levels, field companion swaps/reload/battle locking and unchanged small-world hashes passed.');
}finally{rmSync(out,{recursive:true,force:true});}
