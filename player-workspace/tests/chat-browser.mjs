import assert from 'node:assert/strict';

// Use the sidebar itself. The fixture owns the chat transport and native windows.
export async function testChatDice(browser, url) {
  for (const gm of [false, true]) {
    const page = await browser.newPage({viewport:{width:1280,height:720}});
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      await page.goto(url + '&das=full' + (gm ? '&initiative=gm' : ''));
      const buttons = page.locator('.pw-chat-dice');
      await buttons.waitFor();
      const die = faces => buttons.getByRole('button', {name:'D' + faces, exact:true});
      const input = page.getByRole('textbox', {name:'模拟聊天输入'});
      const calls = () => page.evaluate(() => fixture.calls.filter(c => c.name === 'chat.processMessage'));
      assert.equal(await page.evaluate(() => game.user.isGM), gm);
      const expected = [];
      await input.fill('保留草稿');
      for (const [i, mode] of ['public','gm','blind','self','ic','public'].entries()) {
        await page.locator('#message-modes [data-mode="' + mode + '"]').click();
        const faces = [20,12,10,8,6,4][i];
        await die(faces).click();
        expected.push({name:'chat.processMessage',content:'/r 1d' + faces,mode});
      }
      assert.equal(await input.textContent(), '保留草稿');
      await input.fill('/r 1d12');
      await input.press('Enter');
      await input.fill('/r 1d8');
      await page.locator('.pw-chat-send').click();
      for (const faces of [12,8]) expected.push({name:'chat.processMessage',content:'/r 1d' + faces,mode:'public'});
      assert.deepEqual(await calls(), expected);

      // Keep the native request pending behind a sheet, including across a HUD refresh.
      await page.evaluate(() => {
        const chat = ui.chat, process = chat.processMessage.bind(chat);
        const apps = new Set();
        foundry.applications ??= {};
        foundry.applications.dice = {RollResolver:{instances:() => apps.values()}};
        chat.processMessage = async command => {
          await process(command);
          return new Promise(resolve => {
            const element = document.createElement('form');
            element.className = 'application roll-resolver';
            element.style.cssText = 'position:fixed;top:180px;left:200px;z-index:50;background:black;padding:12px';
            element.innerHTML = '<input type="number"><button>确认</button>';
            const cover = document.createElement('div');
            cover.className = 'application rpg-sheet';
            cover.style.cssText = 'position:fixed;inset:0 400px 0 0;z-index:60;background:black';
            document.body.append(element,cover);
            const app = {
              rendered:true, minimized:true,
              async maximize() { this.minimized = false; },
              bringToFront() { if (!this.minimized) element.style.zIndex = '70'; }
            };
            apps.add(app);
            element.onsubmit = event => {
              event.preventDefault();
              app.rendered = false;
              apps.delete(app);
              fixture.emit('closeRollResolver',app);
              element.remove();
              cover.remove();
              resolve();
            };
            fixture.emit('renderRollResolver',app,element);
            fixture.emit('updateChatMessage',{});
            fixture.emit('renderChatLog');
          });
        };
      });
      await die(20).click();
      const busy = buttons.locator('[aria-busy=true]');
      assert.equal(await busy.isDisabled(),true);
      await busy.evaluate(node => node.click());
      assert.equal(await page.locator('.roll-resolver').count(),1);
      await buttons.getByRole('button',{name:'返回掷骰窗口'}).click();
      await page.locator('.roll-resolver input').fill('19');
      await page.locator('.roll-resolver button').click();
      assert.equal(await buttons.locator('.pw-chat-resume').count(),0);
      assert.equal(await die(20).isEnabled(),true);
      assert.equal((await calls()).length,expected.length+1);

      await page.evaluate(() => { ui.chat.processMessage = async () => { throw Error('模拟失败'); }; });
      await die(12).click();
      assert.equal(await die(12).isEnabled(),true);
      await page.evaluate(() => { delete ui.chat.processMessage; });
      await die(8).click();
      assert.match(await page.evaluate(() => fixture.warnings.at(-2)), /模拟失败/);
      assert.match(await page.evaluate(() => fixture.warnings.at(-1)), /未提交掷骰/);
      assert.deepEqual(errors,[]);
      console.log('PASS · ' + (gm ? 'GM' : 'PC') + ' chat dice, modes, draft, Enter, send, pending roll recovery and errors');
    } finally { await page.close(); }
  }
}
