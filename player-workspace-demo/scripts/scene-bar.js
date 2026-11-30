import { values } from './model.js';
import { append, button, el, icon } from './ui.js';

function sceneChoices(game, viewedId) {
  return values(game.scenes).filter(scene => typeof scene?.view === 'function'
    && (scene.id === viewedId || scene.active || (scene.navigation && scene.visible)))
    .sort((a, b) => Number(Boolean(b.active)) - Number(Boolean(a.active)) || (a.navOrder ?? 0) - (b.navOrder ?? 0));
}

class SceneBar {
  constructor(game, fit, refresh, warn) {
    Object.assign(this, { game, fit, refresh, warn });
    this.node = el('nav', 'pw-scene-bar');
    this.node.setAttribute('aria-label', '场景导航');
    this.head = el('div', 'pw-scene-top');
    this.trigger = button('切换场景', () => this.toggle(), { className: 'pw-scene-trigger', iconOnly: true });
    this.trigger.setAttribute('aria-expanded', 'false');
    this.menu = el('div', 'pw-scene-menu');
    this.menu.id = 'pw-scene-choices';
    this.menu.hidden = true;
    this.trigger.setAttribute('aria-controls', this.menu.id);
    this.levels = el('div', 'pw-levels');
    this.levels.setAttribute('role', 'group');
    this.levels.setAttribute('aria-label', '场景楼层');
    this.head.append(this.trigger, this.levels);
    this.node.append(this.head, this.menu);
    this.node.onkeydown = event => {
      if (this.menu.hidden) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        this.close(true);
        return;
      }
      if (!this.trigger.contains(event.target) && !this.menu.contains(event.target)) return;
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      const options = [...this.menu.querySelectorAll('.pw-scene-option')];
      const current = options.indexOf(document.activeElement?.closest('.pw-scene-row')?.querySelector('.pw-scene-option'));
      const first = event.key === 'Home' || (current < 0 && event.key === 'ArrowDown');
      const last = event.key === 'End' || (current < 0 && event.key === 'ArrowUp');
      const next = first ? 0 : last ? options.length - 1
        : (current + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
      event.preventDefault();
      options[next]?.focus();
    };
    this.outside = event => {
      if (!this.trigger.contains(event.target) && !this.menu.contains(event.target)) this.close();
    };
  }

  get visible() { return this.node.isConnected; }

  canActivate(scene) {
    return this.game.user.isGM && !scene.active && typeof scene.activate === 'function';
  }

  render(canvas) {
    const viewed = canvas?.scene;
    const scenes = sceneChoices(this.game, viewed?.id);
    const current = scenes.find(scene => scene.id === viewed?.id) ?? scenes[0];
    if (!current) return this.hide();
    if (!this.visible) {
      document.body.append(this.node);
      document.body.classList.add('pw-scene-bar-ready');
    }
    const availableLevels = viewed?.id === current.id ? values(current.availableLevels) : [];
    const levels = availableLevels.length > 1 ? availableLevels : [];
    const levelId = canvas?.level?.id;
    const nameOf = scene => scene.navName || scene.name;
    const signature = JSON.stringify([current.id, levelId,
      scenes.map(scene => [scene.id, nameOf(scene), scene.active, this.canActivate(scene)]),
      levels.map(level => [level.id, level.name])]);
    if (this.signature === signature) return;
    this.signature = signature;
    const focusLevel = this.levels.contains(document.activeElement) ? document.activeElement.dataset.levelId : null;
    const title = append(el('span', 'pw-scene-title'),
      current.active && el('span', 'pw-scene-live', 'ACTIVE'), el('span', 'pw-scene-name', nameOf(current)), icon('chevron-down'));
    this.trigger.replaceChildren(el('span', 'pw-scene-caption', 'FVTT V' + (this.game.version ?? '14')), title);
    this.trigger.title = '切换场景 · ' + nameOf(current);
    this.trigger.setAttribute('aria-label', this.trigger.title);
    this.menu.replaceChildren(...scenes.map(scene => {
      const option = button(nameOf(scene), () => {
        this.close(true);
        return this.choose(scene.id);
      }, { className: 'pw-scene-option' });
      if (scene.id === current.id) option.setAttribute('aria-current', 'true');
      if (scene.active) option.append(el('span', 'pw-scene-state', '已激活'));
      const row = append(el('div', 'pw-scene-row'), option);
      if (this.canActivate(scene)) {
        const activate = button('激活', () => {
          this.close(true);
          return this.choose(scene.id, { activate: true });
        }, { className: 'pw-scene-activate' });
        activate.title = '激活场景 · ' + nameOf(scene);
        activate.setAttribute('aria-label', activate.title);
        row.append(activate);
      }
      return row;
    }));
    this.levels.hidden = !levels.length;
    this.levels.replaceChildren(...levels.map(level => {
        const segment = button(level.name, () => this.choose(current.id, { levelId: level.id }), {
        className: 'pw-level-segment', pressed: level.id === levelId
      });
      segment.dataset.levelId = level.id;
      return segment;
    }));
    if (levels.length) {
      const next = levels[(levels.findIndex(level => level.id === levelId) + 1) % levels.length];
      const cycle = button('切换下一层', () => this.choose(current.id, { levelId: next.id }), {
        className: 'pw-level-cycle', iconName: 'layer-group', iconOnly: true
      });
      cycle.dataset.levelId = 'cycle';
      this.levels.append(cycle);
    }
    if (focusLevel) {
      const nextFocus = [...this.levels.children].find(node => node.dataset.levelId === focusLevel) ?? this.trigger;
      nextFocus.focus({ preventScroll: true });
    }
  }

  toggle() {
    if (!this.menu.hidden) return this.close(true);
    this.menu.hidden = false;
    this.trigger.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', this.outside);
    (this.menu.querySelector('[aria-current="true"]') ?? this.menu.querySelector('.pw-scene-option'))
      ?.focus({ preventScroll: true });
    this.fit();
  }

  close(focus = false) {
    if (this.menu.hidden) return;
    this.menu.hidden = true;
    this.trigger.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', this.outside);
    if (focus) this.trigger.focus({ preventScroll: true });
    this.fit();
  }

  async choose(sceneId, { levelId, activate = false } = {}) {
    if (this.pending || globalThis.canvas?.loading) return;
    const canvas = globalThis.canvas;
    const scene = sceneChoices(this.game, canvas?.scene?.id).find(entry => entry.id === sceneId);
    if (!scene) return;
    if (activate && !this.canActivate(scene)) return;
    if (levelId !== undefined && (canvas?.scene?.id !== sceneId || canvas.level?.id === levelId
      || !values(scene.availableLevels).some(level => level.id === levelId))) return;
    this.pending = true;
    try {
      if (activate) await scene.activate();
      else if (levelId === undefined) await scene.view();
      else await scene.view({ level: levelId });
    } catch (error) { this.warn(error); }
    finally {
      this.pending = false;
      this.refresh();
    }
  }

  hide() {
    this.close();
    this.node.remove();
    document.body.classList.remove('pw-scene-bar-ready');
  }
}

export { SceneBar };
