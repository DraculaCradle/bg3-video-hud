import { hasStatusTexture } from './token-status.js';
import { portraitConditions } from './conditions.js';
import { canUseActor, nativeItemVisible } from './model.js';
import { visibleDescription } from './action-preview.js';
import { el, plainText } from './ui.js';

function readable(actor, token, user) {
  return actor && !actor.limited && (!token || (token.visible !== false && !token.isPreview && !token.document?.isSecret
    && (!token.document?.hidden || user.isGM) && token.effects?.visible !== false))
    && (user.isGM || actor.testUserPermission?.(user, 'OBSERVER') || canUseActor(actor, user));
}

// Only follow sources on this actor. Cross-actor origins and private bag
// contents must not expose another character's spells or hidden equipment.
export function statusDescription(entry, actor, user) {
  const effect = entry.effect;
  const id = effect?.origin?.match(/(?:^|\.)Item\.([^.]+)/)?.[1];
  const parent = effect?.parent;
  const item = parent?.documentName === 'Item' ? parent
    : id && (!effect.origin.includes('Actor.') || effect.origin.startsWith(actor.uuid + '.')) ? actor.items?.get?.(id) : null;
  if (item) {
    if (actor.items?.get?.(item.id) !== item || !nativeItemVisible(item, actor)) return '';
    const seen = new Set([item.id]);
    let container = item.system?.container;
    while (container) {
      const bag = actor.items.get(container);
      if (seen.has(container) || !nativeItemVisible(bag,actor) || bag.system?.canViewContents === false) return '';
      seen.add(container);
      container = bag.system?.container;
    }
    const description = visibleDescription({ item }, user.isGM);
    if (description || (!user.isGM && item.system?.identified === false)) return description;
  }
  return plainText(effect?.description ?? entry.description, { secrets:user.isGM });
}

let panel, anchor;
export function hideStatusPreview() {
  panel?.remove();
  panel = anchor = null;
}

function show(source, entry, actor, token, point) {
  if (anchor === source || !readable(actor, token, game.user)) return;
  hideStatusPreview();
  const description = statusDescription(entry,actor,game.user);
  panel = el('div', 'pw-status-preview');
  panel.setAttribute('role','tooltip');
  panel.append(el('strong','',[entry.name,entry.duration].filter(Boolean).join(' · ')));
  if (description) panel.append(el('p','',description));
  document.body.append(panel);
  anchor = source;
  const {width,height} = panel.getBoundingClientRect();
  const left = point.right + 10 + width <= innerWidth - 8 ? point.right + 10 : point.left - 10 - width;
  panel.style.left = Math.max(8,left) + 'px';
  panel.style.top = Math.max(8,Math.min(point.top,innerHeight-height-8)) + 'px';
}

export function bindPartyPreview(node, entry, actor, token) {
  node.onpointerenter = () => show(node,entry,actor,token,node.getBoundingClientRect());
  node.onpointerleave = () => { if (anchor === node) hideStatusPreview(); };
  node.onpointerdown = hideStatusPreview;
}

function textureKey(src) {
  if (typeof src !== 'string' || !src) return '';
  try { return new URL(src,document.baseURI).href.split('?')[0]; }
  catch { return ''; }
}

function iconEntry(token, icon) {
  const entries = portraitConditions(token.actor,token);
  const exact = entries.find(e => e.effect && (e.effect === icon.effect || (e.effect.id && e.effect.id === icon.effectId)));
  if (exact) return exact;
  const texture = icon.texture;
  const sources = [texture.baseTexture?.resource?.url,texture.baseTexture?.resource?.source?.src,
    ...(texture.textureCacheIds ?? []), ...(texture.baseTexture?.textureCacheIds ?? [])].map(textureKey).filter(Boolean);
  const matches = entries.filter(e => sources.includes(textureKey(e.img)));
  // An image can be shared by unrelated spells. Never guess from array order.
  return matches.length === 1 ? matches[0] : null;
}

