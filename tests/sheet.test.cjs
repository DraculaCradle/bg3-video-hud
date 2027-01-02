const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Handlebars = require("handlebars");
const { chromium } = require("playwright");
const {sample} = require("./actor.cjs");
const {preview}=require("./preview.cjs");
const manifest = require("../module.json");

// Simulate Foundry's registration and action dispatch, without a world or license.
async function fixture() {
  let init;
  const registered = [];
  global.Actor = class Actor {};
  global.Hooks = { on(){}, once(event, callback) { assert.equal(event, "init"); init = callback; } };
  global.CONFIG = {DND5E:{senses:{darkvision:{label:"黑暗视觉"}},damageTypes:{poison:{label:"毒素"}}}};
  if (process.env.TEST_CURRENCY_DIR) {
    CONFIG.DND5E.currencies = Object.fromEntries(["platinum","gold","electrum","silver","copper"].map(name=>
      [name[0]+"p",{icon:"systems/dnd5e/icons/currency/"+name+".webp"}]));
  }
  global.game = { user:{isGM:false}, settings:{get:()=>true}, system: { id: "dnd5e" }, modules: new Map([[manifest.id, manifest]]) };
  global.foundry = { applications: {
    api: { HandlebarsApplicationMixin: Base => class extends Base {} },
    sheets: { ActorSheetV2: class {
      constructor(name) { this.document = Object.freeze({ name }); }
      async _prepareContext() { return { document: this.document }; }
    } },
    apps: { DocumentSheetConfig: { registerSheet: (...args) => registered.push(args) } }
  }};
  await import("../" + manifest.esmodules[0]);
  game.system.id = "other";
  init();
  assert.equal(registered.length, 0);
  game.system.id = "dnd5e";
  init();
  assert.equal(registered.length, 1);
  const [type, scope, Sheet, options] = registered[0];
  assert.equal(type, Actor);
  assert.equal(scope, manifest.id);
  assert.deepEqual(options.types, ["character"]);
  assert.equal(options.makeDefault, false);
  assert.equal(options.canConfigure, true);
  assert.equal(Sheet.DEFAULT_OPTIONS.sheetConfig, true);
  assert.deepEqual(Sheet.DEFAULT_OPTIONS.position, { width: 1160, height: 720 });
  const path = Sheet.PARTS.workspace.template;
  const prefix = 'modules/' + manifest.id + '/';
  assert.ok(path.startsWith(prefix));
  const render = Handlebars.compile(fs.readFileSync(path.slice(prefix.length), "utf8"));
  return { Sheet, render };
}

