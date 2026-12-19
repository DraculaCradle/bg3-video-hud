import { baseActorId, values } from './model.js';
import { append, button, el, icon } from './ui.js';

// Resolve against world actor ids even when the scene uses an unlinked token.
export function partyPlayers(users, actor, id = baseActorId(actor)) {
  const players = users.filter(user => !user.isGM);
  const assigned = players.filter(user => id && baseActorId(user.character) === id);
  return assigned.length ? assigned : players.filter(user => actor?.testUserPermission?.(user, 'OWNER'));
}

function nativeMenu(event, user) {
  const row = document.querySelector('#players .player[data-user-id="' + CSS.escape(user.id) + '"]');
  if (!row) return false;
  const rect = event.currentTarget.getBoundingClientRect();
  row.dispatchEvent(new MouseEvent('contextmenu', {
    bubbles: true, cancelable: true, button: 2,
    clientX: event.clientX || Math.max(1, rect.left + 8),
    clientY: event.clientY || Math.max(1, rect.bottom)
  }));
  return true;
}

const warn = message => globalThis.ui?.notifications?.warn(message);

export async function openPlayerSettings(game, id) {
  const target = values(game.users).find(user => user.id === id);
  if (!game.user?.isGM || !target || target.isGM || target.canUserModify?.(game.user, 'update') === false) {
    return warn('玩家或权限已变更，请重新选择。');
  }
  try {
    const sheet = target.sheet ?? new foundry.applications.sheets.UserConfig({ document: target });
    await sheet.render({ force: true });
  } catch (error) {
    console.warn('player-workspace | UserConfig', error);
    warn('无法打开该玩家的设置，请检查 Foundry 用户权限。');
  }
}

// The native player list may omit offline accounts. The GM picker reaches
// those accounts independently of scene visibility and token control.
function picker(host, anchor, game, candidates, title) {
  host.querySelector('.pw-player-picker')?.remove();
  const panel = el('div', 'pw-player-picker');
  panel.popover = 'auto';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', title);
  panel.append(append(el('strong'), icon('user-gear'), el('span', '', title)));
  const players = candidates().sort((a, b) => Number(b.active) - Number(a.active));
  if (!players.length) return warn('没有可选的玩家。');
  for (const user of players) {
    const name = user.name || user.id;
    const role = user.character?.name || '未分配角色';
    const status = user.active ? '在线' : '离线';
    const row = button(name + ' · ' + role + ' · ' + status, () => {
      panel.hidePopover();
      if (!candidates().includes(user)) return warn('玩家关联已变更，请重新选择。');
      openPlayerSettings(game, user.id);
    }, { iconOnly: true });
    row.dataset.playerId = user.id;
    row.append(append(el('span'), el('b', '', name), el('small', '', role)),
      el('small', user.active ? 'pw-player-connected' : '', status));
    panel.append(row);
  }
  host.append(panel);
  panel.ontoggle = () => { if (!panel.matches(':popover-open')) panel.remove(); };
  panel.showPopover();
  const rect = anchor.getBoundingClientRect();
  const left = rect.right + 8 + panel.offsetWidth <= innerWidth - 8 ? rect.right + 8 : rect.left - panel.offsetWidth - 8;
  panel.style.left = Math.max(8, left) + 'px';
  panel.style.top = Math.max(8, Math.min(rect.bottom - panel.offsetHeight, innerHeight - panel.offsetHeight - 8)) + 'px';
  panel.querySelector('button').focus({ preventScroll: true });
}

export function playerButton(host, game) {
  const node = button('玩家设置', () => {
    if (game.user.isGM) picker(host, node, game, () => values(game.users).filter(user => !user.isGM), '玩家设置');
  }, { className: 'pw-player-settings', iconOnly: true, iconName: 'user-gear' });
  node.setAttribute('aria-haspopup', 'dialog');
  return node;
}

export function bindPlayerMenu(node, game, member) {
  if (member && !game.user.isGM) return;
  const open = event => {
    if (!node.isConnected || (member && !game.user.isGM)) return;
    event.preventDefault();
    event.stopPropagation();
    // The drag handle always keeps the current user's original menu.
    if (!member) return nativeMenu(event, game.user);
    const candidates = () => member.actor
      ? partyPlayers(values(game.users), member.actor, member.id)
      : values(game.users).filter(user => !user.isGM && user.id === member.userId && !user.character);
    const players = candidates();
    if (!players.length) return warn('未找到关联的玩家，可从组队栏底部的玩家设置中选择。');
    if (players.length > 1) return picker(node.closest('.pw-party-hud'), node, game, candidates, '选择玩家 · ' + member.actor.name);
    if (!nativeMenu(event, players[0])) openPlayerSettings(game, players[0].id);
  };
  node.oncontextmenu = open;
  if (member) {
    node.setAttribute('aria-description', '右键或 Shift+F10 打开玩家设置');
    node.tabIndex = 0;
    node.onkeydown = event => {
      if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) open(event);
    };
  }
}
