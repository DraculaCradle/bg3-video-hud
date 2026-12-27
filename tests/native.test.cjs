const {test}=require("node:test");
const assert=require("node:assert/strict");
const {sample,item,adventurer}=require("./actor.cjs");
const {characterData,visibleItems,isBag}=require("../scripts/character.mjs");
const {moveItem}=require("../scripts/transfer.mjs");
const {pageData,canPrepare,editFields}=require("../scripts/pages.mjs");
const {configure,controls,dasAdapter,handleEffect,toggleFavorite,sceneToken}=require("../scripts/native.mjs");

test("pouches never accept drops and viewing existing contents is non-destructive",async()=>{
  const actor=sample();
  for (const name of ["钱袋","钱包 Pouch","法术材料包","Component Pouch"]) assert.equal(isBag(item(name,"container")),false);
  const pouch=item("改名的钱包","container");
  pouch._stats={compendiumSource:"Compendium.dnd5e.equipment24.Item.phbagPouch000000"};
  pouch.system.currency={gp:17};
  const real=item("钱包","container");
  real.system.identifier="bag-of-holding";
  const component=item("Materials","container");
  component.system.identifier="component-pouch";
  actor.items.push(pouch,component,real,item("珍珠","loot",false,null,pouch.id));
  const previous=structuredClone(actor);
  const data=characterData(actor,"all",{},false);
  assert.equal(data.bags.some(b=>b.id===pouch.id||b.id===component.id),false);
  assert.equal(data.bags.some(b=>b.id===real.id),true);
  assert.equal(data.cells.find(c=>c?.id==="珍珠").bag,pouch.name);
  assert.equal(data.cells.find(c=>c?.id===pouch.id).containerId,undefined);
  await assert.rejects(moveItem(actor,"绳索",{bag:pouch.id}),/无法放入/);
  assert.deepEqual(actor,previous);
});

test("native thresholds, multiclass dice, XP, creature type and all appearance fields",()=>{
  const actor=sample();
  actor.classes.bard={name:"吟游诗人",system:{levels:2}};
  actor.system.attributes.hd={value:4,max:9,bySize:{d10:2,d8:2}};
  actor.system.details.type={value:"humanoid",subtype:"矮人"};
  actor.system.details.xp={value:50200,pct:27,max:64000};
  for(const [value,tier] of [[39,"轻载"],[40,"中载"],[93,"中载"],[94,"重载"],[271,"超载"]]){
    Object.assign(actor.system.attributes.encumbrance,{value,mod:2,thresholds:{encumbered:39,heavilyEncumbered:93}});
    const d=characterData(actor,"all",{creatureTypes:{humanoid:{label:"类人"}}},false);
    assert.equal(d.weight.tier,tier);
    assert.equal(d.weight.mod,2);
    assert.equal(d.hd.dice.length,2);
    assert.equal(d.level,9);
    assert.equal(d.xp.pct,27);
    assert.equal(d.creature,"类人 · 矮人");
  }
  const fields=editFields(actor,"background",{},true);
  for(const key of ["gender","age","height","weight","alignment","faith","eyes","skin","hair","appearance"]) {
    assert.ok(fields.some(f=>f.path==="system.details."+key));
  }
});

test("empty levels retain slots, cantrips never prepare, selected spell DC and live slot values",async()=>{
  const actor=adventurer();
  actor.system.spells.spell3={value:2,max:2};
  const spell=actor.items.find(i=>i.name==="虔诚护盾");
  spell.system.activities[0].save={ability:new Set(["wis"]),dc:{value:16}};
  spell.labels.target="1 生物";
  spell.system.properties=new Set(["concentration"]);
  const read=async()=>(await pageData(actor,visibleItems(actor),"spells","all",{},false)).spellGroups;
  const groups=await read();
  assert.equal(groups[0].slots.length,0);
  assert.equal(groups[0].spells[0].canPrepare,false);
  assert.deepEqual(groups.map(g=>g.key),["spell0","pact","spell1","spell2","spell3"]);
  assert.deepEqual(groups[1].slots.map(s=>s.key),["pact"]);
  assert.deepEqual(groups[3].slots.map(s=>s.key),["spell2"]);
  assert.equal(groups[4].spells.length,0);
  const row=groups[2].spells.find(s=>s.id===spell.id);
  assert.ok(row.canPrepare && row.concentration);
  assert.equal(row.roll,"WIS 16");
  assert.equal(row.target,"1 生物");
  actor.system.spells.pact.value=0;
  assert.equal((await read())[1].slots[0].value,0);
  assert.equal((await read())[3].slots[0].value,2);
  spell.flags={dnd5e:{cachedFor:"activity"}};
  assert.equal(canPrepare(spell),false);
  spell.flags={};
  spell.hasRecharge=true;
  assert.equal(canPrepare(spell),false);
});

