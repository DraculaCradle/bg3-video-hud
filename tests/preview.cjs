// Render-only examples for the browser test. No world files or network required.
const fs = require("node:fs");
const {adventurer,item} = require("./actor.cjs");

function icon(i) {
  const paths=[
    "M8 21V12Q16 1 24 12V21L19 26V17L23 15H9L13 17V26Z",
    "M13 5H19L21 9L27 26L14 24L5 27L11 9Z",
    "M12 6L5 9L9 16L10 25L16 27L22 25L23 16L27 9L20 6Q16 16 12 6Z",
    "M5 27L12 20M6 16L16 26M10 19L23 5L28 4L27 10L14 23Z",
    "M16 4L26 8Q26 21 16 27Q6 21 6 8ZM16 10V21M11 15H21",
    "M7 18A9 9 0 1 1 25 18A9 9 0 1 1 7 18M11 7L16 3L21 7L16 12Z",
    "M16 4L25 13L16 28L7 13ZM7 13H25L16 8L7 13M16 8V28",
    "M16 3L19 13L29 16L19 19L16 29L13 19L3 16L13 13Z",
    "M4 16Q16 2 28 16Q16 30 4 16ZM12 16A4 4 0 1 0 20 16A4 4 0 1 0 12 16",
    "M11 11V7Q16 2 21 7V11M6 13Q6 9 16 9Q26 9 26 13V26H6ZM6 15L16 19L26 15M16 17V22",
    "M10 6L16 8L22 6L19 12Q35 27 16 27Q-3 27 13 12ZM11 12H21",
    "M12 5H20V9H12ZM14 9V13Q1 24 16 27Q31 24 18 13V9M10 20H22",
    "M13 17L16 29L19 17ZM16 3Q29 18 16 16Q4 17 10 7L13 11Z"
  ];
  const color=["#864d21","#275474","#6e7788","#8a502d","#704632","#395c84","#5b7195","#966c27","#81384d","#8a602d","#654594","#ae3847","#b36e33"][i%paths.length];
  const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><radialGradient id="g"><stop stop-color="'+color+'"/><stop offset="1" stop-color="#181215"/></radialGradient><rect width="32" height="32" rx="4" fill="url(#g)"/><path d="'+paths[i%paths.length]+'" fill="'+color+'" stroke="#f4db9f" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  return "data:image/svg+xml,"+encodeURIComponent(svg);
}

function preview(){
  const actor=adventurer();
  if (process.env.TEST_PORTRAIT) actor.img="data:image/webp;base64,"+fs.readFileSync(process.env.TEST_PORTRAIT).toString("base64");
  actor.prototypeToken={texture:{src:actor.img}};
  Object.assign(actor.system.details,{
    type:{value:"humanoid",subtype:"人类"},xp:{value:28450,min:23000,max:34000,pct:50},
    alignment:"守序善良",faith:"晨曦之主",gender:"女",eyes:"琥珀色",hair:"赤铜色",skin:"浅褐色",height:"177 cm",weight:"68 kg",age:"28",
    appearance:"肩甲上刻着晨曦纹章，旅行斗篷的下摆已有些磨损。"
  });
  actor.system.attributes.concentration={save:5};
  actor.items.find(i=>i.id==="守护指环").system.uses={value:0,max:3};
  actor.items.find(i=>i.id==="草药工具").system.uses={spent:2,max:5};
  actor.items.find(i=>i.id==="艾恩石").system.uses={value:4,max:6};
  for (const [name,attunement,attuned] of [
    ["守护指环","required",true],["庇护斗篷","required",false],
    ["艾恩石","required",true],["幸运石","optional",false],
    ["草药工具","required",false],["次元袋","optional",false]
  ]) Object.assign(actor.items.find(i=>i.id===name).system,{attunement,attuned});
  delete actor.system.spells.pact;
  actor.system.traits.size="med";
  actor.system.attributes.hd={value:5,max:7,bySize:{d10:5}};
  actor.system.attributes.encumbrance={value:89.5,max:150,thresholds:{encumbered:50,heavilyEncumbered:100}};
  const cls=item("圣武士","class"),sub=item("奉献之誓","subclass");
  cls.system.levels=7;
  sub.system.classIdentifier="paladin";
  actor.items.push(cls,sub,item("人类","race"),item("侍僧背景","background"));
  actor.items.forEach((doc,i)=>{
    doc.uuid="Actor.pc.Item."+doc.id;
    doc.img=icon(i);
    if(i<6 || i>10 && i<15) doc.system.rarity=["common","uncommon","rare","veryRare","legendary","artifact"][i%6];
    if(doc.type==="spell") {
      doc.labels.target=doc.id==="祝福术"?"3 生物":"1 生物";
      doc.labels.components={vsm:"V、S"};
      doc.system.duration={concentration:["祝福术","虔诚护盾"].includes(doc.id)};
    }
  });
  actor.effects.forEach((e,i)=>Object.assign(e,{id:"ef"+i,img:icon(7+i),isTemporary:!i}));
  actor.effects[0].origin="Actor.pc.Item.祝福术";
  actor.effects[2].name="虔诚护盾";
  return actor;
}
module.exports={preview};
