const {test}=require("node:test");
const assert=require("node:assert/strict");
const {item,sample}=require("./actor.cjs");
const {characterData,visibleItems,inventoryStacks}=require("../scripts/character.mjs");
const {mergePlan,mergeStack,moveItem}=require("../scripts/transfer.mjs");

function inventory() {
  const actor=sample();
  const add=(name,kind,n)=>{
    const doc=item(name,"consumable",false,kind);
    doc.id="copy"+actor.items.length;
    doc.system.quantity=n;
    if (kind==="ammo") Object.assign(doc.system,{type:{value:kind,subtype:"arrow"},magicalBonus:1});
    else doc.system.uses={value:1,max:1,spent:0,autoDestroy:true};
    actor.items.push(doc);
    return doc;
  };
  const arrows=[20,20,20].map(n=>add("箭矢 +1","ammo",n));
  const poison=[1,1,1].map(n=>add("蛇毒","poison",n));
  const potions=[1,1,1].map(n=>add("治疗药水","potion",n));
  const bow=item("长弓","weapon",true,"martialR");
  bow.system.ammunition={type:"arrow"};
  actor.items.push(bow);
  const view=(expanded=false)=>characterData(actor,"all",{},false,visibleItems(actor),expanded);
  return {actor,arrows,poison,potions,bow,view};
}

test("stacked inventory counts units, leaves per-item charges and original ammunition intact",()=>{
  const {actor,arrows,potions,view}=inventory();
  const before=structuredClone(actor.items);
  const v=view();
  assert.deepEqual(v.cells.filter(i=>i?.stackSize).map(i=>[i.name,i.quantity,i.charges]),
    [["箭矢 +1",60,undefined],["蛇毒",3,"1/1"],["治疗药水",3,"1/1"]]);
  assert.equal(v.slots.ranged[0].item.ammo.count,60);
  assert.equal(view(true).count,v.count+6);
  assert.deepEqual(actor.items,before);
  arrows[1].system.quantity--;
  actor.items.splice(actor.items.indexOf(potions[0]),1);
  assert.deepEqual(view().cells.filter(i=>i?.stackSize).map(i=>i.quantity),[59,3,2]);
});

test("same name alone never merges different versions, effects, containers or charges",()=>{
  for (const change of [i=>i.system.container="背包",i=>i.system.magicalBonus=2,i=>i.system.identified=false,
    i=>i.system.equipped=true,i=>i.system.attuned=true,i=>i.effects=[{name:"火焰"}],i=>i.isHidden=true,
    i=>i.system.uses={spent:1,max:2},i=>i.system.quantity=0,i=>i._stats={compendiumSource:"different"}]) {
    const {actor,arrows}=inventory();
    change(arrows[2]);
    const groups=inventoryStacks(visibleItems(actor));
    assert.equal(groups.has(arrows[2].id),false);
    assert.equal(groups.get(arrows[0].id).quantity,40);
  }
});

test("stacked movement moves all copies in one update, expanded movement moves one",async()=>{
  const {actor,arrows}=inventory();
  const writes=[];
  actor.updateEmbeddedDocuments=async(_,updates)=>writes.push(updates);
  for(const grouped of [true,false]) await moveItem(actor,arrows[0].id,{grouped,bag:"背包"});
  assert.deepEqual(writes[0],arrows.map(i=>({_id:i.id,"system.container":"背包"})));
  assert.deepEqual(writes[1],[writes[0][0]]);
});

test("native consolidation keeps the selected stack and rejects stale or protected records",async()=>{
  const {actor,arrows,bow,poison,view}=inventory();
  const [a,b,c]=arrows;
  bow.flags={dnd5e:{last:{attack:{ammunition:b.id}}}};
  const writes=[];
  actor.performBulkUpdate=async changes=>writes.push(changes);
  const plan=mergePlan(actor,a.id);
  assert.equal(plan.id,b.id);
  assert.equal(mergePlan(actor,poison[0].id).quantity,3);
  c.system.quantity=19;
  await assert.rejects(mergeStack(actor,plan));
  c.system.quantity=20;
  c.canDelete=false;
  await assert.rejects(mergeStack(actor,plan));
  c.canDelete=true;
  actor.isOwner=false;
  await assert.rejects(mergeStack(actor,plan));
  actor.isOwner=true;
  actor.system.favorites=[{id:".Item."+c.id}];
  await assert.rejects(mergeStack(actor,plan));
  assert.equal(writes.length,0);
  actor.system.favorites=[];
  await mergeStack(actor,plan);
  assert.deepEqual(writes,[{item:[{_id:b.id,"system.quantity":60}],delete:[a.id,c.id]}]);
  actor.items=actor.items.filter(i=>!writes[0].delete.includes(i.id));
  b.system.quantity=60;
  assert.equal(view().slots.ranged[0].item.ammo.count,60);
});