test("PC registration, layout, navigation and window isolation", async t => {
  const { Sheet, render } = await fixture();
  const sheet = new Sheet();
  sheet.document = sample();
  const calls = [];
  for (const method of ["rollSavingThrow","rollAbilityCheck","rollDeathSave","rollInitiativeDialog","initiateRest"]) {
    sheet.document[method] = config => calls.push([method,config]);
  }
  const { rpgRoll, rpgRest } = Sheet.DEFAULT_OPTIONS.actions;
  const event = {shiftKey:true};
  for (const roll of ["check","save","death","initiative"]) rpgRoll.call(sheet,event,{dataset:{roll,ability:"cha"}});
  rpgRest.call(sheet,event,{dataset:{rest:"short"}});
  assert.deepEqual(calls,[
    ["rollAbilityCheck",{ability:"cha",event}],["rollSavingThrow",{ability:"cha",event}],
    ["rollDeathSave",{event,legacy:false}],["rollInitiativeDialog",{event}],["initiateRest",{type:"short"}]
  ]);
  game.settings.get=()=>false;
  rpgRest.call(sheet,event,{dataset:{rest:"long"}});
  game.settings.get=()=>true;
  sheet.document.isOwner=false;
  rpgRoll.call(sheet,event,{dataset:{roll:"save",ability:"cha"}});
  rpgRest.call(sheet,event,{dataset:{rest:"long"}});
  assert.equal(calls.length,5);
  const { rpgItem } = Sheet.DEFAULT_OPTIONS.actions;
  const spell = sheet.document.items.find(i=>i.type==="spell");
  Object.assign(spell.system,{canPrepare:true,level:1,prepared:0});
  spell.use=()=>calls.push("unexpected use");
  spell.update=()=>calls.push("unexpected update");
  for(const operation of ["use","prepare"]) {
    rpgItem.call(sheet,event,{dataset:{operation,id:spell.id}});
  }
  sheet.document.isOwner=true;
  spell.system.prepared=2;
  rpgItem.call(sheet,event,{dataset:{operation:"prepare",id:spell.id}});
  rpgItem.call(sheet,event,{dataset:{operation:"use",id:spell.id,activity:"missing"}});
  sheet.document.hiddenItems=new Set([spell.id]);
  rpgItem.call(sheet,event,{dataset:{operation:"use",id:spell.id}});
  assert.equal(calls.length,5);
  const ring=sheet.document.items.find(i=>i.name==="守护指环");
  const button={dataset:{id:ring.id,operation:"attune"}};
  const toggle=()=>rpgItem.call(sheet,event,button);
  ring.update=async delta=>calls.push(delta);
  await toggle();
  Object.assign(ring.system,{attunement:"required",attuned:false,identified:false});
  await toggle();
  ring.system.identified=true;
  ring.isOwner=false;
  await toggle();
  ring.isOwner=true;
  sheet.document.isOwner=false;
  await toggle();
  sheet.document.isOwner=true;
  sheet.document.hiddenItems.add(ring.id);
  await toggle();
  sheet.document.hiddenItems.delete(ring.id);
  ring.system.canAttune=false;
  await toggle();
  assert.equal(calls.length,5);
  delete ring.system.canAttune;
  delete ring.system.attunement;
  const other = new Sheet("很长的角色名称".repeat(16) + "<img src=x>");
  const executablePath = process.env.CHROMIUM_PATH ||
    (fs.existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
  const browser = await chromium.launch({ executablePath });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1160, height: 720 } });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on("pageerror", e => errors.push(e));
  // Use the shipped action handler in the browser with a small mock window.
  await page.route("http://rpg.test/**",route => {
    const path = new URL(route.request().url()).pathname.slice(1);
    if (process.env.TEST_CURRENCY_DIR && /^systems\/dnd5e\/icons\/currency\/\w+\.webp$/.test(path)) {
      return route.fulfill({path:process.env.TEST_CURRENCY_DIR+"/"+path.split("/").at(-1)});
    }
    if (/^assets\/[\w.-]+$/.test(path)) return route.fulfill({path});
    if (["scripts/sheet.mjs","scripts/character.mjs","scripts/pages.mjs", "scripts/transfer.mjs", "scripts/native.mjs"].includes(path)) return route.fulfill({ path,contentType:"text/javascript" });
    return route.fulfill({body:"<html></html>",contentType:"text/html"});
  });
  await page.goto("http://rpg.test/");
  await page.exposeFunction("renderTemplate",render);
  await page.setContent(`<style>
    body { margin:0; }
    .application { display:flex; flex-direction:column; height:720px; width:1160px; box-sizing:border-box; border:1px solid #222 }
    .window-header { display:flex;align-items:center;height:36px; flex:none; background:#222; color:white; font:14px/36px system-ui; padding:0 12px }
    .window-content { flex:1; min-height:0; padding:1rem; }
  </style>
  <form class="application ${Sheet.DEFAULT_OPTIONS.classes.join(" ")}">
    <header class="window-header">RPG 三栏人物卡　·　布局预览</header>
    <div class="window-content">${render(await sheet._prepareContext())}</div>
  </form>
  <div id="other" class="window-content"><button>原版</button></div>`);
  const baseline = () => page.locator("#other").evaluate(el => [getComputedStyle(el).padding, getComputedStyle(el.firstChild).background]);
  const before = await baseline();
  await page.addStyleTag({path:manifest.styles[0]});
  assert.deepEqual(await baseline(), before);
  await page.addScriptTag({ content: `
    window.CONFIG = ${JSON.stringify(CONFIG)};
    Object.assign(CONFIG.DND5E,{
      actorSizes:{med:{label:"中型"}},creatureTypes:{humanoid:{label:"类人"}},
      conditionTypes:{exhaustion:{name:"力竭",levels:6},blinded:{name:"目盲"},deafened:{name:"耳聋"},stunned:{name:"震慑"},prone:{name:"倒地"},frightened:{name:"恐慌"},invisible:{name:"隐形"},unconscious:{name:"昏迷"},poisoned:{name:"中毒"}},
      tools:{flute:{label:"长笛"},herb:{label:"草药工具"},carpenter:{label:"木匠工具"}},armorProficiencies:{lgt:"轻甲",med:"中甲",hvy:"重甲",shl:"盾牌"},
      weaponProficiencies:{sim:"简易武器",mar:"军用武器"},
      characterFlags:Object.fromEntries(["强壮体格","警觉","万事通","幸运","卓越运动员","工具专精"].map((name,i)=>[
        ["powerfulBuild","initiativeAlert","jackOfAllTrades","halflingLucky","remarkableAthlete","toolExpertise"][i],{name,type:Boolean}
      ]))
    });
    CONFIG.DND5E.characterFlags.weaponCriticalThreshold={name:"武器重击阈值",type:Number,placeholder:20};
    window.Actor = class {};
    window.game = {world:{id:"preview"},user:{isGM:false,can:()=>true},settings:{get:()=>true},system:{id:"dnd5e"}, modules:new Map([["${manifest.id}",{version:"${manifest.version}"}]])};
    window.dnd5e={applications:{actor:{
      HitPointsConfig:class {
        constructor({document}){this.actor=document;}
        render({force}){calls.push(["hp-config",this.actor===sheet.document,force]);}
      },
      ToolsConfig:class {render(){calls.push("tools")}},
      SkillToolConfig:class {
        constructor({key,trait}){this.id=trait+":"+key}
        render(){calls.push(this.id)}
      },
      AbilityConfig:class {
      constructor({key}){this.key=key}
      render(){calls.push("ability:"+this.key)}
    }}}};
    window.foundry = {utils:{randomID:()=>"testID",buildRelativeUuid:(doc,actor)=>doc.uuid.slice(actor.uuid.length),performIntegerSort(source,{target,siblings,sortBefore}){
      const sorted=[...siblings];
      sorted.splice(sorted.indexOf(target)+(sortBefore?0:1),0,source);
      return sorted.map((target,i)=>({target,update:{sort:1000*(i+1)}}));
    }},applications:{
      ux:{TextEditor:{implementation:{enrichHTML:async html=>html}}},
      api: {HandlebarsApplicationMixin: Base => Base},
      sheets:{ActorSheetV2:class {
        async close() { window.closedSheet=true; }
        _onFirstRender() {}
        get isEditable() { return this.document.isOwner && !this.document.limited; }
        // DocumentSheetV2 disables form controls on every read-only render.
        _toggleDisabled(disabled) {
          for (const field of this.element.querySelectorAll(".window-content :is(button,input,select,textarea)")) field.disabled=disabled;
        }
        _onRender() { if (!this.isEditable) this._toggleDisabled(true); }
        async _prepareContext() {return {};}
      }},
      apps:{DocumentSheetConfig:{registerSheet(type, id, Class) {
        window.sheet = new Class();
        sheet.element = document.querySelector("form");
        sheet.document = ${JSON.stringify(preview())};
        window.calls=[];
        sheet.document.uuid="Actor.pc";
        sheet._onFirstRender();
        const actor=sheet.document;
        actor.system.tools.herb={ability:"int",value:1,total:6};
        actor.system.tools.carpenter={ability:"str",value:0,total:0};
        actor.rollDeathSave=()=>calls.push("skull");
        actor.initiateRest=({type})=>calls.push(type);
        actor.rollHitDie=()=>calls.push("hitDie");
        actor.rollConcentration=()=>calls.push("concentration");
        actor.statuses=new Set();
        actor.toggleStatusEffect=(id,options)=>{
          calls.push([id,options]);
          if (!options) {
            if (!actor.statuses.delete(id)) actor.statuses.add(id);
            return sheet.render();
          }
        };
        actor.effects.forEach(e=>{e.update=changes=>{Object.assign(e,changes);calls.push(changes);return sheet.render()};e.sheet={render:()=>calls.push("effect:"+e.id)}});
        actor.system.favorites=[];
        actor.system.hasFavorite=id=>actor.system.favorites.some(f=>f.id===id);
        actor.system.addFavorite=f=>actor.system.favorites.push(f);
        actor.system.removeFavorite=id=>actor.system.favorites=actor.system.favorites.filter(f=>f.id!==id);
        foundry.applications.api.DialogV2={wait:async ({buttons})=>buttons[0].callback()};
        foundry.applications.apps.FilePicker={implementation:class {
          constructor({callback}){this.callback=callback}
          browse(){return this.callback("test.webp")}
          static async upload(source,folder,file){
            if(source!=="data" || folder!=="worlds/preview" || file.type!=="image/png" || !file.size) throw Error("Invalid upload");
            return {path:folder+"/"+file.name};
          }
        }};
        window.ui={notifications:{info:()=>{},warn:msg=>{throw Error(msg)}}};
        sheet.document.rollSkill=({skill})=>calls.push(skill);
        sheet.document.rollToolCheck=({tool})=>calls.push(tool);
        sheet.document.update=async changes=>{
          calls.push(changes);
          for (const [key,value] of Object.entries(changes)) {
            if(key==="name") {
              actor.name=value;
              { await sheet.render(); return actor; }
            }
            if(key.startsWith("system.") || key.startsWith("flags.dnd5e.")) {
              const parts=key.split(".");
              const leaf=parts.pop();
              const obj=parts.reduce((o,k)=>o[k]??={},actor);
              if (leaf.startsWith("-=")) delete obj[leaf.slice(2)];
              else obj[leaf]=value;
              if (key==="system.attributes.hp.value" || key.startsWith("system.resources.") || key.startsWith("system.spells.")) { await sheet.render(); return actor; }
              if (leaf==="proficient") {
                obj.save.prof.multiplier=value;
                obj.save.value=obj.mod+value*actor.system.attributes.prof;
                { await sheet.render(); return actor; }
              }
              if (["skills","tools"].includes(parts[1]) && leaf==="value") {
                obj.total=actor.system.abilities[obj.ability].mod+Math.floor(value*actor.system.attributes.prof);
                { await sheet.render(); return actor; }
              }
              if (key==="system.details.xp.value") {
                obj.pct=Math.max(0,Math.min(100,Math.round(100*(value-obj.min)/(obj.max-obj.min))));
              }
            }
            if(key.startsWith("flags.rpg-character-sheet.")) sheet.document.flags["rpg-character-sheet"][key.split(".").at(-1)]=value;
          }
          return actor;
        };
        sheet.document.updateEmbeddedDocuments=async (_,changes)=>{
          for (const {_id,...delta} of changes) {
            const item=sheet.document.items.find(i=>i.id===_id);
            for(const [key,value] of Object.entries(delta)) {
              if(key==="sort") item.sort=value;
              else item.system[key.slice(7)]=value;
            }
          }
        };
        for(const item of sheet.document.items) {
          item.use=()=>calls.push("use:"+item.id);
          item.deleteDialog=()=>calls.push("confirm:"+item.id);
          item.update=async changes=>{
            if ("system.attuned" in changes) {
              item.system.attuned=changes["system.attuned"];
              actor.system.attributes.attunement.value=actor.items.filter(i=>i.system.attuned).length;
              calls.push(changes);
              return sheet.render();
            }
            if ("system.prepared" in changes) item.system.prepared=changes["system.prepared"];
            calls.push(changes);
          };
          item.sheet={render:()=>calls.push("open:"+item.id)};
          if (item.id==="次元袋") {
            item.system.properties=new Set(["weightlessContents"]);
            item.system.computeCapacity=async()=>({value:12,max:500,units:"lb"});
          }
          for (const activity of item.system.activities??[]) activity.use=()=>calls.push("act:"+activity.id);
        }
        sheet.render = async () => {
          sheet.element.querySelector(".window-content").innerHTML = await renderTemplate(await sheet._prepareContext());
          sheet._onRender();
        };
        sheet.document.rollSavingThrow = config => window.rolled = config.ability;
        sheet.element.addEventListener("click", event => {
          const target = event.target.closest("[data-action]");
          if (target) Class.DEFAULT_OPTIONS.actions[target.dataset.action].call(sheet,event,target);
        });
      }}}
    }};
    window.Hooks = {once: (_, fn) => fn(), on(name,fn){this[name]=fn;}};
  ` });
  await page.evaluate(() => import("/scripts/sheet.mjs"));
  await page.evaluate(()=>sheet._onRender());
  assert.equal(await page.locator(".rpg-version, [data-hd], .rpg-effects").count(),0);
  assert.equal(await page.locator(".rpg-level").textContent(),"7");
  assert.equal(await page.locator(".window-header > .rpg-mode:first-child").count(),1);
  assert.deepEqual((await page.locator(".rpg-nav button").allTextContents()).slice(-3),["背景与笔记","效应","特殊选项"]);
  const visible = page.locator("[data-rpg-panel]:visible");
  assert.equal(await visible.getAttribute("data-rpg-panel"), "inventory");
  assert.deepEqual(await page.locator(".rpg-columns > *").evaluateAll(nodes => nodes.map(n=>n.offsetWidth)), [132,362,632]);
  for (const [selector, count] of Object.entries({ ".rpg-ability":6,".rpg-slot":15,".rpg-grid > div":24,".rpg-nav button":7 })) {
    assert.equal(await page.locator(selector).count(),count);
  }
  const cells = await page.locator(".rpg-grid > div").evaluateAll(nodes => nodes.map(n => [n.offsetTop,n.offsetWidth,n.offsetHeight]));
  assert.equal(new Set(cells.map(([y])=>y)).size, 3);
  assert.ok(cells.every(([,w,h])=>w === h && w > 60));
  const snapshot = async id => {
    await page.evaluate(()=>document.fonts.ready);
    if (process.env.CAPTURE_DIR) await page.screenshot({path:process.env.CAPTURE_DIR + "/" + id + ".png"});
  };
  await snapshot("inventory");
  assert.equal(await page.locator(".rpg-resources").count(),0);
  await checkObserver(page,snapshot);
  await checkHP(page,snapshot);

  await checkBookActivities(page);

  // Host themes may render images as blocks. The selected bag must still fit
  // on one line, with only the text of long bag names clipped.
  const hostStyle=await page.addStyleTag({content:".application img {display:block}"});
  const longBag="艾罗娜的箭袋 Quiver of Ehlonna · 长隔层 Long Compartment";
  await page.evaluate(name=>{
    const bag=sheet.document.items.find(i=>i.id==="背包");
    sheet.document.items.push({...bag,id:"long-bag",name});
    return sheet.render();
  },longBag);
  await page.locator('[data-bag="背包"] img').click();
  await page.waitForSelector('[data-bag="背包"][aria-pressed=true]');
  await page.mouse.move(1,1);
  if (process.env.CAPTURE_DIR) await page.locator(".rpg-bags").screenshot({path:process.env.CAPTURE_DIR+"/bags.png"});
  const tabs=await page.locator(".rpg-bags [data-container-id]").evaluateAll(buttons=>buttons.map(button=>{
    const icon=button.querySelector("img").getBoundingClientRect();
    const range=document.createRange();
    range.selectNodeContents(button.lastChild);
    const text=range.getBoundingClientRect();
    return {id:button.dataset.bag, gap:text.left-icon.right, dy:Math.abs(text.top+text.height/2-icon.top-icon.height/2),
      height:button.offsetHeight, fits:button.scrollHeight<=button.clientHeight};
  }));
  assert.equal(tabs.length,3);
  for(const tab of tabs) assert.ok(tab.gap>=3 && tab.dy<=2 && tab.height===24 && tab.fits,JSON.stringify(tab));
  const longLabel=page.locator('[data-bag="long-bag"] span');
  assert.equal(await longLabel.textContent(),longBag);
  assert.equal(await longLabel.evaluate(el=>el.scrollWidth>el.clientWidth && getComputedStyle(el).textOverflow==="ellipsis"),true);
  assert.equal(await page.locator('[data-bag="背包"] span').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  await hostStyle.evaluate(el=>el.remove());
  await page.evaluate(()=>{sheet.document.items.pop();});
  await page.locator('[data-bag=all]').click();
  await page.waitForSelector('[data-bag=all][aria-pressed=true]');
  await page.evaluate(async()=>{
    const {items}=sheet.document;
    items.find(i=>i.id==="治疗药水").system.description={value:'<p>恢复生命。</p><p class="secret">不可公开</p>'};
    items.find(i=>i.id==="次元袋").system.container="背包";
    const ring=items.find(i=>i.id==="守护指环");
    items.push({...ring,id:"临时戒指",name:"临时戒指",system:{type:{value:"ring"},equipped:false}});
    await sheet.render();
  });
  const potionArt=page.locator('[data-item-id="治疗药水"] .rpg-cell-icon');
  await potionArt.hover();
  await page.waitForSelector(".rpg-item-preview");
  assert.match(await page.locator(".rpg-item-preview").innerText(),/恢复生命/);
  assert.doesNotMatch(await page.locator(".rpg-item-preview").innerText(),/不可公开/);
  await snapshot("item-preview");
  // A non-modal system roll request can appear without pointer movement.
  await page.evaluate(()=>{
    const input = document.createElement("input");
    input.id="test-roll";
    input.style.cssText="position:fixed;inset:200px auto auto 500px;z-index:99";
    document.body.append(input);
    input.focus();
  });
  assert.equal(await page.locator(".rpg-item-preview").count(),0);
  assert.equal(await page.evaluate(()=>document.activeElement.id),"test-roll");
  await page.evaluate(()=>document.getElementById("test-roll").remove());
  await checkTablePreview(page,snapshot);
  await page.locator('[data-item-id="临时戒指"] .rpg-cell-icon').click({button:"right"});
  await page.waitForSelector('[data-slot=ring2][data-item-id="临时戒指"]');
  await page.locator('[data-slot=ring2] img').click({button:"right"});
  await page.waitForSelector('.rpg-grid [data-item-id="临时戒指"]');
  await page.evaluate(()=>{
    const dialog=foundry.applications.api.DialogV2, wait=dialog.wait;
    dialog.wait=async ({buttons})=>{
      window.bagMenu=buttons.map(b=>b.action);
      dialog.wait=wait;
      return "extract";
    };
  });
  await page.locator('[data-bag="次元袋"]').click({button:"right"});
  await page.waitForFunction(()=>sheet.document.items.find(i=>i.id==="次元袋").system.container===null);
  assert.ok(await page.evaluate(()=>["extract","open","delete"].every(k=>bagMenu.includes(k))));
  await page.evaluate(async()=>{sheet.document.items.pop(); await sheet.render();});
  await page.evaluate(async()=>{
    sheet.document.system.resources={primary:{label:"圣疗",max:35,value:18}};
    sheet.document.items.find(i=>i.id==="祝福术").system.uses={max:1,value:1};
    sheet.document.system.attributes.movement.speeds={walk:30,swim:0,fly:0,climb:0,burrow:0};
    await sheet.render();
  });
  assert.equal(await page.locator(".rpg-shield").count(),1);
  assert.equal((await page.locator("[data-attribution]").textContent()).trim(),"AC20");
  await page.locator("[data-speed=walk]").hover();
  assert.ok(await page.locator(".rpg-speed-detail").isVisible());
  assert.match(await page.locator(".rpg-speed-detail").textContent(),/飞行0 ft.*游泳0 ft/s);
  await snapshot("speed-detail");
  await page.evaluate(async()=>{
    Object.assign(sheet.document.system.attributes.movement.speeds,{fly:30,swim:30});
    await sheet.render();
  });
  await page.mouse.move(1,1);
  const summary=page.locator(".rpg-resources summary"),panel=page.locator(".rpg-resource-panel");
  const headerHeight=()=>page.locator(".rpg-top").evaluate(el=>el.offsetHeight);
  const initialHeight=await headerHeight();
  await snapshot("overview");
  const attune=id=>page.locator('.rpg-attune[data-id="'+id+'"]');
  const toggleAttune=async(id,next,keyboard=false)=>{
    const button=attune(id);
    assert.equal(await button.getAttribute("aria-pressed"),String(!next));
    if(keyboard) await button.press("Space");
    else await button.locator("svg").click();
    await page.waitForSelector('.rpg-attune[data-id="'+id+'"][aria-pressed="'+next+'"]');
    assert.deepEqual(await page.evaluate(()=>calls.at(-1)),{"system.attuned":next});
  };
  assert.equal(await page.locator(".rpg-attune").count(),5);
  assert.equal(await page.locator(".rpg-attune[aria-pressed=true]").count(),2);
  assert.equal(await page.locator(".rpg-attune[aria-pressed=true] svg path:nth-of-type(2)").count(),2);
  assert.match(await attune("守护指环").getAttribute("title"),/已同调.*解除同调/);
  assert.match(await attune("幸运石").getAttribute("title"),/可选同调.*未同调/);
  assert.notEqual(await attune("庇护斗篷").evaluate(n=>getComputedStyle(n).color),await attune("守护指环").evaluate(n=>getComputedStyle(n).color));
  const checkAttunePosition=async()=>assert.ok(await page.locator("[data-item-id]>.rpg-attune").evaluateAll(buttons=>buttons.every(button=>{
    const rect=button.getBoundingClientRect();
    const tile=button.parentElement;
    const right=tile.getBoundingClientRect().right-rect.right;
    const name=tile.querySelector(":scope>b,:scope>.rpg-item-name");
    const gap=name.getBoundingClientRect().top+parseFloat(getComputedStyle(name).paddingTop)-rect.bottom;
    const obstacles=tile.querySelectorAll(".rpg-charges,.rpg-ammo,.rpg-quick");
    return right>=1 && right<=3.1 && gap>=-0.1 && gap<=1.1 &&
      button.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)) &&
      [...obstacles].every(el=>{
        const other=el.getBoundingClientRect();
        return rect.bottom<=other.top || other.bottom<=rect.top || rect.right<=other.left || other.right<=rect.left;
      });
  })));
  assert.equal(await page.locator("[data-action=rpgLock]").getAttribute("aria-pressed"),"false");
  await checkAttunePosition();
  await snapshot("attunement");
  await toggleAttune("草药工具",true);
  await page.evaluate(()=>sheet.render());
  assert.equal(await attune("草药工具").getAttribute("aria-pressed"),"true");
  assert.match(await page.locator(".rpg-attunement").textContent(),/3 \/ 3/);
  await toggleAttune("庇护斗篷",true);
  assert.match(await page.locator(".rpg-attunement.over-limit").textContent(),/4 \/ 3 · 超出上限/);
  await toggleAttune("庇护斗篷",false);
  assert.equal(await page.locator(".rpg-attunement.over-limit").count(),0);
  await toggleAttune("守护指环",false,true);
  await toggleAttune("艾恩石",false);
  assert.match(await page.locator(".rpg-attunement").textContent(),/1 \/ 3/);
  await toggleAttune("草药工具",false);
  await toggleAttune("艾恩石",true);
  await toggleAttune("守护指环",true);
  await page.mouse.move(1,1);
  await summary.click();
  assert.ok(await panel.isVisible());
  assert.equal(await headerHeight(),initialHeight);
  assert.equal(await panel.locator(".rpg-resource-row").count(),6);
  assert.equal(await panel.locator(".rpg-resource-pips i.filled").count(),11);
  assert.equal(await panel.locator(".rpg-resource-row b").first().textContent(),"18 / 35");
  await snapshot("resources");
  await panel.locator("[data-id=神圣感知]").click();
  assert.equal(await page.evaluate(()=>calls.pop()),"open:神圣感知");
  await page.keyboard.press("Escape");
  assert.ok(!await panel.isVisible());
  await page.keyboard.press("Enter");
  assert.ok(await panel.isVisible());
  await page.locator(".rpg-level").click();
  assert.ok(!await panel.isVisible());
  await checkUseCounts(page,snapshot);
  await page.evaluate(async()=>{
    delete sheet.document.system.resources;
    delete sheet.document.items.find(i=>i.id==="祝福术").system.uses;
    sheet.document.system.attributes.movement.speeds={walk:30};
    await sheet.render();
  });
  assert.equal(await panel.locator(".rpg-resource-row").count(),4);
  await page.evaluate(async()=>{
    sheet.document.items.find(i=>i.id==="神圣感知").system.uses.value=0;
    await sheet.render();
  });
  assert.match(await summary.textContent(),/神圣感知0\/4/);
  await page.evaluate(async()=>{
    sheet.document.items.find(i=>i.id==="神圣感知").system.uses.value=4;
    await sheet.render();
  });
  assert.match(await summary.textContent(),/神圣感知4\/4/);
  // Check the actual track spacing, including the two rows of drop targets.
  const gridGeometry=()=>page.locator(".rpg-grid").evaluate(grid=>{
    const boxes=[...grid.children].filter(n=>!n.hidden).map(n=>n.getBoundingClientRect());
    return {
      square:boxes.every(b=>Math.abs(b.width-b.height)<1),
      xGap:Math.min(...boxes.slice(1).map((b,i)=>(i+1)%8 ? b.left-boxes[i].right : Infinity)),
      yGap:Math.min(...boxes.slice(8).map((b,i)=>b.top-boxes[i].bottom)),
      rows:boxes.length/8,scroll:grid.scrollHeight>grid.clientHeight
    };
  });
  const verifyGrid=async(rows,scroll)=>{
    const g=await gridGeometry();
    assert.equal(g.rows,rows);
    assert.equal(g.scroll,scroll);
    assert.ok(g.square && g.xGap>=3.9 && g.yGap>=3.9,JSON.stringify(g));
  };
  await page.evaluate(async()=>{
    const docs=sheet.document.items;
    const names=["炼金瓶","羊皮纸","提灯","墨水笔","治疗药水瓶","滚珠轴承","镰刀","文件袋","口粮","墨水","燃油","书籍","净水珠","解毒剂"];
    names.forEach((name,i)=>docs.push({name,id:"test"+i,uuid:"Actor.pc.Item.test"+i,img:docs[(i+9)%13].img,
      type:"loot",system:{quantity:i%4===1?10:1,uses:i%2===0?{max:3,value:2}:undefined}}));
    await sheet.render();
  });
  assert.equal(await page.locator(".rpg-grid [data-item-id]").count(),18);
  await snapshot("inventory-18");
  await summary.click();
  assert.ok(await panel.evaluate(n=>n.scrollHeight>n.clientHeight));
  await panel.locator(".rpg-resource-row").last().scrollIntoViewIfNeeded();
  assert.ok(await panel.evaluate(n=>n.lastElementChild.getBoundingClientRect().bottom<=n.getBoundingClientRect().bottom+1));
  await summary.click();
  await verifyGrid(5,true);
  await page.locator(".rpg-search input").fill("解毒剂");
  await verifyGrid(3,false);
  await page.locator("[data-action=rpgClear]").click();
  await verifyGrid(5,true);
  await page.locator(".rpg-grid").evaluate(el=>el.scrollTop=el.scrollHeight);
  assert.ok(await page.locator(".rpg-grid > div:last-child").evaluate(el=>
    el.getBoundingClientRect().bottom<=el.parentNode.getBoundingClientRect().bottom+1));
  await page.evaluate(async()=>{
    sheet.document.items.splice(-14);
    await sheet.render();
  });
  sheet.document.system.attributes.movement.speeds = {walk:30, fly:60, swim:20, climb:0};
  sheet.document.items.push({id:"strike",type:"weapon",name:"徒手打击",system:{identifier:"unarmed-strike"}});
  await page.locator(".rpg-sheet .window-content").evaluate((el,html)=>el.innerHTML=html,render(await sheet._prepareContext()));
  assert.deepEqual(await page.locator("[data-speed]").allTextContents(),["步行30 ft","飞行60 ft","游泳20 ft"]);
  assert.match(await page.locator('[data-speed="swim"]').getAttribute("aria-label"),/步行 30 ft · 飞行 60 ft · 游泳 20 ft/);
  assert.equal(await page.locator('[data-item-id="strike"]').count(),0);
  await page.evaluate(()=>sheet._onRender());
  await snapshot("speeds");
  if (process.env.CAPTURE_DIR) await page.locator(".rpg-top").screenshot({path:process.env.CAPTURE_DIR + "/movement.png"});
  assert.equal(await page.locator(".rpg-floating [data-item-id]").count(),3);
  assert.equal(await page.locator(".rpg-grid [data-item-id]").count(),4);
  await page.locator('[data-roll="save"][data-ability="cha"]').click();
  assert.equal(await page.evaluate(()=>window.rolled),"cha");
  await page.locator('[data-bag="次元袋"]').click();
  await page.waitForSelector('[data-bag="次元袋"][aria-pressed="true"]',{timeout:2000});
  assert.deepEqual(await page.locator(".rpg-grid [data-item-id]").evaluateAll(ns=>ns.map(n=>n.dataset.itemId)),["治疗药水"]);
  assert.ok(await page.locator("[data-rpg-movable]").count()>0);
  assert.equal(await page.locator(".rpg-container-info .rpg-attune").count(),1);
  await toggleAttune("次元袋",true);
  await toggleAttune("次元袋",false);
  const scoreStyle=()=>page.locator(".rpg-score").evaluateAll(ns=>ns.map(n=>{
    const s=getComputedStyle(n);
    const {x,y,width,height}=n.getBoundingClientRect();
    return [x,y,width,height,s.font,s.color,s.backgroundColor,s.border,s.borderRadius,s.textAlign];
  }));
  const lockedScores=await scoreStyle();
  assert.equal(lockedScores.length,6);
  assert.equal(await page.locator(".rpg-ability input,.rpg-config,[data-rpg-name]").count(),0);
  await page.locator('[data-action=rpgLock]').click();
  await page.waitForSelector('[data-action=rpgLock][aria-pressed=true]',{timeout:2000});
  await page.locator("[data-config=hitPoints]").click();
  assert.deepEqual(await page.evaluate(()=>calls.at(-1)),["hp-config",true,true]);
  const nameInput=page.getByRole("textbox",{name:"角色名称"});
  const originalName=await nameInput.inputValue();
  const beforeRename=await page.evaluate(()=>calls.length);
  await nameInput.fill("还没改完");
  await nameInput.dispatchEvent("keydown",{key:"Enter",isComposing:true});
  assert.equal(await nameInput.evaluate(el=>el===document.activeElement),true);
  await nameInput.press("Escape");
  await nameInput.fill("   ");
  await nameInput.press("Enter");
  assert.equal(await nameInput.inputValue(),originalName);
  await page.evaluate(()=>sheet.document.isOwner=false);
  await nameInput.fill("不可写");
  await nameInput.blur();
  await page.evaluate(()=>sheet.document.isOwner=true);
  assert.equal(await nameInput.inputValue(),originalName);
  assert.equal(await page.evaluate(()=>calls.length),beforeRename);
  const longName='星辉·凯尔 "Kael" <旅者> '.repeat(8).trim();
  await nameInput.fill(" "+longName+" ");
  await nameInput.press("Enter");
  assert.deepEqual(await page.evaluate(()=>calls.at(-1)),{name:longName});
  await page.waitForFunction(name=>document.querySelector("[data-rpg-name]")?.defaultValue===name,longName);
  assert.ok(await page.locator(".rpg-identity,.rpg-name").evaluateAll(ns=>ns.every(n=>n.scrollWidth<=n.clientWidth)));
  await page.locator("[data-action=rpgLock]").click();
  await page.waitForSelector(".rpg-name strong");
  assert.equal(await nameInput.count(),0);
  assert.equal(await page.locator(".rpg-name strong").textContent(),longName);
  await page.locator("[data-action=rpgLock]").click();
  await nameInput.fill("凯尔·晨星 Kael");
  await nameInput.blur();
  await page.waitForFunction(()=>document.querySelector("[data-rpg-name]")?.defaultValue==="凯尔·晨星 Kael");
  await nameInput.focus();
  await snapshot("rename");
  await nameInput.fill(originalName);
  await nameInput.press("Enter");
  await page.waitForFunction(name=>document.querySelector("[data-rpg-name]")?.defaultValue===name,originalName);
  const xpInput=page.locator("[data-rpg-number=xp]");
  assert.deepEqual(await scoreStyle(),lockedScores);
  assert.equal(await page.locator(".rpg-ability input:enabled").count(),6);
  assert.equal(await page.locator(".rpg-avatar button").textContent(),"token");
  assert.match(await page.locator(".rpg-avatar button").getAttribute("title"),/原型/);
  assert.doesNotMatch(await page.locator(".rpg-top").textContent(),/直接修改左栏基础属性值|选择原型图|选择场景图|场景 Token 配置|选择立绘/);
  for (const n of ["0","195000","123456789"]) {
    await xpInput.fill(n);
    assert.ok(await xpInput.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.matches(":focus") && getComputedStyle(el).backgroundColor==="rgba(0, 0, 0, 0)"));
    await xpInput.press("Enter");
    await page.evaluate(()=>sheet.render());
    assert.equal(await xpInput.inputValue(),n);
    assert.equal(await page.locator(".rpg-xp [role=meter]").getAttribute("aria-valuenow"),n==="0"?"0":"100");
    if (n==="0" && process.env.CAPTURE_DIR) {
      await xpInput.focus();
      await page.locator(".rpg-top").screenshot({path:process.env.CAPTURE_DIR+"/xp-zero.png"});
    }
  }
  await page.evaluate(async()=>{
    game.settings.get=(_,key)=>key==="levelingMode"?"noxp":true;
    await sheet.render();
  });
  assert.equal(await xpInput.count(),0);
  assert.match(await page.locator(".rpg-xp").textContent(),/里程碑/);
  await page.evaluate(async()=>{game.settings.get=()=>true;await sheet.render()});
  await xpInput.fill("28720");
  await xpInput.press("Enter");
  assert.deepEqual(await page.evaluate(()=>calls.at(-1)),{"system.details.xp.value":28720});
  await page.evaluate(()=>sheet.render());
  assert.equal(await xpInput.inputValue(),"28720");
  const score=page.locator('[data-rpg-number=str]');
  await score.fill("21");
  await score.press("Escape");
  assert.equal(await score.inputValue(),"10");
  await score.fill("17");
  await score.press("Enter");
  await page.evaluate(()=>sheet.render());
  assert.equal(await score.inputValue(),"17");
  for (const kind of ["portrait","prototype"]) {
    await page.locator("[data-upload="+kind+"]").click({modifiers:["Shift"]});
  }
  await page.locator("[data-config=origin][data-key=race]").click();
  await page.locator('[data-roll=hitDie]').click();
  await page.locator('[data-roll=concentration]').click();
  assert.deepEqual(await page.evaluate(()=>calls.slice(-6)),[{"system.abilities.str.value":17},{img:"test.webp"},{"prototypeToken.texture.src":"test.webp"},"open:人类","hitDie","concentration"]);
  assert.equal((await page.locator("[data-action=rpgLock]").textContent()).trim(),"");
  const upload=async (kind,field)=>{
    const picker=page.waitForEvent("filechooser",{timeout:3000});
    await page.locator("[data-upload="+kind+"]").click();
    await (await picker).setFiles({name:"player.png",mimeType:"image/png",buffer:Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64")});
    await page.waitForFunction(field=>calls.at(-1)?.[field]?.startsWith("worlds/"),field,{timeout:2000});
    assert.deepEqual(await page.evaluate(()=>calls.at(-1)),{[field]:"worlds/preview/rpg-"+kind+"-testID.png"});
  };
  await upload("portrait","img");
  await upload("prototype","prototypeToken.texture.src");
  await page.evaluate(async()=>{
    sheet.document.token={id:"scene",update:changes=>calls.push(changes)};
    await sheet.render();
  });
  assert.equal(await page.locator(".rpg-avatar button").textContent(),"token");
  assert.match(await page.locator(".rpg-avatar button").getAttribute("title"),/场景/);
  assert.equal(await page.locator(".rpg-config [data-config]:not([data-config=origin])").count(),0);
  await upload("scene","texture.src");
  await upload("prototype","prototypeToken.texture.src");
  await page.locator("[data-config=origin][data-key=background]").click();
  assert.equal(await page.locator(".rpg-origin:has([data-config=origin]) [data-operation=delete]").count(),2);
  for(const trash of await page.locator(".rpg-origin [data-operation=delete] svg").all()) await trash.click();
  assert.deepEqual(await page.evaluate(()=>calls.slice(-3)),["open:侍僧背景","confirm:人类","confirm:侍僧背景"]);
  await page.evaluate(async()=>{
    for (const i of sheet.document.items.filter(i=>["race","background"].includes(i.type))) i.name+=" High Elf · Monster Hunter ".repeat(8);
    await sheet.render();
  });
  assert.ok(await page.locator(".rpg-origin,.rpg-status,.rpg-config").evaluateAll(ns=>ns.every(n=>n.scrollWidth<=n.clientWidth+1)));
  assert.ok(await page.locator(".rpg-origin span").evaluateAll(ns=>ns.every(n=>n.scrollWidth>n.clientWidth && n.clientWidth>40)));
  await page.evaluate(async()=>{
    for (const i of sheet.document.items.filter(i=>["race","background"].includes(i.type))) i.name=i.id;
    await sheet.render();
  });
  await page.mouse.move(1,1);
  await snapshot("upload");
  await page.evaluate(async()=>{delete sheet.document.token;await sheet.render()});
  const ac = page.locator('[data-attribution="attributes.ac"]');
  await ac.hover();
  assert.deepEqual(await ac.evaluate(el=>{
    const tooltip=document.createElement("div");
    tooltip.innerHTML=el.dataset.tooltipHtml;
    return [el.dataset.tooltipClass,tooltip.querySelector(".loading").dataset.uuid,el.dataset.attributionCaption];
  }),["property-attribution","Actor.pc","AC"]);
  for (const id of ["features","background","inventory","actions","traits","effects","spells"]) {
    const button = page.locator('[data-page="'+id+'"]');
    await button.click({timeout:2500});
    await page.waitForSelector('[data-rpg-panel="'+id+'"]',{timeout:2500});
    await snapshot(id === "inventory" ? "container" : id);
    assert.equal(await visible.getAttribute("data-rpg-panel"), id);
    assert.equal(await button.getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator('.rpg-nav [aria-pressed="true"]').count(),1);
    assert.deepEqual(await page.locator(".rpg-body, .rpg-columns, .rpg-pages, .rpg-equipment, [data-rpg-panel]:visible").evaluateAll(
      nodes => nodes.filter(n=>(n.scrollHeight>n.clientHeight+1 && getComputedStyle(n).overflowY!=="auto") || n.scrollWidth>n.clientWidth+1).map(n=>[n.className,n.dataset.rpgPanel,n.scrollHeight,n.clientHeight,n.scrollWidth,n.clientWidth])),[]);
    if (id === "actions") assert.equal(await page.locator(".rpg-skills").first().locator("> div").count(),18);
    const click = selector=>page.locator(selector).click({timeout:2000});
    const query={actions:"拳 击",features:"神 知",effects:"祝福",spells:"虔诚",inventory:"药水"}[id];
    if(query) {
      const input=page.locator(".rpg-search input");
      await input.fill(query);
      assert.equal(await page.locator("[data-match]:visible").count(),1);
      await input.fill("noresults");
      assert.ok(await page.locator(".rpg-no-results").isVisible());
      await click("[data-action=rpgClear]");
      assert.equal(await input.inputValue(),"");
    }
    if(id==="effects"){
      const toggle=page.locator("[data-id=ef1][data-operation=toggle]");
      const group=()=>toggle.evaluate(n=>n.closest("[data-search-group]").querySelector(".rpg-heading").textContent);
      assert.equal(await toggle.getAttribute("role"),"switch");
      assert.equal(await toggle.textContent(),"");
      assert.equal(await toggle.getAttribute("aria-checked"),"true");
      assert.match(await group(),/被动效应/);
      await click('[data-id=ef1][data-operation=open]');
      await toggle.click();
      await page.waitForSelector('[data-id=ef1][aria-checked=false]');
      assert.match(await group(),/停用效应/);
      await click('[data-id=exhaustion][data-delta="1"]');
      assert.deepEqual(await page.evaluate(()=>calls.slice(-3)),["effect:ef1",{disabled:true},["exhaustion",{levels:1}]]);
      await toggle.press("Space");
      await page.waitForSelector('[data-id=ef1][aria-checked=true]');
      assert.match(await group(),/被动效应/);
      assert.deepEqual(await page.evaluate(()=>calls.at(-1)),{disabled:false});
      await click("[data-action=rpgLock]");
      await page.waitForSelector("[data-action=rpgLock][aria-pressed=false]");
      const blinded=page.locator("[data-id=blinded][role=switch]");
      await blinded.click();
      await page.waitForSelector("[data-id=blinded][aria-checked=true]");
      await snapshot("effects-locked");
      await blinded.click();
      await page.waitForSelector("[data-id=blinded][aria-checked=false]");
      await toggle.click();
      await page.waitForSelector('[data-id=ef1][aria-checked=false]');
      await toggle.click();
      await page.waitForSelector('[data-id=ef1][aria-checked=true]');
      await click("[data-action=rpgLock]");
      await page.waitForSelector("[data-action=rpgLock][aria-pressed=true]");
    }
    if(id==="actions"){
      const marker=(kind,key)=>page.locator('[data-action=rpgProficiency][data-kind="'+kind+'"][data-key="'+key+'"]');
      const con=marker("save","con"), ath=marker("skill","ath"), herb=marker("tool","herb");
      assert.equal(await page.locator("button.rpg-rank").count(),27);
      const count=await page.evaluate(()=>calls.length);
      await con.click();
      await ath.click();
      await herb.click({button:"right"});
      await herb.press("Enter");
      assert.equal(await con.getAttribute("data-mark"),"●");
      assert.equal(await ath.getAttribute("data-mark"),"◐");
      assert.equal(await herb.getAttribute("data-mark"),"●");
      assert.deepEqual(await page.evaluate(n=>calls.slice(n),count),[
        {"system.abilities.con.proficient":1},{"system.skills.ath.value":0.5},
        {"system.tools.herb.value":0},{"system.tools.herb.value":1}
      ]);
      assert.equal(await page.evaluate(()=>window.rolled),"cha");
      assert.deepEqual(await page.locator(".rpg-skills>div,.rpg-save").evaluateAll(rows=>rows.filter(row=>{
        const cells=[...row.children].map(cell=>cell.getBoundingClientRect());
        return cells.some((cell,i)=>i && cells[i-1].right>cell.left) || row.scrollWidth>row.clientWidth;
      }).map(row=>row.textContent)),[]);
      await page.mouse.move(1,1);
      await snapshot("proficiencies");
      await click("[data-config=tools]");
      await click("[data-config=skill][data-key=ath]");
      await click("[data-config=tool][data-key=herb]");
      assert.deepEqual(await page.evaluate(()=>calls.slice(-3)),["tools","skills:ath","tool:herb"]);
      await click("[data-action=rpgLock]");
      await page.waitForSelector("[data-action=rpgLock][aria-pressed=false]");
      assert.equal(await page.locator("button.rpg-rank").count(),0);
      assert.equal(await page.locator("[data-attr=con] .rpg-rank").getAttribute("data-mark"),"●");
      assert.equal(await page.locator(".rpg-skills .rpg-rank").first().getAttribute("data-mark"),"◐");
      await page.mouse.move(1,1);
      await snapshot("proficiencies-locked");
      await click("[data-roll=save][data-ability=con]");
      assert.equal(await page.evaluate(()=>window.rolled),"con");
      await click("[data-action=rpgLock]");
      await page.waitForSelector("[data-action=rpgLock][aria-pressed=true]");
      await con.click();
      await ath.click({modifiers:["Shift"]});
      assert.equal(await con.getAttribute("data-mark"),"○");
      assert.equal(await ath.getAttribute("data-mark"),"●");
      const filter=async type=>{
        await click('[data-filter="'+type+'"]');
        await page.waitForSelector('[data-filter="'+type+'"][aria-pressed=true]',{timeout:2000});
        return page.locator('.rpg-tag').allTextContents();
      };
      assert.deepEqual(await filter("favorite"),["动作"]);
      assert.deepEqual(await page.locator(".rpg-action-list .rpg-item-name").allTextContents(),["神圣感知"]);
      assert.deepEqual(await filter("reaction"),["反应"]);
      assert.deepEqual(await filter("bonus"),["附赠动作"]);
      assert.equal(await page.locator('[data-filter=all]').getAttribute("aria-pressed"),"false");
      await snapshot("filtered");
      await page.locator(".rpg-search input").fill("药水");
      assert.equal(await page.locator(".rpg-row:visible").count(),1);
      await filter("reaction");
      assert.equal(await page.locator(".rpg-row:visible").count(),0);
      await click("[data-action=rpgClear]");
      assert.ok((await filter("all")).includes("动作"));
      assert.equal(await page.locator('[data-filter][aria-pressed=true]').count(),1);
      await click('[data-action=rpgRoll][data-key="prc"]');
      await click('[data-action=rpgRoll][data-key="flute"]');
      await click('[data-activity="拳击"]');
      assert.deepEqual(await page.evaluate(()=>calls.slice(-3)),["prc","flute","act:拳击"]);
    }
    if(id==="inventory"){
      const potion = page.locator('[data-item-id="治疗药水"] .rpg-cell-icon');
      const before = await page.evaluate(()=>calls.length);
      await potion.click();
      assert.equal(await page.evaluate(()=>calls.length),before);
      await potion.click({button:"right"});
      await potion.dblclick();
      assert.deepEqual(await page.evaluate(()=>calls.slice(-2)),["use:治疗药水","open:治疗药水"]);
    }
    if(id==="features"){
      assert.equal(await page.locator(".rpg-feature").count(),6);
      await page.locator('[data-id="神圣感知"] .rpg-thumb').hover();
      await page.waitForSelector(".rpg-item-preview");
      assert.match(await page.locator(".rpg-item-preview").innerText(), /天界生物/);
      await snapshot("feature-preview");
      await click('[data-filter="none"]');
      await page.waitForSelector('[data-filter="none"][aria-pressed=true]');
      assert.equal(await page.locator(".rpg-feature").count(),3);
      await click('[data-filter="all"]');
      await page.waitForSelector('[data-filter="all"][aria-pressed=true]');
      assert.equal(await page.locator(".rpg-description:visible").count(),0);
      await click('.rpg-feature:has([data-id="神圣感知"]) [data-expand]');
      assert.equal(await page.locator(".rpg-description:visible").count(),1);
      assert.match(await page.locator(".rpg-description:visible").textContent(),/天界生物/);
      for(const op of ["more","edit","delete","favorite"]) await click('[data-operation="'+op+'"][data-id="神圣感知"]');
      assert.deepEqual(await page.evaluate(()=>calls.slice(-3)),["open:神圣感知","open:神圣感知","confirm:神圣感知"]);
      assert.deepEqual(await page.evaluate(()=>sheet.document.system.favorites),[{type:"item",id:".Item.神圣感知"}]);
      await click('[data-operation="use"][data-id="神圣感知"] img');
      await click('[data-operation="use"][data-id="神圣感知"] b');
      assert.equal(await page.evaluate(()=>calls.at(-1)),"use:神圣感知");
    }
    if(id==="spells"){
      await click('[data-filter="unprepared"]');
      await page.waitForSelector('[data-filter="unprepared"][aria-pressed=true]');
      await click('[data-filter="bonus"]');
      await page.waitForSelector('[data-filter="bonus"][aria-pressed=true]');
      assert.deepEqual(await page.locator(".rpg-spell .rpg-primary b").allTextContents(),["虔诚护盾"]);
      for(const group of ["spells","preparation"]) {
        const selector='[data-group="'+group+'"][data-filter="all"]';
        await click(selector);
        await page.waitForSelector(selector+'[aria-pressed=true]');
      }
      await page.locator('[data-action=rpgLock]').click();
      await page.waitForSelector('[data-action=rpgLock][aria-pressed=false]');
      // Simulate a multiclass character with three pact slots, independent of the two regular levels.
      await page.evaluate(async()=>{
        const actor=sheet.document;
        actor.classes.warlock={name:"邪术师",system:{levels:11}};
        actor.system.spells.pact={level:5,max:3,value:2};
        const {details,attributes}=actor.system;
        window.originalXP=details.xp;
        window.originalHD=attributes.hd;
        details.xp={min:265000,value:285000,max:305000,pct:50};
        attributes.hd={value:16,max:18,bySize:{d8:11,d10:5}};
        for (const [id,name,level,type,range] of [
          ["counter","法术反制 Counterspell",3,"reaction","60 ft"],
          ["step","迷踪步 Misty Step",2,"bonus","自身"],
          ["hex","脆弱诅咒 Hex",1,"bonus","90 ft"]
        ]) {
          actor.items.push({id,name,uuid:"Actor.pc.Item."+id,type:"spell",img:actor.items[level+5].img,
            system:{level,method:"pact",canPrepare:true,prepared:1,activation:{type},duration:{concentration:id==="hex"}},
            labels:{classes:["邪术师"],range,target:id==="step"?"自身":"1 生物"},
            use:()=>calls.push("cast:"+id),update:patch=>calls.push(patch)});
        }
        await sheet.render();
      });
      await snapshot("spellbook");
      assert.ok(await page.locator(".rpg-prepare svg circle").count()>0);
      assert.ok(await page.locator(".rpg-spell [data-operation=favorite] svg").count()>0);
      assert.ok(await page.locator(".rpg-operations").evaluateAll(rows=>rows.every(r=>r.scrollWidth<=r.clientWidth+1)));
      assert.ok(await page.locator(".rpg-spell img").evaluateAll(images=>images.every(i=>i.naturalWidth>0)));
      assert.equal(await page.locator("[data-pool=spell1] i.filled").count(),3);
      const pact=page.locator("[data-spell-group=pact]");
      assert.equal(await pact.locator(".rpg-spell-head>div").first().textContent(),"契约魔法 — 5 环");
      assert.deepEqual(await pact.locator(".rpg-primary b").allTextContents(),["脆弱诅咒 Hex","迷踪步 Misty Step","法术反制 Counterspell"]);
      assert.equal(await page.locator("[data-spell-group=spell5]").count(),0);
      assert.equal(await page.locator("[data-pool=pact]").count(),1);
      assert.equal(await pact.locator("[data-pool=pact] i").count(),3);
      assert.equal(await pact.locator("[data-pool=pact] .filled").count(),2);
      await checkSpellSlots(page,snapshot);
      await page.locator(".rpg-search input").fill("迷 步");
      assert.equal(await page.locator("[data-spell-group]:visible").count(),1);
      await click("[data-spell-group=pact] [data-id=step][data-operation=use] b");
      assert.equal(await page.evaluate(()=>calls.at(-1)),"cast:step");
      await click("[data-action=rpgClear]");
      await page.evaluate(async()=>{sheet.document.system.spells.pact.value=0;await sheet.render()});
      assert.equal(await pact.locator("[data-pool=pact] .filled").count(),0);
      assert.equal(await page.locator("[data-pool=spell2] .filled").count(),2);
      await page.evaluate(async()=>{
        const actor=sheet.document;
        actor.system.details.xp=window.originalXP;
        actor.system.attributes.hd=window.originalHD;
        delete actor.classes.warlock;
        delete actor.system.spells.pact;
        actor.items.splice(-3);
        await sheet.render();
      });
      assert.equal(await pact.count(),0);
      assert.equal(await page.locator(".rpg-operations [data-operation=use]").count(),0);
      await click('[data-operation="use"][data-id="祝福术"] img');
      await click('[data-operation="use"][data-id="祝福术"] b');
      await click('[data-operation="prepare"][data-id="虔诚护盾"]');
      assert.deepEqual(await page.evaluate(()=>calls.slice(-2)),["use:祝福术",{"system.prepared":1}]);
      assert.equal(await page.locator('[data-operation="prepare"][data-id="援助术"]').count(),0);
      await page.evaluate(()=>sheet.render());
      assert.equal(await page.locator('[data-operation="prepare"][data-id="虔诚护盾"]').getAttribute("aria-pressed"),"true");
    }
    if(id==="traits"||id==="background"){
      assert.equal(await page.locator("[data-edit],[data-action=rpgEdit]").count(),0);
      assert.ok(await page.locator("[data-rpg-field]").first().isEnabled());
      await snapshot("edit-"+id);
      if(id==="traits"){
        assert.equal(await page.locator('[data-rpg-field="system.rolls.attack.mwak.bonus"]').inputValue(),"+1");
        await click('[data-rpg-field="flags.dnd5e.powerfulBuild"]');
        await page.locator('[data-rpg-field="system.rolls.attack.mwak.bonus"]').fill("1d4");
      } else {
        await page.locator('[data-rpg-field="system.details.bond"]').fill("新羁绊");
        await page.locator('[data-rpg-field="system.details.eyes"]').fill("蓝色");
        await page.evaluate(()=>sheet.render());
        assert.equal(await page.locator('[data-rpg-field="system.details.bond"]').inputValue(),"新羁绊");
        await page.locator("prose-mirror").evaluate(el=>el.value="<p>新笔记</p>");
      }
      await click("[data-action=rpgLock]");
      await page.waitForSelector("[data-action=rpgLock][aria-pressed=false]");
      assert.equal(await page.locator("[data-rpg-field]:enabled,prose-mirror").count(),0);
      await snapshot(id);
      await click("[data-action=rpgLock]");
      await page.waitForSelector("[data-action=rpgLock][aria-pressed=true]");
      assert.deepEqual(await page.evaluate(()=>calls.at(-1)),id==="traits"
        ? {"flags.dnd5e.-=powerfulBuild":null,"system.rolls.attack.mwak.bonus":"1d4"}
        : {"system.details.eyes":"蓝色","system.details.bond":"新羁绊","system.details.biography.value":"<p>新笔记</p>"});
    }
  }
  const refreshed = await page.evaluate(() => sheet._prepareContext());
  assert.equal(refreshed.active.spells,true);
  await page.locator(".rpg-sheet .window-content").evaluate((el,html)=>el.innerHTML=html, render(refreshed));
  assert.equal(await visible.getAttribute("data-rpg-panel"),"spells");
  await page.locator('[data-page="inventory"]').press("Enter");
  await page.waitForSelector('[data-rpg-panel="inventory"]',{timeout:2500});
  assert.equal(await visible.getAttribute("data-rpg-panel"),"inventory");
  await page.locator('[data-bag=all]').click();
  await page.waitForSelector('[data-bag=all][aria-pressed=true]');

  const temp=page.locator("[data-rpg-number=temp]");
  await temp.fill("12");
  await temp.press("Enter");
  await page.evaluate(()=>sheet.render());
  assert.equal(await temp.inputValue(),"12");
  assert.equal(await page.locator(".rpg-equipment>.rpg-heading,.rpg-grid .rpg-badge").count(),0);
  assert.deepEqual(await page.locator(".rpg-charges").allTextContents(),["0/3","4/6","3/5"]);
  assert.equal(await page.locator(".rpg-death").isVisible(),false);
  await page.locator(".rpg-death-panel summary").click();
  assert.equal(await page.locator(".rpg-death").isVisible(),true);
  await snapshot("death-expanded");
  await page.locator("[data-roll=death]").click();
  await page.locator(".rpg-death-panel summary").click();
  for (const selector of ["[data-rest=short]","[data-rest=long]"]) await page.locator(selector+" svg").click();
  assert.deepEqual(await page.evaluate(()=>calls.slice(-3)),["skull","short","long"]);
  assert.equal(await page.locator("[data-action=rpgLock]").getAttribute("aria-pressed"),"false");
  if (process.env.TEST_CURRENCY_DIR) assert.equal(await page.locator(".rpg-coins img").evaluateAll(ns=>ns.filter(n=>n.naturalWidth).length),5);
  for (const [key,n] of Object.entries({gp:704,pp:3,sp:11,cp:18,ep:15})) {
    const input=page.locator("[data-rpg-number="+key+"]");
    await input.fill(String(n));
    await input.press("Enter");
    assert.deepEqual(await page.evaluate(()=>calls.at(-1)),{["system.currency."+key]:n});
  }
  await page.locator("[data-action=rpgInspire]").click();
  await page.evaluate(()=>sheet.render());
  assert.equal(await page.locator("[data-action=rpgInspire]").getAttribute("aria-pressed"),"false");
  await page.locator("[data-action=rpgInspire]").click();
  await page.evaluate(()=>sheet.render());
  assert.equal(await xpInput.count(),0);
  assert.match(await page.locator(".rpg-xp").textContent(),/28,720/);
  assert.equal(await page.locator("[data-rpg-number=gp]").inputValue(),"704");
  await snapshot("backpack");
  assert.equal(await page.locator(".rpg-grid [data-item-id=背包]").count(),0);
  assert.equal(await page.locator("[data-slot=ranged]:not([data-item-id])").count(),1);
  assert.equal(await page.locator(".rpg-mode").count(),1);
  assert.deepEqual(await page.locator(".rpg-equipment [data-item-id][data-rarity]").evaluateAll(ns=>
    [...new Set(ns.filter(n=>n.dataset.rarity).map(n=>getComputedStyle(n).borderColor))].sort()),[
      "rgb(245, 245, 245)","rgb(83, 222, 120)","rgb(81, 164, 255)","rgb(197, 123, 255)","rgb(255, 151, 45)","rgb(255, 70, 70)"
    ].sort());
  assert.deepEqual(await page.locator(".rpg-slot,.rpg-floating>div>span,.rpg-grid>div").evaluateAll(ns=>ns.filter(n=>Math.abs(n.offsetWidth-n.offsetHeight)>1).map(n=>[n.className,n.offsetWidth,n.offsetHeight])),[]);
  assert.ok(await page.locator("[data-item-id] img").evaluateAll(ns=>ns.every(img=>{
    const box=img.closest("[data-item-id]");
    return Math.abs(img.width-box.clientWidth)<=1 && Math.abs(img.height-box.clientHeight)<=1;
  })));
  await page.evaluate(async()=>{
    const img='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><path d="M3 29L28 4M17 5L28 4L27 15" fill="none" stroke="gray" stroke-width="4"/></svg>');
    const docs=sheet.document.items;
    docs.find(i=>i.id==="逐光长剑").name="硬头锤";
    const shield=docs.find(i=>i.id==="圣徽鸢盾");
    shield.name="护盾术shield Shield";

    sheet.document.shield=shield;
    sheet.document.system.attributes.ac={value:18,shield:2};
    sheet.document.getAttributionData=async (path,{title})=>{
      if (path!=="attributes.ac" || title!=="AC") throw Error("wrong attribution");
      const row=(type,value,label)=>'<tr><td class="attribution-value" data-type="'+type+'">'+value+'</td><td class="attribution-label">'+label+'</td></tr>';
      const bonus=sheet.document.system.attributes.ac.bonus;
      return '<table><caption>AC</caption>'+row("override",16,"链甲 Chain Mail")+row("add",2,shield.name)
        +(bonus?row("add",5,"护盾术"):"")+row("",bonus?23:18,"总计")+'</table>';
    };
    const bow='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><rect width="48" height="48" fill="#281815"/><path d="M6 7Q6 42 41 42ZM7 41 39 9" fill="none" stroke="#edce90" stroke-width="2"/><path d="M6 7Q6 42 41 42" fill="none" stroke="#cb8136" stroke-width="4"/></svg>');
    docs.push({id:"bow",img:bow,name:"轻弩",type:"weapon",system:{type:{value:"simpleR"},equipped:true,attunement:"required",ammunition:{type:"crossbowBolt"}}},
      {id:"bolts",img,name:"弩矢",type:"consumable",system:{type:{value:"ammo",subtype:"crossbowBolt"},quantity:20}});
    await sheet.render();
  });
  assert.equal(await page.locator(".rpg-slot").count(),15);
  assert.deepEqual(await page.locator(".rpg-hands b").allTextContents(),["硬头锤","盾牌 Shield","轻弩"]);
  assert.equal(await page.locator("[data-slot=ranged] .rpg-ammo").getAttribute("title"),"匹配弹药总量 20\n弩矢 × 20");
  assert.ok(await page.locator(".rpg-ammo img").evaluate(img=>img.naturalWidth>0));
  assert.ok(await page.locator("[data-slot=ranged]").evaluate(el=>{
    const badge=el.querySelector(".rpg-ammo").getBoundingClientRect();
    const name=el.querySelector("b").getBoundingClientRect();
    const slot=el.getBoundingClientRect();
    return badge.right<=slot.right && badge.top>=slot.top && badge.bottom<=name.top;
  }));
  // Reproduce the empty last selection with a 60-unit inventory split across two stacks.
  await page.evaluate(async()=>{
    const docs=sheet.document.items;
    const bow=docs.find(i=>i.id==="bow"),bolts=docs.find(i=>i.id==="bolts");
    const extra=structuredClone(bolts);
    Object.assign(extra,{id:"reserve-ammo",name:"备用弩矢"});
    Object.assign(extra.system,{container:"背包",quantity:40});
    docs.push(extra);
    bow.flags={dnd5e:{last:{atk:{ammunition:""}}}};
    Object.assign(bow.system,{activities:[{id:"atk"}],properties:new Set(["amm"]),
      ammunitionOptions:[bolts,extra].map(item=>({item,value:item.id}))});
    await sheet.render();
  });
  const counter=page.locator("[data-slot=ranged] .rpg-ammo");
  assert.equal((await counter.textContent()).trim(),"60");
  assert.equal(await counter.getAttribute("title"),"匹配弹药总量 60\n弩矢 × 20\n备用弩矢 × 40");
  await checkAttunePosition();
  await snapshot("ammo-total");
  await page.evaluate(async()=>{
    sheet.document.items.at(-1).system.quantity--;
    await sheet.render();
  });
  assert.equal((await counter.textContent()).trim(),"59");
  await page.evaluate(async()=>{
    const docs=sheet.document.items;
    docs.pop();
    docs.find(i=>i.id==="bow").system.ammunitionOptions.pop();
    await sheet.render();
  });
  assert.equal((await counter.textContent()).trim(),"20");
  const readAc=async()=>{
    await ac.hover();
    return ac.evaluate(el=>{
      const box=document.createElement("div");
      box.innerHTML=el.dataset.tooltipHtml;
      return [...box.querySelectorAll("tr")].map(r=>[...r.cells].map(td=>td.textContent));
    });
  };
  const base=[["16","链甲 Chain Mail"],["2","盾牌 Shield"]];
  assert.deepEqual(await readAc(),[...base,["18","总计"]]);
  await page.evaluate(async()=>{
    Object.assign(sheet.document.system.attributes.ac,{value:23,bonus:5});
    await sheet.render();
  });
  assert.deepEqual(await readAc(),[...base,["5","护盾术"],["23","总计"]]);
  assert.equal(await page.evaluate(()=>sheet.document.shield.name),"护盾术shield Shield");
  await snapshot("equipment");
  await checkMagicArrows(page,snapshot);
  await checkStacksAndAmmo(page,snapshot);
  const drag=async (from,to,after)=>{
    await page.dragAndDrop(from,to,{timeout:2500});
    await page.waitForSelector(after,{timeout:2500});
  };
  assert.equal(await page.locator("[data-action=rpgLock]").getAttribute("aria-pressed"),"false");
  // Pressing on the control must not initiate a transfer. Dragging the tile
  // instead preserves the same Item and its attuned state across both views.
  await attune("庇护斗篷").hover();
  await page.mouse.down();
  await page.mouse.move(770,385,{steps:5});
  assert.equal(await page.locator(".rpg-drag-preview").count(),0);
  await page.mouse.up();
  await toggleAttune("庇护斗篷",true);
  await drag("[data-slot=cloak]","[data-page=inventory]",".rpg-grid [data-item-id=庇护斗篷] .rpg-attune[aria-pressed=true]");
  await drag(".rpg-grid [data-item-id=庇护斗篷]","[data-slot=cloak]","[data-slot=cloak] .rpg-attune[aria-pressed=true]");
  await toggleAttune("庇护斗篷",false);
  const shieldImg=page.locator('[data-slot=offHand] img');
  await shieldImg.hover();
  await page.mouse.down();
  const box=await page.locator(".rpg-grid").boundingBox();
  await page.mouse.move(box.x+120,box.y+150,{steps:12});
  assert.equal(await page.locator(".rpg-drag-preview").textContent(),"副手 · 盾牌 Shield");
  assert.equal(await page.locator(".rpg-grid .rpg-drop").count(),1);
  assert.ok(await page.locator(".rpg-drag-preview img").evaluate(img=>img.naturalWidth>0 && img.width>=40 && img.src===document.querySelector(".rpg-dragging>img").src));
  await snapshot("drag");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.equal(await page.locator(".rpg-drag-preview,.rpg-drop,.rpg-dragging").count(),0);
  assert.equal(await shieldImg.count(),1);
  const potion=page.locator('[data-item-id="治疗药水"] .rpg-cell-icon');
  await potion.hover();
  await page.mouse.down();
  await page.mouse.move(box.x+120,box.y+150,{steps:5});
  assert.equal(await page.locator(".rpg-drag-preview img").getAttribute("src"),await potion.locator("img").getAttribute("src"));
  await page.keyboard.press("Escape");
  await potion.hover();
  await page.mouse.up();
  assert.equal(await page.evaluate(()=>calls.filter(c=>c==="use:治疗药水").length),1);
  await page.locator("[data-slot=ranged]>img").hover();
  await page.mouse.down();
  await page.mouse.move(1140,690,{steps:5});
  assert.ok(await page.locator(".rpg-drag-preview img").evaluate(img=>{
    const rect=img.parentNode.getBoundingClientRect();
    return rect.right<1160 && rect.bottom<720 && img.src===document.querySelector("[data-slot=ranged]>img").src;
  }));
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await drag('[data-slot=ranged]','.rpg-grid','.rpg-grid [data-item-id=bow] .rpg-ammo');
  assert.equal((await page.locator(".rpg-grid [data-item-id=bow] .rpg-ammo").textContent()).trim(),"20");
  await checkAttunePosition();
  await drag('[data-slot=offHand] img','[data-page=inventory]','.rpg-grid [data-item-id="圣徽鸢盾"]');
  await drag('[data-item-id="圣徽鸢盾"] .rpg-cell-icon img','[data-slot=offHand]','[data-slot=offHand][data-item-id="圣徽鸢盾"]');
  await drag('[data-item-id="治疗药水"] .rpg-cell-icon','[data-bag="背包"]','[data-item-id="治疗药水"][title*="背包"]');
  await drag('[data-item-id="治疗药水"] .rpg-item-name','[data-bag=loose]','[data-item-id="治疗药水"][title*="随身"]');
  await drag('[data-item-id="治疗药水"]','.rpg-grid > div:last-child','.rpg-grid [data-item-id="治疗药水"]:nth-child(6)');
  await drag('[data-item-id="治疗药水"]','[data-item-id="火把"]','.rpg-grid [data-item-id="治疗药水"]:nth-child(1)');
  assert.equal(await page.evaluate(()=>calls.filter(c=>c==="use:治疗药水"||c==="open:治疗药水").length),2);
  await drag('.rpg-grid [data-item-id=bow]','[data-slot=ranged]','[data-slot=ranged][data-item-id=bow]');
  await drag('[data-item-id=bolts]','[data-bag="背包"]','[data-item-id=bolts][title*="背包"]');
  await drag('[data-slot=head]','[data-page=inventory]','.rpg-grid [data-item-id="晨曦战盔"]');
  await drag('[data-item-id="晨曦战盔"]','[data-slot=head]','[data-slot=head][data-item-id="晨曦战盔"]');
  await page.evaluate(async()=>{
    for(let i=0;i<8;i++) sheet.document.items.push({id:"stone"+i,name:"奇石"+i,type:"equipment",system:{equipped:i<7,type:{value:"wondrous"}}});
    await sheet.render();
  });
  await drag('[data-item-id=stone7]',".rpg-add",".rpg-floating [data-item-id=stone7]");
  assert.ok(await page.locator(".rpg-floating > div").evaluate(n=>n.scrollLeft>0));
  await page.evaluate(()=>sheet.render());
  assert.equal(await page.locator("[data-item-id=stone7]").count(),1);
  await page.locator("[data-item-id=stone7]").evaluate(n=>n.parentNode.scrollLeft=n.parentNode.scrollWidth);
  await drag(".rpg-floating [data-item-id=stone7]","[data-page=inventory]",".rpg-grid [data-item-id=stone7]");
  await checkDiscard(page,snapshot);
  // Reopen the saved page, change it directly, autosave on locking, switching and closing.
  const turn=async id=>{
    await page.locator("[data-page="+id+"]").click();
    await page.waitForSelector("[data-rpg-panel="+id+"]");
  };
  const lock=async state=>{
    await page.locator("[data-action=rpgLock]").click();
    await page.waitForSelector("[data-action=rpgLock][aria-pressed="+state+"]");
  };
  await turn("background");
  assert.match(await visible.textContent(),/蓝色[\s\S]*新羁绊[\s\S]*新笔记/);
  assert.equal(await page.locator("[data-rpg-field]").count(),0);
  await lock(true);
  const hair=page.locator('[data-rpg-field="system.details.hair"]');
  await hair.fill("银色");
  await lock(false);
  assert.deepEqual(await page.evaluate(()=>calls.at(-1)),{"system.details.hair":"银色"});
  await lock(true);
  assert.equal(await hair.inputValue(),"银色");
  await hair.fill("金色");
  await turn("inventory");
  assert.deepEqual(await page.evaluate(()=>calls.at(-1)),{"system.details.hair":"金色"});
  await turn("background");
  await hair.fill("黑色");
  await page.evaluate(async()=>{await sheet.close();await sheet.render();});
  assert.ok(await page.evaluate(()=>window.closedSheet));
  assert.deepEqual(await page.evaluate(()=>calls.at(-1)),{"system.details.hair":"黑色"});
  assert.equal(await hair.count(),0);
  assert.match(await visible.textContent(),/黑色/);
  await turn("inventory");
  await page.evaluate(async()=>{sheet.document.isOwner=false;await sheet.render();});
  assert.ok(await page.locator("[data-action=rpgLock]").isDisabled());
  assert.ok(await attune("守护指环").isDisabled());
  assert.ok(await attune("草药工具").isDisabled());
  assert.ok(await page.locator("[data-rpg-number=temp]").isDisabled());
  assert.ok(await page.locator("[data-rpg-number=hp]").isDisabled());
  assert.equal(await page.locator(".rpg-coins input:enabled,[data-rpg-number=xp]:enabled,[data-action=rpgInspire]:enabled").count(),0);
  assert.equal(await page.locator("[data-upload]").count(),0);
  assert.equal(await page.locator("[data-rpg-movable]").count(),0);
  await turn("actions");
  assert.equal(await page.locator("button.rpg-rank,[data-config=tools],.rpg-skills [data-config]").count(),0);
  await turn("effects");
  assert.ok(await page.locator("[data-id=ef1][data-operation=toggle]").isDisabled());
  assert.equal(await page.locator(".rpg-switch:enabled").count(),0);
  await turn("inventory");
  await page.dragAndDrop('[data-slot=mainHand]','.rpg-grid');
  assert.equal(await page.locator('[data-slot=mainHand]').getAttribute("data-item-id"),"逐光长剑");
  await page.locator(".rpg-sheet .window-content").evaluate((el,html)=>el.innerHTML=html,render(await other._prepareContext()));
  assert.equal(await visible.getAttribute("data-rpg-panel"), "inventory");
  assert.equal(await page.locator("img:not(.rpg-coins img)").count(),0);
  assert.equal(await page.locator(".rpg-name strong").textContent(),other.document.name);
  assert.ok(await page.locator(".rpg-identity").evaluate(n=>n.scrollWidth<=n.clientWidth));
  // Packed bags and a full slotless strip scroll independently of the frame.
  const packed = sample();
  packed.img = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200"><rect width="800" height="1200"/></svg>');
  for (let i=0; i<100; i++) packed.items.push({
    id:String(i), name:"长名称".repeat(10)+i, type:"equipment", img:packed.img,
    system:{equipped:i<9, quantity:12}
  });
  packed.effects = Array.from({length:40}, (_,i)=>({name:"状态效果"+i}));
  packed.system.currency.gp=123456789;
  packed.name = "超长角色名".repeat(20);
  packed.system.attributes.movement={speeds:{walk:30, fly:120, swim:30, climb:20, burrow:15},units:"ft",hover:true};
  other.document=packed;
  await page.locator(".rpg-sheet .window-content").evaluate((el,html)=>el.innerHTML=html,render(await other._prepareContext()));
  await page.locator(".rpg-portrait img").evaluate(img=>img.decode());
  assert.equal(await page.locator("[data-speed]").count(),5);
  assert.ok(await page.locator(".rpg-identity, [data-speed], [data-speed] b").evaluateAll(els=>els.every(el=>el.scrollWidth<=el.clientWidth)));
  const layout = await page.evaluate(()=>{
    const get = sel=>document.querySelector(sel);
    const grid=get(".rpg-grid");
    const strip=get(".rpg-floating > div");
    return [
      grid.scrollHeight>grid.clientHeight, strip.scrollWidth>strip.clientWidth,
      grid.querySelectorAll(":scope > div").length,grid.querySelectorAll("[data-item-id]").length,
      get(".rpg-body").scrollHeight===get(".rpg-body").clientHeight,
      get(".rpg-equipment").scrollHeight===get(".rpg-equipment").clientHeight,
      get(".rpg-wallet").getBoundingClientRect().bottom < 720,
      get(".rpg-grid [data-item-id]").offsetWidth===get(".rpg-grid [data-item-id]").offsetHeight
    ];
  });
  assert.deepEqual(layout,[true,true,112,95,true,true,true,true]);
  await verifyGrid(14,true);
  packed.limited=true;
  const restricted=render(await other._prepareContext());
  assert.ok(!restricted.includes("rpgPage"));
  assert.ok(!restricted.includes("晨曦战盔")&&!restricted.includes("rpgRoll"));
  assert.deepEqual(errors,[]);
});

