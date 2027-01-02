import { testChatDice } from './chat-browser.mjs';
import { testRollRefresh } from './roll-browser.mjs';
import { testStatus } from './token-status-browser.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const systemVersion = process.env.PW_DND5E_VERSION ?? '6.1.2';
assert(['6.1.1', '6.1.2'].includes(systemVersion), 'Unsupported dnd5e fixture version: ' + systemVersion);
const artifactDir = process.env.PW_ARTIFACT_DIR ?? resolve(root, 'artifacts');
const mime = { '.css': 'text/css', '.js': 'text/javascript', '.html': 'text/html',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
const server = createServer(async (request, response) => {
  try {
    if (request.url === '/favicon.ico') return response.writeHead(204).end();
    const path = resolve(root, '.' + new URL(request.url, 'http://localhost').pathname);
    assert(path.startsWith(root.endsWith(sep) ? root : root + sep));
    assert((await stat(path)).isFile());
    response.writeHead(200, { 'Content-Type': mime[extname(path)] ?? 'application/octet-stream' });
    createReadStream(path).pipe(response);
  } catch { response.writeHead(404).end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));

let browser;
const results = [];
const passed = (viewport, check) => console.log('PASS ' + viewport + ' · ' + check);
try {
  browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM || undefined });
  console.log('Chromium ' + browser.version() + ' · dnd5e ' + systemVersion + ' fixture');
  await mkdir(artifactDir, { recursive: true });
  const base = 'http://127.0.0.1:' + server.address().port;
  if (!process.env.PW_STATUS_ONLY) await testRollRefresh(browser, base + '/tests/fixture/index.html?system=' + systemVersion);
  if (!process.env.PW_STATUS_ONLY) await testChatDice(browser, base + '/tests/fixture/index.html?system=' + systemVersion);
  if (!process.env.PW_ROLL_ONLY) await testStatus(browser, base, artifactDir);
  if (!process.env.PW_ROLL_ONLY && !process.env.PW_STATUS_ONLY) for (const [width, height, spells] of [[1280, 720, 120], [1920, 1080, 200]]) {
    const viewport = width + '×' + height;
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('response', response => { if (!response.ok() && response.status() >= 400) errors.push(response.status() + ' ' + response.url()); });
    const query = new URLSearchParams({ spells: String(spells), system: systemVersion });
    const url = 'http://127.0.0.1:' + server.address().port + '/tests/fixture/index.html?' + query;
    const hud = page.locator('#player-workspace');
    const dock = hud.locator('.pw-dock');
    const library = hud.locator('.pw-library');
    const tooltip = hud.getByRole('tooltip');
    const tab = name => hud.locator('[data-tab="' + name + '"]');
    const key = name => hud.locator('[data-focus="' + name + '"]');
    const tile = id => key('tile:' + id);
    const quickButtonsFit = page => page.locator('.pw-tool-quick').evaluate(quick => {
      const dock = quick.closest('.pw-dock').getBoundingClientRect();
      return [...quick.querySelectorAll('button')].every(button => {
        const frame = button.getBoundingClientRect();
        const label = document.createRange();
        label.selectNodeContents(button.querySelector('span'));
        const text = label.getBoundingClientRect();
        return text.left > frame.left && text.right < frame.right
          && text.top > frame.top && text.bottom < frame.bottom && frame.right <= dock.right;
      });
    });
    const openMore = async () => {
      await key('search').click();
      await key('more').click();
    };
    const calls = name => page.evaluate(name => fixture.calls.filter(call => call.name === name), name);
    const wait = (selector, attribute, expected) => page.waitForFunction(
      ([selector, attr, value]) => document.querySelector(selector)?.getAttribute(attr) === String(value),
      [selector, attribute, expected]);
    const count = n => wait('.pw-lane', 'data-result-count', n);
    const libraryCount = n => page.waitForFunction(expected =>
      document.querySelectorAll('.pw-library .pw-list-row').length === expected, n);
    const loaded = async () => {
      await dock.waitFor();
      await page.evaluate(() => document.fonts.ready);
    };
    const hostChrome = () => page.evaluate(() => ['#scene-navigation .scene', '#scene-controls-controls', '#sidebar-tabs',
      '.chat-log article', '#chat-message > .editor-container', '#settings', '#fixture-settings'].map(selector => {
      const style = getComputedStyle(document.querySelector(selector));
      return [style.backgroundColor, style.backgroundImage, style.color, style.borderColor, style.fontFamily];
    }));
    await page.goto(url + '&solo-gm=1&roster=1');
    await loaded();
    await page.evaluate(() => {
      const ally = game.users.find(u => u.id === 'fixture-ally');
      Object.assign(ally, { name: '夜航', character: fixture.ally });
      game.users.push(
        { id: 'mage-user', name: '晨曦', active: false, character: fixture.mage },
        { id: 'guest', name: '新加入的玩家', active: true },
        { id: 'away', name: '山风', active: false, character: { id: 'elsewhere', name: '远方的旅人' } }
      );
      foundry.applications.sheets = { UserConfig: class {
        constructor({ document }) { this.user = document; }
        render({ force }) { fixture.calls.push({ name: 'UserConfig', user: this.user.id, force }); }
      } };
      const row = document.createElement('span');
      row.className = 'player';
      row.dataset.userId = ally.id;
      document.querySelector('#players').append(row);
      fixture.emit('updateUser', ally, { character: 'ally' });
    });
    const settings = page.getByRole('button', { name: '玩家设置', exact: true });
    const playerList = page.locator('.pw-player-picker');
    const partyMember = id => page.locator('.pw-party-unit[data-actor="' + id + '"]');
    const memberSettings = id => playerList.locator('[data-player-id="' + id + '"]');
    await settings.waitFor();
    await partyMember('ally').locator('img').click({ button: 'right' });
    assert.equal((await calls('players.context')).at(-1).user, 'fixture-ally');
    await page.locator('.pw-party-drag').click({ button: 'right' });
    assert.equal((await calls('players.context')).at(-1).user, 'fixture-user');
    assert.deepEqual(await calls('UserConfig'), []);
    await partyMember('mage').press('Shift+F10');
    await page.locator('.pw-party-user[data-user="guest"]').click({ button: 'right' });
    assert.deepEqual((await calls('UserConfig')).map(c => [c.user, c.force]), [['mage-user', true], ['guest', true]]);
    assert.equal(await page.evaluate(() => canvas.tokens.controlled[0].actor.id), 'mage');
    await settings.click();
    await playerList.waitFor();
    assert.equal(await playerList.locator('button').count(), 4);
    assert(await playerList.locator('button').evaluateAll(rows => rows.every(row =>
      row.clientHeight >= 46 && row.scrollHeight <= row.clientHeight)));
    assert.match(await memberSettings('away').innerText(), /离线/);
    assert.match(await memberSettings('guest').innerText(), /未分配角色/);
    assert(await playerList.evaluate(node => {
      const r = node.getBoundingClientRect();
      return r.top >= 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && node.scrollWidth <= node.clientWidth;
    }));
    if (width === 1280) await page.screenshot({ path: resolve(artifactDir, 'party-settings.png'), animations: 'disabled' });
    await memberSettings('away').click();
    assert.equal((await calls('UserConfig')).at(-1).user, 'away');
    await page.evaluate(() => game.users.push({ id: 'second', name: '另一位玩家', character: fixture.ally, active: false }));
    await partyMember('ally').click({ button: 'right' });
    assert.equal(await playerList.locator('button').count(), 2);
    await page.keyboard.press('Escape');
    await playerList.waitFor({ state: 'hidden' });
    await partyMember('ally').click({ button: 'right' });
    await memberSettings('second').click();
    assert.equal((await calls('UserConfig')).at(-1).user, 'second');
    await settings.click();
    await page.evaluate(() => { game.user.isGM = false; });
    await memberSettings('away').click();
    assert.equal((await calls('UserConfig')).length, 4);
    await page.evaluate(() => fixture.emit('updateUser', game.user, { role: 1 }));
    await settings.waitFor({ state: 'detached' });
    await partyMember('ally').click({ button: 'right' });
    assert.equal((await calls('players.context')).length, 2);
    assert.deepEqual(errors, []);
    passed(viewport, 'GM 右键玩家菜单、离线及未分配玩家、共享角色选择、撤权与普通玩家隔离');
    await page.goto(url);
    await loaded();
    await page.addStyleTag({ content: `
      .dnd5e2.sheet.actor.character .sheet-header .document-name {
        font-size: 46px;
        letter-spacing: 2px;
        transition: all 250ms ease;
      }
      .dnd5e2.sheet.actor.character .sheet-body .tools > ul > li {
        display: flex;
        align-items: center;
        gap: 0.5rem;
      }
      .dnd5e2.sheet.actor.character .sheet-body .tools .ability { width: 30px; }
      .dnd5e2.sheet.actor.character .sheet-body .tools .name { flex: 1; }
      .dnd5e2.sheet.actor.character .sheet-body .tools .bonus { width: 20px; text-align: center; }
    ` });
    await page.evaluate(async () => {
      const abilitySaves = [['str', '力量', '+3'], ['dex', '敏捷', '+2'], ['con', '体质', '+1'],
        ['int', '智力', '−1'], ['wis', '感知', '+0'], ['cha', '魅力', '−1']];
      const itemTab = (tab, items) => `<section class="tab" data-tab="${tab}" hidden><dnd5e-inventory class="inventory-element">
        <ol class="item-list">${items.map(([id, name]) => `<li class="item" data-item-id="${id}">
          <div class="item-row" style="display:flex"><div class="item-name" style="flex:1">${name}</div>
          <div class="item-detail">原生控件</div></div></li>`).join('')}</ol></dnd5e-inventory></section>`;
      document.body.insertAdjacentHTML('beforeend', `<form id="pw-test-sheet" class="dnd5e2 sheet actor character" style="position:fixed;top:40px;left:240px;z-index:1000;width:800px;height:calc(100vh - 80px);display:flex;flex-direction:column">
        <section class="window-content" style="flex:1;min-height:0">
          <header class="sheet-header"><div class="left"><div class="document-name">测试人物</div></div><div class="right">
            <div class="level-badge">1</div><div>
              <div class="sheet-header-buttons">
                <button type="button" class="gold-button" data-action="rest" data-type="short" aria-label="短休"></button>
                <button type="button" class="gold-button" data-action="rest" data-type="long" aria-label="长休"></button>
              </div>
              <div class="xp-label">280 / 300</div><div class="xp-bar" style="--bar-percentage:93%"></div>
            </div>
          </div></header>
          <div class="sheet-body"><div class="main-content">
            <div class="sidebar"><div class="favorites">常用</div><div class="card"><div class="stats"><div class="top">
              <div class="pips" data-prop="system.attributes.exhaustion"><button type="button" data-action="togglePip" data-n="1">1</button></div>
              <div class="ac-badge">10</div>
              <div class="pips" data-prop="system.attributes.exhaustion"><button type="button" data-action="togglePip" data-n="2">2</button></div>
            </div></div><div class="death-tray open" style="display:flex">
              <div class="death-saves"><button type="button" class="death-save" data-action="roll" data-type="deathSave">死亡豁免</button></div>
              <button type="button" class="death-tab card-tab horizontal" data-action="toggleDeathTray" aria-label="切换死亡豁免"></button>
            </div></div></div>
            <div class="tab-body"><section class="tab active" data-tab="details">
              <div class="left">
                <filigree-box class="skills"><h3><i></i><span>技能</span></h3><ul>
                  <li><a class="name">奥秘</a><div class="bonus">+2</div></li>
                  <li><a class="name">察觉</a><div class="bonus">+1</div></li>
                </ul></filigree-box>
                <filigree-box class="tools"><h3><i></i><span>工具</span></h3><ul>
                  <li><div class="ability">DEX</div><a class="name">书法工具 Calligrapher's Supplies</a><div class="bonus"><span class="sign">+</span>10</div></li>
                  <li><div class="ability">CHA</div><a class="name">风笛</a><div class="bonus"><span class="sign">−</span>12</div></li>
                  <li><div class="ability">CHA</div><a class="name">鲁特琴</a><div class="bonus"><span class="sign">+</span>2</div></li>
                </ul></filigree-box>
              </div>
              <div class="right"><div class="top"><filigree-box class="saves"><h3>豁免检定</h3>
                <ul>${abilitySaves.map(([key, label, bonus]) => `<li data-ability="${key}">
                  <a class="name saving-throw full rollable" data-action="roll" data-type="ability">${label}</a>
                  <div class="bonus">${bonus}</div></li>`).join('')}<li class="concentration" data-ability="concentration">
                <a class="name saving-throw full rollable" data-action="roll" data-type="ability">专注</a><div class="bonus">+2</div></li></ul></filigree-box>
                <div class="pills-lg"><div class="pill-lg texture race" data-action="showDocument"><div class="name"><span class="title">龙裔</span><span class="subtitle">中型</span></div></div>
                  <div class="pill-lg texture background" data-action="showDocument"><div class="name"><span class="title">侍僧</span></div></div></div>
                </div><div class="pills-group">黑暗视觉 60</div></div>
            </section>
            ${itemTab('features', [['ward', '防护结界']])}
            ${itemTab('spells', [['arcane-spark', '奥术火花']])}
            ${itemTab('inventory', [['wand', '魔杖充能'], ['potion', '治疗药剂']])}
            </div>
          </div></div>
          <section class="ability-scores"><div class="rows"><div class="bottom"><div class="ability-score" data-ability="str">
            <a class="label rollable" data-action="roll">力量</a><div class="mod">+1</div><div class="score">12</div>
          </div></div></div></section>
          <nav class="tabs tabs-right"><a class="item active" aria-label="详情"> </a><a class="item" aria-label="所持物"> </a></nav>
        </section>
      </form>`);
      const sheet = document.querySelector('#pw-test-sheet');
      sheet.addEventListener('submit', event => {
        event.preventDefault();
        fixture.calls.push({ name: 'sheet.submit' });
      });
      sheet.addEventListener('change', () => fixture.calls.push({ name: 'sheet.change' }));
      sheet.querySelector('[data-action="toggleDeathTray"]').onclick = event =>
        event.currentTarget.closest('.death-tray').classList.toggle('open');
      sheet.addEventListener('click', event => {
        if (event.target.matches('.saving-throw.full[data-action="roll"]')) {
          sheet.dataset.lastSave = event.target.closest('[data-ability]').dataset.ability;
        }
      });
      const uses = { value: 2, max: 3 };
      const pool = { id: 'charges', name: '引导神力', type: 'feat', system: { uses } };
      const itemCounter = (id, name, type) => ({ id, name, type, system: { uses: { value: 1, max: 4 } } });
      const wand = itemCounter('wand', '魔杖充能', 'equipment');
      wand.system.activities = [{ activation: { type: 'action' }, consumption: { targets: [{ type: 'itemUses' }] } }];
      wand.use = () => fixture.calls.push({ name: 'item.wand' });
      const staff = itemCounter('staff', '法杖充能', 'weapon');
      const potion = itemCounter('potion', '治疗药剂', 'consumable');
      const wonder = { id: 'wonder', type: 'equipment', name: '奇物能力', system: { activities: [{
        id: 'charge', activation: { type: 'action' }, uses: { value: 2, max: 3 },
        consumption: { targets: [{ type: 'activityUses' }] }
      }] } };
      const sword = { id: 'sword', name: '长剑 Longsword, Pact Weapon', type: 'weapon',
        system: { equipped: true, activities: [{ type: 'attack', activation: { type: 'action' } }] }, use() {} };
      const reaction = { id: 'ward', name: '防护结界', type: 'feat', system: { activities: [{ activation: { type: 'reaction' },
        consumption: { targets: [{ type: 'itemUses', target: 'charges' }] } }] }, async use() {
        uses.value--;
        app.document.system.skills.prc.passive = 17;
        await app.render();
      } };
      const basicActions = [['dash', '冲刺'], ['disengage', '撤离'], ['hide', '躲藏'], ['ready', 'Ready'], ['search', 'Search']]
        .map(([key, name], index) => ({ id: 'basic-' + key, name, type: 'feat',
          flags: index < 4 ? { 'dnd5e-combat': { basicAction: key } } : {},
          system: { identifier: index === 4 ? 'dnd5e-combat-' + key : undefined, activities: [{ activation: { type: 'action' } }] } }));
      const extraFeatures = Array.from({ length: 24 }, (_, index) => ({ id: 'feature-' + index,
        name: index === 0 ? '灵巧动作' : `额外能力 ${index}`, type: 'feat',
        system: { activities: [{ activation: { type: 'bonus' } }] }, use() {} }));
      const actorUuid = 'Actor.sheet-actor';
      const spellActivityId = `${actorUuid}.Item.arcane-spark.Activity.spark`;
      const spell = { id: 'arcane-spark', name: '奥术火花', type: 'spell', system: {
        level: 0, activities: [{ id: 'spark', uuid: spellActivityId, activation: { type: 'bonus' } }]
      }, use() {} };
      const items = new Map([pool, sword, reaction, wand, staff, potion, wonder, spell, ...basicActions, ...extraFeatures]
        .map(item => [item.id, Object.assign(item, { uuid: `${actorUuid}.Item.${item.id}`, isOwner: true })]));
      const actor = { uuid: actorUuid, items, testUserPermission: () => true, system: {
        attributes: { prof: 2 }, skills: { prc: { passive: 16 } },
        resources: { focus: { label: '角色资源', value: 1, max: 2 } }, spells: { spell1: { value: 2, max: 4 } },
        favorites: [{ type: 'activity', id: spellActivityId }],
        async addFavorite(favorite) {
          const favorites = [...this.favorites, favorite];
          await new Promise(resolve => setTimeout(resolve, 15));
          this.favorites = favorites;
          fixture.calls.push({ name: 'favorite.add', favorite });
          await app.render();
        },
        async removeFavorite(id) {
          this.favorites = this.favorites.filter(favorite => favorite.id !== id);
          fixture.calls.push({ name: 'favorite.remove', id });
          await app.render();
        }
      } };
      const options = { document: actor, isEditable: true, element: sheet };
      const native = new dnd5e.applications.actor.CharacterActorSheet(options);
      await native.render();
      sheet.dataset.nativeStyled = String(getComputedStyle(sheet.querySelector('.favorites')).display === 'none');
      sheet.dataset.nativePanels = String(sheet.querySelectorAll('.pw-sheet-actions').length);
      sheet.dataset.nativeFrameVisible = String(native.initialFrameVisible);
      sheet.querySelector('.saves li[data-ability="str"] .saving-throw').addEventListener('click', () =>
        fixture.calls.push({ name: 'save.native-listener' }));
      // Simulate an add-on that checks the exact constructor name (Actor Studio).
      Hooks.on('renderActorSheetV2', sheetApp => {
        if (sheetApp.element !== sheet || !sheetApp.isEditable || sheetApp.constructor.name !== 'CharacterActorSheet') return;
        const restGroup = sheet.querySelector('.sheet-header-buttons');
        if (restGroup.querySelector('.level-up')) return;
        restGroup.insertAdjacentHTML('beforeend', '<button type="button" class="config-button gold-button level-up" aria-label="Actor Studio 升级">Actor Studio 升级</button>');
        restGroup.querySelector('.level-up').onclick = () => fixture.calls.push({ name: 'actor-studio.level-up' });
      });
      // Exercise a stricter integration that matches the original constructor by identity.
      Hooks.on('renderCharacterActorSheet', sheetApp => {
        if (sheetApp.element !== sheet || !sheetApp.isEditable) return;
        fixture.calls.push({ name: 'character-sheet.render' });
        if (sheetApp.constructor !== dnd5e.applications.actor.CharacterActorSheet) return;
        const right = sheet.querySelector('.sheet-header > .right');
        if (right.querySelector('.originate-level-up')) return;
        right.insertAdjacentHTML('beforeend', '<div><button type="button" class="originate-level-up">Originate 升级</button></div>');
        right.querySelector('.originate-level-up').onclick = () => fixture.calls.push({ name: 'originate.level-up' });
      });
      const registeredSheet = fixture.actorSheetChoices.get('player-workspace.WorkspaceCharacterSheet').cls;
      const app = new registeredSheet(options);
      fixture.workspaceSheet = app;
      const sheetBody = sheet.querySelector('.sheet-body');
      sheetBody.classList.remove('sheet-body');
      app._onRender = async () => {
        // dnd5e creates this wrapper only after inserting the native content.
        sheet.dataset.nativeTitleSize = getComputedStyle(sheet.querySelector('.document-name')).fontSize;
        sheetBody.classList.add('sheet-body');
      };
      sheet.style.width = '640px';
      await app.render({ position: { width: 800 } });
      const name = sheet.querySelector('.document-name');
      sheet.dataset.firstTitleSize = getComputedStyle(name).fontSize;
      sheet.dataset.firstTitleTransitions = String(name.getAnimations().filter(animation => animation instanceof CSSTransition).length);
    });
    const choices = await page.evaluate(() => [...fixture.actorSheetChoices].map(([id, option]) => [id, option.makeDefault,
      option.types ?? [], option.cls.prototype instanceof dnd5e.applications.actor.CharacterActorSheet]));
    assert.deepEqual(choices, [
      ['dnd5e.CharacterActorSheet', true, [], false],
      ['player-workspace.WorkspaceCharacterSheet', false, ['character'], true]
    ]);
    const sheet = page.locator('#pw-test-sheet');
    const skillStats = sheet.locator('.pw-sheet-skill-stats');
    assert.equal(await skillStats.count(), 1);
    assert.deepEqual(await skillStats.locator('div').evaluateAll(entries => entries.map(entry => [
      entry.querySelector('dt').textContent, entry.querySelector('dd').textContent
    ])), [['熟练加值', '+2'], ['被动察觉', '16']]);
    const skillStatsBounds = await skillStats.boundingBox();
    const skillsHeading = await sheet.getByRole('heading', { name: '技能', exact: true }).boundingBox();
    assert(skillStatsBounds.y + skillStatsBounds.height <= skillsHeading.y);
    assert.equal(await sheet.getAttribute('data-native-styled'), 'false');
    assert.equal(await sheet.getAttribute('data-native-panels'), '0');
    assert.equal(await sheet.getAttribute('data-native-frame-visible'), 'true');
    assert.equal(await page.evaluate(() => fixture.workspaceSheet.initialFrameVisible), false);
    assert.deepEqual(await page.evaluate(() => fixture.workspaceSheet.frameBeforePosition), { width: 640, visible: false });
    assert.equal((await sheet.boundingBox()).width, 800);
    assert.equal(await sheet.evaluate(node => node.checkVisibility({ opacityProperty: true, visibilityProperty: true })), true);
    assert.equal(await sheet.getAttribute('data-native-title-size'), '46px');
    assert.equal(await sheet.getAttribute('data-first-title-size'), '16px');
    assert.equal(await sheet.getAttribute('data-first-title-transitions'), '0');
    assert.equal(await sheet.locator('.document-name').evaluate(node => getComputedStyle(node).transitionDuration), '0.25s');
    assert.equal((await calls('character-sheet.render')).length, 1);
    const sheetHeader = sheet.locator('.sheet-header');
    const xp = await sheetHeader.locator('.xp-bar').boundingBox();
    const shortRest = await sheetHeader.getByRole('button', { name: '短休' }).boundingBox();
    const longRest = await sheetHeader.getByRole('button', { name: '长休' }).boundingBox();
    const nativeLevelUp = sheetHeader.getByRole('button', { name: '升级', exact: true });
    const studioLevelUp = sheetHeader.getByRole('button', { name: 'Actor Studio 升级', exact: true });
    const originateLevelUp = sheetHeader.getByRole('button', { name: 'Originate 升级', exact: true });
    assert(xp.width > 0 && xp.x + xp.width <= shortRest.x);
    assert(shortRest.x + shortRest.width <= longRest.x);
    assert.equal(await nativeLevelUp.count(), 0);
    assert(longRest.x + longRest.width <= (await studioLevelUp.boundingBox()).x);
    assert.equal(await studioLevelUp.evaluate(node => getComputedStyle(node, '::after').content), 'none');
    await studioLevelUp.click();
    assert(await originateLevelUp.isVisible());
    await originateLevelUp.click();
    assert.equal((await calls('actor-studio.level-up')).length, 1);
    assert.equal((await calls('originate.level-up')).length, 1);
    assert.equal(await page.evaluate(() => Object.getPrototypeOf(fixture.workspaceSheet)
      === dnd5e.applications.actor.CharacterActorSheet.prototype), true);
    const sheetTabs = sheet.locator('nav');
    const firstLabel = await sheetTabs.locator('.item').first().boundingBox();
    const secondLabel = await sheetTabs.locator('.item').last().boundingBox();
    assert.equal(firstLabel.y, secondLabel.y);
    assert(secondLabel.x >= firstLabel.x + firstLabel.width);
    assert.equal(await sheetTabs.evaluate(node => node.offsetWidth), 0);
    assert.equal(await sheet.locator('.pw-sheet-pool').count(), 1);
    await sheet.getByRole('img', { name: '1环 2/4' }).waitFor();
    assert.equal(await sheet.locator('.pw-sheet-orb.available').count(), 2);
    assert.equal(await sheet.locator('.ability-scores .saving-throw').count(), 0);
    assert.deepEqual(await sheet.locator('.pw-sheet-exhaustion button').evaluateAll(nodes => nodes.map(node => node.dataset.n)), ['1', '2']);
    assert(await sheet.locator('.stats .pips').first().isHidden());
    const actionPane = sheet.locator('.pw-sheet-actions');
    const actionSearch = actionPane.getByRole('searchbox', { name: '搜索行动与施法名称' });
    const actionNames = actionPane.locator('.pw-sheet-action-name');
    const actionSearchIcon = actionPane.locator('.pw-sheet-action-search-field > .fa-magnifying-glass');
    assert.equal(await actionSearchIcon.getAttribute('aria-hidden'), 'true');
    assert(await actionSearchIcon.isVisible());
    assert(await actionSearch.evaluate(node => {
      const input = node.getBoundingClientRect();
      const icon = node.previousElementSibling.getBoundingClientRect();
      return icon.left > input.left && icon.right < input.left + parseFloat(getComputedStyle(node).paddingInlineStart)
        && Math.abs(icon.top + icon.height / 2 - input.top - input.height / 2) < 1;
    }));
    await actionSearch.fill(' ＰＡＣＴ   长剑 long ');
    assert.deepEqual(await actionNames.allTextContents(), ['长剑 Longsword, Pact Weapon']);
    await actionSearch.press('Enter');
    await actionSearch.dispatchEvent('change', { bubbles: true });
    assert.equal((await calls('sheet.submit')).length, 0);
    assert.equal((await calls('sheet.change')).length, 0);
    await actionPane.getByRole('button', { name: '反应', exact: true }).click();
    assert(await actionPane.getByText('未找到匹配的名称', { exact: true }).isVisible());
    await actionSearch.fill('护结');
    assert.deepEqual(await actionNames.allTextContents(), ['防护结界']);
    await actionSearch.fill('反应');
    assert.equal(await actionNames.count(), 0);
    await actionSearch.clear();
    assert.deepEqual(await actionNames.allTextContents(), ['防护结界']);
    await actionPane.getByRole('button', { name: '全部', exact: true }).click();
    const sheetFilter = name => actionPane.getByRole('button', { name, exact: true });
    const selectedFilters = () => actionPane.locator('.pw-sheet-action-filters button[aria-pressed="true"]').allTextContents();
    const selectSheetTab = tab => sheet.evaluate((node, selected) => {
      for (const panel of node.querySelectorAll('.tab-body > .tab')) {
        panel.hidden = panel.dataset.tab !== selected;
        panel.classList.toggle('active', !panel.hidden);
      }
    }, tab);
    const bookmark = id => sheet.locator(`.item[data-item-id="${id}"] .pw-sheet-item-favorite`);
    const bookmarkState = (id, pressed) => wait(`#pw-test-sheet .item[data-item-id="${id}"] .pw-sheet-item-favorite`, 'aria-pressed', pressed);
    assert.deepEqual(await selectedFilters(), ['全部']);
    await sheetFilter('收藏').click();
    assert.deepEqual(await actionNames.allTextContents(), ['奥术火花']);
    await sheetFilter('反应').click();
    assert.equal(await actionNames.count(), 0);
    await sheetFilter('反应').click();
    await sheetFilter('收藏').click();
    assert.deepEqual(await selectedFilters(), ['全部']);
    await sheetFilter('收藏').click();

    for (const [tab, id] of [['features', 'ward'], ['spells', 'arcane-spark']]) {
      await selectSheetTab(tab);
      assert.equal(await bookmark(id).getAttribute('aria-pressed'), 'false');
      assert(await bookmark(id).evaluate(node => node.previousElementSibling.matches('.item-name')));
      await bookmark(id).click();
      await bookmarkState(id, true);
    }
    await selectSheetTab('inventory');
    await sheet.evaluate(node => {
      for (const id of ['wand', 'potion']) node.querySelector(`[data-item-id="${id}"] .pw-sheet-item-favorite`).click();
    });
    await bookmarkState('wand', true);
    await bookmarkState('potion', true);
    assert.deepEqual((await calls('favorite.add')).map(call => call.favorite), ['ward', 'arcane-spark', 'wand', 'potion']
      .map(id => ({ type: 'item', id: `.Item.${id}` })));
    assert.equal(await sheet.locator('.pw-sheet-item-favorite').count(), 4);

    await selectSheetTab('details');
    assert.deepEqual(await selectedFilters(), ['收藏']);
    assert.deepEqual(await actionNames.allTextContents(), ['奥术火花', '防护结界', '魔杖充能']);
    await sheetFilter('动作').click();
    assert.deepEqual(await actionNames.allTextContents(), ['魔杖充能']);
    await sheetFilter('附赠').click();
    assert.deepEqual(await actionNames.allTextContents(), ['奥术火花', '魔杖充能']);
    await sheetFilter('反应').click();
    assert.deepEqual(await selectedFilters(), ['动作', '附赠', '反应', '收藏']);
    await actionSearch.fill('结界');
    assert.deepEqual(await actionNames.allTextContents(), ['防护结界']);
    await selectSheetTab('features');
    await bookmark('ward').click();
    await bookmarkState('ward', false);
    assert.deepEqual((await calls('favorite.remove')).map(call => call.id), ['.Item.ward']);
    await selectSheetTab('details');
    assert.equal(await actionNames.count(), 0);
    await sheetFilter('全部').click();
    assert.deepEqual(await selectedFilters(), ['全部']);
    assert.deepEqual(await actionNames.allTextContents(), ['防护结界']);
    await actionSearch.clear();
    const concentrationPanel = sheet.locator('.pw-sheet-detail-column > filigree-box.saves');
    const saveRows = concentrationPanel.locator('li[data-ability]');
    assert.deepEqual(await saveRows.evaluateAll(nodes => nodes.map(node => node.dataset.ability)),
      ['str', 'dex', 'con', 'int', 'wis', 'cha', 'concentration']);
    assert.equal(await sheet.locator('.saves').count(), 1);
    for (const row of await saveRows.all()) {
      const save = row.locator('.saving-throw');
      assert.equal(await save.getAttribute('data-type'), 'ability');
      await save.click();
      assert.equal(await sheet.getAttribute('data-last-save'), await row.getAttribute('data-ability'));
    }
    assert.equal((await calls('save.native-listener')).length, 1);
    const concentrationSave = concentrationPanel.getByText('专注', { exact: true });
    assert(await concentrationPanel.getByRole('heading', { name: '豁免检定' }).isVisible());
    assert(await concentrationSave.isVisible());
    assert.equal(await concentrationSave.evaluate(node => getComputedStyle(node).textAlign), 'start');
    const sectionStyle = await sheet.locator('.tab[data-tab="details"]').evaluate(pane =>
      ['.skills', '.tools', '.saves', '.pw-sheet-actions'].map(selector => {
        const section = pane.querySelector(selector);
        const heading = section.querySelector('h3');
        const row = section.querySelector('li');
        const style = getComputedStyle(heading);
        const item = getComputedStyle(row);
        const name = getComputedStyle(row.querySelector('.name, .pw-sheet-action-name'));
        return [style.fontFamily, style.fontSize, style.fontWeight, style.color, style.paddingInlineStart,
          item.paddingBlockStart, item.paddingInlineStart, item.borderTopStyle, item.borderTopWidth,
          item.borderTopColor, name.fontFamily, name.fontSize, name.fontWeight];
      }));
    assert.deepEqual(sectionStyle[0].slice(1, 3), ['14px', '600']);
    assert.deepEqual(sectionStyle[0].slice(5, 9), ['6px', '3px', 'solid', '1px']);
    for (const style of sectionStyle.slice(1)) assert.deepEqual(style, sectionStyle[0]);
    const toolBonuses = await sheet.locator('.tools li').evaluateAll(rows => rows.map(row => {
      const bonus = row.querySelector('.bonus');
      const range = document.createRange();
      range.selectNodeContents(bonus);
      const textRects = [...range.getClientRects()];
      const name = row.querySelector('.name').getBoundingClientRect();
      const box = bonus.getBoundingClientRect();
      return {
        value: bonus.textContent,
        singleLine: textRects.every(rect => Math.abs(rect.top - textRects[0].top) < 1),
        fits: textRects.every(rect => rect.left >= box.left - 1 && rect.right <= box.right + 1)
          && name.right <= box.left,
        right: Math.max(...textRects.map(rect => rect.right))
      };
    }));
    assert.deepEqual(toolBonuses.map(({ value }) => value), ['+10', '−12', '+2']);
    assert(toolBonuses.every(bonus => bonus.singleLine && bonus.fits
      && Math.abs(bonus.right - toolBonuses[0].right) < 1), JSON.stringify(toolBonuses));
    const concentrationBox = await concentrationPanel.boundingBox();
    const actionHeading = await actionPane.getByRole('heading', { name: '行动与施法' }).boundingBox();
    assert(concentrationBox.y + concentrationBox.height <= actionHeading.y);
    assert.equal(await concentrationSave.getAttribute('data-type'), 'ability');
    await concentrationSave.click();
    assert.equal(await sheet.getAttribute('data-last-save'), 'concentration');
    const resources = sheet.locator('.pw-sheet-resources');
    assert(await sheet.locator('.favorites').isHidden());
    assert.match(await actionPane.innerText(), /灵巧动作/);
    assert.doesNotMatch(await actionPane.innerText(), /冲刺|撤离|躲藏|Ready|Search/);
    const originName = sheet.locator('.pill-lg.race');
    assert.deepEqual(await sheet.locator('.pills-lg').evaluate(node => {
      const style = getComputedStyle(node);
      return [style.borderTopWidth, style.backgroundColor];
    }), ['0px', 'rgba(0, 0, 0, 0)']);
    assert.equal(await originName.evaluate(node => getComputedStyle(node, '::before').content), '"种族"');
    assert.match(await originName.evaluate(node => getComputedStyle(node.querySelector('.subtitle'), '::before').content), /体形/);
    assert.equal(await originName.getAttribute('data-action'), 'showDocument');
    const actionList = actionPane.locator('.pw-sheet-action-list');
    assert(await actionList.evaluate(node => node.clientHeight > 400 && node.clientHeight === node.scrollHeight && getComputedStyle(node).overflowY === 'visible'));
    await actionList.locator('li').last().scrollIntoViewIfNeeded();
    assert(await sheet.locator('.window-content').evaluate(node => node.scrollTop > 0));
    await sheet.locator('.window-content').evaluate(node => { node.scrollTop = 0; });
    assert.match(await resources.innerText(), /引导神力\s*2\/3/);
    assert.match(await resources.innerText(), /角色资源\s*1\/2/);
    assert.doesNotMatch(await resources.innerText(), /魔杖充能|法杖充能|治疗药剂|奇物能力/);
    assert.equal(await resources.locator('.pw-sheet-charges .available').count(), 3);
    await actionPane.getByRole('button', { name: '使用 魔杖充能', exact: true }).click();
    assert.equal((await calls('item.wand')).length, 1);
    const columns = await sheet.locator('.tab[data-tab="details"]').evaluate(element => {
      const bounds = selector => element.querySelector(selector).getBoundingClientRect();
      return [bounds('.pills-lg').bottom <= bounds('.skills').top,
        bounds('.tools').bottom <= bounds('.pw-sheet-traits').top,
        bounds('.skills').right <= bounds('.pw-sheet-actions').left];
    });
    assert.deepEqual(columns, [true, true, true]);
    const deathSave = sheet.locator('.death-saves .death-save');
    assert.equal(await deathSave.getAttribute('data-type'), 'deathSave');
    const deathToggle = sheet.getByRole('button', { name: '切换死亡豁免' });
    const deathLayout = () => sheet.evaluate(node => ['.death-tab', '.pw-sheet-resources', 'nav.tabs'].map(selector => {
      const { x, y, width, height } = node.querySelector(selector).getBoundingClientRect();
      return [x, y, width, height];
    }));
    await deathToggle.scrollIntoViewIfNeeded();
    const openDeathLayout = await deathLayout();
    await deathToggle.click();
    assert(await deathSave.isHidden());
    assert.deepEqual(await deathLayout(), openDeathLayout, 'Closing death saves must not move the toggle or nearby content');
    await deathToggle.click();
    assert(await deathSave.isVisible());
    assert.deepEqual(await deathLayout(), openDeathLayout, 'Opening death saves must not move the toggle or nearby content');
    assert.equal(await sheet.locator('.death-tray').evaluate(node => getComputedStyle(node).transitionProperty), 'none');
    await actionPane.getByRole('button', { name: '反应', exact: true }).click();
    assert(await actionPane.getByRole('button', { name: '攻击 长剑' }).isHidden());
    await actionSearch.fill('护结');
    await actionPane.getByRole('button', { name: '使用 防护结界' }).click();
    await resources.getByText('1/3', { exact: true }).waitFor();
    assert.equal(await actionSearch.inputValue(), '护结');
    assert.deepEqual(await actionNames.allTextContents(), ['防护结界']);
    assert.equal(await skillStats.count(), 1);
    assert.equal(await skillStats.locator('dd').last().textContent(), '17');
    assert.equal(await concentrationSave.count(), 1);
    assert.equal(await actionPane.getByRole('button', { name: '反应', exact: true }).getAttribute('aria-pressed'), 'true');
    const sheetLifecycle = await sheet.evaluate(async node => {
      const app = fixture.workspaceSheet;
      await app.close({ animate: true, closeKey: true });
      const detached = !node.isConnected;
      node.style.width = '640px';
      node.querySelector('.sheet-body').classList.remove('sheet-body');
      await app.render({ position: { width: 800 } });
      return {
        detached, closeOptions: app.lastCloseOptions, beforePosition: app.frameBeforePosition,
        reopenedWidth: node.getBoundingClientRect().width,
        reopenedVisible: node.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
        reopenedTitleSize: getComputedStyle(node.querySelector('.document-name')).fontSize
      };
    });
    assert.deepEqual(sheetLifecycle, {
      detached: true, closeOptions: { animate: false, closeKey: true },
      beforePosition: { width: 640, visible: false }, reopenedWidth: 800, reopenedVisible: true, reopenedTitleSize: '16px'
    });
    assert(await actionSearchIcon.isVisible());
    assert.equal(await actionSearch.inputValue(), '护结');
    await sheet.evaluate(async () => {
      const actor = { system: { spells: { spell1: { value: 2, max: 4 } } }, testUserPermission: () => false };
      Object.assign(fixture.workspaceSheet, { document: actor, isEditable: false });
      await fixture.workspaceSheet.render();
    });
    assert.equal(await sheet.locator('.pw-sheet-glance').count(), 0);
    assert.equal(await actionPane.count(), 0);
    assert.equal(await resources.count(), 0);
    assert.equal(await sheet.locator('.pw-sheet-item-favorite').count(), 0);
    assert.equal(await skillStats.count(), 0);
    assert.equal(await nativeLevelUp.count(), 0);
    await sheet.evaluate(async node => {
      node.querySelector('.sheet-header-buttons').remove();
      fixture.workspaceSheet.isEditable = true;
      await fixture.workspaceSheet.render();
    });
    assert.equal(await nativeLevelUp.count(), 0);
    assert(await studioLevelUp.isVisible());
    assert(await originateLevelUp.isVisible());
    await sheet.evaluate(node => node.remove());
    passed(viewport, '人物卡开关与死亡豁免面板稳定性、行动名称搜索、资源、原生豁免、模组升级入口及权限');
    const activeHostChrome = await hostChrome();
    const panelBorder = () => page.locator('#sidebar-content').evaluate(panel => {
      const style = getComputedStyle(panel);
      const { top, right, bottom } = panel.getBoundingClientRect();
      return {
        border: [style.borderBottomWidth, style.borderBottomStyle, style.borderBottomColor, style.borderBottomRightRadius],
        rightBorder: style.borderRightWidth,
        gaps: [top, innerWidth - right, innerHeight - bottom]
      };
    });
    const chatBorder = await panelBorder();
    assert.deepEqual(chatBorder.border, ['1px', 'solid', 'rgba(229, 217, 191, 0.12)', '12px']);
    assert.equal(chatBorder.rightBorder, '1px');
    assert.deepEqual(chatBorder.gaps, [16, 16, 16]);
    const tokenTip = page.locator('.pw-token-hover[role="tooltip"]');
    const mageToken = page.locator('[data-token="mage-token"]');
    const guardToken = page.locator('[data-token="guard-token"]');
    await mageToken.hover();
    await tokenTip.getByText('生命 86/104 · 护甲 18').waitFor();
    const tokenBox = await mageToken.boundingBox();
    const tipBox = await tokenTip.boundingBox();
    assert.equal(await tokenTip.evaluate(node => getComputedStyle(node).pointerEvents), 'none');
    assert(Math.abs(tokenBox.x + tokenBox.width / 2 - tipBox.x - tipBox.width / 2) < 1);
    assert(Math.abs(tokenBox.y - tipBox.y - tipBox.height - 8) < 1);
    if (width === 1280) await page.screenshot({
      path: resolve(artifactDir, 'workspace-token-hover-1280x720.png'),
      clip: { x: Math.floor(tipBox.x - 14), y: Math.floor(tipBox.y - 14),
        width: Math.ceil(tipBox.width + 28), height: Math.ceil(tokenBox.y + tokenBox.height - tipBox.y + 36) },
      animations: 'disabled'
    });
    await page.evaluate(() => {
      fixture.mage.system.attributes.hp.value = 79;
      fixture.emit('updateActor', fixture.mage);
      canvas.clientCoordinatesFromCanvas = ({ x, y }) => ({ x: x + 32, y });
      fixture.emit('canvasPan', canvas);
    });
    await tokenTip.getByText('生命 79/104 · 护甲 18').waitFor();
    assert(Math.abs((await tokenTip.boundingBox()).x - tipBox.x - 32) < 1);
    await page.evaluate(() => {
      fixture.mage.system.attributes.hp.value = 86;
      fixture.emit('updateActor', fixture.mage);
      canvas.clientCoordinatesFromCanvas = point => point;
    });
    await guardToken.hover();
    await tokenTip.waitFor({ state: 'detached' });
    await page.evaluate(() => { game.user.isGM = true; });
    await page.mouse.move(width / 2, 139);
    await guardToken.hover();
    await tokenTip.getByText('中庭石卫').waitFor();
    await page.evaluate(() => {
      game.user.isGM = false;
      fixture.emit('updateUser', game.user);
    });
    await tokenTip.waitFor({ state: 'detached' });
    await mageToken.hover();
    await tokenTip.waitFor();
    await page.mouse.move(width / 2, 139);
    await tokenTip.waitFor({ state: 'detached' });
    passed(viewport, 'Token 悬停显示名称、HP 与 AC，随画布和血量更新，权限变化及移出后清除');
    const mapIcon = async (button, svg) => assert(await button.evaluate((node, file) => {
      const style = getComputedStyle(node, '::before');
      return style.content === '""' && style.maskImage.includes('/icons/' + file + '.svg')
        && style.width === '14px' && style.height === '14px'
        && style.backgroundColor === getComputedStyle(node).color
        && [...node.querySelectorAll('i, svg')].every(glyph => getComputedStyle(glyph).display === 'none');
    }, svg), 'Expected one Lucide glyph: ' + svg);
    await mapIcon(page.locator('#scene-controls [data-control="tokens"]'), 'move');
    await mapIcon(page.locator('#scene-controls [data-control="tiles"]'), 'layers');
    await mapIcon(page.locator('#scene-controls [data-tool="ruler"]'), 'ruler');
    const targetTool = page.locator('#scene-controls [data-tool="target"]');
    await mapIcon(targetTool, 'crosshair');
    assert.equal(await targetTool.evaluate(node => getComputedStyle(node).borderTopColor), 'rgba(0, 0, 0, 0)');
    await targetTool.click();
    assert.equal(await targetTool.getAttribute('aria-pressed'), 'true');
    assert.match(await targetTool.evaluate(node => getComputedStyle(node).backgroundImage), /linear-gradient/);
    assert.equal((await calls('scene.tool')).at(-1).tool, 'target');
    assert.equal(await page.locator('#scene-controls').evaluate(node => getComputedStyle(node).opacity), '1');
    await mapIcon(page.locator('#left-toggle'), 'panel-left-open');
    assert.equal(await page.evaluate(() => game.system.version), systemVersion);
    await count(2);
    assert.equal(await tile('rapier').getAttribute('title'), null);
    await tile('rapier').hover();
    assert.match(await tooltip.innerText(), /^精锻细剑\s*动作\s*轻巧的单手刺击武器/);
    assert.doesNotMatch(await tooltip.innerText(), /只有 GM 可见/);
    assert(await hud.locator('.pw-paginator').isHidden());
    await page.mouse.move(width / 2, 110);
    await tooltip.waitFor({ state: 'detached' });
    assert.equal(await hud.locator('.pw-tab .pw-tab-title').count(), 1);
    assert.equal(await page.locator('#hotbar').evaluate(node => getComputedStyle(node).visibility), 'hidden');
    const party = page.getByRole('region', { name: '组队 HUD' });
    const partyDrag = party.getByRole('button', { name: '移动组队 HUD（方向键移动，Home 复位）' });
    const partyIsClear = node => {
      const a = node.getBoundingClientRect();
      return !node.hidden && ![...document.querySelectorAll('#scene-controls, .pw-scene-bar button, #scene-navigation .scene, #scene-navigation-expand, #sidebar, .pw-dock, .pw-popup, .pw-initiative-bar')].some(chrome => {
        if (!chrome.getClientRects().length || getComputedStyle(chrome).visibility === 'hidden') return false;
        const b = chrome.getBoundingClientRect();
        return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      });
    };
    const partyOverlap = async target => !await target.evaluate(partyIsClear);
    await party.waitFor();
    const startParty = await party.boundingBox();
    const toolsBox = await page.locator('#scene-controls').boundingBox();
    const sceneBar = page.getByRole('navigation', { name: '场景导航' });
    assert(await page.locator('#scene-navigation').isHidden());
    assert.equal((await sceneBar.boundingBox()).x, 16);
    assert(startParty.y >= toolsBox.y + toolsBox.height);
    assert.equal(startParty.width, 248);
    assert.equal(await partyOverlap(party), false);
    const chatHeader = await page.getByRole('heading', { name: '聊天信息' }).boundingBox();
    const chatAdmin = await page.locator('#chat-controls .control-buttons').boundingBox();
    const chatModes = await page.locator('#message-modes').boundingBox();
    const messages = await page.locator('#chat .chat-scroll').boundingBox();
    const editor = page.locator('#chat-message > .editor-container');
    const chatHint = () => editor.evaluate(node => getComputedStyle(node, '::after').content);
    const checkChatHint = async () => {
      assert.match(await chatHint(), /发言或输入 \/r 1d20\+7/);
      assert.deepEqual(await editor.evaluate(node => {
        const hint = getComputedStyle(node, '::after');
        return [hint.alignContent, hint.justifyContent, hint.paddingTop, hint.paddingLeft];
      }), ['start', 'start', '8px', '8px']);
    };
    const composer = await page.locator('#chat-message').boundingBox();
    const toggle = await page.locator('#right-toggle').boundingBox();
    const sidebar = await page.locator('#sidebar').boundingBox();
    assert(await page.locator('#scene-controls > menu').evaluateAll(menus =>
      menus.every(menu => menu.scrollHeight <= menu.clientHeight)));
    assert(toggle.y + toggle.height > sidebar.y + sidebar.height - 12);
    assert.equal(sidebar.y, 16);
    assert.equal(sidebar.x + sidebar.width, width - 16);
    assert(chatHeader.y - sidebar.y < 20);
    assert(chatAdmin.y + chatAdmin.height <= messages.y);
    assert(chatModes.y >= messages.y + messages.height);
    assert(composer.y > chatModes.y + chatModes.height);
    assert(composer.height >= 164);
    assert.equal((await editor.boundingBox()).height, 128);
    await checkChatHint();
    const railStyle = await page.locator('#sidebar-tabs').evaluate(node => ({
      opacity: getComputedStyle(node).opacity, background: getComputedStyle(node).backgroundColor
    }));
    assert.deepEqual(railStyle, { opacity: '1', background: 'rgb(18, 17, 14)' });
    const chatClip = await page.locator('#chat .chat-scroll').evaluate(node => {
      const box = node.getBoundingClientRect();
      const message = document.createElement('div');
      Object.assign(message.style, { position: 'fixed', top: '-24px', left: '0', width: '90px', height: '1200px', zIndex: '9999', pointerEvents: 'auto' });
      node.append(message);
      const headerHit = document.elementFromPoint(box.left + 10, box.top - 4);
      node.scrollTop = node.scrollHeight;
      const scrolls = node.scrollTop > 0;
      message.remove();
      node.scrollTop = 0;
      return { containsMessages: getComputedStyle(node).contain, titleClear: !node.contains(headerHit), scrolls };
    });
    assert.deepEqual(chatClip, { containsMessages: 'paint', titleClear: true, scrolls: true });
    const masked = (target, file) => target.evaluate((node, file) =>
      getComputedStyle(node, '::before').maskImage.includes('/icons/' + file + '.svg'), file);
    assert(await masked(page.locator('#sidebar-tabs [data-tab="chat"]'), 'message-square'));
    assert(await masked(page.locator('#sidebar-tabs [data-tab="combat"]'), 'swords'));
    assert(await masked(page.getByRole('button', { name: '弹出聊天窗口' }), 'external-link'));
    assert(await masked(page.getByRole('button', { name: '发送消息' }), 'send'));
    assert.match(await page.getByRole('button', { name: '发送消息' })
      .evaluate(node => getComputedStyle(node).backgroundImage), /linear-gradient/);
    assert(await masked(page.getByRole('button', { name: '清空聊天' }), 'trash-2'));
    assert.match(await page.locator('.message-content').first().evaluate(node => getComputedStyle(node).fontFamily), /PW Noto Serif SC/);
    assert.match(await page.locator('.message-metadata').first().evaluate(node => getComputedStyle(node).fontFamily), /PW Inter/);
    assert.match(await page.locator('.dice-total').first().evaluate(node => getComputedStyle(node).fontFamily), /PW Cinzel/);
    assert.equal(await editor.evaluate(node => getComputedStyle(node).backgroundColor), 'rgb(18, 17, 14)');
    assert.equal(await page.locator('.chat-message.whisper').evaluate(node => getComputedStyle(node).backgroundColor), 'rgb(24, 22, 19)');
    await page.getByRole('button', { name: '主持人掷骰' }).click();
    assert.equal(await page.getByRole('button', { name: '主持人掷骰' }).getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#message-modes button').count(), 5);
    const format = page.getByRole('button', { name: '格式', exact: true });
    assert(await format.isVisible());
    assert(await masked(page.getByRole('button', { name: '插入图片' }), 'image'));
    assert(await masked(page.getByRole('button', { name: '源代码' }), 'code'));
    await page.getByRole('button', { name: '导出聊天' }).click();
    assert.equal((await calls('chat.control')).at(-1).action, 'exportLog');
    await page.getByRole('button', { name: '弹出聊天窗口' }).click();
    assert.equal((await calls('chat.popout')).length, 1);
    await page.locator('.pw-chat-sheet').click();
    assert.equal((await calls('actor.sheet')).at(-1).actor, 'mage');
    assert.equal(await page.getByRole('group', { name: '快捷掷骰' }).getByRole('button').count(), 6);
    await page.getByRole('button', { name: 'D12', exact: true }).click();
    assert.deepEqual((await calls('chat.processMessage')).at(-1),
      { name: 'chat.processMessage', content: '/r 1d12', mode: 'gm' });
    const input = page.getByRole('textbox', { name: '模拟聊天输入' });
    await input.fill('聊天输入回归');
    assert.equal(await chatHint(), 'none');
    assert(await format.isVisible());
    await page.getByRole('button', { name: '发送消息' }).click();
    assert.deepEqual((await calls('chat.processMessage')).at(-1),
      { name: 'chat.processMessage', content: '聊天输入回归', mode: 'gm' });
    assert.equal(await input.textContent(), '');
    await page.getByRole('button', { name: '公开掷骰' }).click();
    assert(await format.isVisible());
    assert.equal(await dock.locator('[data-focus="pin"], [data-focus="more"]').count(), 0);
    assert(await masked(key('search'), 'search'));
    assert(await masked(key('group-mode'), 'layers'));
    assert.equal(await key('search').evaluate(node => node.previousElementSibling?.dataset.focus), 'group-mode');
    const hero = await dock.locator('.pw-identity').evaluate(node => {
      const box = selector => node.querySelector(selector).getBoundingClientRect();
      return { portrait: box('.pw-portrait-button').width,
        inLine: Math.abs(box('.pw-actor-name').bottom - box('.pw-hp-num').bottom) < 10,
        armorLeft: box('.pw-ac').left < box('.pw-economy').left,
        movementRight: box('.pw-move').left >= box('.pw-economy').right };
    });
    assert.deepEqual(hero, { portrait: 48, inLine: true, armorLeft: true, movementRight: true });
    const frame = await key('portrait').evaluate(node => {
      const style = getComputedStyle(node);
      return [style.borderTopWidth, style.borderTopStyle, style.borderTopColor, style.boxShadow];
    });
    assert.deepEqual(frame.slice(0, 3), ['2px', 'solid', 'rgb(67, 138, 196)']);
    assert.match(frame[3], /3\.5px/);
    assert.equal(await dock.locator('.pw-badges, [data-focus="more-status"]').count(), 0);
    const tileArt = await tile('rapier').locator('.pw-art').boundingBox();
    assert.deepEqual([tileArt.width, tileArt.height], [40, 40]);
    assert.equal((await key('short-rest').boundingBox()).height, 26);
    assert(await masked(key('short-rest'), 'flame'));
    assert(await key('end-turn').isVisible());
    assert(await quickButtonsFit(page));
    const { font: restFont, ...restStyle } = await key('short-rest').evaluate(node => {
      const style = getComputedStyle(node);
      const group = node.parentElement;
      const lane = node.closest('.pw-dock').querySelector('.pw-lane').getBoundingClientRect();
      const box = group.getBoundingClientRect();
      return {
        font: style.fontFamily, size: style.fontSize, weight: style.fontWeight,
        gap: getComputedStyle(group).gap, bottomAligned: box.top > lane.top && lane.bottom - box.bottom === 11
      };
    });
    assert.match(restFont, /PW Noto Serif SC/);
    assert.deepEqual(restStyle, { size: '11.5px', weight: '400', gap: '3px 6px', bottomAligned: true });
    assert.equal(await page.locator('#players').evaluate(node => getComputedStyle(node).visibility), 'hidden');
    assert.equal(await party.locator('.pw-party-unit').count(), 2);
    assert.equal(await party.locator('[data-actor="familiar"]').count(), 0);
    assert.equal(await party.locator('[data-actor="ally"]').evaluate(node => node.tagName), 'DIV');
    assert.equal(await party.locator('[data-actor="hidden"]').count(), 0);
    assert.equal(await party.locator('[data-actor="mage"] .pw-party-slot').count(), 10);
    const caster = party.locator('[data-actor="mage"]');
    const ring = target => target.locator('.pw-party-face img').evaluate(node => getComputedStyle(node).borderTopColor);
    assert.equal(await ring(caster), 'rgb(67, 138, 196)');
    const allyRow = party.locator('[data-actor="ally"]');
    assert.equal(await ring(allyRow), 'rgb(105, 148, 115)');
    assert(await allyRow.locator('.pw-party-hp.pw-party-wounded').isVisible());
    const slots = await caster.locator('.pw-party-slots').first().getAttribute('title');
    assert.match(slots, /1环 2\/4.*9环 1\/1/);
    assert.match(await caster.locator('.pw-party-pact-slots').getAttribute('title'), /契约5环 1\/2/);
    const face = await caster.locator('.pw-party-face').boundingBox();
    const ac = await caster.locator('.pw-party-ac').boundingBox();
    assert.deepEqual([face.width, face.height, ac.x + ac.width - face.x - face.width,
      ac.y + ac.height - face.y - face.height, ac.height], [42, 42, 4, 3, 15]);
    assert.equal((await caster.locator('.pw-party-hp').boundingBox()).height, 5);
    assert.equal((await caster.locator('.pw-party-slot').first().boundingBox()).width, 14);
    assert.equal((await caster.locator('.pw-party-effect').first().boundingBox()).width, 17);
    const statusTip = page.locator('.pw-status-preview');
    await caster.locator('.pw-party-effect').first().hover();
    assert.match(await statusTip.innerText(), /防护结界.*2 轮[\s\S]*抵挡伤害/);
    assert.doesNotMatch(await statusTip.innerText(), /秘密/);
    if (width === 1280) await page.screenshot({path:resolve(artifactDir,'party-preview.png')});
    await page.mouse.move(width/2,110);
    await statusTip.waitFor({state:'detached'});
    assert.match(await party.locator('.pw-party-effect').first().getAttribute('aria-label'), /防护结界.*2 轮/);
    assert.equal(await party.locator('[data-actor="ally"] .pw-party-debuff').getAttribute('aria-label'), '中毒 · 1 轮');
    await page.evaluate(() => {
      const ally = fixture.tokens.find(entry => entry.id === 'ally-token');
      ally.actor = { ...fixture.ally, name: '场景盟友' };
      ally.visible = false;
      fixture.emit('refreshToken', ally, { refreshVisibility: true });
    });
    await allyRow.getByText('巡林盟友', { exact: true }).waitFor();
    await page.evaluate(() => {
      const ally = fixture.tokens.find(entry => entry.id === 'ally-token');
      ally.visible = true;
      fixture.emit('refreshToken', ally, { refreshVisibility: true });
    });
    await allyRow.getByText('场景盟友', { exact: true }).waitFor();
    await page.evaluate(() => {
      const ally = fixture.tokens.find(entry => entry.id === 'ally-token');
      ally.actor = fixture.ally;
      ally.document.hidden = true;
      fixture.emit('updateToken', ally.document);
    });
    await allyRow.waitFor({ state: 'detached' });
    await page.evaluate(() => {
      game.user.isGM = true;
      fixture.emit('updateUser', game.user, { role: 4 });
    });
    await allyRow.waitFor();
    await page.evaluate(() => {
      const ally = fixture.tokens.find(entry => entry.id === 'ally-token');
      canvas.tokens.placeables = canvas.tokens.placeables.filter(entry => entry !== ally);
      fixture.emit('deleteToken', ally.document);
    });
    await allyRow.waitFor({ state: 'detached' });
    await page.evaluate(() => {
      const ally = fixture.tokens.find(entry => entry.id === 'ally-token');
      game.user.isGM = false;
      fixture.emit('updateUser', game.user, { role: 1 });
      ally.document.hidden = false;
      canvas.tokens.placeables.push(ally);
      fixture.emit('createToken', ally.document);
    });
    await allyRow.waitFor();
    await page.evaluate(async () => {
      const ally = fixture.tokens.find(entry => entry.id === 'ally-token');
      ally.document.parent = canvas.scene;
      await game.scenes.get('undercrypt').view();
    });
    await allyRow.waitFor({ state: 'detached' });
    await page.evaluate(async () => {
      await game.scenes.get('fixture').view({ level: game.scenes.get('fixture').levels?.get?.('1f') ?? '1f' });
      delete fixture.tokens.find(entry => entry.id === 'ally-token').document.parent;
    });
    await allyRow.waitFor();
    await page.evaluate(() => {
      const guest = { id: 'fixture-unassigned', name: '新加入的玩家', isGM: false, active: true };
      game.users.push(guest);
      for (const id of ['fixture-ally', 'fixture-gm']) {
        const user = game.users.find(entry => entry.id === id);
        user.active = false;
        fixture.emit('userConnected', user, false);
      }
      fixture.emit('userConnected', guest, true);
    });
    const guestRow = party.locator('[data-user="fixture-unassigned"]');
    await guestRow.getByText('新加入的玩家', { exact: true }).waitFor();
    assert.equal(await guestRow.locator('.pw-party-hp, .pw-party-ac').count(), 0);
    assert.equal(await allyRow.evaluate(node => getComputedStyle(node).filter), 'grayscale(1)');
    assert.equal(await caster.evaluate(node => getComputedStyle(node).filter), 'none');
    assert(await party.getByText('GM 主持人离线 · 3 名队员', { exact: true }).isVisible());
    await page.evaluate(() => {
      const guest = game.users.find(entry => entry.id === 'fixture-unassigned');
      guest.character = game.actors.party.system.members.find(member => member.actor.id === 'ally').actor;
      fixture.emit('updateUser', guest, { character: 'ally' });
    });
    await guestRow.waitFor({ state: 'detached' });
    assert.equal(await allyRow.evaluate(node => getComputedStyle(node).filter), 'none');
    await page.evaluate(() => {
      const guest = game.users.pop();
      fixture.emit('deleteUser', guest);
      for (const id of ['fixture-ally', 'fixture-gm']) {
        const user = game.users.find(entry => entry.id === id);
        user.active = true;
        fixture.emit('userConnected', user, true);
      }
    });
    await party.getByText('GM 主持人在线 · 2 名队员', { exact: true }).waitFor();
    await page.locator('[data-token="familiar-token"]').click();
    await page.waitForFunction(() => document.querySelector('.pw-actor-name')?.title.includes('魔宠'));
    await party.locator('button[data-actor="mage"]').click();
    await page.waitForFunction(() => document.querySelector('.pw-actor-name')?.title.includes('银梧桐'));
    await key('short-rest').click();
    await key('long-rest').click();
    assert.equal((await calls('shortRest')).at(-1).actor, 'mage');
    assert.equal((await calls('longRest')).at(-1).actor, 'mage');
    const grip = await partyDrag.boundingBox();
    await partyDrag.click({ button: 'right' });
    const menuCall = (await calls('players.context')).at(-1);
    assert.equal(menuCall.user, 'fixture-user');
    assert(menuCall.x >= grip.x && menuCall.x < grip.x + grip.width && menuCall.y >= grip.y && menuCall.y < grip.y + grip.height);
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(width * .44, height * .29, { steps: 8 });
    await page.mouse.up();
    const moved = await party.boundingBox();
    assert(moved.x > startParty.x + 200);
    assert.equal(await partyOverlap(party), false);
    await page.reload();
    await loaded();
    await party.waitFor();
    assert.equal((await party.boundingBox()).x, moved.x);
    await partyDrag.press('ArrowRight');
    assert.equal(Math.round((await party.boundingBox()).x - moved.x), 16);
    await partyDrag.press('Home');
    assert.equal((await party.boundingBox()).x, startParty.x);
    await page.evaluate(() => {
      fixture.setPartySize(7);
      const last = game.actors.party.system.members.splice(6, 1)[0].actor;
      game.users.push({ id: 'seventh', active: true, name: '第七位玩家', character: last });
      canvas.tokens.placeables.find(t => t.actor.id === 'ally-5').visible = false;
      canvas.tokens.placeables.find(t => t.actor.id === last.id).visible = false;
      fixture.emit('updateUser', game.users.at(-1));
    });
    await party.getByText('GM 主持人在线 · 7 名队员', { exact: true }).waitFor();
    assert.equal(await party.locator('[data-actor]').count(), 7);
    await partyMember('ally-6').scrollIntoViewIfNeeded();
    assert.equal(await partyMember('ally-6').evaluate(el => el.tagName), 'DIV');
    if (width === 1280) await page.screenshot({ path: resolve(artifactDir, 'party-seven.png'), animations: 'disabled' });
    await page.evaluate(() => {
      const user = game.users.at(-1);
      user.character.testUserPermission = () => false;
      fixture.emit('updateActor', user.character, { ownership: {} });
    });
    await partyMember('ally-6').waitFor({ state: 'detached' });
    await party.getByText('GM 主持人在线 · 6 名队员', { exact: true }).waitFor();
    await page.evaluate(() => fixture.emit('deleteUser', game.users.pop()));
    passed(viewport, '七人名单、五个可见 Token、视野外队员、撤销权限后移除');
    await page.evaluate(() => fixture.setPartySize(10));
    await page.waitForFunction(() => document.querySelectorAll('.pw-party-unit').length === 10);
    const roster = party.getByRole('group', { name: '队员' });
    const overflow = await roster.evaluate(node => {
      node.scrollTop = node.scrollHeight;
      const right = node.getBoundingClientRect().left + node.clientWidth;
      const lastSlot = node.querySelector('[data-slot="spell9"]').getBoundingClientRect();
      return { scroll: node.scrollTop, clippedSlots: lastSlot.right > right };
    });
    assert(overflow.scroll > 0);
    assert.equal(overflow.clippedSlots, false);
    assert.equal(await partyOverlap(party), false);
    await page.evaluate(() => fixture.setPartySize(3));
    await page.waitForFunction(() => document.querySelectorAll('.pw-party-unit').length === 3);
    await page.locator('#sidebar-tabs [data-tab="settings"]').click();
    await page.locator('#fixture-settings').waitFor();
    assert.deepEqual(await panelBorder(), chatBorder);
    assert(await page.locator('#chat-notifications #chat-controls').isHidden());
    assert(await page.locator('#chat-notifications #chat-message').isHidden());
    assert.deepEqual((await hostChrome()).slice(-2), activeHostChrome.slice(-2));
    await page.locator('#sidebar-tabs [data-tab="chat"]').click();
    assert(await page.locator('#chat #message-modes').isVisible());
    const sceneToggle = sceneBar.getByRole('button', { name: /切换场景/ });
    assert.equal(await sceneToggle.locator('.pw-scene-caption').textContent(), 'FVTT V14.370');
    const triggerBox = await sceneToggle.boundingBox();
    const titleBox = await sceneToggle.locator('.pw-scene-title').boundingBox();
    assert(titleBox.y + titleBox.height <= triggerBox.y + triggerBox.height);
    const sceneMenu = sceneBar.locator('.pw-scene-menu');
    const levelRail = sceneBar.getByRole('group', { name: '场景楼层' });
    const selectedLevel = () => levelRail.locator('[aria-pressed="true"]').innerText();
    assert.equal(await selectedLevel(), '1F 中庭');
    assert(await levelRail.locator('[aria-pressed="true"]').evaluate(node => {
      const brush = getComputedStyle(node, '::before');
      return brush.clipPath.startsWith('polygon(') && brush.backgroundImage.includes('gradient');
    }));
    assert(await sceneMenu.isHidden());
    await sceneToggle.click();
    await sceneMenu.waitFor();
    assert.equal(await sceneMenu.getByRole('button', { name: '隐藏场景' }).count(), 0);
    await sceneMenu.getByRole('button', { name: /雨后修道院/ }).press('ArrowDown');
    assert.equal(await sceneMenu.getByRole('button', { name: '地下圣骸厅' }).evaluate(node => document.activeElement === node), true);
    await sceneMenu.getByRole('button', { name: '地下圣骸厅' }).press('Enter');
    await sceneBar.getByRole('button', { name: '切换场景 · 地下圣骸厅' }).waitFor();
    assert.equal((await calls('scene.nativeView')).at(-1).scene, 'undercrypt');
    assert(await levelRail.isHidden());
    assert.equal(await levelRail.locator('button').count(), 0);
    assert(await sceneMenu.isHidden());
    await page.getByRole('button', { name: '角色目录' }).click();
    const actorHeader = page.locator('#actors .directory-header');
    const create = await actorHeader.getByRole('button', { name: '创建角色', exact: true }).boundingBox();
    const folder = await actorHeader.getByRole('button', { name: '创建文件夹' }).boundingBox();
    const originateButton = actorHeader.getByRole('button', { name: '创建角色 (Originate)' });
    const originate = await originateButton.boundingBox();
    const actorSearch = await actorHeader.getByPlaceholder('搜索角色').boundingBox();
    assert.equal(create.y, folder.y);
    assert(originate.y > create.y + create.height && originate.y + originate.height < actorSearch.y);
    assert(Math.abs(originate.x - create.x) < 1 && Math.abs((originate.x + originate.width) - (folder.x + folder.width)) < 1);
    await originateButton.click();
    assert.equal((await calls('originate.create')).length, 1);
    if (width === 1280) {
      await page.mouse.move(width / 2, 138);
      await page.screenshot({ path: resolve(artifactDir, 'workspace-actor-directory-1280x720.png'), animations: 'disabled' });
    }
    await page.locator('#sidebar-tabs [data-tab="chat"]').click();
    await sceneToggle.click();
    await sceneMenu.getByRole('button', { name: /雨后修道院/ }).click();
    await sceneBar.getByRole('button', { name: '切换场景 · 雨后修道院' }).waitFor();
    await levelRail.getByRole('button', { name: '2F 钟廊' }).click();
    await levelRail.getByRole('button', { name: '2F 钟廊', pressed: true }).waitFor();
    assert.equal((await calls('scene.nativeView')).at(-1).level, '2f');
    await levelRail.getByRole('button', { name: '切换下一层' }).click();
    await levelRail.getByRole('button', { name: 'B1 墓室', pressed: true }).waitFor();
    await levelRail.getByRole('button', { name: '1F 中庭' }).click();
    await levelRail.getByRole('button', { name: '1F 中庭', pressed: true }).waitFor();
    assert.equal(await partyOverlap(party), false);
    await page.getByRole('button', { name: '场景目录' }).click();
    assert.deepEqual(await panelBorder(), chatBorder);
    const sceneEntry = page.locator('#scenes .scene:not(.active)');
    await sceneEntry.waitFor();
    assert((await sceneEntry.boundingBox()).height < 60);
    assert.equal(await sceneEntry.evaluate(node => getComputedStyle(node).backgroundColor), 'rgb(24, 22, 19)');
    await sceneEntry.locator('.entry-name').click();
    assert.equal((await calls('scene.view')).at(-1).scene, 'undercrypt');
    await page.getByRole('button', { name: '战斗' }).click();
    assert.deepEqual(await panelBorder(), chatBorder);
    const rail = await page.locator('#sidebar-tabs').boundingBox();
    const sidebarContent = await page.locator('#sidebar-content').boundingBox();
    assert.equal(sidebarContent.x, rail.x + rail.width);
    assert.equal(sidebarContent.y, rail.y);
    assert.equal(sidebarContent.y + sidebarContent.height, rail.y + rail.height);
    assert.equal((await dock.boundingBox()).x, 16);
    const roll = page.getByRole('button', { name: '为璃安娜掷先攻' });
    const iconContent = await roll.evaluate(button => getComputedStyle(button, '::before').content);
    assert(iconContent.includes('\uf6cf'));
    assert.equal((await roll.boundingBox()).height, 28);
    assert.equal(await page.getByRole('spinbutton', { name: '中庭石卫先攻' }).inputValue(), '17');
    assert.equal(await page.locator('[data-combatant-id="observer"] .token-initiative button').count(), 0);
    await roll.press('Enter');
    assert.equal((await calls('tracker.initiative')).at(-1).id, 'pending');
    if (width === 1280) {
      await page.evaluate(() => document.activeElement.blur());
      await page.screenshot({ path: resolve(artifactDir, 'workspace-combat-tracker-1280x720.png'), animations: 'disabled' });
    }
    await page.locator('#sidebar-tabs [data-tab="chat"]').click();

    async function geometry(subject) {
      const data = await page.evaluate(() => {
        const box = selector => {
          const node = document.querySelector(selector);
          if (!node || !node.getClientRects().length) return null;
          const { x, y, width, height, right, bottom } = node.getBoundingClientRect();
          return { x, y, width, height, right, bottom };
        };
        const lane = document.querySelector('.pw-lane');
        const tiles = [...lane.querySelectorAll('.pw-tile')].map(node => {
          const { top, bottom, right } = node.getBoundingClientRect();
          const partsFit = [...node.querySelectorAll('.pw-art, .pw-tile-name, .pw-tile-fact, .pw-tile-ammo')].every(part => {
            const box = part.getBoundingClientRect();
            return box.height > 0 && box.width > 0 && box.top >= top && box.bottom <= bottom;
          });
          return { top, bottom, right, partsFit };
        });
        return {
          viewport: [innerWidth, innerHeight], scrollWidth: document.documentElement.scrollWidth,
          dock: box('.pw-dock'), left: box('#scene-controls'), right: box('#sidebar'), lane: box('.pw-lane'),
          library: box('.pw-library'), total: Number(lane.dataset.resultCount),
          identitySummaryFits: box('.pw-move').right <= box('.pw-identity').right
            && [...document.querySelectorAll('.pw-move > span')].every(part => part.scrollWidth <= part.clientWidth),
          pages: Number(lane.dataset.pageCount), pageSize: Number(lane.dataset.pageSize),
          tiles: tiles.length, singleRow: new Set(tiles.map(t => t.top)).size <= 1,
          tilesFit: tiles.every(t => t.partsFit && t.right <= lane.getBoundingClientRect().right + .5
            && t.bottom <= lane.getBoundingClientRect().bottom + .5),
          mapHit: document.elementFromPoint(innerWidth * .42, 138)?.closest('#board')?.id
        };
      });
      assert.deepEqual(data.viewport, [width, height], subject);
      assert.equal(data.scrollWidth, width, subject);
      assert(data.singleRow && data.tilesFit, subject);
      assert(data.dock.height === 116 && data.dock.y > height * .7 && data.identitySummaryFits, subject);
      assert.equal(data.mapHit, 'board', subject);
      for (const panel of [data.dock, data.library].filter(Boolean)) {
        assert(panel.x >= data.left.right || panel.y >= data.left.bottom, subject);
        assert(panel.right <= data.right.x, subject);
        assert(panel.y >= 0 && panel.bottom <= height, subject);
        if (panel !== data.dock) assert(panel.bottom < data.dock.y, subject);
      }
      return data;
    }

    const ordinary = await geometry('普通状态');
    assert.equal(await dock.evaluate(node => getComputedStyle(node).borderTopWidth), '0px');
    await tab('Favorites').click();
    await count(0);
    const empty = await geometry('空收藏');
    assert(await hud.locator('.pw-paginator').isHidden());
    assert(await key('search').isVisible());
    const categoryCounts = {};
    for (const [name, expected] of [
      ['Weapons', 2], ['Spells', spells], ['Features', 4], ['Resources', 2], ['Utility', 11], ['Checks', 33], ['Items', 1], ['linked', 0]
    ]) {
      await tab(name).click();
      await count(expected);
      categoryCounts[name] = expected;
      const layout = await geometry(name);
      if (name === 'Spells') assert(layout.dock.width > empty.dock.width
        || (layout.dock.width === empty.dock.width && layout.dock.right >= layout.right.x - 13));
      if (name === 'Utility') {
        assert.equal(await hud.locator('.pw-tile').first().getAttribute('data-focus'), 'tile:utility:hide');
        if (width === 1920) {
          assert.equal(layout.tiles, expected);
          assert(await hud.locator('.pw-paginator').isHidden());
        }
        if (!await tile('utility:utilize').isVisible()) await key('next').click();
        await tile('utility:utilize').waitFor();
      }
      if (name === 'Checks') {
        assert.equal(await hud.locator('.pw-tile').nth(1).getAttribute('data-focus'), 'tile:check:skill:acr');
      }
    }

    await tab('Spells').click();
    await count(spells);
    const nativeName = await tab('Spells').getAttribute('aria-label');
    assert.equal(nativeName, '法术 ' + spells + ' 项');
    await tab('Spells').press('ArrowRight');
    await wait('[data-tab="Features"]', 'aria-pressed', true);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.tab), 'Features');
    await tab('Spells').click();
    await count(spells);
    const visibleIds = new Set();
    const pages = Number(await hud.locator('.pw-lane').getAttribute('data-page-count'));
    for (let i = 0; i < pages; i++) {
      for (const id of await hud.locator('.pw-tile').evaluateAll(nodes => nodes.map(node => node.dataset.focus))) visibleIds.add(id);
      if (i !== pages - 1) await key('next').click();
    }
    assert.equal(visibleIds.size, spells);
    const expectedSpellOrder = await page.evaluate(() => [...fixture.mage.items.values()]
      .filter(item => /^spell-\d+$/.test(item.id))
      .sort((a, b) => a.system.level - b.system.level || a.name.localeCompare(b.name, 'zh-CN') || a.id.localeCompare(b.id))
      .map(item => 'tile:' + item.id));
    assert.deepEqual([...visibleIds], expectedSpellOrder, 'Spell levels and same-level names stay ordered across page boundaries');
    assert(await key('next').isDisabled());
    await hud.locator('.pw-tile').first().press('PageUp');
    assert.equal(await key('next').isEnabled(), true);
    passed(viewport, '八个分类、随内容调整行动栏宽度、按环级和名称分页遍历 ' + spells + ' 个法术');

    await page.locator('#left-toggle').click();
    await mapIcon(page.locator('#left-toggle'), 'panel-left-close');
    await page.waitForFunction(() => parseFloat(document.querySelector('.pw-root').style.getPropertyValue('--pw-popup-left')) > 150);
    const expanded = await geometry('左栏与右栏展开');
    assert.equal(expanded.dock.x, 16);
    await page.locator('#right-toggle').click();
    await page.waitForFunction(() => parseFloat(document.querySelector('.pw-root').style.getPropertyValue('--pw-right')) < 75);
    await page.locator('#sidebar-content').waitFor({ state: 'hidden' });
    const closedPanel = await page.locator('#sidebar-content').boundingBox();
    const closedRail = await page.locator('#sidebar-tabs').boundingBox();
    assert(closedPanel.x >= width - .5);
    const collapsedGaps = [closedRail.y, width - closedRail.x - closedRail.width, height - closedRail.y - closedRail.height];
    assert.deepEqual(collapsedGaps, [16, 12, 16]);
    assert(await masked(page.locator('#right-toggle'), 'chevron-left'));
    assert(await page.locator('#chat-notifications #message-modes').isVisible());
    const floatingModeRow = await page.locator('#chat-notifications #message-modes').evaluate(node => ({
      writingMode: getComputedStyle(node).writingMode,
      rows: new Set([...node.querySelectorAll('button')].map(button => button.getBoundingClientRect().top)).size,
      opacity: getComputedStyle(node.closest('#chat-notifications')).opacity
    }));
    assert.deepEqual(floatingModeRow, { writingMode: 'horizontal-tb', rows: 1, opacity: '1' });
    assert(await page.locator('#chat-notifications #chat-message .menu-container').isVisible());
    await page.evaluate(() => document.activeElement?.blur());
    await checkChatHint();
    const notificationFrame = await page.locator('#chat-notifications .chat-message').evaluate(node => {
      const style = getComputedStyle(node);
      return [style.backgroundColor, style.borderTopWidth, style.borderTopStyle, style.borderTopColor, style.borderTopLeftRadius];
    });
    assert.deepEqual(notificationFrame, ['rgb(24, 22, 19)', '1px', 'solid', 'rgba(229, 217, 191, 0.12)', '8px']);
    assert.equal((await editor.boundingBox()).height, 128);
    const collapsed = await geometry('右栏收起');
    assert(collapsed.dock.right <= (await editor.boundingBox()).x - 12);
    assert(await quickButtonsFit(page));
    await page.locator('#right-toggle').click();
    await page.waitForFunction(() => Math.abs(innerWidth - document.querySelector('#sidebar-content').getBoundingClientRect().right - 16) < .5);
    assert.deepEqual(await panelBorder(), chatBorder);
    await page.locator('#left-toggle').click();
    await page.waitForFunction(edge =>
      parseFloat(document.querySelector('.pw-root').style.getPropertyValue('--pw-popup-left')) < edge, expanded.left.right - 20);
    await page.evaluate(() => {
      const tools = document.querySelector('#scene-controls-tools');
      Object.assign(tools.style, { position: 'fixed', left: '16px', bottom: '18px' });
      window.dispatchEvent(new Event('resize'));
    });
    const shiftedDock = await dock.boundingBox();
    const lowTools = await page.locator('#scene-controls-tools').boundingBox();
    assert(shiftedDock.x >= lowTools.x + lowTools.width + 12);
    await page.evaluate(() => {
      document.querySelector('#scene-controls-tools').removeAttribute('style');
      window.dispatchEvent(new Event('resize'));
    });
    assert.equal((await dock.boundingBox()).x, 16);

    await key('portrait').click();
    assert.deepEqual((await calls('actor.sheet')).at(-1), { name: 'actor.sheet', actor: 'mage', options: { force: true } });
    assert.equal(await hud.locator('.pw-sheet').count(), 0);
    await key('library').click();
    await library.waitFor();
    assert.equal(await library.getByRole('heading').first().innerText(), '法术库');
    const libraryView = await geometry('法术库与原生侧栏避让');
    assert(libraryView.library.x >= libraryView.left.right);
    assert.equal(await library.locator('.pw-list-row').count(), spells);
    await key('level:9').click();
    await libraryCount(spells / 10);
    await key('library-search').fill('恒星仪礼');
    await libraryCount(1);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.focus), 'library-search');
    await tile('spell-39').hover();
    assert.match(await tooltip.innerText(), /恒星仪礼：月影回响与无垠天空之门/);
    assert.match(await library.locator('.pw-list-name strong').innerText(), /恒星仪礼：月影回响与无垠天空之门/);
    await key('spell-filters').click();
    await key('准备').selectOption('unprepared');
    await libraryCount(0);
    await key('准备').selectOption('all');
    await key('level:all').click();
    await key('library-search').fill('');
    await libraryCount(spells);
    await key('来源').selectOption('pact');
    await libraryCount(1);
    await key('来源').selectOption('free');
    await libraryCount(2);
    await key('来源').selectOption('all');
    await key('学派').selectOption('con');
    await libraryCount(1);
    await key('施法时间').selectOption('reaction');
    await libraryCount(0);
    await key('施法时间').selectOption('bonus');
    await libraryCount(1);
    await key('学派').selectOption('all');
    await key('施法时间').selectOption('all');
    await key('spell-filters').click();
    await key('library-search').fill('咒法系');
    await libraryCount(1);
    await key('library-search').fill('');
    await libraryCount(spells);
    await key('pinned').click();
    await libraryCount(0);
    await key('pinned').click();
    await key('prepared').click();
    await libraryCount(spells - 1);
    await key('prepared').click();
    await key('ritual').click();
    await libraryCount(1);
    await key('ritual').click();
    await key('concentration').click();
    await libraryCount(1);
    await key('concentration').click();
    await libraryCount(spells);
    await key('close-library').click();
    await library.waitFor({ state: 'detached' });
    passed(viewport, '双栏避让、原生人物卡入口与法术库联合筛选');

    await tab('Checks').click();
    await openMore();
    await key('open-library').click();
    await key('library:check:ability:dex').click();
    assert.equal((await calls('rollAbilityCheck')).at(-1).config.ability, 'dex');
    await key('library:check:save:wis').click();
    assert.equal((await calls('rollSavingThrow')).at(-1).config.ability, 'wis');
    await key('library:check:skill:ste').click();
    assert.equal((await calls('rollSkill')).at(-1).config.skill, 'ste');
    await key('library:check:tool:thief').click();
    assert.equal((await calls('rollToolCheck')).at(-1).config.tool, 'thief');
    await key('library:check:death:').click();
    assert.equal((await calls('rollDeathSave')).length, 1);
    await key('library-roll').selectOption('advantage');
    await key('library:check:initiative:').click();
    assert.equal((await calls('rollInitiativeDialog')).at(-1).config.advantage, true);
    await key('library-roll').selectOption('disadvantage');
    await key('library:check:skill:arc').click();
    assert.equal((await calls('rollSkill')).at(-1).config.disadvantage, true);
    await key('close-library').click();
    await openMore();
    await key('combat-log').click();
    const logPanel = hud.getByRole('region', { name: '战斗记录' });
    await logPanel.getByText('攻击 ×1').waitFor();
    assert.equal(await logPanel.getByText('攻击 ×1').count(), 1);
    assert.equal(await logPanel.getByText('不可显示的私人攻击').count(), 0);
    await key('close-combat-log').click();

    await page.evaluate(() => fixture.setHp(0, 40, 55));
    await page.waitForFunction(() => document.querySelector('.pw-temp')?.textContent === '+55');
    assert.equal(await hud.locator('.pw-hp-normal span').evaluate(node => node.style.width), '0%');
    assert.equal(await hud.locator('.pw-hp-buffer span').evaluate(node => node.style.width), '100%');
    await page.evaluate(() => fixture.setHp(26, 40, 0));
    await hud.locator('.pw-temp').waitFor({ state: 'detached' });
    await page.evaluate(() => fixture.setHp(86, 104, 18));
    await page.locator('[data-token="familiar-token"]').click();
    await page.waitForFunction(() => document.querySelector('.pw-actor-name')?.title.includes('魔宠'));
    await tab('Resources').click();
    await count(1);
    await tile('breath').click();
    await key('context-use').click();
    assert.deepEqual((await calls('rollRecharge')).at(-1), { name: 'rollRecharge', actor: 'familiar', apply: true });
    await tab('Features').click();
    await count(2);
    await tile('lair').click();
    assert.equal((await calls('item.use')).at(-1).actor, 'familiar');
    await page.locator('[data-token="guard-token"]').click();
    await hud.waitFor({ state: 'detached' });
    assert.equal(await page.locator('#hotbar').evaluate(node => getComputedStyle(node).visibility), 'visible');
    assert.deepEqual(await hostChrome(), activeHostChrome);
    await page.locator('[data-token="mage-token"]').click();
    await dock.waitFor();
    assert.match(await hud.locator('.pw-actor-name').getAttribute('title'), /银梧桐守望者与群星档案院第七席/);
    passed(viewport, '原生检定入口、聊天权限、临时 HP 0／超额、魔宠、NPC 权限与原生回退');

    await tab('Weapons').click();
    await tile('unarmed').click();
    assert.equal((await calls('activity.use')).at(-1).activity, 'X96HnXRaVti0SXqJ');
    await tab('Utility').click();
    await tile('utility:dash').click();
    assert.match(await hud.locator('.pw-context').innerText(), /GM/);
    await key('context-cancel').click();
    await tile('utility:grapple').click();
    await key('context-use').click();
    assert.equal((await calls('activity.use')).at(-1).activity, 'Z288a0QXgaNbdZmP');

    await openMore();
    await key('edit').click();
    await key('linked:smite').click();
    await key('timing:smite').selectOption('hit');
    await key('linked:sneak').click();
    await key('timing:sneak').selectOption('hit');
    await key('linked:riposte').click();
    await key('timing:riposte').selectOption('reaction');
    await key('edit-star:rapier').click();
    await key('edit-star:spell-0').click();
    await key('close-library').click();
    await tab('linked').click();
    await count(3);
    await tile('smite').click();
    const context = hud.locator('.pw-attack-preview');
    assert.match(await context.innerText(), /附赠动作.*命中后/s);
    assert.deepEqual(await key('context-attack').locator('option').evaluateAll(options => options.map(option => option.value)),
      ['', 'attack-example']);
    assert.deepEqual(await key('context-target').locator('option').evaluateAll(options => options.map(option => option.value)),
      ['', 'guard-token']);
    await key('context-attack').selectOption('attack-example');
    let before = (await calls('item.use')).length;
    await key('linked-cancel').click();
    assert.equal((await calls('item.use')).length, before);
    await tile('smite').click();
    await key('linked-confirm').click();
    assert.equal((await calls('item.use')).at(-1).item, 'smite');
    await tile('sneak').click();
    assert.match(await context.innerText(), /无额外动作/);
    await key('linked-cancel').click();

    await tab('Favorites').click();
    await count(2);
    const first = await hud.locator('.pw-tile').first().getAttribute('data-focus');
    const second = await hud.locator('.pw-tile').last().getAttribute('data-focus');
    await key(second).dragTo(key(first));
    await page.waitForFunction(expected => document.querySelector('.pw-tile')?.dataset.focus === expected, second);
    await openMore();
    await key('pin').click();
    await wait('[data-focus="pin"]', 'aria-pressed', true);
    await page.reload();
    await loaded();
    await wait('[data-tab="Favorites"]', 'aria-pressed', true);
    assert.equal(await hud.locator('.pw-tile').first().getAttribute('data-focus'), second);
    await tab('Spells').click();
    await count(spells);

    await key('search').click();
    await key('quick-search').fill('魔法飞弹');
    await count(1);
    await tile('spell-1').click();
    assert.match(await hud.locator('.pw-context').innerText(), /未准备/);
    await key('context-native').click();
    assert.equal((await calls('actor.sheet')).at(-1).actor, 'mage');
    await key('search').click();
    await key('quick-search').fill('力场墙');
    await count(1);
    await page.evaluate(() => fixture.clearSlots());
    await page.mouse.move(width / 2, 110);
    await tile('spell-5').hover();
    assert.match(await tooltip.innerText(), /可用法术位不足/);
    await tile('spell-5').click();
    assert.match(await hud.locator('.pw-context').innerText(), /法术位不足/);
    await key('context-use').click();
    assert.equal((await calls('activity.use')).at(-1).item, 'spell-5');

    await key('search').click();
    await key('quick-search').fill('火焰箭');
    await count(1);
    await page.evaluate(() => fixture.hold());
    before = (await calls('item.use')).length;
    await tile('spell-0').dblclick();
    assert.equal((await calls('item.use')).length, before + 1);
    await page.evaluate(() => fixture.cancel());
    await tile('spell-0').click();
    assert.equal((await calls('item.use')).length, before + 2);
    assert(await page.evaluate(() => Object.values(fixture.mage.system.spells).every(slot => slot.value === 0)));
    await key('end-turn').click();
    await page.waitForFunction(() => document.querySelector('[data-focus="end-turn"]')?.disabled);
    assert.equal((await calls('nextTurn')).length, 1);
    await mageToken.hover();
    await tokenTip.waitFor();
    await page.keyboard.press('Alt+w');
    await tokenTip.waitFor({ state: 'detached' });
    await hud.waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => getComputedStyle(document.body, '::before').content), 'none');
    assert.equal(await page.getByRole('heading', { name: '聊天信息' }).count(), 0);
    await page.locator('#scene-navigation').waitFor();
    await page.locator('.pw-scene-bar').waitFor({ state: 'detached' });
    const inactiveHostChrome = await hostChrome();
    for (const [i, style] of inactiveHostChrome.entries()) assert.notDeepEqual(style, activeHostChrome[i]);
    await party.waitFor({ state: 'detached' });
    await page.locator('#players').waitFor();
    await page.mouse.click(width * .27, height * .43);
    assert.equal((await calls('map.click')).length, 1);
    assert.equal(await page.locator('#hotbar').evaluate(node => getComputedStyle(node).visibility), 'visible');
    await page.keyboard.press('Alt+w');
    await dock.waitFor();
    assert.deepEqual(await hostChrome(), activeHostChrome);
    passed(viewport, '攻击附加、擒抱、收藏拖拽持久化、法术原因、取消、双击与结束回合');

    await page.goto(url + '&exploration=1&native-scene-nav=1');
    await loaded();
    const nativeNav = await page.locator('#scene-navigation').boundingBox();
    assert(nativeNav.height > height * .9);
    await party.waitFor();
    assert.equal(await key('end-turn').count(), 0);
    assert.equal(await page.locator('.pw-initiative-bar').count(), 0);
    assert.match(await hud.locator('.pw-mode-indicator').textContent(), /探索/);
    await page.goto(url + '&solo-gm=1&hidden-pc=1');
    await loaded();
    await party.locator('[data-actor="mage"]').waitFor();
    assert.equal(await party.locator('.pw-party-unit').count(), 1);
    assert.equal(await partyOverlap(party), false);
    await page.evaluate(() => {
      canvas.tokens.placeables = [];
      canvas.tokens.controlled = [];
      const guest = { id: 'fixture-unassigned', name: '新加入的玩家', isGM: false, active: true };
      game.users.push(guest);
      fixture.emit('userConnected', guest, true);
    });
    await party.getByText('新加入的玩家', { exact: true }).waitFor();
    assert.equal(await party.locator('[data-actor]').count(), 0);
    assert(await party.getByText('GM 主持人在线 · 1 名队员', { exact: true }).isVisible());
    await page.evaluate(() => {
      const guest = game.users.at(-1);
      guest.active = false;
      fixture.emit('userConnected', guest, false);
    });
    await party.waitFor({ state: 'detached' });
    await page.goto(url + '&solo-gm=1&roster=1');
    await loaded();
    const rosterKeys = () => party.locator('.pw-party-unit').evaluateAll(nodes => nodes.map(node => node.dataset.actor));
    assert.deepEqual(await rosterKeys(), ['ally', 'mage']);
    for (const [tokenId, name] of [['ally-token', '巡林盟友'], ['guard-token', '中庭石卫'], ['mage-token', '璃安娜']]) {
      await page.locator('[data-token="' + tokenId + '"]').click();
      await page.waitForFunction(name => document.querySelector('.pw-actor-name')?.textContent === name, name);
      assert.deepEqual(await rosterKeys(), ['ally', 'mage']);
    }
    await tab('Utility').click();
    await key('search').click();
    await key('quick-search').fill('只筛行动栏');
    await key('close-search').click();
    await key('group-mode').click();
    await key('library').click();
    assert.equal(await library.getByRole('heading').first().innerText(), '法术库');
    await libraryCount(spells);
    assert.equal(await key('library-search').inputValue(), '');
    await key('close-library').click();
    assert.equal(await key('group-mode').getAttribute('aria-pressed'), 'true');
    passed(viewport, '场景下拉与原生楼层切换、贴边行动栏、贴合侧栏与先攻入口、独立法术库');
    await page.goto(url);
    await loaded();
    await tab('Spells').click();
    await count(spells);
    if (width === 1920) {
      await key('library').click();
      await library.waitFor();
    }
    await page.locator('#board').hover({ position: { x: 310, y: 300 } });
    await page.evaluate(() => { document.activeElement?.blur(); });
    const capture = await geometry('截图');
    assert(capture.pageSize >= (width === 1920 ? 17 : 8));
    await page.screenshot({ path: resolve(artifactDir, 'workspace-' + width + 'x' + height + '.png'),
      animations: 'disabled', scale: 'css' });
    assert.deepEqual(errors, []);
    passed(viewport, '探索和战斗显示、截图、无控制台与资源加载错误');
    const dasUrl = url + '&das=full';
    await page.goto(dasUrl);
    await loaded();
    await page.waitForFunction(() => document.querySelector('.pw-move')?.textContent.includes('余 14'));
    await geometry('DAS 剩余移动可见');
    assert.match(await hud.locator('.pw-economy-label.pw-bonus').getAttribute('aria-label'), /附赠 · 已用尽/);
    await page.evaluate(() => fixture.setMovement(9));
    await page.waitForFunction(() => document.querySelector('.pw-move')?.textContent.includes('余 9'));
    await openMore();
    await key('resources').click();
    const resourcePanel = hud.getByRole('region', { name: '法术位与有限资源' });
    assert.match(await resourcePanel.innerText(), /DAS 剩余攻击次数\s+2 \/ 3/);
    assert.match(await resourcePanel.innerText(), /剩余移动\s+9 \/ 30 ft/);
    await key('close-resources').click();
    await tab('linked').click();
    await count(5);
    if (width === 1920) {
      await page.locator('#board').hover({ position: { x: 310, y: 300 } });
      await page.evaluate(() => { document.activeElement?.blur(); });
      await page.screenshot({ path: resolve(artifactDir, 'workspace-das-1920x1080.png'),
        animations: 'disabled', scale: 'css' });
    }
    const dasView = await geometry('DAS 完整档战斗');
    await tile('smite').click();
    await hud.locator('.pw-attack-preview').getByText(/由 DAS 按实际攻击和目标处理/).waitFor();
    assert.equal(await key('linked-confirm').count(), 0);
    await key('context-attack').selectOption('attack-example');
    await key('linked-record').click();
    assert.equal((await calls('item.use')).length, 0);
    await key('linked-cancel').click();
    await tile('sneak').click();
    await hud.locator('.pw-attack-preview').getByText(/由 DAS 按实际攻击和目标处理/).waitFor();
    assert.equal(await key('linked-confirm').count(), 0);
    await key('linked-cancel').click();
    await tile('das-command').click();
    await key('linked-confirm').click();
    assert.equal((await calls('activity.use')).at(-1).activity, 'activity-das-command');

    await tab('Utility').click();
    await tile('utility:dash').click();
    assert.equal((await calls('activity.use')).at(-1).item, 'das-dash');
    assert.equal(await key('context-use').count(), 0);
    await tab('Weapons').click();
    await count(2);
    await tile('rapier').dblclick();
    assert.equal((await calls('item.use')).length, 1);
    await page.keyboard.press('Escape');
    await page.evaluate(() => fixture.setDasAwaiting([{ actor: fixture.mage.uuid, token: fixture.tokens[0].document.uuid }]));
    await tile('rapier').click();
    assert.equal((await calls('item.use')).length, 1);
    await page.evaluate(() => fixture.setDasAwaiting([]));
    await tile('rapier').click();
    assert.equal((await calls('item.use')).length, 2);
    await page.keyboard.press('Escape');
    assert.equal((await calls('item.use')).length, 2);

    await tab('Spells').click();
    await count(spells);
    await key('search').click();
    await key('quick-search').fill('迷踪步');
    await count(1);
    await tile('spell-2').hover();
    assert.match(await tooltip.innerText(), /本回合附赠动作已用/);
    await key('quick-search').fill('侦测魔法');
    await count(1);
    await tile('spell-21').click();
    assert.equal(await key('context-use').innerText(), '由 DAS 以仪式施放');
    const slotsBefore = await page.evaluate(() => JSON.stringify(fixture.mage.system.spells));
    await key('context-use').click();
    assert.equal((await calls('activity.use')).at(-1).item, 'spell-21');
    assert.equal(await page.evaluate(() => JSON.stringify(fixture.mage.system.spells)), slotsBefore);
    passed(viewport, 'DAS 预算、真实 API 形状的移动读数、攻击附加、仪式及取消去重');

    await page.goto(url + '&das=assisted');
    await loaded();
    await tab('linked').click();
    await count(5);
    await tile('das-command').click();
    await hud.locator('.pw-attack-preview').getByText(/需要 DAS 完整档位/).waitFor();
    assert.equal(await key('linked-confirm').count(), 0);
    await page.goto(url + '&das=conflict');
    await loaded();
    await openMore();
    assert.match(await hud.locator('.pw-engine').innerText(), /DAS 待机.*Midi-QOL/);
    assert.doesNotMatch(await hud.locator('.pw-move').textContent(), /余/);
    assert.deepEqual(errors, []);
    passed(viewport, 'DAS 辅助档限制及 Midi-QOL 共存时降级');
    await page.goto(url.replace('spells=' + spells, 'spells=4') + '&das=full&reported-ui=1');
    await loaded();
    await tile('rapier').click({ button: 'right' });
    const details = hud.getByRole('region', { name: '能力详情' });
    assert.match(await details.innerText(), /轻巧的单手刺击武器/);
    assert.match(await details.innerText(), /命中 \+7 · 伤害 1d8 \+ 4 穿刺 · 射程 5 ft/);
    assert.doesNotMatch(await details.innerText(), /只有 GM 可见的段落/);
    assert.equal((await calls('item.use')).length, 0);
    await key('context-cancel').click();
    await tile('rapier').press('Shift+F10');
    await details.waitFor();
    await page.keyboard.press('Escape');
    await details.waitFor({ state: 'detached' });
    await key('group-mode').click();
    await tab('bonus').click();
    await count(3);
    const innate = tile('innate');
    await innate.hover();
    const tooltipText = await tooltip.innerText();
    assert.match(tooltipText, /Innate Sorcery\s*附赠动作\s+角色失能，当前无法行动/);
    assert.doesNotMatch(tooltipText, /剩余|命中|伤害/);
    assert.doesNotMatch(tooltipText, /Incapacitated|Internal-only|DAS/);
    assert.equal(await innate.getAttribute('title'), null);
    if (width === 1280) await page.screenshot({ path: resolve(artifactDir, 'workspace-hover-1280x720.png'), animations: 'disabled' });
    await innate.click({ button: 'right' });
    assert.match(await details.innerText(), /角色失能，当前无法行动/);
    assert.doesNotMatch(await details.innerText(), /Incapacitated|Internal-only/);
    await key('context-cancel').click();
    await key('group-mode').click();
    await tab('Resources').click();
    const preserve = tile('preserve-life');
    assert.equal(await preserve.locator('.pw-tile-fact').innerText(), '2/3');
    assert.equal(await party.locator('[data-actor="mage"] [data-resource="divinity"]').innerText(), '神力 2/3');
    assert.equal(await tile('pool:divinity').count(), 0);
    if (width === 1920) await page.screenshot({ path: resolve(artifactDir, 'workspace-resources-1920x1080.png'), animations: 'disabled' });
    await preserve.click();
    assert.equal((await calls('item.use')).at(-1).item, 'preserve-life');
    assert.equal(await page.evaluate(() => fixture.mage.items.get('divinity').system.uses.value), 2);
    await page.evaluate(() => fixture.setDivinityUses(1));
    await page.waitForFunction(() => document.querySelector('[data-focus="tile:preserve-life"] .pw-tile-fact')?.textContent === '1/3');
    assert.equal(await party.locator('[data-actor="mage"] [data-resource="divinity"]').innerText(), '神力 1/3');
    await tab('Weapons').click();
    await count(2);
    await openMore();
    await key('resources').click();
    assert.match(await hud.getByRole('region', { name: '法术位与有限资源' }).innerText(), /契约5环\s+1\/2/);
    assert.match(await hud.getByRole('region', { name: '法术位与有限资源' }).innerText(), /Channel Divinity\s+资源池 · 1\/3 次/);
    await key('close-resources').click();
    await openMore();
    await key('combat-log').click();
    const quickLog = hud.getByRole('region', { name: '战斗记录' });
    assert.match(await quickLog.innerText(), /火焰箭/);
    assert.doesNotMatch(await quickLog.innerText(), /不可显示的私人攻击/);
    await key('close-combat-log').click();
    await key('search').click();
    await key('global-search').click();
    await key('library-search').fill('Charm Person');
    await library.getByRole('button', { name: 'Charm Person', exact: true }).waitFor();
    await count(2);
    await key('close-library').click();
    await tab('Spells').click();
    await count(4);
    await key('library').click();
    await library.locator('.pw-list-row').last().waitFor();
    const compactLibrary = await library.evaluate(panel => {
      const children = [...panel.children].map(child => child.getBoundingClientRect());
      const list = panel.querySelector('.pw-library-scroll');
      return {
        height: panel.getBoundingClientRect().height, maxGap: Math.max(...children.slice(1).map((box, i) => box.top - children[i].bottom)),
        rows: list.querySelectorAll('.pw-list-row').length, clientHeight: list.clientHeight, scrollHeight: list.scrollHeight
      };
    });
    assert.equal(compactLibrary.rows, 4);
    assert(compactLibrary.height < 355 && compactLibrary.maxGap < 16, JSON.stringify(compactLibrary));
    assert.equal(compactLibrary.clientHeight, compactLibrary.scrollHeight);
    if (width === 1920) await page.screenshot({ path: resolve(artifactDir, 'workspace-library-1920x1080.png'), animations: 'disabled' });
    await tile('spell-0').hover();
    const spellPreview = await tooltip.innerText();
    assert.match(spellPreview, /Blade Ward[\s\S]*戏法[\s\S]*动作 · 射程 30 ft · 塑能系[\s\S]*选择射程内的可见目标/);
    assert.doesNotMatch(spellPreview, /私有法术便笺/);
    assert(await tile('spell-0').locator('.pw-tile-concentration').isVisible());
    assert.equal(await tile('spell-0').locator('.pw-tile-level').innerText(), '戏');
    if (width === 1280) await page.screenshot({ path: resolve(artifactDir, 'workspace-spell-preview-1280x720.png'), animations: 'disabled' });
    await key('cast:spell-0').click();
    assert.equal((await calls('item.use')).at(-1).item, 'spell-0');
    const scaled = await browser.newPage({
      viewport: { width: Math.floor(width / 1.5), height: Math.floor(height / 1.5) }, deviceScaleFactor: 1.5
    });
    let scaledLayout;
    try {
      await scaled.goto(url.replace('spells=' + spells, 'spells=4') + '&reported-ui=1');
      const smallInitiative = scaled.getByRole('region', { name: '战斗先攻顺序' });
      await smallInitiative.waitFor();
      const initiativeFits = await smallInitiative.evaluate(node => {
        const bar = node.getBoundingClientRect();
        const nav = document.querySelector('.pw-scene-bar').getBoundingClientRect();
        const sidebar = document.querySelector('#sidebar').getBoundingClientRect();
        return (bar.left >= nav.right || bar.top >= nav.bottom) && bar.right <= sidebar.left;
      });
      assert(initiativeFits);
      const smallParty = scaled.getByRole('region', { name: '组队 HUD' });
      const smallGrip = smallParty.getByRole('button', { name: '移动组队 HUD（方向键移动，Home 复位）' });
      const gripBox = await smallGrip.boundingBox();
      await scaled.mouse.move(gripBox.x + gripBox.width / 2, gripBox.y + gripBox.height / 2);
      await scaled.mouse.down();
      await scaled.mouse.move(Math.floor(width / 1.5) * .48, 120, { steps: 6 });
      await scaled.mouse.up();
      assert.equal(await partyOverlap(smallParty), false);
      if (width === 1280) {
        await scaled.screenshot({ path: resolve(artifactDir, 'workspace-party-853x480.png'), animations: 'disabled', scale: 'css' });
        await scaled.setViewportSize({ width: 540, height: 420 });
        const smallRight = await scaled.locator('#sidebar').evaluate(node => node.getBoundingClientRect().left);
        await scaled.waitForFunction(edge => {
          const hud = document.querySelector('.pw-party-hud');
          return hud?.hidden || hud?.getBoundingClientRect().right <= edge;
        }, smallRight);
        await scaled.setViewportSize({ width: 853, height: 480 });
        await smallParty.waitFor();
      }
      await scaled.locator('[data-tab="Spells"]').click();
      await scaled.locator('[data-focus="library"]').click();
      await scaled.locator('.pw-library').waitFor();
      assert(await quickButtonsFit(scaled));
      scaledLayout = await scaled.locator('.pw-library').evaluate(panel => {
        const tile = document.querySelector('.pw-tile');
        const name = tile.querySelector('.pw-tile-name').getBoundingClientRect();
        const tileBox = tile.getBoundingClientRect();
        const box = panel.getBoundingClientRect();
        const scroll = panel.querySelector('.pw-library-scroll');
        return {
          deviceScaleFactor: devicePixelRatio, viewport: [innerWidth, innerHeight],
          nameFits: name.height > 0 && name.top >= tileBox.top && name.bottom <= tileBox.bottom,
          libraryFits: box.left >= document.querySelector('#scene-controls').getBoundingClientRect().right
            && box.right <= document.querySelector('#sidebar').getBoundingClientRect().left
            && box.top >= 0 && box.bottom <= innerHeight && scroll.clientHeight > 60
        };
      });
      assert(scaledLayout.nameFits && scaledLayout.libraryFits);
      if (await smallParty.isVisible()) assert.equal(await partyOverlap(smallParty), false);
    } finally {
      await scaled.close();
    }
    assert.deepEqual(errors, []);
    passed(viewport, 'Foundry 按钮限制、四条能力库、玩家悬浮提示、详情、行动消耗分组和独立入口');

    const initiative = page.getByRole('region', { name: '战斗先攻顺序' });
    const nextTurn = initiative.getByRole('button', { name: '下一回合' });
    const previousTurn = initiative.getByRole('button', { name: '上一回合' });
    const endCombat = initiative.getByRole('button', { name: '结束战斗' });
    const turnCentered = (id, screenCenter = width === 1920) => page.waitForFunction(([id, screenCenter]) => {
      const current = document.querySelector('.pw-init-slot[aria-current="true"]');
      if (current?.dataset.combatantId !== id) return false;
      const portrait = current.querySelector('.pw-init-portrait').getBoundingClientRect();
      const rail = current.parentElement.getBoundingClientRect();
      const center = portrait.left + portrait.width / 2;
      return Math.abs(center - rail.left - rail.width / 2) < 1.5
        && (!screenCenter || Math.abs(center - innerWidth / 2) < 1.5);
    }, [id, screenCenter]);
    const roundSeam = () => initiative.locator('.pw-init-slot[data-round-start]').evaluate(first => {
      const divider = getComputedStyle(first, '::before');
      const { turns } = game.combat;
      return first.dataset.combatantId === turns[0].id
        && first.previousElementSibling?.dataset.combatantId === turns.at(-1).id
        && divider.width === '1px' && parseFloat(divider.height) > 30;
    });
    const rollingTurn = () => page.waitForFunction(() => document.getAnimations().some(animation => {
      return animation.effect?.target?.classList.contains('pw-init-slot')
        && animation.effect.getKeyframes().some(frame => frame.transform?.startsWith('translateX'));
    }));
    const rollFamiliar = initiative.getByRole('button', { name: '为灰羽 · 魔宠投掷先攻' });
    await page.goto(url + '&initiative=setup');
    await initiative.waitFor();
    assert.equal(await initiative.locator('.pw-init-round-number').innerText(), '0');
    assert.equal(await initiative.locator('.pw-init-slot[data-round-start], .pw-init-slot[aria-current="true"]').count(), 0);
    assert(await nextTurn.isDisabled());
    assert(await previousTurn.isDisabled());
    assert.equal(await endCombat.count(), 0);
    assert.equal(await initiative.locator('[data-combatant-id="combatant-hidden"]').count(), 0);
    assert.equal(await initiative.locator('[data-combatant-id="combatant-guard"] .pw-init-health').count(), 0);
    await initiative.locator('[data-combatant-id="combatant-guard"] span.pw-init-roll').waitFor();
    assert.equal(await initiative.locator('[data-combatant-id="combatant-guard"]')
      .getByRole('button', { name: /编辑先攻|标记战败/ }).count(), 0);
    await initiative.getByRole('button', { name: '编辑先攻 · 灰羽 · 魔宠' }).waitFor();
    await initiative.getByRole('button', { name: /定位 璃安娜/ }).click();
    assert.deepEqual((await calls('animatePan')).at(-1).position, { x: 410, y: 280 });
    await rollFamiliar.click();
    assert.deepEqual((await calls('rollInitiative')).at(-1).ids, ['combatant-familiar']);
    await rollFamiliar.waitFor({ state: 'detached' });
    await page.evaluate(() => {
      CONFIG.controlIcons = { defeated: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>' };
      CONFIG.statusEffects = [{ id: 'dead',
        img: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><circle cx="10" cy="10" r="9"/></svg>' }];
      return game.combat.turns.find(entry => entry.id === 'combatant-guard').update({defeated: true});
    });
    const readOnlySkull = initiative.getByRole('img', { name: '已战败 · 中庭石卫' });
    await readOnlySkull.waitFor();
    await readOnlySkull.locator('img').evaluate(node => node.decode());
    assert.equal(await readOnlySkull.locator('img').evaluate(node => node.naturalWidth), 20);
    assert.equal(await initiative.locator('[data-combatant-id="combatant-guard"] .pw-init-roll').count(), 0);
    assert.equal(await initiative.getByRole('button', { name: '取消战败标记 · 中庭石卫' }).count(), 0);

    await page.goto(url + '&initiative=gm');
    await loaded();
    await initiative.waitFor();
    const initiativeBox = await initiative.boundingBox();
    const navBox = await page.locator('.pw-scene-bar').boundingBox();
    const sidebarBox = await page.locator('#sidebar').boundingBox();
    assert(initiativeBox.x > navBox.x + navBox.width);
    assert(initiativeBox.x + initiativeBox.width < sidebarBox.x);
    assert.equal(initiativeBox.y, 8);
    assert.equal(await initiative.locator('.pw-init-slot.hidden-combatant').count(), 1);
    assert(await initiative.evaluate(node => {
      const bar = getComputedStyle(node);
      const portrait = getComputedStyle(node.querySelector('.pw-init-slot.current .pw-init-portrait'));
      return bar.backgroundImage === 'none' && bar.backgroundColor === 'rgba(0, 0, 0, 0)' && portrait.boxShadow === 'none';
    }));
    const firstInitiative = initiative.locator('.pw-init-slot').first();
    const mageSlot = initiative.locator('[data-combatant-id="combatant-mage"]');
    await turnCentered('combatant-mage');
    assert(await roundSeam());
    const portraitBox = await mageSlot.locator('.pw-init-portrait').boundingBox();
    const scoreBox = await mageSlot.locator('.pw-init-score').boundingBox();
    assert(scoreBox.y >= portraitBox.y + portraitBox.height);
    const editGuard = initiative.getByRole('button', { name: '编辑先攻 · 中庭石卫' });
    const initiativeInput = initiative.getByRole('spinbutton', { name: '先攻数值 · 中庭石卫' });
    await editGuard.click();
    await initiativeInput.fill('22');
    await initiativeInput.press('Enter');
    await page.waitForFunction(() => document.querySelector('.pw-init-slot')?.dataset.combatantId === 'combatant-guard');
    assert.equal(await firstInitiative.getAttribute('data-combatant-id'), 'combatant-guard');
    assert.equal(await mageSlot.getAttribute('aria-current'), 'true');
    assert.equal((await calls('setInitiative')).length, 1);
    await editGuard.click();
    await initiativeInput.fill('-2.5');
    await initiativeInput.press('Tab');
    await page.waitForFunction(() => document.querySelector('[data-combatant-id="combatant-guard"] .pw-init-score')?.textContent === '-2.5');
    assert.equal((await calls('setInitiative')).length, 2);
    await editGuard.click();
    await initiativeInput.fill('99');
    await initiativeInput.press('Escape');
    assert.equal((await calls('setInitiative')).length, 2);
    assert.equal(await editGuard.textContent(), '-2.5');
    const guardSlot = initiative.locator('[data-combatant-id="combatant-guard"]');
    await guardSlot.locator('.pw-init-portrait').hover();
    const defeat = initiative.getByRole('button', { name: '标记战败 · 中庭石卫' });
    assert.equal(await defeat.locator('.fa-skull').count(), 1);
    await defeat.click();
    const skull = initiative.getByRole('button', { name: '取消战败标记 · 中庭石卫' });
    await skull.waitFor();
    const overlay = await skull.boundingBox();
    const faceBox = await guardSlot.locator('.pw-init-portrait').boundingBox();
    assert(overlay.width > faceBox.width * .65 && overlay.height > faceBox.height * .65);
    assert(Math.abs(overlay.x + overlay.width / 2 - faceBox.x - faceBox.width / 2) < 1);
    assert(Math.abs(overlay.y + overlay.height / 2 - faceBox.y - faceBox.height / 2) < 1);
    assert.equal((await calls('combatant.update')).at(-1).defeated, true);
    assert.deepEqual((await calls('toggleStatusEffect')).at(-1),
      { name: 'toggleStatusEffect', status: 'dead', overlay: true, active: true });
    assert.equal(await guardSlot.evaluate(node => node.classList.contains('defeated')), true);
    await page.mouse.move(width * .46, 175);
    await page.screenshot({ path: resolve(artifactDir, 'workspace-initiative-' + width + 'x' + height + '.png'),
      animations: 'disabled', scale: 'css' });
    if (width === 1280) await initiative.screenshot({
      path: resolve(artifactDir, 'workspace-initiative-carousel.png'), animations: 'disabled'
    });
    await initiative.getByRole('button', { name: '取消战败标记 · 中庭石卫' }).click();
    await initiative.getByRole('button', { name: '标记战败 · 中庭石卫' }).waitFor();
    assert.equal((await calls('toggleStatusEffect')).at(-1).active, false);
    await page.evaluate(() => fixture.hold());
    await nextTurn.click();
    await page.waitForFunction(() => document.querySelector('[data-focus="end-turn"]')?.disabled);
    assert.equal((await calls('nextTurn')).length, 1);
    await page.evaluate(() => fixture.cancel());
    await rollingTurn();
    const secondId = await page.evaluate(() => game.combat.turns[1].id);
    await turnCentered(secondId);
    await previousTurn.click();
    await rollingTurn();
    await turnCentered('combatant-mage');
    const lastId = await page.evaluate(() => game.combat.turns.at(-1).id);
    await previousTurn.click();
    await turnCentered(lastId);
    assert.equal(await initiative.locator('.pw-init-round-number').innerText(), '2');
    assert(await roundSeam());
    await nextTurn.click();
    await rollingTurn();
    await turnCentered('combatant-mage');
    assert.equal(await initiative.locator('.pw-init-round-number').innerText(), '3');
    assert(await roundSeam());

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await nextTurn.click();
    await turnCentered(secondId);
    assert.equal(await initiative.locator('.pw-init-slot').evaluateAll(slots =>
      slots.flatMap(slot => slot.getAnimations()).length), 0);
    await page.emulateMedia({ reducedMotion: 'no-preference' });

    await page.evaluate(() => {
      const guard = game.combat.turns.find(entry => entry.id === 'combatant-guard');
      for (let i = 0; i < 13; i++) game.combat.turns.push({ ...guard, id: 'extra-' + i });
      fixture.emit('updateCombat', game.combat);
    });
    await initiative.locator('[data-combatant-id="extra-12"]').waitFor();
    await page.setViewportSize({ width: 853, height: 480 });
    await turnCentered(secondId, false);
    assert(await initiative.locator('.pw-init-track').evaluate(track => track.scrollWidth > track.clientWidth));
    await nextTurn.click();
    await turnCentered('combatant-guard', false);
    await page.setViewportSize({ width, height });
    await turnCentered('combatant-guard', false);
    page.once('dialog', dialog => dialog.dismiss());
    await endCombat.click();
    await initiative.waitFor();
    page.once('dialog', dialog => dialog.accept());
    await endCombat.click();
    await initiative.waitFor({ state: 'detached' });
    assert.equal((await calls('endCombat')).length, 2);
    assert.deepEqual(errors, []);
    passed(viewport, '顶部先攻条：当前居中、横移与首尾分隔、窄窗与减少动态效果、原生战斗权限与操作');

    const longName = '雨后修道院北翼与旧钟塔地下回廊连通区第四幕WestWatchGalleryUpperWalkway20261130';
    const shortSceneName = '54325';
    await page.goto(url + '&active-scene-name=' + encodeURIComponent(longName) + '&inactive-scene-name=' + shortSceneName);
    await loaded();
    await page.mouse.move(width / 2, 138);
    assert.equal(await sceneToggle.getAttribute('title'), '切换场景 · ' + longName);
    assert.equal(await sceneToggle.getAttribute('aria-label'), '切换场景 · ' + longName);
    const sceneLayout = await sceneBar.evaluate(node => {
      const triggerButton = node.querySelector('.pw-scene-trigger');
      const trigger = triggerButton.getBoundingClientRect();
      const levels = node.querySelector('.pw-levels').getBoundingClientRect();
      const name = node.querySelector('.pw-scene-name');
      const caret = node.querySelector('.fa-chevron-down').getBoundingClientRect();
      const style = getComputedStyle(triggerButton);
      return {
        trigger: trigger.toJSON(), levels: levels.toJSON(),
        borderlessTrigger: style.borderTopWidth === '0px' && style.backgroundColor === 'rgba(0, 0, 0, 0)',
        nameEllipsized: name.scrollWidth > name.clientWidth && getComputedStyle(name).textOverflow === 'ellipsis',
        caretFits: caret.left >= name.getBoundingClientRect().right && caret.right < trigger.right
      };
    });
    assert.equal(sceneLayout.trigger.x, 16);
    assert.equal(sceneLayout.trigger.top, sceneLayout.levels.top);
    assert.equal(sceneLayout.trigger.height, sceneLayout.levels.height);
    assert.equal(sceneLayout.trigger.height, 44);
    assert(sceneLayout.trigger.right < sceneLayout.levels.left);
    assert(sceneLayout.borderlessTrigger && sceneLayout.nameEllipsized && sceneLayout.caretFits);
    assert(await page.evaluate(() => ['PW Cinzel', 'PW Noto Serif SC', 'PW Inter'].every(family =>
      [...document.fonts].some(face => face.family.replaceAll('"', '') === family && face.status === 'loaded'))));
    await party.waitFor();
    assert(await page.evaluate(() => {
      const shade = getComputedStyle(document.body, '::before');
      return shade.backgroundImage.includes('gradient') && shade.position === 'fixed'
        && shade.pointerEvents === 'none' && shade.top === '0px' && shade.bottom === '0px'
        && shade.left === '0px' && shade.right === '0px'
        && document.elementFromPoint(innerWidth / 2, 4)?.id === 'board'
        && ['.pw-dock', '.pw-party-unit'].every(selector => {
          const style = getComputedStyle(document.querySelector(selector));
          return style.backgroundImage === 'none' && style.backgroundColor === 'rgba(0, 0, 0, 0)' && style.boxShadow === 'none';
        });
    }));
    await sceneToggle.click();
    const fullScene = sceneMenu.locator('[aria-current="true"] > span:first-child');
    assert.equal(await fullScene.innerText(), longName);
    assert(await fullScene.evaluate(node => node.scrollWidth <= node.clientWidth && node.getClientRects()[0].height > 16));
    assert.equal(await sceneMenu.getByRole('button', { name: /^激活场景/ }).count(), 0);
    const longMenuWidth = (await sceneMenu.boundingBox()).width;
    if (width === 1280) {
      await page.mouse.move(width / 2, 138);
      await page.screenshot({ path: resolve(artifactDir, 'workspace-scene-picker-1280x720.png'), animations: 'disabled' });
    }
    await sceneMenu.getByRole('button', { name: shortSceneName, exact: true }).click();
    await page.getByRole('button', { name: '切换场景 · ' + shortSceneName }).waitFor();
    assert(await levelRail.isHidden());
    assert.equal((await calls('scene.nativeActivate')).length, 0);
    await sceneToggle.click();
    const longOption = sceneMenu.locator('.pw-scene-option').filter({ hasText: longName });
    const longLabel = longOption.locator('span').first();
    assert.equal((await sceneMenu.boundingBox()).width, longMenuWidth);
    assert(longMenuWidth > (await sceneToggle.boundingBox()).width);
    assert(await longLabel.evaluate(node => node.scrollWidth <= node.clientWidth
      && getComputedStyle(node).whiteSpace === 'nowrap'));
    await page.setViewportSize({ width: 560, height });
    await page.waitForFunction(() => {
      const menu = document.querySelector('.pw-scene-menu');
      const rightRail = document.querySelector('#sidebar-tabs');
      const label = menu?.querySelector('.pw-scene-option > span');
      return label && label.scrollWidth > label.clientWidth && getComputedStyle(label).textOverflow === 'ellipsis'
        && menu.getBoundingClientRect().right <= rightRail.getBoundingClientRect().left;
    });
    assert.equal(await longOption.getAttribute('title'), longName);
    await page.setViewportSize({ width, height });
    await page.evaluate(() => {
      game.user.isGM = true;
      fixture.emit('updateUser', game.user);
    });
    const activate = sceneMenu.getByRole('button', { name: '激活场景 · ' + shortSceneName });
    await activate.waitFor();
    assert.equal(await sceneMenu.getByRole('button', { name: /^激活场景/ }).count(), 1);
    assert(await longLabel.evaluate(node => node.scrollWidth <= node.clientWidth));
    if (width === 1280) {
      const menu = await sceneMenu.boundingBox();
      await page.screenshot({ path: resolve(artifactDir, 'workspace-scene-activation-1280x720.png'),
        clip: { x: 0, y: 0, width: Math.ceil(menu.x + menu.width + 18), height: Math.ceil(menu.y + menu.height + 12) },
        animations: 'disabled' });
    }
    await activate.press('Enter');
    await sceneToggle.locator('.pw-scene-live').waitFor();
    assert.deepEqual(await calls('scene.nativeActivate'), [{ name: 'scene.nativeActivate', scene: 'undercrypt' }]);
    await sceneToggle.click();
    assert.equal(await sceneMenu.locator('[aria-current="true"] .pw-scene-state').textContent(), '已激活');
    await page.evaluate(() => {
      const staleActivation = document.querySelector('.pw-scene-activate');
      game.user.isGM = false;
      staleActivation.click();
      fixture.emit('updateUser', game.user);
    });
    assert(await sceneMenu.isHidden());
    assert.equal((await calls('scene.nativeActivate')).length, 1);
    if (width === 1280) {
      await page.screenshot({ path: resolve(artifactDir, 'workspace-chat-expanded-1280x720.png'),
        clip: { x: width - 402, y: 0, width: 402, height }, animations: 'disabled' });
      await page.locator('#right-toggle').click();
      await page.locator('#sidebar-content').waitFor({ state: 'hidden' });
      await page.screenshot({ path: resolve(artifactDir, 'workspace-sidebar-collapsed-1280x720.png'), animations: 'disabled' });
    }
    assert.deepEqual(errors, []);
    passed(viewport, '右栏展开三边留白 16 px、收起后上下等距、场景下拉独立宽度、窄窗省略和 GM 原生激活');

    await page.goto(url);
    await loaded();
    const sceneControls = page.locator('#scene-controls');
    const leftMenus = page.locator('#scene-controls > menu');
    const screenshotLayerIcons = [
      ['tokens', 'user-large', 'move'], ['tiles', 'cubes', 'layers'], ['drawings', 'pencil', 'pen-tool'],
      ['walls', 'block-brick', 'brick-wall'], ['lighting', 'lightbulb', 'flame'], ['sounds', 'music', 'volume-2'],
      ['regions', 'game-board', 'shapes'], ['notes', 'bookmark', 'bookmark']
    ];
    const screenshotToolIcons = [
      ['select', 'expand', 'mouse-pointer'], ['target', 'bullseye', 'crosshair'], ['ruler', 'ruler', 'ruler'],
      ['unconstrainedMovement', 'ghost', 'hand'], ['das-theater', 'masks-theater', 'drama'],
      ['das-climb', 'person-running', 'footprints'], ['das-group-roll', 'dice-d20', 'dices'],
      ['das-gm-queue', 'list-check', 'list-checks'], ['das-combat-launch', 'swords', 'swords']
    ];
    await leftMenus.evaluateAll((menus, iconColumns) => {
      for (const [index, menu] of menus.entries()) {
        const layer = index === 0;
        const type = layer ? 'control' : 'tool';
        menu.innerHTML = iconColumns[index].map(([id, icon], position) => {
          const pressed = ['tokens', 'select', 'das-climb'].includes(id);
          const attributes = `type="button" data-action="${type}" data-${type}="${id}" aria-label="${id}" aria-pressed="${pressed}"`;
          const classes = `ui-control ${layer ? 'layer' : 'tool'}`;
          const glyph = `fa-solid fa-${icon}`;
          if (position % 3 === 0) return `<li><button class="${classes} ${glyph}" ${attributes}></button></li>`;
          const art = position % 3 === 1 ? `<i class="${glyph}" inert></i>`
            : `<div><svg data-icon="${icon}" aria-hidden="true" width="16" height="16" viewBox="0 0 16 16"><rect width="16" height="16"/></svg></div>`;
          return `<li><button class="${classes}" ${attributes}>${art}</button></li>`;
        }).join('');
      }
      Hooks.callAll('renderSceneControls');
    }, [screenshotLayerIcons, screenshotToolIcons]);
    for (const [id, , glyph] of [...screenshotLayerIcons, ...screenshotToolIcons]) {
      await mapIcon(sceneControls.getByRole('button', { name: id, exact: true }), glyph);
    }
    if (width === 1280) await sceneControls.screenshot({
      path: resolve(artifactDir, 'workspace-scene-control-icons.png'), animations: 'disabled'
    });
    const queue = sceneControls.getByRole('button', { name: 'das-gm-queue' });
    await page.addStyleTag({ content: '#scene-controls [data-tool="das-gm-queue"].das-queue-waiting::after { content: attr(data-count); }' });
    await queue.evaluate(node => {
      node.classList.add('das-queue-waiting');
      node.dataset.count = '3';
    });
    assert.equal(await queue.evaluate(node => getComputedStyle(node, '::after').content), '"3"');
    const select = sceneControls.getByRole('button', { name: 'select', exact: true });
    const authored = sceneControls.getByRole('button', { name: 'tiles', exact: true }).locator('i');
    await page.keyboard.press('Alt+w');
    await dock.waitFor({ state: 'detached' });
    assert(await select.evaluate(node => getComputedStyle(node, '::before').content.length > 2));
    assert(await authored.evaluate(node => getComputedStyle(node).display !== 'none'));
    await page.keyboard.press('Alt+w');
    await loaded();
    await mapIcon(select, 'mouse-pointer');

    await leftMenus.evaluateAll((menus, controls) => {
      for (const menu of menus) {
        for (const [label, icon] of controls) {
          const item = document.createElement('li');
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'ui-control';
          button.setAttribute('aria-label', label);
          const glyph = document.createElement('i');
          glyph.className = 'fa-solid fa-' + icon;
          button.append(glyph);
          button.onclick = () => { button.dataset.clicked = 'true'; };
          item.append(button);
          menu.append(item);
        }
      }
      menus[1].insertAdjacentHTML('beforeend', '<li><button type="button" data-action="tool" data-tool="legacy-combat" aria-label="旧版战斗工具"><div><svg data-icon="swords" aria-hidden="true"></svg></div></button></li>');
      Hooks.callAll('renderSceneControls');
    }, [
      ['地砖', 'table-cells'], ['墙壁', 'border-all'],
      ['放置灯光', 'lightbulb'], ['环境音', 'music'], ['放置笔记', 'book'],
      ['区域', 'shapes'], ['天气', 'cloud'], ['清除标记', 'eraser']
    ]);
    const legacy = sceneControls.getByRole('button', { name: '旧版战斗工具' });
    await mapIcon(legacy, 'swords');
    await legacy.evaluate(node => node.closest('li').remove());
    const unknown = leftMenus.last().getByRole('button', { name: '天气' });
    assert(await unknown.locator('i').evaluate(node => getComputedStyle(node).display !== 'none'));
    const measureTools = () => leftMenus.evaluateAll(menus => menus.map(menu => ({
      height: menu.getBoundingClientRect().height,
      bottom: menu.getBoundingClientRect().bottom,
      scrollHeight: menu.scrollHeight, clientHeight: menu.clientHeight, scrollTop: menu.scrollTop,
      lastBottom: menu.lastElementChild.getBoundingClientRect().bottom,
      scrollbarWidth: getComputedStyle(menu).scrollbarWidth
    })));
    const fullTools = await measureTools();
    assert(fullTools.every(menu => menu.height > 248 && menu.scrollHeight <= menu.clientHeight
      && menu.lastBottom <= menu.bottom && menu.bottom <= height - 16));
    const denseParty = await party.elementHandle();
    await page.waitForFunction(partyIsClear, denseParty);
    await page.screenshot({ path: resolve(artifactDir, 'workspace-tools-' + width + 'x' + height + '.png'),
      animations: 'disabled', scale: 'css' });

    const shortHeight = 400;
    await page.setViewportSize({ width, height: shortHeight });
    const shortTools = await measureTools();
    assert(shortTools.every(menu => menu.scrollHeight > menu.clientHeight && menu.scrollbarWidth === 'thin'
      && menu.lastBottom > menu.bottom && menu.bottom <= shortHeight - 16));
    const lastTool = leftMenus.last().getByRole('button', { name: '清除标记' });
    await lastTool.click();
    assert.equal(await lastTool.getAttribute('data-clicked'), 'true');
    const scrolledTools = await measureTools();
    assert(scrolledTools[1].scrollTop > 0 && scrolledTools[1].lastBottom <= scrolledTools[1].bottom);
    await page.waitForFunction(partyIsClear, denseParty);
    if (width === 1280) await page.screenshot({ path: resolve(artifactDir, 'workspace-tools-1280x400.png'),
      animations: 'disabled', scale: 'css' });
    await page.setViewportSize({ width, height });
    const restoredTools = await measureTools();
    assert.deepEqual(restoredTools, fullTools);
    assert.deepEqual(errors, []);
    passed(viewport, '两列 17 个 Lucide 图标、原生与 DAS 状态、关闭主题还原图标、短窗口滚动与组队 HUD 避让');

    await page.goto(url + '&party-resources=1');
    await loaded();
    const wizard = party.locator('[data-actor="mage"]');
    const fighter = party.locator('[data-actor="ally"]');
    const cleric = party.locator('[data-actor="party-cleric"]');
    const availableSlots = member => member.locator('.pw-party-slot > small').allTextContents();
    assert.deepEqual(await availableSlots(wizard), ['4', '3', '2', '3', '2', '2', '1', '0', '1']);
    assert.equal(await wizard.locator('.pw-party-slot-separator + [data-slot="spell6"]').count(), 1);
    assert.equal(await wizard.locator('[data-slot="spell8"].pw-party-slot-empty').count(), 1);
    assert.equal(await fighter.locator('[data-resource="superiority"]').innerText(), '卓越骰 3/4');
    assert.equal(await fighter.locator('.pw-party-resource-pip').count(), 4);
    assert.equal(await fighter.locator('.pw-party-resource-spent').count(), 1);
    assert.deepEqual(await availableSlots(cleric), ['3', '2', '1', '0']);
    const divinity = cleric.locator('[data-resource="divinity"]');
    assert.equal(await divinity.innerText(), '神力 1/2');
    assert.match(await divinity.getAttribute('title'), /引导神力 1\/2/);
    assert.equal(await divinity.locator('.pw-party-resource-pip').count(), 0);
    const spellMatrix = await cleric.locator('.pw-party-slots').boundingBox();
    const divinityBox = await divinity.boundingBox();
    assert(divinityBox.x > spellMatrix.x + spellMatrix.width
      && divinityBox.y < spellMatrix.y + spellMatrix.height && divinityBox.y + divinityBox.height > spellMatrix.y);
    if (width === 1280) {
      await page.screenshot({ path: resolve(artifactDir, 'workspace-party-resources-1280x720.png'), animations: 'disabled' });
    }
    await page.evaluate(() => {
      const superiorityPool = fixture.ally.items.get('superiority-pool');
      const divinityPool = fixture.cleric.items.get('divinity-pool');
      superiorityPool.system.uses.spent = 2;
      divinityPool.system.uses.spent = 2;
      fixture.mage.system.spells.spell1.value = 3;
      fixture.emit('updateItem', superiorityPool);
      fixture.emit('updateItem', divinityPool);
      fixture.emit('updateActor', fixture.mage);
    });
    await page.waitForFunction(() => {
      const party = document.querySelector('.pw-party-hud');
      return party.querySelector('[data-resource="superiority"]')?.textContent === '卓越骰 2/4'
        && party.querySelector('[data-resource="divinity"]')?.textContent === '神力 0/2'
        && party.querySelector('[data-actor="mage"] [data-slot="spell1"] small')?.textContent === '3';
    });
    assert.equal(await fighter.locator('.pw-party-resource-spent').count(), 2);
    assert.deepEqual(errors, []);
    passed(viewport, '设计稿的九环法术位、卓越骰和引导神力同屏，消耗后刷新');

    await page.goto(url + '&weapon-ammo=1');
    await loaded();
    await tab('Weapons').click();
    await count(5);
    const meleeName = await tile('rapier').locator('.pw-tile-name').boundingBox();
    for (const [weapon, value] of [['musket', '20'], ['hand-crossbow', '0'], ['longbow', '16']]) {
      const cell = tile(weapon);
      const counter = cell.locator('.pw-tile-ammo');
      assert.equal(await counter.innerText(), value);
      assert.match(await cell.getAttribute('aria-label'), new RegExp('弹药 ' + value + '$'));
      const [art, ammo, name, bounds] = await Promise.all([
        cell.locator('.pw-art').boundingBox(), counter.boundingBox(), cell.locator('.pw-tile-name').boundingBox(), cell.boundingBox()
      ]);
      assert(Math.abs((ammo.x + ammo.width / 2) - (art.x + art.width / 2)) < .5);
      assert(Math.abs((ammo.y + ammo.height / 2) - (art.y + art.height)) < .5);
      assert.equal(ammo.width, ammo.height);
      assert.equal(await counter.evaluate(node => getComputedStyle(node).borderRadius), '50%');
      assert.equal(name.y, meleeName.y);
      assert(ammo.y + ammo.height <= name.y && name.y + name.height <= bounds.y + bounds.height);
    }
    assert.equal(await tile('rapier').locator('.pw-tile-ammo').count(), 0);
    assert.equal(await tile('unarmed').locator('.pw-tile-ammo').count(), 0);
    assert.notEqual(await tile('hand-crossbow').locator('.pw-tile-ammo').getAttribute('data-empty'), null);
    if (width === 1280) await page.screenshot({ path: resolve(artifactDir, 'workspace-weapon-ammo-1280x720.png'), animations: 'disabled' });
    await tile('musket').click();
    assert.equal((await calls('item.use')).at(-1).item, 'musket');
    await page.evaluate(() => {
      const bullet = fixture.mage.items.get('bullet');
      bullet.system.quantity -= 1;
      fixture.emit('updateItem', bullet);
    });
    await page.waitForFunction(() => document.querySelector('[data-focus="tile:musket"] .pw-tile-ammo')?.textContent === '19');
    await page.evaluate(() => {
      const arrow = fixture.mage.items.get('arrow-magical');
      fixture.mage.items.delete(arrow.id);
      fixture.emit('deleteItem', arrow);
    });
    await page.waitForFunction(() => document.querySelector('[data-focus="tile:longbow"] .pw-tile-ammo')?.textContent === '13');
    assert.equal(await tile('hand-crossbow').locator('.pw-tile-ammo').innerText(), '0');
    assert.deepEqual(errors, []);
    passed(viewport, '圆形徽标居中叠在武器图标底边，远近战名称对齐，弹药消耗和移除后刷新');

    results.push({ viewport, spells, categoryCounts, ordinary, empty, expanded, collapsed, libraryView, capture, dasView, compactLibrary, scaledLayout,
      sidebarEdges: { expandedGaps: chatBorder.gaps, collapsedPanel: closedPanel.x, collapsedGaps },
      sceneLayout, toolbar: { full: fullTools, short: shortTools, scrolled: scrolledTools } });
    await page.close();
  }
  if (results.length) await writeFile(resolve(artifactDir, 'viewport-measurements.json'), JSON.stringify({
    chromium: browser.version(), environment: 'Chromium with mock Foundry fixture', dnd5eFixture: systemVersion, results
  }, null, 2) + '\n');
} finally {
  await browser?.close();
  await new Promise(done => server.close(done));
}