test("linked and unlinked tokens, native configuration, permission changes and favorite removal",async()=>{
  const actor=sample(), calls=[];
  const token={id:"a",sheet:{render:()=>calls.push("scene")}};
  global.game={user:{isGM:false}};
  global.dnd5e={applications:{actor:{}}};
  global.canvas={tokens:{controlled:[{actor,document:token},{actor,document:{id:"b"}}]}};
  assert.equal(sceneToken(actor),null);
  actor.token=token;
  assert.equal(sceneToken(actor),token);
  await configure(actor,{},{dataset:{config:"token",id:"a"}});
  actor.system.favorites=[{type:"item",id:".Item.晨曦战盔"}];
  actor.system.hasFavorite=id=>actor.system.favorites.some(f=>f.id===id);
  actor.system.removeFavorite=id=>calls.push(id);
  await toggleFavorite(actor,actor.items[0]);
  actor.isOwner=false;
  await toggleFavorite(actor,actor.items[0]);
  await configure(actor,{},{dataset:{config:"token",id:"a"}});
  assert.deepEqual(calls,["scene",".Item.晨曦战盔"]);
});

test("effects respect concealment, concentration, immunity, exhaustion limits and ownership",async()=>{
  const actor=sample(), calls=[];
  global.CONFIG={DND5E:{conditionTypes:{exhaustion:{levels:6},poisoned:{}}}};
  actor.system.traits.ci={value:new Set(["poisoned"])};
  actor.system.conditions.exhaustion=6;
  actor.toggleStatusEffect=(id,{levels}={})=>calls.push([id,levels]);
  const effect={id:"focus",type:"condition",deleteDialog:()=>calls.push("confirm")};
  actor.effects=[effect,{id:"secret",isConcealed:true,deleteDialog:effect.deleteDialog}];
  actor.concentration={effects:new Set([effect])};
  actor.endConcentration=e=>calls.push(e.id);
  await handleEffect(actor,{operation:"delete",id:"focus"});
  await handleEffect(actor,{operation:"delete",id:"secret"});
  await handleEffect(actor,{operation:"end",id:"focus"});
  for(const id of ["exhaustion","poisoned"]) await handleEffect(actor,{operation:"condition",id});
  await handleEffect(actor,{operation:"condition",id:"exhaustion",delta:"-1"});
  actor.isOwner=false;
  await handleEffect(actor,{operation:"end",id:"focus"});
  assert.deepEqual(calls,["focus",["exhaustion",-1]]);
});

test("DAS optional adapter uses extension classification and never invents a badge",async()=>{
  const actor=sample(),doc=actor.items[0];
  global.game={user:{isGM:false},modules:new Map()};
  assert.equal(await dasAdapter(),undefined);
  global.game.user.isGM=true;
  assert.equal(await dasAdapter(),undefined);
  assert.equal(controls(actor,doc).badge,undefined);
  assert.equal(controls(actor,doc,{automationOfItem(){throw Error()}}).badge,undefined);
  const badge=controls(actor,doc,{automationOfItem:()=>({level:"rule",rules:["test"]}),reportOf:()=>({note:"说明"})}).badge;
  assert.deepEqual([badge.label,badge.hint,badge.reported,badge.note],["DAS","test",true,"说明"]);
});

test("scores use original fields, temporary HP is available while locked and values cannot bypass ownership",async()=>{
  const {updateNumber}=require("../scripts/native.mjs");
  const actor=sample(),writes=[];
  actor._source={system:{abilities:{str:{value:8}}}};
  actor.update=patch=>writes.push(patch);
  const strength=characterData(actor,"all",{},false).abilities[0];
  assert.deepEqual([strength.base,strength.score],[8,10]);
  for (const [key,n,edit] of [["str",19,false],["temp",-5,false],["str",2.5,true],["ac",14,true],["temp",NaN,true]]) {
    assert.equal(await updateNumber(actor,key,n,edit),false);
  }
  await updateNumber(actor,"temp",0,false);
  await updateNumber(actor,"str",24,true);
  actor.isOwner=false;
  await updateNumber(actor,"temp",30,true);
  await updateNumber(actor,"str",22,true);
  assert.deepEqual(writes,[{"system.attributes.hp.temp":0},{"system.abilities.str.value":24}]);
});