async function checkSpellSlots(page,snapshot) {
  const adjust=async(key,n,expected,keyboard=false)=>{
    const button=page.locator("[data-pool="+key+"] button").nth(n-1);
    if (keyboard) await button.press("Space");
    else await button.click();
    await page.waitForSelector('[data-pool='+key+'][data-current="'+expected+'"]');
    assert.equal(await page.locator("[data-pool="+key+"] i.filled").count(),expected);
    assert.deepEqual(await page.evaluate(()=>calls.at(-1)),{["system.spells."+key+".value"]:expected});
  };
  await adjust("pact",2,1);
  await page.mouse.move(1,1);
  await snapshot("spell-slots");
  await adjust("pact",1,0,true);
  await adjust("pact",3,3);
  await adjust("spell1",4,4);
  await adjust("spell1",4,3);
  await page.evaluate(async()=>{
    sheet.document.system.spells.spell5={max:2,value:1};
    sheet.document.system.spells.spell9={max:15,value:12};
    await sheet.render();
  });
  assert.equal(await page.locator("[data-pool=pact] i.filled").count(),3);
  await adjust("spell5",1,0);
  assert.equal(await page.locator("[data-pool=pact] i.filled").count(),3);
  const large=page.locator("[data-pool=spell9] input");
  await large.fill("15");
  await large.press("Enter");
  await page.waitForSelector('[data-pool=spell9][data-current="15"]');
  assert.deepEqual(await page.evaluate(()=>calls.at(-1)),{"system.spells.spell9.value":15});
  await page.evaluate(async()=>{
    delete sheet.document.system.spells.spell9;
    delete sheet.document.system.spells.spell5;
    await sheet.render();
  });
  await page.locator(".rpg-search input").fill("迷 步");
  await adjust("pact",2,2);
  assert.equal(await page.locator(".rpg-search input").inputValue(),"迷 步");
  await page.locator("[data-action=rpgClear]").click();
}

