import { DAS_ID } from './das.js';

export const STATUS_ARC_SETTING = 'statusArc';

// The two rims occupy 16.5% of a diameter between neighbouring textures.
// Keep a further 9.5% clear, even when the arc is full and icons shrink.
const CENTRE_SPACING = 1.26;
export function statusArc(width, height, count, grid, das) {
  if (!count || !(width > 0 && height > 0)) return [];
  const radius = Math.min(width, height) / 2;
  let orbit = radius * 0.97;
  let diameter = Math.min(radius * 0.44, grid * 0.28);
  if (das && count > 2) {
    // DAS draws its own perception mark in the upper left on canvas.interface.
    // Leave both corners clear without touching that layer or its visibility.
    diameter = Math.min(diameter, radius * 0.35);
    const mark = Math.max(9, grid * 0.13);
    const clearance = Math.hypot(width / 2 - mark * 0.6, height / 2 - mark * 0.6) - mark - 2;
    orbit = Math.max(radius * 0.58, Math.min(orbit, clearance - diameter * 0.6));
  }
  const step = Math.min(2 * Math.asin(diameter * CENTRE_SPACING / (2 * orbit)), Math.PI * 0.93 / Math.max(1, count - 1));
  diameter = Math.min(diameter, 2 * orbit * Math.sin(step / 2) / CENTRE_SPACING);
  return Array.from({ length: count }, (_, i) => {
    const angle = (i - (count - 1) / 2) * step;
    return { x: width / 2 + orbit * Math.sin(angle), y: height / 2 - orbit * Math.cos(angle), diameter };
  });
}

// During effect replacement the sprite can still be attached after Pixi
// has released its texture. Even its width setter reads texture.orig.
export function hasStatusTexture(icon) {
  if (!icon || icon.destroyed) return false;
  const texture = icon.texture;
  return Boolean(texture?.valid && !texture.destroyed && texture.baseTexture?.valid
    && !texture.baseTexture.destroyed && texture.orig?.width > 0 && texture.orig.height > 0);
}

// Reuse Foundry's existing sprites, including their events, tint and counters.
// Never add extra siblings to effects.children, which Foundry enumerates as icons.
export class TokenStatus {
  #views = new Map();
  #active = false;

  constructor(game) { this.game = game; }

  setActive(active, canvas) {
    if (this.#active === active) return;
    this.#active = active;
    if (active) this.sync(canvas);
    else this.clear();
  }

  sync(canvas) {
    if (canvas?.ready) for (const token of canvas.tokens?.placeables ?? []) this.refresh(token);
  }

  refresh(token, flags) {
    if (!this.#active || !token) return;
    const { effects, document } = token;
    const Graphics = globalThis.PIXI?.Graphics;
    const Sprite = globalThis.PIXI?.Sprite;
    if (!Graphics || !Sprite || !document || !effects?.children || effects.destroyed || token.destroyed
      || token.isPreview || document.isSecret || (document.hidden && !this.game.user.isGM)) {
      return this.remove(token);
    }
    const view = this.#views.get(token);
    const bg = effects.bg ?? effects.children[0];
    const reserveCorner = Boolean(token.detectionFilter && this.game.modules?.get(DAS_ID)?.active);
    const icons = effects.children.filter(child => child instanceof Sprite && child !== effects.overlay
      && child.visible && child.renderable && hasStatusTexture(child));
    if (flags && !flags.refreshEffects && !flags.refreshSize && !flags.refreshShape && !flags.refreshVisibility
      && view?.effects === effects && view.entries.size === icons.length
      && icons.every(icon => view.entries.get(icon)?.mask === icon.mask)
      && view.reserveCorner === reserveCorner && view.bg === bg) return;

    if (!icons.length || !(bg instanceof Graphics) || bg.destroyed || bg.mask
      || icons.some(icon => icon.mask && icon.mask !== view?.entries.get(icon)?.mask)) {
      return this.remove(token);
    }
    const { width, height } = document.getSize?.() ?? { width: token.w, height: token.h };
    const grid = document.parent?.grid?.size || Math.min(width, height);
    const positions = statusArc(width, height, icons.length, grid, reserveCorner);
    if (!positions.length) return this.remove(token);

    const entries = view?.entries ?? new Map();
    for (const [icon, entry] of entries) {
      if (!icons.includes(icon)) {
        restore(icon, entry);
        entries.delete(icon);
      }
    }
    this.#views.set(token, { effects, reserveCorner, bg, entries });
    bg.clear();
    icons.forEach((icon, i) => {
      let entry = entries.get(icon);
      if (!entry) {
        const mask = icon.addChild(new Graphics());
        mask.eventMode = 'none';
        entry = { mask, x: icon.x, y: icon.y, width: icon.width, height: icon.height };
        entries.set(icon, entry);
        icon.mask = mask;
      }
      const { x, y, diameter } = positions[i];
      const r = diameter / 2;
      const stroke = diameter * 0.055;
      bg.lineStyle(stroke, 0x21180e).beginFill(0x15110d, 0.96).drawCircle(x, y, r + stroke).endFill()
        .lineStyle(stroke, 0xe1bd77).drawCircle(x, y, r + stroke / 2);
      icon.width = icon.height = diameter;
      icon.position.set(x + (icon.anchor.x - 0.5) * diameter, y + (icon.anchor.y - 0.5) * diameter);
      // Cancel sprite scaling so rectangular textures also get a circular clip.
      entry.mask.scale.set(1 / icon.scale.x, 1 / icon.scale.y);
      entry.mask.position.set((x - icon.x) / icon.scale.x, (y - icon.y) / icon.scale.y);
      entry.mask.clear().beginFill(0xffffff).drawCircle(0, 0, r).endFill();
    });
  }

  remove(token) {
    const view = this.#views.get(token);
    if (!view) return;
    this.#views.delete(token);
    for (const [icon, entry] of view.entries) restore(icon, entry);
    // Let the native renderer repaint the rectangular background and account
    // for any size changes that happened while the arc was enabled.
    if (!token.destroyed && token.effects === view.effects && !view.effects.destroyed) {
      token.renderFlags?.set({ refreshEffects: true });
    }
  }

  clear() {
    for (const token of this.#views.keys()) this.remove(token);
  }
}

function restore(icon, entry) {
  if (!icon.destroyed && icon.mask === entry.mask) {
    icon.mask = null;
    icon.position.set(entry.x, entry.y);
    if (hasStatusTexture(icon)) {
      icon.width = entry.width;
      icon.height = entry.height;
    }
  }
  if (!entry.mask.destroyed) entry.mask.destroy();
}
