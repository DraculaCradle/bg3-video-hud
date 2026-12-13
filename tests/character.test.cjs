const {test} = require("node:test");
const assert = require("node:assert/strict");
const {sample,item} = require("./actor.cjs");
const {characterData, MODULE_ID} = require("../scripts/character.mjs");
const view = (actor, bag="all") => characterData(actor, bag, {}, false);
const ids = arr => arr.filter(Boolean).map(x=>x.id);
const worn = v => ids(Object.values(v.slots).flat().map(s=>s.item).concat(v.floating));

test("equipped and carried remain disjoint across all bags, including worn containers", () => {
  const actor=sample();
  actor.items.find(i=>i.name==="次元袋").system.equipped=true;
  const before=structuredClone(actor);
  const all=view(actor);
  assert.deepEqual(ids(all.cells),["背包","治疗药水","火把","绳索","草药工具"]);
  assert.equal(all.cells.length,24);
  assert.equal(all.weight.value,89.5);
  assert.deepEqual(ids(view(actor,"次元袋").cells),["治疗药水"]);
  assert.deepEqual(ids(view(actor,"loose").cells),["背包","绳索","草药工具"]);
  assert.deepEqual(worn(all).sort(),ids(actor.items.filter(i=>i.system.equipped)).sort());
  assert.deepEqual(actor,before);
  actor.items.find(i=>i.id==="魔法纹身").system.equipped=false;
  assert.deepEqual(ids(view(actor,"次元袋").cells),["魔法纹身","治疗药水"]);
  assert.ok(!worn(view(actor)).includes("魔法纹身"));
  assert.equal(view(actor,"deleted").bags[0].active,true);
});

test("duplicate, stale, explicit and overflowing slot assignments never lose or duplicate gear",()=>{
  const actor=sample();
  actor.flags[MODULE_ID].paperDoll.neck="晨曦战盔";
  actor.flags[MODULE_ID].paperDoll.waist="火把";
  actor.flags[MODULE_ID].slotless.push("deleted","艾恩石","晨曦战盔","庇护斗篷","绳索","一号戒");
  for(const name of ["一号戒","二号戒","三号戒"]) actor.items.push(item(name,"equipment",true,"ring"));
  actor.items.push(item("备用剑","weapon",true),item("护腕","equipment",true,"wondrous"));
  const v=view(actor);
  assert.deepEqual(ids(v.slots.hands.map(s=>s.item)),["逐光长剑","圣徽鸢盾"]);
  assert.deepEqual(ids(v.slots.right.map(s=>s.item)),["守护指环","二号戒"]);
  for(const name of ["艾恩石","幸运石","魔法纹身","护腕","一号戒","三号戒","备用剑"]) assert.ok(ids(v.floating).includes(name));
  assert.deepEqual(worn(v).sort(),ids(actor.items.filter(i=>i.system.equipped)).sort());
  assert.ok(ids(v.cells).includes("火把"));
});

test("limited, hidden, inactive and unidentified documents respect visibility",()=>{
  const actor=sample();
  actor.hiddenItems=new Set(["晨曦战盔"]);
  actor.items[1].dependentOrigin={active:false};
  Object.assign(actor.items[2].system,{identified:false,unidentified:{name:"未知护甲"},attuned:true});
  const v=view(actor);
  assert.ok(!worn(v).includes("晨曦战盔")&&!worn(v).includes("庇护斗篷"));
  assert.equal(v.slots.left[3].item.name,"未知护甲");
  assert.equal(v.slots.left[3].item.attuned,false);
  assert.equal(characterData(actor,"all",{},true).slots.left[3].item.name,"圣光板甲");
  actor.limited=true;
  assert.deepEqual(Object.keys(view(actor)),["name","img","limited"]);
});

test("6.1.2 native derived values and zero HP",()=>{
  const actor=sample();
  const v=view(actor);
  assert.equal(v.hp.max,68);
  assert.equal(v.abilities[5].save,"+10");
  assert.equal(v.abilities[5].proficient,true);
  assert.equal(v.stats[2].value,"30 ft");
  assert.equal(v.passive,14);
  assert.deepEqual(v.effects,["祝福术","防护灵气"]);
  assert.equal(v.exhaustion,1);
  actor.system.attributes.hp.value=0;
  assert.equal(view(actor).hp.pct,0);
  assert.equal(view(actor).hp.value,0);
  assert.equal(view({}).cells.length,16);
});