async function checkHP(page,snapshot) {
  const hp=page.locator("[data-rpg-number=hp]");
  assert.equal(await page.locator("[data-config=hitPoints]").count(),0);
  assert.equal(await hp.inputValue(),"58");
  const before=await page.evaluate(()=>calls.length);
  for (const [text,key] of [["42","Escape"],["","Enter"],["69","Enter"],["-4","Enter"],["0.5","Enter"]]) {
    await hp.fill(text);
    await hp.press(key);
    assert.equal(await hp.inputValue(),"58");
  }
  assert.equal(await page.evaluate(()=>calls.length),before);
  for (const n of [0,68,42,58]) {
    await hp.fill(String(n));
    if (n===0) await hp.blur();
    else await hp.press("Enter");
    await page.waitForSelector('[data-rpg-number=hp][value="'+n+'"]');
    assert.deepEqual(await page.evaluate(()=>calls.at(-1)),{"system.attributes.hp.value":n});
    assert.equal(await page.locator("[data-rpg-number=temp]").inputValue(),"8");
    assert.ok(Math.abs(await page.locator(".rpg-hp i").evaluate(el=>parseFloat(el.style.width))-100*n/68)<0.01);
    if (n===42) {
      await page.evaluate(()=>sheet.render());
      assert.equal(await hp.inputValue(),"42");
      await hp.focus();
      await snapshot("hit-points");
    }
  }
}

