function item(name, type, equipped = false, kind, container) {
  return {id:name, name, type, system:{equipped, type:{value:kind}, container, quantity:1}};
}

function sample() {
  const abilities = {};
  for (const [i, key] of ["str","dex","con","int","wis","cha"].entries()) {
    abilities[key] = {value: 10 + i*2, mod:i, save:{value:i === 5 ? 10 : i, prof:{multiplier:i===5?1:0}}};
  }
  return {
    name:"凯尔·逐光者", isOwner:true,
    classes:{ paladin:{name:"圣武士",system:{levels:7},subclass:{name:"奉献之誓"}} },
    system:{
      attributes:{
        hp:{value:58, max:65, effectiveMax:68, temp:8}, ac:{value:20},
        init:{total:1}, prof:3, movement:{speeds:{walk:30},units:"ft"},
        attunement:{value:2,max:3}, inspiration:true, death:{success:1,failure:2},
        senses:{ranges:{darkvision:60},units:"ft"}, encumbrance:{value:89.5,max:270}
      },
      abilities, details:{race:{name:"人类"}}, skills:{prc:{passive:14}},
      conditions:{exhaustion:1}, traits:{dr:{value:["poison"]}}, currency:{gp:642,sp:45}
    },
    effects:[{name:"祝福术"},{name:"防护灵气"},{name:"失效",disabled:true}],
    items:[
      item("晨曦战盔","equipment",true,"wondrous"),item("庇护斗篷","equipment",true,"wondrous"),
      item("圣光板甲","equipment",true,"heavy"),item("逐光长剑","weapon",true),
      item("圣徽鸢盾","equipment",true,"shield"),item("守护指环","equipment",true,"ring"),
      item("艾恩石","equipment",true,"wondrous"),item("幸运石","equipment",true,"trinket"),
      item("魔法纹身","equipment",true,"wondrous","次元袋"),item("背包","container"),
      item("次元袋","container"), item("治疗药水","consumable",false,"potion","次元袋"),
      item("火把","loot",false,null,"背包"),item("绳索","loot"),item("草药工具","tool"),
      item("祝福术","spell"),item("神圣感知","feat")
    ],
    flags:{"rpg-character-sheet":{paperDoll:{head:"晨曦战盔",cloak:"庇护斗篷"},slotless:["艾恩石"]}}
  };
}
module.exports = {sample,item};

// Mixed data for the page tests only. No mock documents ship in the module ZIP.
function adventurer() {
  const actor=sample();
  const s=actor.system;
  Object.assign(s.attributes,{spellcasting:"cha",spell:{attack:7,dc:15}});
  s.spells={spell2:{value:2,max:3},spell1:{value:3,max:4},pact:{value:1,max:2,level:2}};
  Object.assign(s.details,{
    trait:"说到做到，尊重每一份誓言。",ideal:"即使在黑暗中，也要为他人点亮一盏灯。",
    bond:"守护晨曦修道院的圣物。",flaw:"很难原谅背叛誓言的人。",
    biography:{value:"<p>第 12 团记录</p><p>在幽暗地域入口找到一卷古老的地图，已交由队友保管。</p>"}
  });
  s.traits.languages={labels:{languages:["通用语","天界语"],ranged:[]}};
  s.traits.armorProf={value:["lgt","med","hvy","shl"]};
  s.traits.weaponProf={value:["sim","mar"]};
  s.tools={flute:{total:10,value:2,ability:"cha"}};
  const groups={str:["ath"],dex:["acr","slt","ste"],int:["arc","his","inv","nat","rel"],
    wis:["ani","ins","med","prc","sur"],cha:["dec","itm","prf","per"]};
  for (const [ability,keys] of Object.entries(groups)) {
    for (const key of keys) {
      const value=Number(["ath","per","rel","prc"].includes(key));
      s.skills[key]={...s.skills[key],ability,value,total:s.abilities[ability].mod+3*value};
    }
  }
  s.rolls={attack:{mwak:{bonus:"+1"}},ability:{save:{bonus:"1d4"}}};
  actor.flags.dnd5e={powerfulBuild:true,initiativeAlert:true,weaponCriticalThreshold:19};
  const get = name=>actor.items.find(i=>i.id===name);
  const act = (id,activation="action",type="utility") => ({
    id,name:id,activation:{type:activation},type,canUse:true
  });
  const strike=item("徒手打击","weapon",false,"natural");
  strike.system.identifier="unarmed-strike";
  strike.system.activities=[act("拳击","action","attack")];
  actor.items.push(strike);
  get("逐光长剑").system.activities=[{...act("挥砍","action","attack"),
    labels:{modifier:9,damage:[{label:"1d8 + 6 挥砍"}],range:"5 ft"}}];
  get("治疗药水").system.activities=[act("饮用","bonus")];
  get("次元袋").system.currency={gp:25};
  Object.assign(get("神圣感知").system,{type:{value:"class"},uses:{max:4,value:3},
    activities:[act("感知")],description:{value:"<p>感知附近的天界生物、邪魔与亡灵。</p>"}});
  for(const [name,kind,text] of [["多才多艺","race","获得一项额外技能的熟练。"],["侍僧","background","可在信仰相同的神殿寻求庇护。"],["警觉","feat","先攻检定获得加值。"]]){
    const feature=item(name,"feat",false,kind);
    feature.system.description={value:"<p>"+text+"</p>"};
    actor.items.push(feature);
  }
  for (const [name,level,prepared,activation,range] of [
    ["祝福术",1,1,"action","30 ft"],["援助术",2,2,"action","30 ft"],["光亮术",0,0,"action","接触"],
    ["虔诚护盾",1,0,"bonus","60 ft"],["护盾术",1,1,"reaction","自身"]
  ]) {
    const spell=get(name) ?? item(name,"spell");
    if(!get(name)) actor.items.push(spell);
    Object.assign(spell.system,{level,prepared,canPrepare:true,activities:[act("施法",activation)],activation:{type:activation}});
    spell.labels={range,duration:level===0?"1 小时":"1 分钟"};
  }
  return actor;
}
module.exports.adventurer=adventurer;
