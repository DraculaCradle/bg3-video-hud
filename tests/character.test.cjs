const {test} = require("node:test");
const assert = require("node:assert/strict");
const {sample,item} = require("./actor.cjs");
const {characterData, MODULE_ID} = require("../scripts/character.mjs");
const view = (actor, bag="all") => characterData(actor, bag, {}, false);
const ids = arr => arr.filter(Boolean).map(x=>x.id);
const worn = v => ids(Object.values(v.slots).flat().concat(v.reserve).map(s=>s.item).concat(v.floating));

test("equipped and carried remain disjoint across all bags, including worn containers", () => {
  const actor=sample();
  actor.items.find(i=>i.name==="次元袋").system.equipped=true;
  const before=structuredClone(actor);
  const all=view(actor);
  assert.deepEqual(ids(all.cells),["治疗药水","火把","绳索","草药工具"]);
  assert.equal(all.cells.length,24);
  assert.equal(all.weight.value,89.5);
  assert.deepEqual(ids(view(actor,"次元袋").cells),["治疗药水"]);
  assert.deepEqual(ids(view(actor,"loose").cells),["绳索","草药工具"]);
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
  assert.deepEqual(v.reserve.map(p=>p.item.name),["备用剑"]);
  assert.deepEqual(ids(v.slots.right.map(s=>s.item)),["护腕","守护指环","一号戒"]);
  for(const name of ["艾恩石","幸运石","魔法纹身","二号戒","三号戒"]) assert.ok(ids(v.floating).includes(name));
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
  assert.deepEqual(v.effects,[]);
  actor.effects[0].isTemporary=true;
  assert.deepEqual(view(actor).effects,["祝福术"]);
  assert.equal(v.exhaustion,1);
  actor.system.attributes.hp.value=0;
  assert.equal(view(actor).hp.pct,0);
  assert.equal(view(actor).hp.value,0);
  assert.equal(view({}).cells.length,16);
});

test("unarmed strikes stay on the actor but never occupy a cell or equipment slot", () => {
  const legacy = item("自定义名称", "weapon", false, "simpleM", "背包");
  legacy.system.identifier = "unarmed-strike";
  const modern = item("改名的动作", "weapon", true, "natural");
  modern._stats = {compendiumSource:"Compendium.dnd5e.equipment24.Item.phbUnarmedStrike"};
  const actor = {
    items: [legacy, modern, item("徒手打击", "weapon"), item("徒手打擊（Unarmed Strike）", "weapon",true),
      item("Unarmed Strike","weapon"), item("徒手打击手套","equipment"), item("背包","container"),
      item("利爪","weapon",false,"natural"),item("木棒","weapon",true,"simpleM")],
    flags:{[MODULE_ID]:{paperDoll:{mainHand:modern.id},slotless:["徒手打击"]}}
  };
  const original = structuredClone(actor);
  assert.deepEqual(ids(view(actor).cells), ["徒手打击手套","利爪"]);
  assert.equal(view(actor).count, 2);
  assert.equal(view(actor,"背包").count, 0);
  assert.deepEqual(worn(view(actor)), ["木棒"]);
  assert.deepEqual(actor,original);
});

test("movement shows actual nonzero modes, zero walk, hover and native units", () => {
  const actor = sample();
  const movement = actor.system.attributes.movement;
  const modes = () => view(actor).stats.filter(s => s.mode);
  assert.equal(modes()[0].label,"移速");
  movement.speeds={ walk:0, fly:18, swim:9.5, climb:0, burrow:3, jump:10 };
  movement.units="m";
  movement.hover=true;
  assert.deepEqual(modes().map(m=>[m.label,m.value]),[
    ["步行","0 m"], ["飞行·悬浮","18 m"], ["游泳","9.5 m"], ["掘穴","3 m"]
  ]);
  assert.ok(modes().every(m=>m.detail.includes("飞行·悬浮 18 m")));
  movement.speeds={fly:12};
  assert.equal(modes()[0].label,"飞行·悬浮");
  movement.speeds={walk:0,fly:0,swim:0};
  assert.equal(modes()[0].value,"0 m");
});