async function checkObserver(page,snapshot) {
  const before=await page.evaluate(async()=>{
    sheet.document.isOwner=false;
    await sheet.render();
    return calls.length;
  });
  const enabledTabs=page.locator(".rpg-nav button:enabled");
  assert.equal(await enabledTabs.count(),7);
  const select=async selector=>{
    await page.locator(selector).click({timeout:2000});
    await page.waitForSelector(selector+'[aria-pressed=true]',{timeout:2000});
  };
  for (const id of ["actions","features","spells","background","effects","traits","inventory"]) {
    const tab='[data-action=rpgPage][data-page="'+id+'"]';
    if (id==="background") await page.locator(tab).press("Enter");
    else await select(tab);
    await page.waitForSelector('[data-rpg-panel="'+id+'"]',{timeout:2000});
    assert.equal(await enabledTabs.count(),7);
    assert.ok(await page.locator("[data-action=rpgLock]").isDisabled());
    assert.equal(await page.locator("input:enabled:not(.rpg-search input),textarea:enabled,select:enabled,[data-rpg-movable]").count(),0);
    assert.equal(await page.locator("button:enabled:is([data-action=rpgItem],[data-action=rpgRoll],[data-action=rpgEffect],[data-action=rpgRest],[data-action=rpgConfigure])").count(),0);
    if (id==="actions") {
      await select("[data-filter=reaction]");
      await select("[data-filter=all]");
      await page.locator(".rpg-search input").fill("不存在的动作");
      assert.ok(await page.locator(".rpg-no-results").isVisible());
      await page.locator("[data-action=rpgClear]").click({timeout:2000});
      assert.equal(await page.locator(".rpg-search input").inputValue(),"");
    }
    if (id==="features") {
      const expand=page.locator("button[data-expand]").first();
      await expand.click({timeout:2000});
      assert.equal(await expand.getAttribute("aria-expanded"),"true");
    }
    if (id==="spells") {
      await page.evaluate(()=>sheet.render());
      assert.equal(await page.locator(tab).getAttribute("aria-pressed"),"true");
      await page.mouse.move(1,1);
      assert.ok(await page.locator(".rpg-spellslot button").count()>0);
      assert.equal(await page.locator(".rpg-spellslot :enabled").count(),0);
      await snapshot("observer");
    }
    if (id==="inventory") {
      await select('[data-bag="背包"]');
      await select("[data-bag=all]");
    }
  }
  assert.equal(await page.evaluate(()=>calls.length),before);
  await page.evaluate(async()=>{sheet.document.isOwner=true;await sheet.render();});
}

