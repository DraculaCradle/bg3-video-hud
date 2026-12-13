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
