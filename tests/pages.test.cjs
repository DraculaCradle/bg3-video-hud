const {test} = require("node:test");
const assert = require("node:assert/strict");
const {adventurer,item}=require("./actor.cjs");
const {visibleItems,characterData}=require("../scripts/character.mjs");
const {pageData,editFields}=require("../scripts/pages.mjs");
const read=(actor,page,bag="all")=>pageData(actor,visibleItems(actor),page,bag,{},false,false);

test("selected activities include unarmed strikes while excluding hidden or inactive activity choices",async()=>{
  const actor=adventurer();
  const sword=actor.items.find(i=>i.id==="逐光长剑");
  const [swing]=sword.system.activities;
  sword.system.activities.push({...swing,id:"unused",canUse:false},{...swing,id:"hidden",isHidden:true},
    {...swing,id:"parry",name:"格挡",activation:{type:"reaction"}});
  const {actions,skills,tools}=await read(actor,"actions");
  assert.deepEqual(actions.filter(a=>a.id===sword.id).map(a=>a.activity),["挥砍","parry"]);
  assert.equal(actions.filter(a=>a.id==="徒手打击").length,1);
  assert.equal(actions.find(a=>a.id==="神圣感知").info,"剩余 3/4");
  assert.ok(!actions.some(a=>a.id==="虔诚护盾"));
  assert.equal(skills.length,18);
  assert.equal(skills.find(sk=>sk.key==="per").total,"+8");
  assert.equal(tools[0].total,"+10");
});

test("spell levels, names within a level, preparation states and pact slots",async()=>{
  const actor=adventurer();
  for (const [name,level] of [["Wish",9],["Zeta",3],["Alpha",3]]) {
    const spell=item(name,"spell");
    spell.system.level=level;
    actor.items.push(spell);
  }
  const {casters,spellSlots,spellGroups}=await read(actor,"spells");
  assert.deepEqual(spellGroups.map(g=>g.key),["spell0","pact","spell1","spell2","spell3","spell9"]);
  assert.deepEqual(spellGroups[4].spells.map(r=>r.name),["Alpha","Zeta"]);
  assert.equal(spellGroups[3].spells[0].canPrepare,false);
  assert.equal(spellGroups[3].spells[0].prep,"始终准备");
  assert.deepEqual(spellSlots.map(s=>s.value),[3,2,1]);
  assert.equal(casters[0].attack,"+7");
  assert.equal(casters[0].dc,15);
});

test("container capacity, weightless property, coins and private nested items",async()=>{
  const actor=adventurer();
  const bag=actor.items.find(i=>i.id==="次元袋");
  bag.system.computeCapacity=async()=>({max:500,value:12,units:"lb"});
  bag.system.properties=new Set(["weightlessContents"]);
  const v=await read(actor,"inventory",bag.id);
  assert.equal(v.container.capacity,"12 / 500 lb");
  assert.equal(v.container.coins,"GP 25");
  assert.equal(v.container.weightless,true);
  actor.items.push(item("小包","container",false,null,bag.id),item("私人物品","loot",false,null,"小包"));
  bag.system.canViewContents=false;
  const hidden=characterData(actor,"all",{},false);
  assert.ok(!hidden.cells.some(c=>["小包","私人物品","治疗药水"].includes(c?.id)));
  assert.ok(!hidden.bags.some(b=>b.id==="小包"||b.id===bag.id));
  assert.ok(!(await read(actor,"actions")).actions.some(a=>a.id==="治疗药水"));
});

test("native special trait configuration, edit source and limited access",async()=>{
  const actor=adventurer();
  const config={characterFlags:{powerfulBuild:{type:Boolean,name:"强壮体格"},weaponCriticalThreshold:{type:Number}}};
  actor._source={flags:{dnd5e:{}},system:{rolls:{attack:{mwak:{bonus:"+3"}}}}};
  const fields=editFields(actor,"traits",config,true);
  assert.equal(fields.find(f=>f.path==="system.rolls.attack.mwak.bonus").value,"+3");
  assert.equal(fields.find(f=>f.path==="flags.dnd5e.powerfulBuild").value,false);
  assert.equal(editFields(actor,"traits",config,false)[0].value,true);
  actor.limited=true;
  for(const page of ["inventory","actions","features","spells","traits","background"]) assert.deepEqual(await read(actor,page),{});
});

