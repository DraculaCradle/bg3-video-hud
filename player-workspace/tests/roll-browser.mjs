import assert from 'node:assert/strict';

export async function testRollRefresh(browser, url) {
  const page = await browser.newPage({viewport:{width:1280, height:720}});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    await page.goto(url + '&spells=120&das=full');
    await page.waitForSelector('.pw-dock');
    await page.evaluate(() => {
      fixture.setPartySize(7);
      const scene = canvas.scene;
      scene.tokens = new Map();
      for (const t of canvas.tokens.placeables) {
        if (['ally-5','ally-6'].includes(t.actor.id)) t.visible = false;
        scene.tokens.set(t.id, {...t.document, actorId:t.actor.id, actor:t.actor, object:t});
      }
      game.actors.get = id => id.startsWith('npc-') ? {type:'npc'} : undefined;
      window.counts = {actors:0, origins:0, rules:0, double:0};
      for (let i=0; i<100; i++) scene.tokens.set('npc-'+i, {
        actorId:'npc-'+i, object:null, get actor() { counts.actors++; return {type:'npc'}; }
      });
      for (let i=0; i<1000; i++) game.messages.set('extra-'+i, {
        id:'extra-'+i, speaker:{actor:'other'}, type:'attack', isContentVisible:true, visible:true,
        getOriginatingMessage() { counts.origins++; return this; }
      });
      const content = game.modules.get('dnd5e-combat').api.content;
      const original = content.of;
      content.of = (...args) => { counts.rules++; return original(...args); };
      document.querySelector('.map-token[data-token="mage-token"]').ondblclick = () => counts.double++;
    });
    await page.waitForFunction(() => document.querySelectorAll('.pw-party-unit').length === 7);
    const baseline = await page.evaluate(() => ({...counts}));
    assert.equal(baseline.actors, 0);
    assert.equal(baseline.origins, 0);
    assert(baseline.rules > 0);
    const mage = page.locator('.map-token[data-token="mage-token"]');
    for (let i=0;i<10;i++) {
      await page.evaluate(() => {
        fixture.emit('updateChatMessage', {});
        fixture.emit('targetToken',game.user);
        fixture.emit('dnd5e-combat.targeting',null);
        fixture.setDasAwaiting([]);
      });
      await mage.dblclick();
    }
    assert.deepEqual(await page.evaluate(() => counts), {...baseline,double:10});

    // A token under the unoccupied section of the transparent dock stays clickable.
    const point = await page.evaluate(() => {
      const lane = document.querySelector('.pw-lane').getBoundingClientRect();
      const x = lane.right - 10, y = lane.top + 25;
      const token = document.querySelector('.map-token[data-token="mage-token"]');
      Object.assign(token.style, {left:x+'px',top:y+'px',transform:'translate(-50%,-50%)'});
      return {x,y};
    });
    await page.mouse.dblclick(point.x, point.y);
    assert.equal(await page.evaluate(() => counts.double), 11);

    // Simulate a roll prompt opening after a HUD click but before the queued paint.
    const result = await page.evaluate(async () => {
      document.body.style.setProperty('--z-index-app','45');
      document.querySelector('[data-focus="search"]').click();
      const input = document.createElement('input');
      input.id = 'roll';
      input.style.cssText = 'position:fixed;left:30px;bottom:45px;width:120px;height:30px;z-index:45';
      document.body.prepend(input);
      input.focus();
      await new Promise(requestAnimationFrame);
      const visible = document.elementFromPoint(56,innerHeight-56) === input;
      const focused = document.activeElement === input;
      input.remove();
      return {visible, focused};
    });
    assert.deepEqual(result,{visible:true,focused:true});
    const click = key => page.locator('[data-focus="'+key+'"]').click();
    await click('more');
    await click('combat-log');
    await page.waitForSelector('.pw-log-open');
    const open = await page.evaluate(()=>({...counts}));
    assert(open.origins >= 1000);
    await page.evaluate(()=>{
      const next = {...game.messages.get('usage-example'), id:'new',title:'新检定'};
      game.messages.set(next.id,next);
      fixture.emit('createChatMessage',next);
    });
    await page.getByText('新检定',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>counts.rules),open.rules);
    await click('close-combat-log');
    await page.waitForSelector('.pw-log-open',{state:'detached'});
    await page.evaluate(()=>{
      for(let i=0;i<20;i++) fixture.setHp(i,40,0);
    });
    await page.waitForFunction(()=>document.querySelector('[data-actor="mage"] .pw-party-hp-number')?.textContent === '19/40');
    assert.deepEqual(errors,[]);
    console.log('PASS · 7 PCs, 10 chat updates and Token double-clicks, no idle log scans or rule rebuilds, roll focus, live log and final HP');
  } finally { await page.close(); }
}