test("action favorites include individual native activities without selecting their siblings",async()=>{
  const actor=adventurer();
  const sword=actor.items.find(i=>i.id==="逐光长剑");
  sword.system.activities.push({id:"other",activation:{type:"reaction"}});
  actor.system.favorites=[{type:"activity",id:".Item.逐光长剑.Activity.other"}];
  const read=async()=>(await pageData(actor,visibleItems(actor),"actions","all",{},false)).actions.filter(a=>a.favorite).map(a=>a.activity);
  assert.deepEqual(await read(),["other"]);
  actor.system.favorites=[{type:"item",id:".Item.逐光长剑"}];
  assert.deepEqual(await read(),["挥砍","other"]);
});

test("the file browser rechecks ownership and exact scene target before updating artwork",async()=>{
  const {editImage}=require("../scripts/native.mjs");
  let choose,editing=true;
  const writes=[],warnings=[];
  global.ui={notifications:{warn:msg=>warnings.push(msg)}};
  global.game={world:{id:"test"},user:{can:key=>key==="FILES_BROWSE"}};
  global.foundry={applications:{apps:{FilePicker:{implementation:class {
    constructor({callback}) { choose=callback; }
    browse() { return Promise.resolve(); }
  }}}}};
  const base={isOwner:true,update:patch=>writes.push(["base",patch])};
  const actor={isToken:true,isOwner:true,token:{id:"scene",baseActor:base,update:patch=>writes.push(["token",patch])},
    update:patch=>writes.push(["actor",patch])};
  const select=config=>editImage(actor,{dataset:{config,id:"scene"}},()=>editing);
  await assert.rejects(editImage(actor,{dataset:{upload:"portrait"}},()=>true),/上传权限/);
  await select("prototype");
  await choose("token.webp");
  await select("scene");
  await choose("local.webp");
  await select("portrait");
  editing=false;
  await choose("wrong.webp");
  editing=true;
  await select("scene");
  actor.token={...actor.token};
  await choose("stale.webp");
  actor.isOwner=false;
  await assert.rejects(select("portrait"),/编辑权限/);
  assert.equal(warnings.length,2);
  assert.deepEqual(writes,[["base",{"prototypeToken.texture.src":"token.webp"}],["token",{"texture.src":"local.webp"}]]);
});

test("XP respects milestone rules and coins can only update the owner's five native denominations", async()=>{
  const {updateNumber}=require("../scripts/native.mjs");
  const actor=sample(),updates=[];
  actor.update=confirmedUpdate(actor,updates);
  let mode="noxp";
  global.game={settings:{get:()=>mode}};
  assert.equal(await updateNumber(actor,"xp",500,true),false);
  mode="xp";
  assert.equal(await updateNumber(actor,"xp",500,false),false);
  assert.equal(await updateNumber(actor,"xp",500,true),true);
  for(const key of ["pp","gp","ep","sp","cp"]) {
    assert.equal(await updateNumber(actor,key,0,false),true);
    assert.deepEqual(updates.at(-1),{["system.currency."+key]:0});
    assert.equal(await updateNumber(actor,key,-1,true),false);
    assert.equal(await updateNumber(actor,key,0.5,true),false);
  }
  assert.equal(await updateNumber(actor,"currency.gp",50,true),false);
  for(const patch of [{isOwner:false},{isOwner:true,limited:true},{limited:false,pack:"test"}]){
    Object.assign(actor,patch);
    for(const key of ["xp","gp"]) assert.equal(await updateNumber(actor,key,1,true),false);
  }
  assert.deepEqual(updates[0],{"system.details.xp.value":500});
  assert.equal(updates.length,6);
});