// Use a mock canvas and mock Item documents. A deleteDialog call alone must not remove anything.
async function checkDiscard(page,snapshot) {
  await page.setViewportSize({width:1460,height:720});
  await page.evaluate(()=>{
    const board=document.createElement("canvas");
    board.id="board";
    board.style.cssText="position:fixed;inset:0 0 0 1160px;width:300px;height:100%;background:radial-gradient(ellipse at top,#393334,#171719)";
    document.body.append(board);
    const other=document.createElement("div");
    other.id="another-sheet";
    other.className="application";
    other.style.cssText="position:fixed;left:1180px;top:40px;width:180px;height:100px";
    document.body.append(other);
    const actor=sheet.document;
    window.sampleItem=actor.items.find(i=>i.id==="治疗药水");
    sampleItem.system.quantity=5;
    sampleItem.deleteDialog=options=>new Promise(resolve=>{
      calls.push(options);
      window.answerDeletion=async accepted=>{
        if (accepted) {
          actor.items.splice(actor.items.indexOf(sampleItem),1);
          await sheet.render();
        }
        resolve(accepted);
      };
    });
    return sheet.render();
  });
  const preview=page.locator(".rpg-drag-preview.rpg-discard");
  const start=async (selector,x=1190,y=360)=>{
    await page.locator(selector).hover();
    await page.mouse.down();
    await page.mouse.move(x,y);
  };
  const potion='.rpg-grid [data-item-id="治疗药水"] .rpg-cell-icon';
  const count=await page.evaluate(()=>calls.length);
  await start(potion);
  assert.equal(await preview.count(),1);
  assert.ok(await preview.evaluate(el=>{
    const rect=el.getBoundingClientRect();
    return rect.left>1160 && rect.right<innerWidth && el.querySelector("img").naturalWidth>0 &&
      getComputedStyle(el.querySelector("span"),"::after").content.includes("松开后确认删除");
  }));
  await page.evaluate(()=>document.querySelector("#another-sheet").style.visibility="hidden");
  await snapshot("drag-delete");
  await page.evaluate(()=>document.querySelector("#another-sheet").style.visibility="visible");
  await page.mouse.move(180,20);
  assert.equal(await preview.count(),0);
  await page.mouse.up();
  await start(potion,1210,80);
  assert.equal(await preview.count(),0);
  await page.mouse.up();
  await start(potion);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await start(potion);
  await page.evaluate(()=>window.dispatchEvent(new Event("blur")));
  await page.mouse.up();
  await start(potion);
  await page.evaluate(()=>sheet.document.isOwner=false);
  await page.mouse.up();
  await page.evaluate(()=>sheet.document.isOwner=true);
  await start(potion);
  await page.evaluate(()=>sampleItem.isHidden=true);
  await page.mouse.up();
  await page.evaluate(()=>sampleItem.isHidden=false);
  for (const key of ["isOwner","canDelete","canUserModify","flags"]) {
    await page.evaluate(k=>sampleItem[k]=k==="canUserModify" ? ()=>false : k==="flags" ? {dnd5e:{cachedFor:"x"}} : false,key);
    await start(potion);
    assert.equal(await preview.count(),0);
    await page.mouse.up();
    await page.evaluate(k=>delete sampleItem[k],key);
  }
  assert.equal(await page.evaluate(()=>calls.length),count);
  assert.equal(await page.locator(".rpg-drag-preview,.rpg-dragging,.rpg-drop").count(),0);
  await start(potion);
  await page.mouse.up();
  assert.deepEqual(await page.evaluate(()=>calls.slice(-1)),[{window:{title:"删除物品 · 治疗药水 × 5"},defaultYes:false,rejectClose:false}]);
  await page.evaluate(()=>answerDeletion(false));
  assert.equal(await page.locator(potion).count(),1);
  // The menu alternative works even when the user has no spare canvas space.
  await page.evaluate(()=>{
    const dialog=foundry.applications.api.DialogV2;
    const previous=dialog.wait;
    dialog.wait=async ({buttons})=>{
      dialog.wait=previous;
      return buttons.find(b=>b.action==="delete").callback();
    };
  });
  await page.locator('[data-item-id="治疗药水"] .rpg-quick').click();
  assert.equal(await page.evaluate(()=>calls.length),count+2);
  await page.evaluate(()=>answerDeletion(false));
  for (const [selector,id] of [["[data-slot=offHand] img","圣徽鸢盾"],[".rpg-floating [data-item-id=艾恩石] img","艾恩石"]]) {
    await start(selector);
    await page.mouse.up();
    assert.equal(await page.evaluate(()=>calls.at(-1)),"confirm:"+id);
    assert.equal(await page.locator(selector).count(),1);
  }
  await page.locator('[data-bag="次元袋"]').click();
  await start('[data-bag="次元袋"]');
  await page.mouse.up();
  assert.equal(await page.evaluate(()=>calls.at(-1)),"confirm:次元袋");
  await start(".rpg-container-info .rpg-item-name");
  await page.mouse.up();
  assert.equal(await page.evaluate(()=>calls.at(-1)),"confirm:次元袋");
  await page.locator("[data-bag=all]").click();
  await page.waitForSelector(potion);
  await page.locator("[data-action=rpgLock]").click();
  await page.waitForSelector("[data-action=rpgLock][aria-pressed=true]");
  await start(potion);
  await page.mouse.up();
  assert.equal(await page.evaluate(()=>calls.at(-1).window.title),"删除物品 · 治疗药水 × 5");
  await page.evaluate(()=>answerDeletion(true));
  await page.locator("[data-action=rpgLock]").click();
  await page.waitForSelector("[data-action=rpgLock][aria-pressed=false]");
  assert.equal(await page.locator(potion).count(),0);
  assert.equal(await page.locator(".rpg-grid [data-item-id=火把]").count(),1);
  await page.evaluate(()=>{
    document.querySelector("#board").remove();
    document.querySelector("#another-sheet").remove();
  });
  await page.setViewportSize({width:1160,height:720});
}

