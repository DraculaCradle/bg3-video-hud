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
  await move("晨曦战盔",{slot:"slotless"});
  assert.ok(actor.flags[MODULE_ID].slotless.includes("晨曦战盔"));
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