test("Akra: mace and real shield take hands, crossbow shows its own ammunition, spell stays out",()=>{
  const bow=item("轻弩","weapon",true,"simpleR");
  Object.assign(bow.system,{ammunition:{type:"crossbowBolt"},activities:[{id:"attack"}]});
  const bolts=item("弩矢","consumable",false,"ammo");
  bolts.img="bolts.webp";
  bolts.system.type.subtype="crossbowBolt";
  bolts.system.quantity=20;
  const magic=structuredClone(bolts);
  magic.id="magic";
  magic.name="魔法弩矢";
  magic.system.quantity=3;
  const spell=item("护盾术","spell",true,"shield");
  spell.system.isPhysical=true;
  const shield=item("护盾术shield Shield","equipment",true,"shield");
  const actor={items:[bow,spell,shield,item("硬头锤","weapon",true,"simpleM"),
    item("箭矢","consumable",false,"ammo"),bolts,magic],flags:{[MODULE_ID]:{slotless:["硬头锤"]}}};
  const v=view(actor);
  assert.deepEqual(v.slots.hands.map(p=>p.item.name),["硬头锤","盾牌 Shield"]);
  assert.equal(v.floating.length,0);
  assert.deepEqual(v.slots.ranged.map(p=>p.label),["远程"]);
  assert.deepEqual(v.slots.ranged[0].item.ammo,{img:"bolts.webp",count:23,label:"匹配弹药总量 23\n弩矢 × 20\n魔法弩矢 × 3"});
  assert.equal(shield.name,"护盾术shield Shield");
  bow.flags={dnd5e:{last:{attack:{ammunition:"magic"}}}};
  bow.system.ammunitionOptions=[{value:bolts.id},{value:magic.id}];
  assert.equal(view(actor).slots.ranged[0].item.ammo.count,23);
  magic.system.quantity=0;
  assert.equal(view(actor).slots.ranged[0].item.ammo.count,20);
  actor.hiddenItems=new Set([magic.id,bolts.id]);
  bow.system.equipped=false;
  assert.equal(view(actor).cells[0].ammo.label,"匹配弹药总量 0");
});

test("movement reads final values including zero and never grants a speed from an item description",()=>{
  const actor=sample(),m=actor.system.attributes.movement;
  Object.assign(m,{fly:30,swim:30,speeds:{walk:"30",fly:0,swim:0}});
  actor.items[0].system.description={value:"飞行 30 尺，游泳 30 尺"};
  assert.deepEqual(view(actor).stats.filter(s=>s.mode).map(s=>s.mode),["walk"]);
  assert.deepEqual(view(actor).speedDetail.slice(1,3).map(s=>s.value),["0 ft","0 ft"]);
  m.speeds={walk:30,fly:"30",swim:30};
  assert.deepEqual(view(actor).stats.filter(s=>s.mode).map(s=>s.mode),["walk","fly","swim"]);
  delete m.speeds;
  assert.deepEqual(view(actor).stats.filter(s=>s.mode).map(s=>s.mode),["fly","swim"]);
});

test("resource list uses visible native pools, including depleted resources and independent activities",()=>{
  const actor=sample();
  assert.equal(view(actor).resources.rows.length,0);
  actor.system.resources={primary:{label:"气",value:0,max:18},secondary:{label:"",max:5},tertiary:{label:"灵感",value:1,max:2}};
  const feat=actor.items.find(i=>i.type==="feat");
  feat.system.uses={spent:2,max:"4"};
  feat.system.activities=[{name:"共用次数",consumption:{targets:[{type:"itemUses"}]}},
    {name:"独立能力",uses:{max:2,value:0}},{name:"隐藏能力",isHidden:true,uses:{max:2}}];
  for (const i of actor.items.slice(0,3)) i.system.uses={max:1};
  actor.items[0].isHidden=true;
  actor.items[1].system.identified=false;
  actor.items[2].flags={dnd5e:{cachedFor:"other"}};
  actor.items.find(i=>i.type==="spell").system.uses={max:1,spent:1};
  const before=structuredClone(actor);
  const {rows,preview}=view(actor).resources;
  assert.deepEqual(rows.map(r=>[r.name,r.value,r.max]),[
    ["气",0,18],["灵感",1,2],["祝福术",0,1],["神圣感知",2,4],["独立能力",0,2]
  ]);
  assert.deepEqual(preview,rows.slice(0,2));
  assert.deepEqual(rows[0].pips,[]);
  assert.deepEqual(rows[3].pips,[true,true,false,false]);
  assert.equal(rows[4].id,feat.id);
  assert.deepEqual(actor,before);
});