async function checkUseCounts(page,snapshot) {
  const turn=async id=>{
    await page.locator("[data-page="+id+"]").click();
    await page.waitForSelector("[data-rpg-panel="+id+"]");
  };
  await turn("features");
  assert.equal(await page.locator("[data-rpg-uses]").count(),0);
  assert.match(await page.locator(".rpg-feature:has([data-id=神圣感知])").textContent(),/剩余 3\/4/);
  await page.evaluate(async()=>{
    game.user.isGM=true;
    const actor=sheet.document;
    const feature=actor.items.find(i=>i.id==="神圣感知");
    const activity=feature.system.activities[0];
    activity.uses={max:3,value:1};
    feature.system.uses={max:2,value:1};
    const apply=(pool,spent)=>{
      pool.spent=spent;
      pool.value=pool.max-spent;
      return sheet.render();
    };
    feature.updateActivity=async(id,delta)=>{
      calls.push([id,delta]);
      await apply(activity.uses,delta["uses.spent"]);
      return feature;
    };
    for(const item of actor.items.filter(i=>i.system.uses)){
      const original=item.update;
      item.update=async delta=>{
        if(!("system.uses.spent" in delta)) return original(delta);
        calls.push([item.id,delta]);
        await apply(item.system.uses,delta["system.uses.spent"]);
        return item;
      };
    }
    await sheet.render();
  });
  const input=page.locator(".rpg-feature [data-rpg-uses=神圣感知]");
  const count=await page.evaluate(()=>calls.length);
  assert.equal(await page.locator("[data-action=rpgLock]").getAttribute("aria-pressed"),"false");
  await page.locator(".rpg-feature [data-expand=神圣感知]").click();
  await page.waitForSelector(".rpg-feature .rpg-description[data-loaded]");
  await input.click();
  await snapshot("feature-uses");
  for(const [value,key] of [["0","Escape"],["3","Enter"],["-1","Enter"],["0.5","Enter"],["","Enter"]]){
    await input.fill(value);
    await input.press(key);
    assert.equal(await input.inputValue(),"1");
  }
  await input.fill("2");
  await page.evaluate(()=>{
    game.user.isGM=false;
    window.previousWarning=ui.notifications.warn;
    window.permissionWarnings=[];
    ui.notifications.warn=message=>permissionWarnings.push(message);
  });
  await input.blur();
  assert.deepEqual(await page.evaluate(()=>{
    game.user.isGM=true;
    ui.notifications.warn=previousWarning;
    return permissionWarnings;
  }),["未确认资源更新，请重新打开人物卡核对。"]);
  assert.equal(await input.inputValue(),"1");
  assert.equal(await page.evaluate(()=>calls.length),count);
  await input.fill("0");
  await input.press("Enter");
  await page.waitForSelector(".rpg-feature [data-rpg-uses=神圣感知][value='0']");
  assert.deepEqual(await page.evaluate(()=>calls.slice(-1)),[["神圣感知",{"system.uses.spent":2}]]);
  assert.ok(await page.locator(".rpg-feature .rpg-description:visible").count());
  await page.locator(".rpg-resources summary").click();
  const panel=page.locator(".rpg-resource-panel");
  const feature=panel.locator("[data-rpg-uses=神圣感知]:not([data-use-activity])");
  assert.equal(await feature.inputValue(),"0");
  await feature.fill("2");
  await feature.blur();
  await page.waitForSelector(".rpg-feature [data-rpg-uses=神圣感知][value='2']");
  assert.ok(await panel.isVisible());
  assert.equal(await feature.evaluate(el=>el.closest(".rpg-resource-row").querySelectorAll(".filled").length),2);
  await snapshot("resource-uses");
  const resource=panel.locator("[data-resource=primary]");
  await resource.fill("0");
  await resource.press("Enter");
  await page.waitForSelector(".rpg-resource-panel [data-resource=primary][value='0']");
  assert.deepEqual(await page.evaluate(()=>calls.at(-1)),{"system.resources.primary.value":0});
  assert.match(await page.locator(".rpg-resources summary").textContent(),/圣疗0\/35/);
  await feature.fill("0");
  await feature.press("Escape");
  assert.equal(await feature.inputValue(),"2");
  await page.keyboard.press("Escape");
  assert.ok(!await panel.isVisible());
  await turn("actions");
  const action=page.locator(".rpg-action-list [data-use-activity=感知]");
  assert.equal(await action.inputValue(),"1");
  await action.fill("3");
  await action.press("Enter");
  await page.waitForSelector(".rpg-action-list [data-use-activity=感知][value='3']");
  assert.deepEqual(await page.evaluate(()=>calls.at(-1)),["感知",{"uses.spent":0}]);
  assert.equal(await feature.inputValue(),"2");
  await turn("spells");
  const spell=page.locator(".rpg-spell [data-rpg-uses=祝福术]");
  assert.equal(await spell.locator("xpath=ancestor::button").count(),0);
  await spell.fill("0");
  await spell.press("Enter");
  await page.waitForSelector(".rpg-spell [data-rpg-uses=祝福术][value='0']");
  assert.deepEqual(await page.evaluate(()=>calls.at(-1)),["祝福术",{"system.uses.spent":1}]);
  assert.ok(await page.locator(".rpg-spell").evaluateAll(nodes=>nodes.every(n=>n.scrollWidth<=n.clientWidth)));
  await turn("inventory");
  await page.locator(".rpg-resources summary").click();
  const ring=panel.locator("[data-rpg-uses=守护指环]");
  await ring.fill("3");
  await ring.press("Enter");
  await page.waitForSelector(".rpg-resource-panel [data-rpg-uses=守护指环][value='3']");
  assert.equal((await page.locator('[data-item-id="守护指环"] .rpg-charges').textContent()).trim(),"3/3");
  await ring.fill("0");
  await ring.press("Enter");
  await page.waitForSelector(".rpg-resource-panel [data-rpg-uses=守护指环][value='0']");
  await page.keyboard.press("Escape");
  await page.evaluate(async()=>{
    game.user.isGM=false;
    const feature=sheet.document.items.find(i=>i.id==="神圣感知");
    delete feature.system.activities[0].uses;
    feature.system.uses={max:4,value:3};
    await sheet.render();
  });
}

// dnd5e 6.1 opens both choice and configuration windows via the supplied
// parent, or as standalone windows when no dnd5e parent was supplied.
async function checkBookActivities(page) {
  await page.evaluate(async()=>{
    const actor=sheet.document;
    const trace=window.bookTrace=[];
    const show=(name,options)=>{
      if (options?.sheet) options.sheet._renderChild({});
      else trace.push(name);
    };
    const read={id:"read",name:"阅读",activation:{type:"action"},canUse:true,
      use({event},dialog) { if(event.type==="click") show("hours",dialog?.options); }};
    const reset={id:"reset",name:"重置进度",canUse:true,use(){trace.push("reset");}};
    const item=window.book={id:"book",name:"通晓卷册",type:"equipment",isOwner:true,actor,
      uuid:"Actor.pc.Item.book",system:{equipped:false,type:{value:"wondrous"},activities:[read,reset],
        uses:{max:48,spent:0}},use(config,dialog){
        show("choose",dialog?.options);
        if (!window.dismissChoice) read.use(config,dialog);
      }};
    actor.items.push(item);
    const root=document.createElement("aside");
    root.id="book";
    root.style.cssText="position:fixed;top:20px;left:20px;background:white";
    root.innerHTML='<dnd5e-activities><ol>'+item.system.activities.map(a=>
      '<li class="item activity" data-activity-id="'+a.id+'"><div class="item-row"><div class="item-name activity-name"><div class="name"><span class="title">'+a.name+'</span></div></div><button data-context-menu>⋮</button></div></li>'
    ).join("")+'</ol></dnd5e-activities>';
    item.sheet={document:item,isEditable:true,isEditMode:false,render(){
      document.body.append(root);
      Hooks.renderItemSheet5e(this,root);
    }};
    window.useMenu=()=>{
      const dialog=foundry.applications.api.DialogV2,previous=dialog.wait;
      dialog.wait=async({buttons})=>{
        dialog.wait=previous;
        return buttons.find(b=>b.action==="use").callback();
      };
    };
    await sheet.render();
  });
  const menu=page.locator('[data-item-id=book] .rpg-quick');
  await page.evaluate(()=>useMenu());
  await menu.click();
  assert.deepEqual(await page.evaluate(()=>bookTrace),["choose","hours"]);
  await page.evaluate(()=>{dismissChoice=true;useMenu();});
  await menu.click();
  assert.deepEqual(await page.evaluate(()=>bookTrace),["choose","hours","choose"]);
  await page.locator('[data-item-id=book] .rpg-cell-icon').dblclick();
  const read=page.locator('#book [data-rpg-use-activity=read]');
  await read.click();
  await page.evaluate(()=>book.sheet.render());
  assert.equal(await page.locator('#book [data-rpg-use-activity]').count(),2);
  await read.press("Enter");
  await page.locator("#book [data-context-menu]").first().click();
  await page.evaluate(()=>book.actor.isOwner=false);
  await read.click();
  await page.evaluate(()=>{book.actor.isOwner=true; book.system.activities[0].isHidden=true;});
  await read.click();
  assert.deepEqual(await page.evaluate(()=>bookTrace),["choose","hours","choose","hours","hours"]);
  await page.evaluate(()=>book.sheet.render());
  assert.equal(await read.count(),0);
  await page.evaluate(()=>{book.sheet.isEditMode=true;book.sheet.render();});
  assert.equal(await page.locator("#book [data-rpg-use-activity]").count(),0);
  await page.evaluate(()=>{Hooks.closeItemSheet5e(book.sheet);book.sheet.isEditMode=false;book.sheet.render();});
  assert.equal(await page.locator("#book [data-rpg-use-activity]").count(),0);
  await page.evaluate(async()=>{
    document.querySelector("#book").remove();
    sheet.document.items.pop();
    await sheet.render();
  });
}

