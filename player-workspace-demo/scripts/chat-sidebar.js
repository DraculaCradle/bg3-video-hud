import { append, button, el } from './ui.js';

export class ChatSidebar {
  constructor(selected, warn) {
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
      this.dice.append(button('D' + faces, () => ui.chat?.processMessage?.('/r 1d' + faces)?.catch(warn)));
    }

    this.send = button('发送消息', () => {
      const editor = this.send.parentElement?.querySelector('.editor-content [contenteditable="true"], .editor-content[contenteditable="true"]');
      if (!editor) return;
      editor.focus();
      // Use Foundry's editor shortcut so submission also preserves chat history and hooks.
      editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
    }, { className: 'pw-chat-icon pw-chat-send', iconOnly: true });
  }

  render() {
    const chat = document.querySelector('#sidebar #chat.chat-sidebar');
    if (chat && this.header.parentElement !== chat) chat.append(this.header, this.dice);
    const input = document.querySelector('#sidebar #chat #chat-message, #chat-notifications #chat-message');
    if (input && this.send.parentElement !== input) input.append(this.send);
  }

  hide() {
    this.header.remove();
    this.dice.remove();
    this.send.remove();
  }
}
