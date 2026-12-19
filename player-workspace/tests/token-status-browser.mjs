import assert from 'node:assert/strict';
import { resolve } from 'node:path';

export async function testStatus(browser, origin, artifactDir) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 720 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(origin + '/tests/fixture/index.html');
  await page.waitForSelector('.pw-dock');
  await page.addScriptTag({ url: '/node_modules/pixi.js/dist/pixi.min.js' });
  await page.evaluate(async () => {
    await document.fonts.load('900 40px "Font Awesome 6 Free"');
    const app = new PIXI.Application({ width: 1000, height: 308, antialias: true, backgroundAlpha: 0, autoStart: false,
      resolution: 2, autoDensity: true, preserveDrawingBuffer: true });
    const panel = document.createElement('section');
    panel.id = 'arc';
    panel.style.cssText = 'position:fixed;inset:0 auto auto 0;z-index:64;background:linear-gradient(#15171a99,#171512dd),url(/tests/fixture/abbey.webp) center / cover';
    panel.append(app.view);
    app.view.style.display = 'block';
    document.body.append(panel);
    const portrait = await PIXI.Assets.load('/tests/fixture/portrait.webp');
    const symbols = ['\uf06c','\uf06d','\uf2dc','\uf0e7','\uf132','\uf6e2','\uf004','\uf54c'];
    const art = symbols.map((glyph, i) => {
      const image = document.createElement('canvas');
      image.width = image.height = 100;
      const ctx = image.getContext('2d');
      ctx.fillStyle = ['#205934','#8e311e','#295a7e','#8f5a18','#383273','#71547a','#971e41','#336360'][i];
      ctx.fillRect(0,0,100,100);
      ctx.font = '900 56px "Font Awesome 6 Free"';
      ctx.fillStyle = '#fff4cf';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(glyph,50,52);
      return PIXI.Texture.from(image);
    });
    game.modules.set('dnd5e-combat', { active: true });
    window.samples = [1,2,5,8].map((count, j) => {
      const token = new PIXI.Container();
      app.stage.addChild(token);
      token.position.set(35+250*j,54);
      const circle = token.addChild(new PIXI.Graphics().beginFill(0xffffff).drawCircle(90,90,90).endFill());
      const photo = token.addChild(new PIXI.Sprite(portrait));
      photo.width = photo.height = 180;
      photo.mask = circle;
      token.addChild(new PIXI.Graphics().lineStyle(7,[0x87b68a,0xdaae65,0x598dc4,0xb397d8][j]).drawCircle(90,90,86));
      const effects = token.effects = token.addChild(new PIXI.Container());
      effects.bg = effects.addChild(new PIXI.Graphics());
      const sprites = art.slice(0,count).map((texture,i) => {
        const icon = effects.addChild(new PIXI.Sprite(texture));
        icon.width = icon.height = 36;
        icon.y = i*36;
        return icon;
      });
      effects.overlay = effects.addChild(new PIXI.Sprite(art[1]));
      effects.overlay.anchor.set(0.5);
      effects.overlay.position.set(90,90);
      effects.overlay.visible = false;
      if (j === 2) {
        token.detectionFilter = {};
        token.addChild(new PIXI.Graphics().lineStyle(3,0x8ccdff).beginFill(0x111923).drawCircle(14,14,23).endFill());
        const ear = token.addChild(new PIXI.Text('\uf2a2',{fontFamily:'Font Awesome 6 Free',fontWeight:'900',fontSize:24,fill:0x8ccdff}));
        ear.anchor.set(0.5);
        ear.position.set(14,14);
      }
      const label = token.addChild(new PIXI.Text(['单个状态','偶数对称','DAS 感知提示','多状态排列'][j],
        {fontFamily:'Noto Serif CJK SC',fontSize:18,fill:0xf2e2bd,fontWeight:'bold'}));
      label.anchor.set(0.5);
      label.position.set(90,215);
      token.document = { getSize: () => ({width:180,height:180}), parent:{grid:{size:180}} };
      token.renderFlags = {set(flags) { token.restoreRequested = flags.refreshEffects; }};
      fixture.emit('drawToken',token);
      return { token, sprites };
    });
    app.render();
    canvas.app = app;
    const sample = samples[0];
    const token = sample.token;
    token.actor = fixture.mage;
    token.effects.children[1].effectId = 'fx1';
    token.id = 'arc-token';
    canvas.tokens.placeables.push(token);
  });
  await page.locator('#arc').screenshot({ path:resolve(artifactDir,'token-status.png') });
  const tooltip = page.locator('.pw-status-preview');
  // The effects container can outlive the texture during an item use. Pixi
  // 7 clears the UVs and orig on destroy, even when the sprite is still live.
  await page.evaluate(() => {
    const { token, sprites } = samples[0];
    const item = fixture.mage.items.get('rapier');
    const use = item.use;
    window.used = 0;
    // Some token implementations derive bounds from the composite display
    // list. A redraw while hovered must not traverse those effect children.
    token.w = token.h = 180;
    Object.defineProperty(token, 'bounds', { get() { return token.effects.getBounds(); } });
    item.use = async () => {
      fixture.emit('hoverToken', token, true);
      window.used++;
      const icon = sprites[0];
      window.previousArt = icon.texture;
      icon.texture = PIXI.Texture.from(document.createElement('canvas'));
      icon.texture.destroy(false);
      fixture.emit('updateActiveEffect', fixture.mage.temporaryEffects[0]);
      item.use = use;
    };
  });
  await page.locator('[data-focus="tile:rapier"]').click({ timeout: 3000 });
  await page.mouse.move(125, 56);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await page.evaluate(() => window.used), 1);
  assert.deepEqual(await page.evaluate(() => fixture.warnings), []);
  assert(await page.locator('.pw-dock').isVisible());
  assert(await page.locator('.pw-token-hover').isVisible());
  assert.deepEqual(errors, []);
  assert.equal(await tooltip.count(), 0);
  await page.evaluate(() => {
    const { token, sprites } = samples[0];
    fixture.emit('hoverToken', token, false);
    fixture.emit('refreshToken', token, { refreshPosition: true });
    if (sprites[0].mask) throw Error('Retired texture still has a status mask');
    sprites[0].texture = window.previousArt;
    fixture.emit('refreshToken', token, { refreshEffects: true });
    // A child counter can be between destruction and removal, too.
    const counter = sprites[0].addChild(new PIXI.Sprite(PIXI.Texture.from(document.createElement('canvas'))));
    counter.texture.destroy(false);
    window.retiredCounter = counter;
  });
  await page.mouse.move(126, 56);
  await tooltip.waitFor({ timeout: 2500 });
  await page.evaluate(() => window.retiredCounter.destroy());
  assert.deepEqual(errors, []);
  assert.deepEqual(await page.evaluate(() => fixture.warnings), []);
  await page.mouse.move(125, 147);
  await tooltip.waitFor({ state: 'detached', timeout: 2500 });
  await page.mouse.move(125,56);
  await tooltip.waitFor({timeout:2500});
  assert.match(await tooltip.innerText(), /抵挡伤害/);
  assert.doesNotMatch(await tooltip.innerText(), /秘密/);
  await page.locator('#arc').screenshot({path:resolve(artifactDir,'token-preview.png')});
  await page.mouse.move(125,147);
  await tooltip.waitFor({state:'detached',timeout:2500});
  await page.evaluate(() => {
    canvas.tokens.placeables.pop();
    const effect = fixture.mage.temporaryEffects[0];
    effect.origin = fixture.mage.uuid + '.Item.rapier';
    const icon = samples[0].sprites[0];
    delete icon.effectId;
    icon.texture.textureCacheIds.push(effect.img);
    canvas.tokens.placeables.push(samples[0].token);
  });
  await page.mouse.move(125,56);
  await tooltip.waitFor({timeout:2500});
  assert.match(await tooltip.innerText(), /轻巧的单手刺击武器/);
  assert.doesNotMatch(await tooltip.innerText(), /只有 GM 可见/);
  await page.evaluate(()=>{ canvas.tokens.placeables.pop(); fixture.emit('canvasPan',canvas); });
  await tooltip.waitFor({state:'detached',timeout:2500});
  // A native/third-party use can still reject after it spent a charge.
  // The HUD must report the uncertainty and must not replay the use.
  await page.evaluate(() => {
    window.nativeUses = 0;
    fixture.mage.items.get('rapier').use = async () => {
      window.nativeUses++;
      const sprite = new PIXI.Sprite(PIXI.Texture.from(document.createElement('canvas')));
      sprite.texture.destroy(false);
      sprite.getBounds(true);
    };
  });
  await Promise.all([
    page.waitForEvent('console', { timeout: 6000, predicate: m =>
      m.type() === 'error' && m.text().includes('uvsFloat32') }),
    page.locator('[data-focus="tile:rapier"]').click({ timeout: 3000 })
  ]);
  await page.waitForFunction(() => fixture.warnings.length > 0);
  assert.match(await page.evaluate(() => fixture.warnings.at(-1)), /可能已结算/);
  assert.equal(await page.evaluate(() => window.nativeUses), 1);
  assert.deepEqual(errors, []);
  const checks = await page.evaluate(async () => {
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const { token, sprites } = samples[2];
    const icon = sprites[0], effects = token.effects, mask = icon.mask;
    const results = {
      clip: samples.every(({sprites}) => sprites.every(s => {
        const centre = s.mask.toGlobal(new PIXI.Point());
        const box = s.getBounds();
        return Math.abs(centre.x - box.x - box.width/2) < 0.01
          && Math.abs(centre.y - box.y - box.height/2) < 0.01;
      })),
      settings: game.settings.get('player-workspace','circularTokens') === false
        && game.settings.get('player-workspace','statusArc') === true,
      masked: samples.every(({sprites}) => sprites.every(s => s.mask instanceof PIXI.Graphics)),
      centred: Math.abs(samples[0].sprites[0].getBounds().x + samples[0].sprites[0].width / 2 - 125) < 0.01,
      clean: effects.children.length === 7 && !effects.overlay.mask && effects.overlay.x === 90
    };
    effects.overlay.visible = true;
    icon.position.set(0,0);
    fixture.emit('refreshToken', token, {refreshEffects:true});
    results.refresh = icon.x !== 0 && icon.mask === mask && !effects.overlay.mask && effects.overlay.x === 90;
    sprites[4].destroy({children:true});
    fixture.emit('refreshToken', token, {refreshEffects:true});
    results.reflow = Math.abs(sprites[1].x + sprites[2].x + sprites[1].width - 180) < 0.01;
    token.document.hidden = true;
    fixture.emit('refreshToken',token,{refreshVisibility:true});
    results.restore = !icon.mask && icon.x === 0 && icon.width === 36 && mask.destroyed && token.restoreRequested;
    token.document.hidden = false;
    const other = icon.mask = icon.addChild(new PIXI.Graphics());
    fixture.emit('refreshToken',token,{refreshEffects:true});
    results.external = icon.mask === other && !other.destroyed;
    fixture.emit('destroyToken',samples[0].token);
    results.destroy = !samples[0].sprites[0].mask;
    game.settings.set('player-workspace', 'statusArc', false);
    await frame();
    results.off = !samples[1].sprites[0].mask;
    game.settings.set('player-workspace', 'statusArc', true);
    await frame();
    fixture.emit('drawToken', samples[1].token);
    results.on = Boolean(samples[1].sprites[0].mask);
    fixture.emit('canvasTearDown');
    results.teardown = !samples[1].sprites[0].mask;
    return results;
  });
  for (const [key, ok] of Object.entries(checks)) assert(ok, key);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('PASS PixiJS · 动作后纹理销毁与替换、悬浮恢复、圆形状态、居中重排、覆盖图、外部遮罩、隐藏与清理');
}
