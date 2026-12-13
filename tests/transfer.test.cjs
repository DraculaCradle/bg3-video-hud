const {test} = require("node:test");
const assert = require("node:assert/strict");
const {sample,item} = require("./actor.cjs");
const {characterData,MODULE_ID} = require("../scripts/character.mjs");
const {moveItem} = require("../scripts/transfer.mjs");

function fixture() {
  const actor = sample();
  actor.items.push(item("硬头锤","weapon",false,"simpleM","背包"));
  const get = id => actor.items.find(i=>i.id===id);
  actor.updateEmbeddedDocuments = async (type,updates) => {
    assert.equal(type,"Item");
    for (const {_id,...changes} of updates) for(const [key,value] of Object.entries(changes)) {
      get(_id).system[key.slice(7)] = value;
    }
  };
  actor.update = async data => {
    for (const [key,value] of Object.entries(data)) actor.flags[MODULE_ID][key.split(".").at(-1)] = value;
  };
  return {actor,get,view:()=>characterData(actor,"all",{},false),move:(id,to)=>moveItem(actor,id,to)};
}

test("equip, replace, swap, unequip and reassign containers including slotless items",async()=>{
  const {actor,get,view,move}=fixture();
  await move("硬头锤",{slot:"mainHand"});
  assert.equal(get("硬头锤").system.equipped,true);
  assert.equal(get("逐光长剑").system.equipped,false);
  assert.equal(actor.flags[MODULE_ID].paperDoll.mainHand,"硬头锤");
  await move("逐光长剑",{slot:"offHand"});
  await move("硬头锤",{slot:"offHand"});
  assert.deepEqual(view().slots.hands.map(s=>s.item.id),["逐光长剑","硬头锤"]);
  await move("硬头锤",{bag:"all"});
  assert.equal(get("硬头锤").system.container,"背包");
  assert.equal(get("硬头锤").system.equipped,false);
  assert.equal(actor.flags[MODULE_ID].paperDoll.offHand,null);
  await move("硬头锤",{bag:"次元袋"});
  assert.equal(get("硬头锤").system.container,"次元袋");
  await move("硬头锤",{bag:"loose"});
  assert.equal(get("硬头锤").system.container,null);
  await assert.rejects(move("晨曦战盔",{slot:"slotless"}));
  await move("晨曦战盔",{bag:"all"});
  await move("晨曦战盔",{slot:"head"});
  await move("幸运石",{bag:"all"});
  await move("幸运石",{slot:"slotless"});
  assert.ok(actor.flags[MODULE_ID].slotless.includes("幸运石"));
  await move("晨曦战盔",{slot:"head"});
  assert.ok(!actor.flags[MODULE_ID].slotless.includes("晨曦战盔"));
});

test("reject cycles, invalid destinations, inaccessible items and viewers without writes",async()=>{
  const {actor,get,move}=fixture();
  get("次元袋").system.container="背包";
  const snapshot=structuredClone(actor.items);
  for (const [id,dest] of [["背包",{bag:"次元袋"}],["背包",{bag:"背包"}],["硬头锤",{bag:"火把"}],
    ["祝福术",{slot:"head"}],["硬头锤",{slot:"slotless"}],["硬头锤",{slot:"feet"}],["火把",{slot:"head"}]]) {
    await assert.rejects(move(id,dest));
  }
  actor.hiddenItems=new Set(["硬头锤"]);
  await assert.rejects(move("硬头锤",{slot:"mainHand"}));
  actor.isOwner=false;
  await assert.rejects(move("晨曦战盔",{bag:"all"}));
  assert.deepEqual(actor.items,snapshot);
});

test("restore native equipped and container fields if flag update fails", async()=>{
  const {actor,move}=fixture();
  const snapshot=structuredClone(actor.items);
  actor.update=async()=>{throw Error("rejected")};
  await assert.rejects(move("硬头锤",{slot:"mainHand"}),/rejected/);
  assert.deepEqual(actor.items,snapshot);
});

test("validate native categories, wearable names and unknown slotless equipment on draw and drop",async()=>{
  const {actor,move,get,view}=fixture();
  const clothes=item("祭袍 Vestments","equipment",true,"clothing");
  const bow=item("飞镖 Dart","weapon",true,"simpleR");
  const boots=item("自定义名字","equipment",false,"wondrous");
  boots.system.identifier="boots-of-speed";
  actor.items.push(clothes,bow,boots);
  actor.flags[MODULE_ID].paperDoll.neck=clothes.id;
  actor.flags[MODULE_ID].paperDoll.mainHand=bow.id;
  const before=structuredClone(actor.flags);
  const v=view();
  assert.equal(v.slots.left.find(s=>s.key==="neck").item,undefined);
  assert.equal(v.slots.left.find(s=>s.key==="outer").item.id,clothes.id);
  assert.equal(v.slots.ranged[0].item.id,bow.id);
  assert.equal(v.slots.hands[0].item.id,"逐光长剑");
  for(const [id,slot] of [[clothes.id,"neck"],["幸运石","feet"],["硬头锤","ranged"],[boots.id,"head"],[bow.id,"armor"]]) {
    await assert.rejects(move(id,{slot}),/不适合/);
  }
  assert.deepEqual(actor.flags,before);
  await move(boots.id,{slot:"feet"});
  assert.equal(get(boots.id).system.equipped,true);
  assert.equal(view().slots.right.find(s=>s.key==="feet").item.id,boots.id);
  await move(bow.id,{bag:"all"});
  assert.equal(view().slots.ranged[0].item,undefined);
  await move(bow.id,{slot:"ranged"});
  assert.equal(view().slots.ranged[0].item.id,bow.id);
});
