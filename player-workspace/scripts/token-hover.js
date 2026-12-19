import { canUseActor } from './model.js';
import { append, el } from './ui.js';

export class TokenHover {
  constructor(game) {
    this.game = game;
    this.name = el('strong');
    this.vitals = el('span');
    this.node = append(el('div', 'pw-token-hover'), this.name, this.vitals);
    this.node.setAttribute('role', 'tooltip');
  }

  hover(token, hovered) {
    if (!hovered) {
      if (this.token === token) this.hide();
      return;
    }
    this.token = token;
    this.render();
  }

  render() {
    const token = this.token;
    if (!token) return;
    const { user } = this.game;
    const canvas = globalThis.canvas;
    const actor = token.actor;
    if (token.destroyed || !canvas?.ready || canvas.tokens?.get(token.id) !== token || token.visible === false || token.isPreview
      || (token.document?.hidden && !user.isGM) || !actor
      || !(user.isGM || actor.testUserPermission?.(user, 'OBSERVER') || canUseActor(actor, user))) return this.hide();
    const { hp, ac } = actor.system?.attributes ?? {};
    const stats = [
      Number.isFinite(hp?.value) && Number.isFinite(hp.max) && `生命 ${hp.value}/${hp.max}`,
      Number.isFinite(ac?.value) && `护甲 ${ac.value}`
    ].filter(Boolean);
    if (!stats.length) return this.hide();
    this.name.textContent = token.name || actor.name || '角色';
    this.vitals.textContent = stats.join(' · ');
    this.position(canvas);
  }

  position(canvas = globalThis.canvas) {
    const token = this.token;
    if (!token) return;
    if (token.destroyed || token.visible === false || !canvas?.ready || canvas.loading
      || typeof canvas.clientCoordinatesFromCanvas !== 'function') return this.hide();
    // Use the token footprint, independent of transient effect sprites.
    const bounds = [token.x, token.y, token.w, token.h].every(Number.isFinite)
      ? { x: token.x, y: token.y, width: token.w, height: token.h } : token.bounds;
    if (!bounds) return this.hide();
    const a = canvas.clientCoordinatesFromCanvas({ x: bounds.x, y: bounds.y });
    const b = canvas.clientCoordinatesFromCanvas({ x: bounds.x + bounds.width, y: bounds.y + bounds.height });
    if (![a.x, a.y, b.x, b.y].every(Number.isFinite)
      || b.x < 0 || a.x > innerWidth || b.y < 0 || a.y > innerHeight) {
      this.node.remove();
      return;
    }
    if (!this.node.isConnected) document.body.append(this.node);
    const { width, height } = this.node.getBoundingClientRect();
    const pad = 8;
    const x = Math.max(pad, Math.min(innerWidth - width - pad, (a.x + b.x - width) / 2));
    const above = a.y - height - pad;
    const y = above >= pad ? above : Math.max(pad, Math.min(b.y + pad, innerHeight - height - pad));
    Object.assign(this.node.style, { left: x + 'px', top: y + 'px' });
  }

  hide() {
    this.token = null;
    this.node.remove();
  }
}