test("item charges distinguish empty pools from unlimited and hidden uses",()=>{
  const actor=sample();
  const herb=actor.items.find(i=>i.id==="草药工具");
  const cell=gm=>characterData(actor,"all",{},gm).cells.find(i=>i?.id===herb.id);
  assert.equal(cell(false).charges,undefined);
  herb.system.uses={spent:3,max:"3"};
  assert.equal(cell(false).charges,"0/3");
  herb.system.uses={value:2,spent:0,max:4};
  assert.equal(cell(false).charges,"2/4");
  herb.system.identified=false;
  assert.equal(cell(false).charges,undefined);
  assert.equal(cell(true).charges,"2/4");
  herb.system.uses.max=0;
  assert.equal(cell(true).charges,undefined);
});

test("origin controls resolve the right item and respect editing and removal permissions",async()=>{
  const actor=sample(), calls=[];
  actor.system.details.race={id:"草药工具"};
  const race=item("精灵","race");
  race.canDelete=false;
  race.sheet={render:()=>calls.push("edit race")};
  actor.items.push(race);
  class Native {
    constructor({document}) {this.actor=document;}
    static DEFAULT_OPTIONS={actions:{findItem(_event,target){
      assert.equal(this.actor,actor);
      calls.push("select "+target.dataset.itemType);
    }}};
  }
  global.dnd5e={applications:{actor:{CharacterActorSheet:Native}}};
  const select=key=>configure(actor,{},{dataset:{config:"origin",key,itemType:key}});
  const origins=()=>characterData(actor,"all",{},false).origins;
  assert.equal(origins()[0].id,race.id);
  assert.equal(origins()[0].deletable,false);
  assert.equal(origins()[1].name,"未选择");
  await select("race");
  await select("background");
  race.isOwner=false;
  assert.equal(origins()[0].editable,false);
  await select("race");
  actor.isOwner=false;
  await select("background");
  assert.deepEqual(calls,["edit race","select background"]);
});

test("suppressed, expired and read-only effects cannot be toggled through the native handler",async()=>{
  const actor=sample();
  const effect={id:"x",name:"勇气",disabled:false,update:patch=>Object.assign(effect,patch)};
  actor.effects=[effect];
  const rows=async()=> (await pageData(actor,visibleItems(actor),"effects","all",{},false,false)).effectGroups;
  const toggle=()=>handleEffect(actor,{operation:"toggle",id:"x"});
  effect.isSuppressed=true;
  assert.equal((await rows())[2].rows[0].reason,"受抑制");
  await toggle();
  assert.equal(effect.disabled,false);
  effect.isSuppressed=false;
  effect.duration={expired:true};
  await toggle();
  assert.equal((await rows())[2].rows[0].reason,"已过期");
  assert.equal(effect.disabled,false);
  effect.duration.expired=false;
  effect.isOwner=false;
  await toggle();
  assert.equal((await rows())[1].rows[0].owner,false);
  assert.equal(effect.disabled,false);
  effect.isOwner=true;
  await toggle();
  assert.equal((await rows())[2].rows[0].enabled,false);
  await toggle();
  assert.equal((await rows())[1].rows[0].enabled,true);
});

test("experience respects native progress, large numbers, zero, and the level cap",()=>{
  const actor=sample();
  const display=()=>characterData(actor,"all",{},false).xp;
  actor.system.details.xp={value:0,min:0,max:300,pct:0};
  assert.equal(display().text,"0");
  assert.equal(display().pct,0);
  Object.assign(actor.system.details.xp,{value:195000,max:Infinity,pct:65});
  assert.equal(display().text,"195,000");
  assert.equal(display().target,"满级");
  assert.equal(display().pct,65);
});

test("skill, tool and save cycles update only base ranks, independently of prepared effects",async()=>{
  const {cycleProficiency}=require("../scripts/native.mjs");
  const {proficiency}=require("../scripts/character.mjs");
  const actor=adventurer();
  actor.system.abilities.con.proficient=0;
  const source=actor.system._source=structuredClone(actor.system);
  actor.system.abilities.con.save.prof.multiplier=1;
  actor.system.skills.acr.value=0.5;
  actor.system.tools.flute.prof={multiplier:2};
  source.tools.flute.value=1;
  const writes=[];
  actor.update=async delta=>{
    writes.push(delta);
    const [[path,value]]=Object.entries(delta);
    const [,group,key,field]=path.split(".");
    source[group][key][field]=value;
  };
  for(const [kind,key,base,effective,path,cycle] of [
    ["save","con","○","●","system.abilities.con.proficient",[1,0]],
    ["skill","acr","○","◐","system.skills.acr.value",[1,0.5,2,0]],
    ["tool","flute","●","◆","system.tools.flute.value",[0.5,2,0,1]]
  ]){
    const rank=proficiency(actor,kind,key);
    assert.equal(rank.stored.mark,base);
    assert.equal(rank.current.mark,effective);
    for(const value of cycle){
      assert.equal(await cycleProficiency(actor,kind,key,true),true);
      assert.deepEqual(writes.at(-1),{[path]:value});
    }
    await cycleProficiency(actor,kind,key,true,true);
    assert.deepEqual(writes.at(-1),{[path]:cycle.at(-2)});
  }
  assert.equal(actor.system.abilities.con.save.prof.multiplier,1);
  assert.equal(source.tools.flute.ability,"cha");
});

