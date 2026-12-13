const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Handlebars = require("handlebars");
const { chromium } = require("playwright");
const {sample} = require("./actor.cjs");
const manifest = require("../module.json");

// Simulate Foundry's registration and action dispatch, without a world or license.
async function fixture() {
  let init;
  const registered = [];
  global.Actor = class Actor {};
  global.Hooks = { once(event, callback) { assert.equal(event, "init"); init = callback; } };
  global.CONFIG = {DND5E:{senses:{darkvision:{label:"黑暗视觉"}},damageTypes:{poison:{label:"毒素"}}}};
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
  sheet.document.isOwner=true;
  const other = new Sheet("很长的角色名称".repeat(16) + "<img src=x>");
  const executablePath = process.env.CHROMIUM_PATH ||
    (fs.existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
  const browser = await chromium.launch({ executablePath });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1160, height: 720 } });
  const errors = [];
  page.on("pageerror", e => errors.push(e));
  // Use the shipped action handler in the browser with a small mock window.
  await page.route("http://rpg.test/**",route => {
    const path = new URL(route.request().url()).pathname.slice(1);
    if (["scripts/sheet.mjs","scripts/character.mjs"].includes(path)) return route.fulfill({ path,contentType:"text/javascript" });
    return route.fulfill({body:"<html></html>",contentType:"text/html"});
  });
  await page.goto("http://rpg.test/");
  await page.exposeFunction("renderTemplate",render);
  await page.setContent(`<style>
    body { margin:0; }
    .application { display:flex; flex-direction:column; height:720px; width:1160px; box-sizing:border-box; border:1px solid #222 }
    .window-header { height:36px; flex:none; background:#222; color:white; font:14px/36px system-ui; padding:0 12px }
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
    window.Actor = class {};
    window.game = {user:{isGM:false},settings:{get:()=>true},system:{id:"dnd5e"}, modules:new Map([["${manifest.id}",{version:"${manifest.version}"}]])};
    window.foundry = {applications:{
      api: {HandlebarsApplicationMixin: Base => Base},
      sheets:{ActorSheetV2:class { async _prepareContext() {return {};} }},
      apps:{DocumentSheetConfig:{registerSheet(type, id, Class) {
        window.sheet = new Class();
        sheet.element = document.querySelector("form");
        sheet.document = ${JSON.stringify(sample())};
        sheet.render = async () => {
          sheet.element.querySelector(".window-content").innerHTML = await renderTemplate(await sheet._prepareContext());
        };
        sheet.document.rollSavingThrow = config => window.rolled = config.ability;
        sheet.element.addEventListener("click", event => {
          const target = event.target.closest("[data-action]");
          if (target) Class.DEFAULT_OPTIONS.actions[target.dataset.action].call(sheet,event,target);
        });
      }}}
    }};
    window.Hooks = {once: (_, fn) => fn()};
  ` });
  await page.evaluate(() => import("/scripts/sheet.mjs"));
  assert.ok((await page.locator(".rpg-version").textContent()).includes(manifest.version));
  const visible = page.locator("[data-rpg-panel]:visible");
  assert.equal(await visible.getAttribute("data-rpg-panel"), "inventory");
  assert.deepEqual(await page.locator(".rpg-columns > *").evaluateAll(nodes => nodes.map(n=>n.offsetWidth)), [132,362,632]);
  for (const [selector, count] of Object.entries({ ".rpg-ability":6,".rpg-slot":14,".rpg-grid > div":24,".rpg-nav button":6,".rpg-skills > div":18 })) {
    assert.equal(await page.locator(selector).count(),count);
  }
  const cells = await page.locator(".rpg-grid > div").evaluateAll(nodes => nodes.map(n => [n.offsetTop,n.offsetWidth,n.offsetHeight]));
  assert.equal(new Set(cells.map(([y])=>y)).size, 3);
  assert.ok(cells.every(([,w,h])=>w === h && w > 60));
  const snapshot = async id => {
    if (process.env.CAPTURE_DIR) await page.screenshot({path:process.env.CAPTURE_DIR + "/" + id + ".png"});
  };
  await snapshot("inventory");
  sheet.document.system.attributes.movement.speeds = {walk:30, fly:60, swim:20, climb:0};
  sheet.document.items.push({id:"strike",type:"weapon",name:"徒手打击",system:{identifier:"unarmed-strike"}});
  await page.locator(".rpg-sheet .window-content").evaluate((el,html)=>el.innerHTML=html,render(await sheet._prepareContext()));
  assert.deepEqual(await page.locator("[data-speed]").allTextContents(),["步行30 ft","飞行60 ft","游泳20 ft"]);
  assert.equal(await page.locator('[data-speed="swim"]').getAttribute("title"),"步行 30 ft · 飞行 60 ft · 游泳 20 ft");
  assert.equal(await page.locator('[data-item-id="strike"]').count(),0);
  await snapshot("speeds");
  if (process.env.CAPTURE_DIR) await page.locator(".rpg-top").screenshot({path:process.env.CAPTURE_DIR + "/movement.png"});
  assert.equal(await page.locator(".rpg-floating [data-item-id]").count(),3);
  assert.equal(await page.locator(".rpg-grid [data-item-id]").count(),6);
  await page.locator('[data-roll="save"][data-ability="cha"]').click();
  assert.equal(await page.evaluate(()=>window.rolled),"cha");
  await page.locator('[data-bag="次元袋"]').click();
  await page.waitForSelector('[data-bag="次元袋"][aria-pressed="true"]',{timeout:2000});
  assert.deepEqual(await page.locator(".rpg-grid [data-item-id]").evaluateAll(ns=>ns.map(n=>n.dataset.itemId)),["治疗药水"]);
  for (const id of ["features","background","inventory","actions","traits","spells"]) {
    const button = page.locator('[data-page="'+id+'"]');
    await button.click({timeout:2500});
    assert.equal(await visible.getAttribute("data-rpg-panel"), id);
    assert.equal(await button.getAttribute("aria-pressed"), "true");
    assert.equal(await page.locator('.rpg-nav [aria-pressed="true"]').count(),1);
    assert.deepEqual(await page.locator(".rpg-body, .rpg-columns, .rpg-pages, .rpg-equipment, [data-rpg-panel]:visible").evaluateAll(
      nodes => nodes.filter(n=>n.scrollHeight>n.clientHeight+1 || n.scrollWidth>n.clientWidth+1).map(n=>n.className)),[]);
    if (id === "actions") await snapshot("actions");
  }
  const refreshed = await page.evaluate(() => sheet._prepareContext());
  assert.equal(refreshed.active.spells,true);
  await page.locator(".rpg-sheet .window-content").evaluate((el,html)=>el.innerHTML=html, render(refreshed));
  assert.equal(await visible.getAttribute("data-rpg-panel"),"spells");
  await page.locator('[data-page="inventory"]').press("Enter");
  assert.equal(await visible.getAttribute("data-rpg-panel"),"inventory");
  await page.locator(".rpg-sheet .window-content").evaluate((el,html)=>el.innerHTML=html,render(await other._prepareContext()));
  assert.equal(await visible.getAttribute("data-rpg-panel"), "inventory");
  assert.equal(await page.locator("img").count(),0);
  assert.equal(await page.locator(".rpg-name strong").textContent(),other.document.name);
  assert.ok(await page.locator(".rpg-identity").evaluate(n=>n.scrollWidth<=n.clientWidth));
  // Packed bags and a full slotless strip scroll independently of the frame.
  const packed = sample();
  packed.img = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200"><rect width="800" height="1200"/></svg>');
  for (let i=0; i<100; i++) packed.items.push({
    id:String(i), name:"长名称".repeat(10), type:"equipment", img:packed.img,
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
  assert.deepEqual(layout,[true,true,120,97,true,true,true,true]);
  packed.limited=true;
  const restricted=render(await other._prepareContext());
  assert.ok(!restricted.includes("晨曦战盔")&&!restricted.includes("rpgRoll"));
  assert.deepEqual(errors,[]);
});