test("compatible ammo totals ignore selection and respect native options, visibility and stack identity",()=>{
  const bow=item("长弓","weapon",true,"martialR");
  const loose=item("箭矢","consumable",true,"ammo");
  const bag=item("箭袋","container");
  const stored=item("银箭","consumable",false,"ammo",bag.id);
  const other=item("弩矢","consumable",false,"ammo");
  const actor={items:[bow,loose,bag,stored,other]};
  loose.system.quantity="40";
  stored.system.quantity=20;
  other.system.quantity=75;
  const options=[{item:loose,value:loose.id},{item:stored},{value:loose.id}];
  Object.assign(bow.system,{properties:new Set(["amm"]),ammunitionOptions:options,activities:[{id:"atk"}]});
  const read=()=>view(actor).slots.ranged[0].item.ammo;
  for(const ammunition of [undefined,"","oldId",loose.id,stored.id]) {
    bow.flags={dnd5e:{last:{atk:{ammunition}}}};
    assert.equal(read().count,60);
    assert.equal(bow.flags.dnd5e.last.atk.ammunition,ammunition);
  }
  stored.system.quantity--;
  assert.equal(read().count,59);
  stored.system.identified=false;
  assert.doesNotMatch(read().label,/银箭/);
  bag.system.canViewContents=false;
  assert.equal(read().count,40);
  bag.system.canViewContents=true;
  loose.isHidden=true;
  assert.equal(read().count,19);
  for(const invalid of [0,-1,NaN,Infinity]) {
    stored.system.quantity=invalid;
    assert.equal(read().count,0);
  }
  stored.system.quantity=20;
  bow.system.ammunitionOptions=[];
  assert.equal(read().count,0);
});

test("attunement follows prepared item eligibility, visibility and native slot limits",()=>{
  const actor=sample();
  const cloak=actor.items.find(i=>i.name==="庇护斗篷");
  const read=(gm=false)=>characterData(actor,"all",{},gm).slots.left.find(s=>s.key==="cloak").item;
  assert.equal(read().attuneType,undefined);
  Object.assign(cloak.system,{attunement:"required",attuned:false});
  assert.equal(read().attuneType,"需要同调");
  assert.equal(read().attuned,false);
  Object.assign(cloak.system,{attunement:"optional",attuned:true});
  assert.equal(read().attuneType,"可选同调");
  assert.equal(read().attuned,true);
  cloak.system.identified=false;
  assert.equal(read().attuneType,undefined);
  assert.equal(read().attuned,false);
  assert.equal(read(true).attuned,true);
  cloak.system.canAttune=false;
  assert.equal(read(true).attuneType,undefined);
  actor.system.attributes.attunement={value:4,max:3};
  assert.equal(view(actor).overAttuned,true);
  actor.system.attributes.attunement.max=5;
  assert.equal(view(actor).overAttuned,false);
});

test("non-inventory redraw skips carried equipment and keeps worn items and resources live", () => {
  const actor = sample();
  const full = view(actor);
  const potion = actor.items.find(i=>i.name==="治疗药水");
  Object.defineProperty(potion.system, "rarity", {get(){throw Error("unexpected grid build");}});
  const active = characterData(actor, "all", {}, false, undefined, false, {inventory:false});
  assert.equal(active.cells, undefined);
  assert.deepEqual(worn(active), worn(full));
  assert.deepEqual(active.resources,full.resources);
});