test("proficiency changes reject stale permissions, locked sheets and unsafe or missing fields",async()=>{
  const {cycleProficiency}=require("../scripts/native.mjs");
  const actor=adventurer();
  actor.update=()=>assert.fail("unexpected actor update");
  for(const flags of [{isOwner:false},{limited:true},{pack:"compendium"}]){
    assert.equal(await cycleProficiency({...actor,...flags},"skill","ath",true),false);
  }
  assert.equal(await cycleProficiency(actor,"save","con",false),false);
  actor._source={system:structuredClone(actor.system)};
  actor.system.tools.effectOnly={value:1};
  for (const key of ["constructor","__proto__","prototype","-=x","bad.path"]) {
    for(const data of [actor.system,actor._source.system]) Object.defineProperty(data.tools,key,{value:{value:1}});
    assert.equal(await cycleProficiency(actor,"tool",key,true),false);
  }
  for(const [kind,key] of [["tool","effectOnly"],["save","missing"],["skill","missing"],["tool","missing"],["currency","gp"]]){
    assert.equal(await cycleProficiency(actor,kind,key,true),false);
  }
});

test("GM edits use the calculated limit and update only the native pool that owns the count",async()=>{
  const {updateUses}=require("../scripts/native.mjs");
  global.game={user:{isGM:true}};
  const actor=adventurer(), writes=[];
  const feat=actor.items.find(i=>i.id==="神圣感知");
  feat._source={system:{uses:{max:"@abilities.wis.mod",recovery:[{period:"lr"}]}}};
  feat.system.uses={value:1,max:2,spent:1};
  feat.system.activities[0].uses={max:"6",spent:5};
  feat.update=delta=>{
    writes.push(delta);
    feat.system.uses.spent=delta["system.uses.spent"];
    feat.system.uses.value=feat.system.uses.max-feat.system.uses.spent;
    return feat;
  };
  feat.updateActivity=(id,delta)=>{
    writes.push([id,delta]);
    feat.system.activities[0].uses.spent=delta["uses.spent"];
    return feat;
  };
  actor.system.resources={primary:{label:"圣疗",value:15,max:20}};
  actor.update=confirmedUpdate(actor,writes);
  assert.ok(await updateUses(actor,{id:feat.id},2));
  assert.ok(await updateUses(actor,{id:feat.id},0));
  assert.ok(await updateUses(actor,{id:feat.id,activityId:"感知"},3));
  assert.ok(await updateUses(actor,{resource:"primary"},0));
  assert.deepEqual(writes,[{"system.uses.spent":0},{"system.uses.spent":2},
    ["感知",{"uses.spent":3}],{"system.resources.primary.value":0}]);
  assert.deepEqual(feat._source.system.uses,{max:"@abilities.wis.mod",recovery:[{period:"lr"}]});
});