// Sprite.getBounds traverses children (including counters being replaced)
// and calculates render vertices. Hit-test only the live sprite's own frame.
function hitIcon(icon, x, y) {
  if (!hasStatusTexture(icon) || !icon.anchor || !icon.containsPoint?.({ x, y })) return;
  const { a, b, c, d, tx, ty } = icon.worldTransform;
  const { width, height } = icon.texture.orig;
  const cx = (0.5 - icon.anchor.x) * width;
  const cy = (0.5 - icon.anchor.y) * height;
  const centerX = tx + a * cx + c * cy;
  const centerY = ty + b * cx + d * cy;
  const halfW = (Math.abs(a) * width + Math.abs(c) * height) / 2;
  const halfH = (Math.abs(b) * width + Math.abs(d) * height) / 2;
  return { left: centerX - halfW, right: centerX + halfW, top: centerY - halfH };
}

function atPointer(event, canvas, view) {
  const rect = view.getBoundingClientRect();
  const scaleX = rect.width / (canvas.app.screen?.width || rect.width);
  const scaleY = rect.height / (canvas.app.screen?.height || rect.height);
  const x = (event.clientX - rect.left) / scaleX, y = (event.clientY - rect.top) / scaleY;
  for (const token of canvas.tokens?.placeables ?? []) {
    const effects = token.effects;
    if (token.destroyed || effects?.destroyed || !effects?.children?.length || !effects.worldVisible || !effects.renderable || !effects.worldAlpha) continue;
    for (const icon of effects.children) {
      if (icon === effects.overlay || !icon.visible || !icon.renderable || !icon.worldAlpha) continue;
      const box = hitIcon(icon, x, y);
      if (!box) continue;
      if (!readable(token.actor,token,game.user)) continue;
      if (anchor === icon) return;
      const entry = iconEntry(token,icon);
      if (entry) return show(icon,entry,token.actor,token,{
        left:rect.left+box.left*scaleX, right:rect.left+box.right*scaleX, top:rect.top+box.top*scaleY
      });
    }
  }
  hideStatusPreview();
}

export function bindCanvasPreviews() {
  let frame;
  const cancel = () => { cancelAnimationFrame(frame); frame = null; hideStatusPreview(); };
  document.addEventListener('pointermove', event => {
    const canvas = globalThis.canvas;
    const view = canvas?.app?.view ?? canvas?.app?.canvas;
    if (!canvas?.ready || !view || event.target !== view || event.buttons ||
        !document.body.classList.contains('pw-workspace-theme')) {
      if (anchor instanceof HTMLElement && anchor.contains(event.target)) return;
      return cancel();
    }
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (canvas.ready && !canvas.loading && view.isConnected && document.body.classList.contains('pw-workspace-theme')) atPointer(event,canvas,view);
    });
  }, {passive:true});
  document.addEventListener('pointerdown',cancel,true);
  document.addEventListener('pointerleave',cancel);
  document.addEventListener('keydown',event => { if (event.key === 'Escape') cancel(); });
  // Keep the pointer on the source icon while reading long descriptions.
  const summary = '.pw-status-preview p, #player-workspace .pw-action-tooltip:not([hidden]) .pw-preview-summary';
  document.addEventListener('wheel', event => {
    if (!event.shiftKey || event.ctrlKey || !document.body.classList.contains('pw-workspace-theme')) return;
    const text = document.querySelector(summary);
    if (!text || text.scrollHeight <= text.clientHeight) return;
    event.preventDefault();
    event.stopPropagation();
    text.scrollTop += event.deltaY || event.deltaX;
  }, {capture:true, passive:false});
  document.addEventListener('scroll', event => {
    if (!event.target.matches?.(summary)) cancel();
  },true);
  window.addEventListener('blur',cancel);
  for (const name of ['canvasPan','canvasTearDown','destroyToken']) Hooks.on(name,cancel);
  Hooks.on('refreshToken', (token,flags) => {
    if (anchor?.parent === token.effects && anchor && (flags?.refreshVisibility || flags?.refreshEffects || flags?.refreshPosition)) cancel();
  });
}
