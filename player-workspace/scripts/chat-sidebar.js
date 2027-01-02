import { append, button, el } from './ui.js';

export class ChatSidebar {
  constructor(selected, warn) {
    this.warn = warn;
    const sheet = button('打开人物卡', () => selected()?.sheet?.render?.({ force: true }), {
      className: 'pw-chat-icon pw-chat-sheet', iconOnly: true
    });
    const popout = button('弹出聊天窗口', () => ui.chat?.renderPopout?.()?.catch(warn), {
      className: 'pw-chat-icon pw-chat-popout', iconOnly: true
    });
    this.header = append(el('header', 'pw-chat-header'), el('h2', '', '聊天信息'), sheet, popout);

    this.dice = el('div', 'pw-chat-dice');
    this.dice.setAttribute('role', 'group');
    this.dice.setAttribute('aria-label', '快捷掷骰');
    for (const faces of [20, 12, 10, 8, 6, 4]) {
      const die = button('D' + faces, async () => {
        if (die.disabled) return;
        const chat = globalThis.ui?.chat;
        if (typeof chat?.processMessage !== 'function') return warn('聊天栏尚未就绪，未提交掷骰。');
        die.disabled = true;
        die.setAttribute('aria-busy', 'true');
        die.title = '等待 D' + faces + ' 掷骰结果';
        try {
          // The native promise includes manual fulfillment. A hook may also
          // handle the command and return no document. Never roll again here.
          await chat.processMessage('/r 1d' + faces);
        } catch (error) {
          warn(error);
        } finally {
          die.disabled = false;
          die.removeAttribute('aria-busy');
          die.title = 'D' + faces;
        }
      });
      this.dice.append(die);
    }

    this.send = button('发送消息', () => {
      const editor = this.send.parentElement?.querySelector('.editor-content [contenteditable="true"], .editor-content[contenteditable="true"]');
      if (!editor) return;
      editor.focus();
      // Use Foundry's editor shortcut so submission also preserves chat history and hooks.
      editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
    }, { className: 'pw-chat-icon pw-chat-send', iconOnly: true });
  }

  updateResolvers() {
    if (!this.dice.isConnected) return;
    for (const entry of this.dice.querySelectorAll('.pw-chat-resume')) entry.remove();
    // Include rolls started in the editor or on a sheet. Do not infer which
    // chat command owns a resolver, or read the formula or private results.
    const Resolver = globalThis.foundry?.applications?.dice?.RollResolver;
    const apps = Array.from(Resolver?.instances?.() ?? []).filter(app => app.rendered);
    apps.forEach((app, index) => {
      const label = '返回掷骰窗口' + (apps.length > 1 ? ' ' + (index + 1) : '');
      this.dice.append(button(label, async () => {
        try {
          if (app.minimized) await app.maximize();
          if (app.rendered) app.bringToFront();
        } catch (error) {
          this.warn(error);
        }
      }, { className: 'pw-chat-resume' }));
    });
  }

  render() {
    const chat = document.querySelector('#sidebar #chat.chat-sidebar');
    if (chat && this.header.parentElement !== chat) chat.append(this.header);
    if (chat && this.dice.parentElement !== chat) {
      chat.append(this.dice);
      this.updateResolvers();
    }
    const input = document.querySelector('#sidebar #chat #chat-message, #chat-notifications #chat-message');
    if (input && this.send.parentElement !== input) input.append(this.send);
  }

  hide() {
    this.header.remove();
    for (const entry of this.dice.querySelectorAll('.pw-chat-resume')) entry.remove();
    this.dice.remove();
    this.send.remove();
  }
}
