import { canEndTurn } from './actions.js';
import { canUseActor, values } from './model.js';
import { append, button, el, icon, image } from './ui.js';

function participants(combat, user) {
  return values(combat?.turns).filter(entry => entry && (user.isGM || (!entry.hidden && entry.visible !== false)));
}

function canUpdate(entry, user, changes) {
  return Boolean(entry && (entry.canUserModify?.(user, 'update', changes) ?? (user.isGM || entry.isOwner)));
}

function targetPosition(entry, canvas) {
  const token = entry.token;
  const center = token?.object?.center;
  if (!canvas?.ready || typeof canvas.animatePan !== 'function' || !token?.object?.visible
    || (token.parent?.id ?? entry.sceneId) !== canvas.scene?.id
    || !Number.isFinite(center?.x) || !Number.isFinite(center?.y)) return null;
  return { x: center.x, y: center.y };
}

function viewEntry(entry, user, canvas) {
  const actor = entry.actor;
  const canSeeHealth = user.isGM || canUseActor(actor, user) || actor?.testUserPermission?.(user, 'OBSERVER');
  const hp = canSeeHealth ? actor?.system?.attributes?.hp : null;
  const percent = Number.isFinite(hp?.value) && Number.isFinite(hp?.max) && hp.max > 0
    ? Math.min(100, Math.max(0, hp.value * 100 / hp.max)) : null;
  return {
    id: entry.id, name: entry.name || '参战者', image: entry.img || actor?.img,
    initiative: Number.isFinite(entry.initiative) ? entry.initiative : null,
    defeated: Boolean(entry.isDefeated), hidden: Boolean(entry.hidden),
    side: Math.sign(entry.token?.disposition ?? 0), health: percent, canPan: Boolean(targetPosition(entry, canvas)),
    canRoll: user.isGM || entry.isOwner === true,
    canEdit: canUpdate(entry, user, { initiative: entry.initiative }),
    canDefeat: canUpdate(entry, user, { defeated: !entry.isDefeated })
  };
}

function hint(node, description) {
  if (globalThis.game?.tooltip) {
    node.dataset.tooltip = el('span', '', description).innerHTML;
    node.dataset.tooltipClass = 'pw-initiative-tooltip';
  } else node.title = description;
}

function defeatedIcon() {
  const config = globalThis.CONFIG;
  const id = config?.specialStatusEffects?.DEFEATED;
  const status = values(config?.statusEffects).find(effect => effect?.id === id);
  const src = status?.img || config?.controlIcons?.defeated;
  return src ? image(src) : icon('skull');
}

export class InitiativeBar {
  constructor(game, refresh, warn) {
    Object.assign(this, { game, refresh, warn });
    this.pending = new WeakSet();
    this.node = el('section', 'pw-initiative-bar');
    this.node.setAttribute('aria-label', '战斗先攻顺序');
    this.track = el('div', 'pw-init-track');
    this.track.setAttribute('role', 'group');
    this.track.setAttribute('aria-label', '参战顺序');
    this.round = el('strong', 'pw-init-round-number');
    const counter = append(el('div', 'pw-init-round'), el('span', '', 'ROUND'), this.round);
    this.previous = button('上一回合', () => this.changeTurn('previousTurn'), { iconName: 'chevron-left', iconOnly: true });
    this.next = button('下一回合', () => this.changeTurn('nextTurn'), { iconName: 'chevron-right', iconOnly: true });
    this.end = button('结束战斗', () => this.run(this.combat, combat => {
      if (this.isCurrent(combat) && this.game.user.isGM) return combat.endCombat();
    }), { iconName: 'flag-checkered', className: 'pw-init-end' });
    this.end.setAttribute('aria-label', '结束战斗');
    this.node.append(counter, this.previous, this.track, this.next, this.end);
  }

  get visible() { return this.node.isConnected; }
  busy(combat) { return this.pending.has(combat); }

  isCurrent(combat) {
    return Boolean(combat && combat === this.game.combat && combat.isActive !== false);
  }

  async run(combat, run) {
    if (!combat || combat !== this.game.combat || this.busy(combat)) return;
    this.pending.add(combat);
    this.refresh();
    try { return await run(combat); }
    catch (error) { this.warn(error); }
    finally {
      this.pending.delete(combat);
      this.refresh();
    }
  }

  canAdvance(combat) {
    const { user } = this.game;
    return Boolean(combat?.started && (user.isGM || (
      canEndTurn(combat.combatant?.actor, null, user, combat) &&
      (combat.canUserModify?.(user, 'update', { turn: combat.turn ?? 0 }) ?? true)
    )));
  }

  changeTurn(action) {
    if (!this.isCurrent(this.combat)) return;
    return this.run(this.combat, combat => {
      const allowed = action === 'nextTurn' ? this.canAdvance(combat) : combat.started && this.game.user.isGM;
      if (allowed) return combat[action]();
    });
  }

  withEntry(combat, id, callback) {
    const entry = this.isCurrent(combat) && participants(combat, this.game.user).find(entry => entry.id === id);
    if (entry) return callback(entry);
  }