async function checkStacksAndAmmo(page,snapshot) {
  await page.evaluate(async()=>{
    const actor=sheet.document, docs=actor.items;
    const bow=docs.find(i=>i.id==="bow"), ammo=docs.find(i=>i.id==="bolts"), potion=docs.find(i=>i.id==="治疗药水");
    const extra=[1,2].map(n=>({...structuredClone(ammo),id:"extra"+n}));
    const magic={...structuredClone(ammo),id:"magic",name:"弩矢 +1"};
    Object.assign(magic.system,{magicalBonus:1,quantity:7,container:"背包",rarity:"uncommon"});
    const copies=[1,2].map(n=>({...potion,id:"potion"+n}));
    docs.push(...extra,magic,...copies);
    const prev={...bow.system};
    const buttons=foundry.applications.api.DialogV2,wait=buttons.wait;
    const entries=[ammo,...extra,magic].map(item=>({value:item.id,item}));
    Object.assign(bow.system,{activities:[{id:"atk",type:"attack"},{id:"shot",type:"attack"},{id:"other",type:"utility"}],
      ammunitionOptions:entries});
    bow.flags.dnd5e.last.atk.ability="dex";
    window.selections=[];
    bow.update=async data=>{
      selections.push(data);
      for(const [key,value] of Object.entries(data)) (bow.flags.dnd5e.last[key.split(".")[3]]??={}).ammunition=value;
      await sheet.render();
    };
    window.merges=[];
    actor.performBulkUpdate=async data=>{
      merges.push(data);
      for (const id of data.delete) docs.splice(docs.findIndex(i=>i.id===id),1);
      await actor.updateEmbeddedDocuments("Item",data.item);
    };
    buttons.confirm=async()=>window.confirmMerge;
    buttons.wait=async config=>{
      const form=document.createElement("form");
      form.innerHTML=config.content;
      if (!form.elements.ammunition) return config.buttons.find(b=>b.action==="merge").callback();
      window.ammoForm={options:Array.from(form.elements.ammunition.options,o=>o.label),value:form.elements.ammunition.value};
      if (window.cancelSelection) return null;
      form.elements.ammunition.value="magic";
      return config.buttons[0].callback(null,{form});
    };
    window.restoreAmmo=async()=>{
      buttons.wait=wait;
      delete buttons.confirm;
      delete actor.performBulkUpdate;
      for (const i of [...extra,magic,...copies]) if (docs.includes(i)) docs.splice(docs.indexOf(i),1);
      ammo.system.quantity=20;
      bow.system=prev;
      delete bow.update;
      await sheet.render();
    };
    await sheet.render();
  });
  const badge=page.locator("[data-slot=ranged] .rpg-ammo");
  const tab=page.locator("[data-action=rpgStacks]");
  const tile=page.locator('.rpg-grid [data-item-id=bolts]');
  assert.equal((await badge.innerText()).trim(),"67");
  assert.equal(await page.locator(".rpg-grid [data-stack-size='3']").count(),2);
  assert.match(await tile.innerText(),/×60/);
  assert.match(await page.locator('.rpg-grid [data-item-id=治疗药水]').innerText(),/×3/);
  await tab.click();
  await page.waitForSelector('.rpg-grid [data-item-id=extra1]');
  await tab.click();
  await page.waitForSelector('.rpg-grid [data-stack-size]');
  await badge.click();
  await page.waitForSelector('[data-slot=ranged] .rpg-ammo[title*="默认弹药 · 弩矢 +1"]');
  assert.deepEqual(await page.evaluate(()=>selections),[{"flags.dnd5e.last.atk.ammunition":"magic","flags.dnd5e.last.shot.ammunition":"magic"}]);
  assert.equal((await badge.innerText()).trim(),"67");
  await page.evaluate(()=>window.cancelSelection=true);
  await badge.click();
  assert.equal(await page.evaluate(()=>ammoForm.value),"magic");
  assert.equal(await page.evaluate(()=>selections.length),1);
  assert.deepEqual(await page.evaluate(()=>ammoForm.options),["弩矢 × 60 · 随身","弩矢 +1 × 7 · 背包"]);
  await page.mouse.move(1,1);
  await snapshot("stacks");
  await tile.locator(".rpg-quick").click();
  assert.equal(await page.evaluate(()=>merges.length),0);
  await page.evaluate(()=>window.confirmMerge=true);
  await tile.locator(".rpg-quick").click();
  await page.waitForSelector('.rpg-grid [data-item-id=bolts]:not([data-stack-size])');
  assert.match(await tile.innerText(),/×60/);
  assert.equal(await page.evaluate(()=>merges.length),1);
  await page.evaluate(()=>restoreAmmo());
}

async function checkMagicArrows(page,snapshot) {
  await page.evaluate(async()=>{
    const actor=sheet.document, docs=actor.items;
    const bow=docs.find(i=>i.id==="bow"), ammo=docs.find(i=>i.id==="bolts");
    const buttons=foundry.applications.api.DialogV2, confirm=buttons.confirm;
    const oldBow={...bow},oldAmmo={...ammo};
    ammo.name="箭矢 Arrows";
    ammo.system={type:{value:"ammo",subtype:"arrow"},quantity:60,container:"背包"};
    const copies=[0,1,2].map(n=>({
      id:"plus"+n,name:"箭矢 +1",type:"consumable",img:ammo.img,
      system:{...ammo.system,quantity:20,rarity:"uncommon",magicalBonus:1},
      flags:{dnd5e:{dependentOn:".ActiveEffect.effect"+n}},
      effects:[{type:"enchantment",_id:"effect"+n,start:{time:n},transfer:true,
        system:{origin:{message:"message"+n},changes:[{key:"system.magicalBonus",type:"add",value:1}]}}]
    }));
    docs.push(...copies);
    bow.name="长弓";
    bow.flags={dnd5e:{last:{atk:{ammunition:"plus2"}}}};
    bow.system={...bow.system,ammunition:{type:"arrow"},activities:[{id:"atk",type:"attack"}]};
    const refresh=()=>bow.system.ammunitionOptions=[ammo,...copies].filter(i=>docs.includes(i)).map(item=>({item,value:item.id}));
    refresh();
    window.magicUpdates=[];
    actor.performBulkUpdate=async data=>{
      magicUpdates.push(data);
      for (const id of data.delete) docs.splice(docs.findIndex(i=>i.id===id),1);
      refresh();
      await actor.updateEmbeddedDocuments("Item",data.item);
    };
    buttons.confirm=async cfg=>{
      window.magicPrompt=cfg.content;
      return window.confirmMagic;
    };
    window.restoreMagic=async()=>{
      buttons.confirm=confirm;
      delete actor.performBulkUpdate;
      for (const i of copies) if (docs.includes(i)) docs.splice(docs.indexOf(i),1);
      Object.assign(bow,oldBow);
      Object.assign(ammo,oldAmmo);
      await sheet.render();
    };
    await sheet.render();
  });
  const tile=id=>'.rpg-grid [data-item-id="'+id+'"]';
  const badge=page.locator("[data-slot=ranged] .rpg-ammo");
  const check=async id=>{
    assert.match(await page.locator(tile(id)).innerText(),/×60/);
    assert.match(await page.locator(tile("bolts")).innerText(),/×60/);
    assert.equal((await badge.innerText()).trim(),"120");
    assert.match(await badge.getAttribute("title"),/默认弹药 · 箭矢 \+1/);
  };
  await check("plus0");
  await page.mouse.move(1,1);
  await snapshot("magic-arrows");
  await page.locator("[data-action=rpgStacks]").click();
  await page.waitForSelector(tile("plus1"));
  const drag=()=>page.dragAndDrop(tile("plus0"),tile("plus1"),{timeout:2500});
  await drag();
  assert.match(await page.evaluate(()=>window.magicPrompt),/3 叠合并为 × 60/);
  assert.equal(await page.evaluate(()=>magicUpdates.length),0);
  await page.evaluate(()=>window.confirmMagic=true);
  await drag();
  await page.waitForSelector(tile("plus0"),{state:"detached",timeout:2500});
  assert.deepEqual(await page.evaluate(()=>magicUpdates),[{item:[{_id:"plus2","system.quantity":60}],delete:["plus0","plus1"]}]);
  await check("plus2");
  await page.evaluate(()=>restoreMagic());
}

async function checkTablePreview(page,snapshot) {
  const tip=page.locator(".rpg-item-preview");
  const art=page.locator('[data-item-id="cube"] .rpg-cell-icon');
  const leave=async()=>{
    await page.mouse.move(1,1);
    await tip.waitFor({state:"detached"});
  };
  await leave();
  await page.evaluate(async()=>{
    const names=["异怪召唤术","野兽召唤术","构装召唤术","元素召唤术","精类召唤术","亡灵召唤术"];
    const rows=names.map((name,i)=>`
      <tr>
        <td><p>${i+1}</p></td>
        <td><p><a class="content-link" data-action="use" href="#spell">${name}</a></p></td>
      </tr>`).join("\n\n");
    const value=`
      <p><em>奇物，珍稀</em></p>
      <p>转动魔方的曲柄，掷骰决定出现的生物。召唤出的生物出现在魔方附近的空位。</p>
      <p>以<strong>五环法术位</strong>施展，无需维持专注。使用后，魔方在次日黎明恢复魔力。</p>
      <p>&nbsp;</p>
      <figure>
        <table style="width:1400px" onclick="alert(1)">
          <caption>召唤魔方</caption>
          <thead>
            <tr><th>1d6</th><th>召唤法术</th></tr>
          </thead>
          <tbody>
            ${rows}
            <tr class="secret"><td>秘密</td></tr>
            <tr data-visibility="owner"><td>仅拥有者</td></tr>
          </tbody>
        </table>
      </figure>
      <div data-visibility="gm">仅主持人</div>
      <style>body{display:none}</style><img src="missing" onerror="alert(1)">`;
    const img="data:image/svg+xml,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#221628"/><path d="M11 17 32 6 53 17V40L32 51 11 40ZM11 17 32 28 53 17M32 28V51" stroke="#ecc589" stroke-width="2" fill="#5a3558"/></svg>');
    sheet.document.items.push({id:"cube",name:"召唤魔方",img,type:"equipment",system:{
      type:{value:"wondrous"},quantity:1,rarity:"rare",description:{value}}});
    await sheet.render();
  });
  await art.hover();
  await tip.waitFor();
  assert.equal(await tip.locator("tbody tr").count(),6);
  assert.deepEqual(await tip.locator("thead th").allTextContents(),["1d6","召唤法术"]);
  assert.doesNotMatch(await tip.innerText(),/秘密|仅拥有者|仅主持人|Shift/);
  assert.equal(await tip.locator("img,a,style,[onclick],[style],[data-action]").count(),0);
  const layout=await tip.evaluate(el=>{
    const table=el.querySelector("table");
    const last=el.querySelector("div > p:last-of-type").getBoundingClientRect();
    const [n,spell]=[...table.tBodies[0].rows[0].cells].map(c=>c.getBoundingClientRect());
    return {gap:table.getBoundingClientRect().top-last.bottom,aligned:n.top===spell.top && n.right<=spell.left+1,
      fits:el.scrollWidth<=el.clientWidth && el.scrollHeight<=el.clientHeight && el.getBoundingClientRect().bottom<=innerHeight};
  });
  assert.ok(layout.gap>=0 && layout.gap<20 && layout.aligned && layout.fits,JSON.stringify(layout));
  await snapshot("table-preview");
  await leave();
  await page.evaluate(()=>{
    const value='<table><thead><tr><th colspan="3">结果</th></tr></thead><tbody>'+
      '<tr><td rowspan="2">1</td><td>目标</td><td>'+"LongName".repeat(14)+'</td></tr>'+
      '<tr><td>范围</td><td>30 尺</td></tr>'+
      '<tr><td>2</td><td>附加效果</td><td>一行<br>二行</td></tr>'.repeat(20)+'</tbody></table>';
    sheet.document.items.at(-1).system.description.value=value;
  });
  await art.hover();
  await tip.waitFor();
  assert.match(await tip.innerText(),/Shift/);
  assert.equal(await tip.locator('th[colspan="3"],td[rowspan="2"]').count(),2);
  assert.equal(await tip.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  await art.dispatchEvent("wheel",{shiftKey:true,deltaY:180,bubbles:true});
  await page.waitForFunction(()=>document.querySelector(".rpg-item-preview")?.scrollTop>0);
  await leave();
  await page.evaluate(async()=>{sheet.document.items.pop();await sheet.render();});
}