test("ammo picker rechecks owner, visibility and stock after a player opens the dialog",async()=>{
  const {chooseAmmo}=require("../scripts/native.mjs");
  const {actor,arrows,bow}=inventory();
  const ammo=arrows[0];
  bow.system.activities=[{id:"shot",type:"attack",canUse:true}];
  bow.system.ammunitionOptions=[{value:ammo.id,item:ammo}];
  global.game={user:{isGM:false}};
  global.document={createElement:()=>({append(){},setAttribute(){}})};
  const warnings=[],updates=[];
  global.ui={notifications:{warn:msg=>warnings.push(msg)}};
  bow.update=changes=>updates.push(changes);
  const wait=async()=>{throw new Error("read-only player was prompted");};
  const dialog={wait};
  global.foundry={applications:{api:{DialogV2:dialog}}};
  actor.isOwner=false;
  await chooseAmmo(actor,bow);
  actor.isOwner=true;
  for(const change of [()=>actor.isOwner=false,()=>ammo.system.quantity=0,()=>ammo.isHidden=true]){
    dialog.wait=async()=>{change();return ammo.id;};
    await chooseAmmo(actor,bow);
    actor.isOwner=true;
    ammo.system.quantity=20;
    delete ammo.isHidden;
  }
  assert.equal(warnings.length,3);
  assert.deepEqual(updates,[]);
});

// dnd5e 6.1.2 creates an individual enchantment and a local dependency for
// each compendium ammunition purchase. The bonus is derived, not saved.
function enchantedArrows() {
  const {actor,arrows,bow,view}=inventory();
  const basic=item("箭矢 Arrows","consumable",false,"ammo","背包");
  Object.assign(basic.system,{quantity:60,type:{value:"ammo",subtype:"arrow"}});
  actor.items.push(basic);
  for (const [n,i] of arrows.entries()) {
    const id="enchant"+n;
    Object.assign(i.system,{container:"背包",rarity:"uncommon"});
    i.flags={dnd5e:{dependentOn:".ActiveEffect."+id}};
    const effect={_id:id,type:"enchantment",disabled:false,transfer:true,start:{time:100+n},
      _stats:{createdTime:n},duration:{value:null,units:"seconds",expired:false},
      flags:{dnd5e:{enchantmentProfile:"bonus"}},
      system:{origin:{activity:"source"+n,message:"message"+n},changes:[
        {_id:"change"+n,key:"system.magicalBonus",type:"add",value:1}]}};
    i._source={system:{...i.system,magicalBonus:null},flags:i.flags,effects:[effect]};
    i.dependentOrigin={active:true};
    i.effects=new Map([[id,i.dependentOrigin]]);
  }
  return {actor,arrows,bow,view};
}

test("permanent +1 ammunition groups by enchantment rules and keeps the selected stack",async()=>{
  const {actor,arrows,bow,view}=enchantedArrows();
  const [a,b,c]=arrows;
  bow.flags={dnd5e:{last:{attack:{ammunition:b.id}}}};
  const before=structuredClone(actor.items);
  const writes=[];
  actor.performBulkUpdate=async data=>writes.push(data);
  assert.deepEqual(view().cells.filter(i=>i?.name.startsWith("箭矢")).map(i=>[i.name,i.quantity]),
    [["箭矢 +1",60],["箭矢 Arrows",60]]);
  assert.equal(view().slots.ranged[0].item.ammo.count,120);
  const plan=mergePlan(actor,a.id);
  assert.equal(plan.id,b.id);
  assert.deepEqual(actor.items,before);
  c._source.effects[0].duration.value=60;
  await assert.rejects(mergeStack(actor,plan));
  c._source.effects[0].duration.value=null;
  await mergeStack(actor,plan);
  assert.deepEqual(writes,[{item:[{_id:b.id,"system.quantity":60}],delete:[a.id,c.id]}]);
});

test("bonus, rider, expiry, suppression and external dependencies protect individual ammunition",()=>{
  for (const change of [
    e=>e.system.changes[0].value=2, e=>e.system.rider={items:["other"]},
    e=>e.duration.value=60, e=>e.disabled=true, e=>e.statuses=["poisoned"],
    e=>e.flags.dnd5e.dependentOn="other", (_,i)=>i.dependentOrigin.active=false,
    (_,i)=>i.flags.dnd5e.dependentOn=".ActiveEffect.other", (_,i)=>i.system.magicalBonus=2
  ]) {
    const {actor,arrows:[a,b,c]}=enchantedArrows();
    actor.performBulkUpdate=()=>{};
    change(c._source.effects[0],c);
    assert.equal(mergePlan(actor,c.id),undefined);
    assert.deepEqual(mergePlan(actor,a.id).remove,[b.id]);
  }
});