  render(canvas) {
    const combat = this.game.combat;
    const entries = this.isCurrent(combat) && canvas?.ready ? participants(combat, this.game.user) : [];
    if (!entries.length) return this.hide();
    if (!this.visible) document.body.append(this.node);
    const sameCombat = this.combat === combat;
    this.combat = combat;
    const rows = entries.map(entry => viewEntry(entry, this.game.user, canvas));
    const currentIndex = combat.started ? rows.findIndex(row => row.id === combat.combatant?.id) : -1;
    const current = rows[currentIndex]?.id ?? null;
    this.round.textContent = combat.round ?? 0;
    this.previous.disabled = this.busy(combat) || !combat.started || !this.game.user.isGM || typeof combat.previousTurn !== 'function';
    this.next.disabled = this.busy(combat) || !this.canAdvance(combat) || typeof combat.nextTurn !== 'function';
    this.end.hidden = !this.game.user.isGM || typeof combat.endCombat !== 'function';
    this.end.disabled = this.busy(combat);

    if (this.edit) {
      const row = rows.find(row => row.id === this.edit.row.id);
      if (this.edit.combat === combat && row?.canEdit && row.initiative === this.edit.row.initiative) return;
      this.edit = null;
      this.signature = null;
    }
    const signature = JSON.stringify([combat.id, current, this.busy(combat), rows]);
    if (signature === this.signature) return;
    this.signature = signature;
    const changedTurn = current !== this.activeTurn;
    if (sameCombat && current && this.activeTurn && !this.node.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const slots = [...this.track.children];
      if (changedTurn || slots.some(slot => slot.getAnimations().length > 0)) {
        const left = this.track.getBoundingClientRect().left;
        this.transitionFrom = new Map(slots.map(slot => [slot.dataset.combatantId, slot.getBoundingClientRect().left - left]));
      }
    }
    if (current && (!sameCombat || changedTurn || rows.length !== this.track.childElementCount)) this.centerTurn = true;
    this.activeTurn = current;
    const focused = this.track.contains(document.activeElement) && document.activeElement.dataset.initFocus;
    const scroll = this.track.scrollLeft;
    const behind = Math.floor((rows.length - 1) / 2);
    const start = current === null ? 0 : (currentIndex - behind + rows.length) % rows.length;
    const order = [...rows.slice(start), ...rows.slice(0, start)];
    this.track.classList.toggle('pw-init-even', current !== null && rows.length % 2 === 0);
    this.track.replaceChildren(...order.map(row =>
      this.card(combat, row, current === row.id, current !== null && rows.length > 1 && row === rows[0])));
    this.track.scrollLeft = scroll;
    if (focused) [...this.track.querySelectorAll('[data-init-focus]')].find(node => node.dataset.initFocus === focused)
      ?.focus({ preventScroll: true });
  }

  card(combat, row, current, roundStart) {
    const score = row.initiative ?? '—';
    const description = [row.name, row.initiative === null ? '尚未投掷先攻' : '先攻 ' + score,
      row.defeated && '已战败', row.hidden && '已隐藏'].filter(Boolean).join(' · ');
    const slot = el('div', 'pw-init-slot');
    slot.dataset.combatantId = row.id;
    slot.classList.toggle('current', current);
    slot.classList.toggle('defeated', row.defeated);
    slot.classList.toggle('hidden-combatant', row.hidden);
    slot.toggleAttribute('data-round-start', roundStart);
    if (current) slot.setAttribute('aria-current', 'true');
    const portrait = el('div', 'pw-init-portrait ' + (row.side > 0 ? 'ally' : row.side < 0 ? 'enemy' : 'neutral'));
    const art = row.canPan ? button('定位 ' + row.name, () => this.withEntry(combat, row.id, entry => {
      const canvas = globalThis.canvas, position = targetPosition(entry, canvas);
      if (position) return canvas.animatePan(position).catch(this.warn);
    }), { className: 'pw-init-art', iconOnly: true }) : el('span', 'pw-init-art');
    art.dataset.initFocus = 'portrait:' + row.id;
    const artContent = row.image ? image(row.image) : el('span', '', row.name.slice(0, 1));
    art.append(artContent);
    hint(art, description);
    portrait.append(art);
    if (row.health !== null) {
      const fill = el('span', 'pw-init-health-fill');
      fill.style.width = row.health + '%';
      portrait.append(append(el('span', 'pw-init-health'), fill));
    }
    if (!row.defeated && row.initiative === null && row.canRoll && typeof combat.rollInitiative === 'function') {
      const roll = button('为' + row.name + '投掷先攻', () => this.run(combat, () => this.withEntry(combat, row.id, entry => {
        if (entry.initiative === null && (this.game.user.isGM || entry.isOwner)) return combat.rollInitiative([entry.id]);
      })), { className: 'pw-init-roll', iconName: 'dice-d20', iconOnly: true, disabled: this.busy(combat) });
      roll.dataset.initFocus = 'roll:' + row.id;
      hint(roll, description);
      portrait.append(roll);
    } else if (!row.defeated && row.initiative === null) {
      const indicator = append(el('span', 'pw-init-roll'), icon('dice-d20'));
      indicator.setAttribute('aria-hidden', 'true');
      portrait.append(indicator);
    }
    if (row.canDefeat || row.defeated) {
      const label = (row.defeated ? '取消战败标记 · ' : '标记战败 · ') + row.name;
      const defeat = row.canDefeat ? button(label, () => this.run(combat, () =>
        this.withEntry(combat, row.id, async entry => {
          const defeated = !entry.isDefeated;
          if (!canUpdate(entry, this.game.user, { defeated })) return;
          await entry.update({ defeated });
          const status = globalThis.CONFIG?.specialStatusEffects?.DEFEATED;
          if (status) await entry.actor?.toggleStatusEffect?.(status, { overlay: true, active: defeated });
        })), { className: 'pw-init-defeat', iconOnly: true, disabled: this.busy(combat) }) : el('span', 'pw-init-defeat');
      if (!row.canDefeat) {
        defeat.setAttribute('role', 'img');
        defeat.setAttribute('aria-label', '已战败 · ' + row.name);
      }
      defeat.classList.toggle('pw-init-defeated-overlay', row.defeated);
      defeat.append(row.defeated ? defeatedIcon() : icon('skull'));
      defeat.dataset.initFocus = 'defeat:' + row.id;
      portrait.append(defeat);
    }
    const scoreNode = row.canEdit && typeof combat.setInitiative === 'function'
      ? button(String(score), () => this.beginEdit(combat, row, scoreNode), { className: 'pw-init-score', disabled: this.busy(combat) })
      : el('span', 'pw-init-score', score);
    if (scoreNode.tagName === 'BUTTON') scoreNode.setAttribute('aria-label', '编辑先攻 · ' + row.name);
    scoreNode.dataset.initFocus = 'score:' + row.id;
    return append(slot, portrait, scoreNode);
  }

