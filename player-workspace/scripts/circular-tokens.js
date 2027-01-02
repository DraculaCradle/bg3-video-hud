import { baseActorId, portraitColor } from './model.js';

export const CIRCULAR_TOKENS_SETTING = 'circularTokens';
const REFERENCE_GRID_SIZE = 100;

export class CircularTokens {
  #tokens = new Map();
  #active = false;

  constructor(game) {
    this.game = game;
  }

  setActive(active, canvas) {
    if (this.#active === active) return;
    this.#active = active;
    if (active) this.sync(canvas);
    else this.clear();
  }

  sync(canvas, actor) {
    if (!this.#active || !canvas?.ready) return;
    const actorId = baseActorId(actor);
    for (const token of canvas.tokens?.placeables ?? []) {
      if (actor && token.actor !== actor && (!actorId || baseActorId(token.actor) !== actorId)) continue;
      this.refresh(token);
    }
  }

  refresh(token, flags) {
    if (!this.#active) return;
    const { actor, mesh, border, document } = token;
    if (actor?.type !== 'character') {
      this.remove(token);
      return;
    }
    const Graphics = globalThis.PIXI?.Graphics;
    let view = this.#tokens.get(token);
    if (view && (view.mesh !== mesh || view.border !== border)) {
      this.remove(token);
      view = undefined;
    }
    // Leave previews and meshes already masked by another module to their native renderer.
    if (!Graphics || !mesh || mesh.destroyed || !border || token.isPreview || document.isSecret
      || (document.hidden && !this.game.user.isGM) || (mesh.mask && mesh.mask !== view?.mask)) {
      this.remove(token);
      return;
    }

    let radius = view?.radius;
    let gridScale = view?.gridScale;
    if (!view || !flags || flags.refreshSize || flags.refreshShape) {
      const { width, height } = document.getSize();
      radius = Math.min(width, height) / 2;
      const size = document.parent?.grid?.size;
      gridScale = Number.isFinite(size) && size > 0 ? size / REFERENCE_GRID_SIZE : 1;
    }
    const { x: scaleX, y: scaleY } = mesh.scale;
    if (!Number.isFinite(radius) || radius <= 0
      || !Number.isFinite(scaleX) || !scaleX || !Number.isFinite(scaleY) || !scaleY) {
      this.remove(token);
      return;
    }

    if (!view) {
      const mask = mesh.addChild(new Graphics());
      mask.eventMode = 'none';
      const ring = new Graphics();
      ring.eventMode = 'none';
      // The native bars follow the ERASE and detection passes in the token's display list.
      const bars = token.bars;
      if (bars?.parent === token) {
        ring.zIndex = bars.zIndex;
        token.addChildAt(ring, token.getChildIndex(bars));
      } else {
        ring.zIndex = Infinity;
        token.addChild(ring);
      }
      view = { mesh, mask, ring, border, borderRenderable: border.renderable };
      this.#tokens.set(token, view);
      mesh.mask = mask;
      border.renderable = false;
    }
    // The native mesh scales to fit its texture. Cancel that scale so the mask stays circular.
    if (view.scaleX !== scaleX || view.scaleY !== scaleY) {
      view.mask.scale.set(1 / scaleX, 1 / scaleY);
      view.scaleX = scaleX;
      view.scaleY = scaleY;
    }
    const resized = view.radius !== radius;
    if (resized) view.mask.clear().beginFill(0xFFFFFF).drawCircle(0, 0, radius).endFill();

    view.ring.position.set(mesh.position.x - token.position.x, mesh.position.y - token.position.y);
    view.ring.visible = mesh.visible && mesh.renderable;
    view.ring.alpha = document.alpha ?? 1;
    const color = !flags || view.actor !== actor
      ? portraitColor(actor, this.game) ?? token.getDispositionColor?.() ?? 0xcfa962 : view.color;
    view.actor = actor;
    const baseStroke = border.visible ? 7 : 5;
    const stroke = Math.min(radius / 3, baseStroke * gridScale);
    const outlineStroke = stroke + 2 * (stroke / baseStroke);
    if (resized || view.color !== color || view.stroke !== stroke || view.outlineStroke !== outlineStroke) {
      const outline = radius - stroke / 2;
      view.ring.clear()
        .lineStyle(outlineStroke, 0x120e0a, 0.85).drawCircle(0, 0, outline)
        .lineStyle(stroke, color).drawCircle(0, 0, outline);
      view.radius = radius;
      view.color = color;
      view.stroke = stroke;
      view.outlineStroke = outlineStroke;
    }
    view.gridScale = gridScale;
  }

  remove(token) {
    const view = this.#tokens.get(token);
    if (!view) return;
    const { mesh, mask, ring, border, borderRenderable } = view;
    this.#tokens.delete(token);
    if (!mesh.destroyed && mesh.mask === mask) mesh.mask = null;
    if (!mask.destroyed) mask.destroy();
    if (!ring.destroyed) ring.destroy();
    if (!border.destroyed) border.renderable = borderRenderable;
  }

  clear() {
    for (const token of this.#tokens.keys()) this.remove(token);
  }
}