test("common actions only appear in combat, while sourced and similarly named features remain",async()=>{
  const names=["帮助","冲刺","躲藏","临时武器","闪避","搜索","脱离战斗","预备","使用物品","Help","冲刺 (Dash)"];
  const actor={items:names.map(name=>item(name,"feat"))};
  actor.items.push(item("职业能力","feat",false,"class"),item("灵巧冲刺","feat"),item("特殊动作","feat",false,"action"));
  actor.items.at(-3).system.identifier="dash";
  for(const doc of actor.items) doc.system.activities=[{id:"use",activation:{type:"action"}}];
  assert.equal((await read(actor,"actions")).actions.length,actor.items.length);
  const {featureGroups}=await read(actor,"features");
  assert.deepEqual(featureGroups.flatMap(g=>g.rows.map(r=>r.name)),["职业能力","灵巧冲刺"]);
});

test("pact magic combines base levels under its own casting level and keeps multiclass pools independent",async()=>{
  const actor=adventurer();
  const add=(name,level,method)=>{
    const spell=item(name,"spell");
    Object.assign(spell.system,{level,method,prepared:1,canPrepare:true});
    actor.items.push(spell);
    return spell;
  };
  actor.system.spells.pact={level:5,max:3,value:2};
  actor.system.spells.spell5={max:2,value:1};
  add("高环契约",5,"pact");
  add("低环契约",1,"pact");
  add("普通五环",5,"spell");
  add("契约戏法",0,"pact");
  const linked=add("关联物品",2,"pact");
  linked.flags={dnd5e:{cachedFor:"item"}};
  linked.system.linkedActivity={displayInSpellbook:true};
  const {spellGroups}=await read(actor,"spells");
  const pact=spellGroups.find(g=>g.key==="pact");
  assert.equal(pact.label,"契约魔法 — 5 环");
  assert.deepEqual(pact.spells.map(s=>s.name),["低环契约","高环契约"]);
  assert.equal(pact.spells[0].canPrepare,true);
  assert.match(pact.spells[0].info,/1 环/);
  assert.deepEqual(pact.slots.map(s=>[s.key,s.value,s.max]),[["pact",2,3]]);
  assert.ok(spellGroups[0].spells.some(s=>s.name==="契约戏法"));
  const regular=spellGroups.find(g=>g.key==="spell5");
  assert.deepEqual(regular.slots.map(s=>s.key),["spell5"]);
  assert.deepEqual(regular.spells.map(s=>s.name),["普通五环"]);
  assert.equal(spellGroups.flatMap(g=>g.spells).length,actor.items.filter(i=>i.type==="spell").length);
});

test("pact-only spellbooks avoid phantom standard levels and missing or spent slots never hide spells",async()=>{
  const actor=adventurer();
  actor.system.spells={pact:{level:5,value:0,max:3}};
  for (const spell of actor.items.filter(i=>i.type==="spell")) spell.system.method="pact";
  const view=async()=>(await read(actor,"spells")).spellGroups;
  const groups=await view();
  assert.deepEqual(groups.map(g=>g.key),["spell0","pact"]);
  assert.equal(groups[1].slots[0].pips.length,3);
  assert.ok(groups[1].slots[0].pips.every(p=>!p.filled));
  delete actor.system.spells.pact;
  assert.equal((await view())[1].label,"契约魔法");
  assert.equal((await view())[1].spells.length,4);
  for (const spell of actor.items.filter(i=>i.type==="spell")) spell.system.method="spell";
  assert.deepEqual((await view()).map(g=>g.key),["spell0","spell1","spell2"]);
});

test("preparation only filters prepared classes, ritual and action are independent",async()=>{
  const {filterRows}=require("../scripts/pages.mjs");
  const actor=adventurer();
  actor.spellcastingClasses={paladin:{},warlock:{},sorcerer:{}};
  const spells=actor.items.filter(i=>i.type==="spell");
  for (const spell of spells) {
    const s=spell.system;
    s.classIdentifier=spell.id==="护盾术" ? "sorcerer" : spell.id==="祝福术" ? "warlock" : "paladin";
    if (s.classIdentifier==="warlock") s.method="pact";
    spell.labels.classes=["职业","法师"];
  }
  spells.find(s=>s.id==="虔诚护盾").system.properties=new Set(["ritual"]);
  const pick=async(action,prep)=>{
    const data=await read(actor,"spells");
    filterRows(data,action,prep);
    const rows=data.spellGroups.flatMap(g=>g.spells);
    assert(rows.every(r=>!r.info.includes("职业")));
    return {names:rows.map(r=>r.name),data};
  };
  const {names,data}=await pick("all","unprepared");
  assert.equal(data.showPreparation,true);
  assert(names.includes("护盾术") && names.includes("祝福术") && names.includes("虔诚护盾") && !names.includes("援助术"));
  assert.deepEqual((await pick("bonus","ritual")).names,["虔诚护盾"]);
  assert.deepEqual((await pick("reaction","ritual")).names,[]);
  for(const s of spells) s.system.classIdentifier="sorcerer";
  assert.equal((await pick("all","prepared")).data.showPreparation,false);
});