  beginEdit(combat, row, button) {
    if (this.edit) return;
    const input = el('input', 'pw-init-edit');
    input.type = 'number';
    input.step = 'any';
    input.value = row.initiative ?? '';
    input.setAttribute('aria-label', '先攻数值 · ' + row.name);
    this.edit = { combat, row, input };
    const finish = (commit, focus) => {
      if (this.edit?.input !== input) return;
      this.edit = null;
      const value = input.value === '' ? null : input.valueAsNumber;
      input.replaceWith(button);
      if (focus) button.focus({ preventScroll: true });
      if (!commit || input.validity.badInput || value === row.initiative || (value !== null && !Number.isFinite(value))) {
        return this.refresh();
      }
      return this.run(combat, () => this.withEntry(combat, row.id, entry => {
        if (entry.initiative === row.initiative && canUpdate(entry, this.game.user, { initiative: value })) {
          return combat.setInitiative(row.id, value);
        }
      }));
    };
    input.onblur = () => finish(true, false);
    input.onkeydown = event => {
      if (event.key !== 'Enter' && event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      finish(event.key === 'Enter', true);
    };
    button.replaceWith(input);
    input.focus();
    input.select();
  }

  fit(left, right, top) {
    if (!this.visible) return;
    const width = right - left;
    this.node.hidden = width < 116;
    if (this.node.hidden) {
      this.transitionFrom = null;
      return;
    }
    this.node.classList.toggle('compact', width < 265);
    this.node.style.maxWidth = width + 'px';
    this.node.style.top = top + 'px';
    const bar = this.node.getBoundingClientRect();
    const track = this.track.getBoundingClientRect();
    const current = this.track.querySelector('[aria-current="true"]');
    const centered = current ? innerWidth / 2 - (track.left - bar.left + track.width / 2) : (innerWidth - bar.width) / 2;
    this.node.style.left = Math.max(left, Math.min(centered, right - bar.width)) + 'px';
    if (current && (this.centerTurn || this.trackWidth !== this.track.clientWidth)) {
      this.track.scrollLeft = current.offsetLeft + (current.offsetWidth - this.track.clientWidth) / 2;
    }
    this.centerTurn = false;
    this.trackWidth = this.track.clientWidth;
    if (this.transitionFrom && current) this.animateTurn(current);
    this.transitionFrom = null;
  }

  animateTurn(current) {
    const left = this.track.getBoundingClientRect().left;
    const direction = Math.sign(this.transitionFrom.get(current.dataset.combatantId) - (current.getBoundingClientRect().left - left));
    for (const slot of this.track.children) {
      const offset = this.transitionFrom.get(slot.dataset.combatantId) - (slot.getBoundingClientRect().left - left);
      if (!Number.isFinite(offset) || Math.abs(offset) < 1) continue;
      // A card crossing the carousel's outer edge re-enters on the other side.
      const frames = Math.sign(offset) === direction
        ? { transform: ['translateX(' + offset + 'px)', 'none'] }
        : { opacity: [.15, 1] };
      slot.animate(frames, { duration: 230, easing: 'cubic-bezier(.2,.65,.3,1)' });
    }
  }

  hide() {
    this.edit = null;
    this.signature = null;
    this.activeTurn = null;
    this.centerTurn = false;
    this.transitionFrom = null;
    this.node.remove();
  }
}