test("remaining uses reject stale permissions, hidden pools, invalid targets and out-of-range edits",async()=>{
  const {updateUses}=require("../scripts/native.mjs");
  global.game={user:{isGM:false}};
  const actor=adventurer(), feat=actor.items.find(i=>i.type==="feat");
  const ref={id:feat.id};
  feat.update=feat.updateActivity=actor.update=()=>assert.fail("unexpected write");
  assert.equal(await updateUses(actor,ref,0),false);
  game.user.isGM=true;
  for(const flags of [{pack:"items"},{limited:true},{isOwner:false},{canUserModify:()=>false}]) {
    assert.equal(await updateUses({...actor,...flags},ref,0),false);
  }
  for(const flags of [{isOwner:false},{isHidden:true},{canUserModify:()=>false},{flags:{dnd5e:{cachedFor:"x"}}}]) {
    assert.equal(await updateUses({...actor,items:[{...feat,...flags}]},ref,0),false);
  }
  for(const value of [-1,5,1.25,Infinity,NaN,"2"]) assert.equal(await updateUses(actor,ref,value),false);
  for(const target of [{resource:"primary.value"},{...ref,resource:"primary"},{id:"gone"},
    {...ref,activityId:"missing"},{...ref,activityId:"感知"}]) {
    assert.equal(await updateUses(actor,target,0),false);
  }
  Object.assign(feat.system.activities[0],{isHidden:true,uses:{max:3,value:2}});
  assert.equal(await updateUses(actor,{...ref,activityId:"感知"},0),false);
  for(const max of [0,1,undefined,"@abilities.wis.mod",2.5]) {
    feat.system.uses.max=max;
    assert.equal(await updateUses(actor,ref,2),false);
  }
});

test("spell slot writes keep pact separate, respect overrides and never grant temporary slots",async()=>{
  const {updateSpellSlots}=require("../scripts/native.mjs");
  const actor=adventurer();
  const calls=[];
  actor.update=confirmedUpdate(actor,calls);
  actor.system.spells.spell5={max:1,override:2,value:0};
  actor.system.spells.pact={level:5,max:3,value:1};
  assert.ok(await updateSpellSlots(actor,"pact",1,0));
  assert.ok(await updateSpellSlots(actor,"spell5",0,2));
  actor.system.spells.spell1={max:4,value:6};
  assert.ok(await updateSpellSlots(actor,"spell1",6,5));
  assert.equal(await updateSpellSlots(actor,"spell1",6,7),false);
  assert.deepEqual(calls,[{"system.spells.pact.value":0},{"system.spells.spell5.value":2},{"system.spells.spell1.value":5}]);
});

test("spell slots reject lost permission, stale state, unsafe paths and invalid counts",async()=>{
  const {updateSpellSlots}=require("../scripts/native.mjs");
  global.game={user:{isGM:false}};
  const actor=adventurer();
  actor.update=async()=>assert.fail("unexpected spell slot update");
  for(const flags of [{pack:"test"},{limited:true},{isOwner:false},{canUserModify:()=>false}]) {
    assert.equal(await updateSpellSlots({...actor,...flags},"pact",1,2),false);
  }
  for(const key of ["spell0","spell10","spell9","pact.level","__proto__","spell1.value","custom",["pact"]]) {
    assert.equal(await updateSpellSlots(actor,key,1,2),false);
  }
  for(const value of [-1,0.5,NaN,Infinity,"1",null,3]) assert.equal(await updateSpellSlots(actor,"pact",1,value),false);
  assert.equal(await updateSpellSlots(actor,"pact",2,0),false);
  actor.system.spells.pact.override=0;
  assert.equal(await updateSpellSlots(actor,"pact",1,2),false);
});

test("current HP is independent of temporary HP, checks effective maximum and rechecks ownership",async()=>{
  const {updateNumber}=require("../scripts/native.mjs");
  global.game={user:{isGM:false}};
  const actor=adventurer();
  const writes=[];
  actor.update=confirmedUpdate(actor,writes);
  const edit=value=>updateNumber(actor,"hp",value,false);
  assert.ok(await edit(0));
  assert.ok(await edit(68));
  for (const value of [-1,69,12.5,NaN,null,Infinity]) assert.equal(await edit(value),false);
  actor.system.attributes.hp.effectiveMax=25;
  assert.equal(await edit(26),false);
  delete actor.system.attributes.hp.effectiveMax;
  assert.equal(await edit(66),false);
  for (const state of [{isOwner:false},{limited:true},{pack:"actors"},{canUserModify:()=>false}]) {
    assert.equal(await updateNumber({...actor,...state},"hp",1,true),false);
  }
  delete actor.system.attributes.hp;
  assert.equal(await edit(1),false);
  assert.deepEqual(writes,[{"system.attributes.hp.value":0},{"system.attributes.hp.value":68}]);
});

// Simulate Foundry applying the field before resolving with the document.
function confirmedUpdate(doc, writes) {
  return async patch => {
    writes.push(patch);
    for (const [key,value] of Object.entries(patch)) {
      const path=key.split(".");
      const last=path.pop();
      path.reduce((obj,k)=>obj[k]??={},doc)[last]=value;
    }
    return doc;
  };
}
