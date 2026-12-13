import { abilities, characterData, displayName, MODULE_ID, usableActivities, visibleItems } from "./character.mjs";
import { moveItem } from "./transfer.mjs";
import { activations, canPrepare, editFields, pageData } from "./pages.mjs";

const pages = {
  actions: "技能与动作",
  inventory: "背包",
  features: "特性",
  spells: "法术书",
  traits: "特殊选项",
  background: "背景与笔记"
};
function canAct(actor) {
  return actor.isOwner && !actor.limited && !actor.pack;
}

function canRest(actor) {
  return canAct(actor) && (game.user.isGM || game.settings.get("dnd5e", "allowRests"));
}

// dnd5e reads actor.shield.name directly, bypassing the equipment view.
// Only pre-render the exceptional case. Leave other sheets and the native
// lazy tooltip alone, and never rewrite a spell or active effect with the same name.
async function shieldTooltip(actor, items) {
  const ac = actor.system?.attributes?.ac;
  if (!ac?.shield || actor.limited) return;
  const shield = items.get((actor.shield ?? ac.equippedShield)?.id);
  if (shield?.type !== "equipment" || shield.system.type?.value !== "shield") return;
  const label = displayName(shield, game.user.isGM);
  if (label === shield.name) return;
  try {
    const html = await actor.getAttributionData("attributes.ac", { title:"AC" });
    const template = document.createElement("template");
    template.innerHTML = html;
    for (const cell of template.content.querySelectorAll(".attribution-label")) {
      const value = cell.previousElementSibling;
      if (cell.textContent.trim() !== shield.name.trim() || value?.dataset.type !== "add"
        || Number(value.textContent.trim()) !== ac.shield) continue;
      cell.textContent = label;
      return template.innerHTML;
    }
  } catch (error) {
    console.warn(MODULE_ID, "无法预先读取护甲明细，改用系统悬停提示。", error);
  }
}

const { api, sheets, apps } = foundry.applications;

class RPGCharacterSheet extends api.HandlebarsApplicationMixin(sheets.ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["rpg-sheet"],
    position: { width: 1160, height: 720 },
    window: { resizable: false },
    sheetConfig: true,
    form: { submitOnChange: false, closeOnSubmit: false },
    actions: {
      rpgLock: RPGCharacterSheet.#lock,
      rpgFilter: RPGCharacterSheet.#filter,
      rpgPage: RPGCharacterSheet.#changePage,
      rpgBag: RPGCharacterSheet.#changeBag,
      rpgRoll: RPGCharacterSheet.#roll,
      rpgRest: RPGCharacterSheet.#rest,
      rpgItem: RPGCharacterSheet.#item,
      rpgEdit: RPGCharacterSheet.#edit
    }
  };

  static PARTS = {
    workspace: { template: `modules/${MODULE_ID}/templates/sheet.hbs` }
  };

  // Local to each window, including when a document update forces a re-render.
  #page = "inventory";
  #bag = "all";
  #editing = false;
  #unlocked = false;
  #filters = new Set();
  #moving = false;
  #cancelDrag;

  static #lock() {
    if (!canAct(this.document) || this.#editing || this.#moving) return;
    this.#unlocked = !this.#unlocked;
    return this.render();
  }

  static #filter(_event, button) {
    const type = button.dataset.filter;
    if (type === "all") this.#filters.clear();
    else if (Object.hasOwn(activations, type)) {
      if (!this.#filters.delete(type)) this.#filters.add(type);
    }
    return this.render();
  }

  _onClose(options) {
    this.#cancelDrag?.();
    this.#cancelDrag = null;
    return super._onClose(options);
  }

  _onFirstRender(context, options) {
    super._onFirstRender(context, options);
    const root = this.element;
    // Handle only gestures begun on this sheet. A click on the item's
    // button must still reach Foundry, and a drag must never activate it.
    let drag, movedPointer;
    const clear = () => {
      if (!drag) return;
      const { pointer, source, target, preview } = drag;
      drag = null;
      preview?.remove();
      root.ownerDocument.removeEventListener("keydown", cancel, true);
      root.ownerDocument.defaultView.removeEventListener("blur", clear);
      source.classList.remove("rpg-dragging");
      target?.classList.remove("rpg-drop");
      if (root.hasPointerCapture(pointer)) root.releasePointerCapture(pointer);
    };
    this.#cancelDrag = clear;
    const cancel = event => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      clear();
    };
    const destination = event => {
      const hit = root.ownerDocument.elementFromPoint(event.clientX, event.clientY);
      if (!root.contains(hit)) return null;
      if (drag?.source.matches(".rpg-hands [data-slot]") && hit.closest(".rpg-reserve")) {
        return hit.closest(".rpg-reserve");
      }
      return hit.closest('[data-slot], .rpg-floating, .rpg-grid > div, .rpg-grid, [data-bag], [data-page="inventory"]');
    };
    root.addEventListener("click", event => {
      if (event.detail && movedPointer != null && event.pointerId === movedPointer) {
        event.stopPropagation();
        event.preventDefault();
      }
    }, true);
    root.addEventListener("pointerdown", event => {
      movedPointer = null;
      if (event.button !== 0 || !event.isPrimary || this.#moving || this.#editing || !canAct(this.document)) return;
      const source = event.target.closest("[data-rpg-movable]");
      if (!source) return;
      clear();
      drag = { source, pointer:event.pointerId, x:event.clientX, y:event.clientY };
    }, true);
    root.addEventListener("pointermove", event => {
      if (drag?.pointer !== event.pointerId) return;
      if (!(event.buttons & 1) || !root.contains(drag.source)) return clear();
      if (!drag.active) {
        if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
        root.setPointerCapture(event.pointerId);
        drag.active = true;
        movedPointer = event.pointerId;
        root.ownerDocument.defaultView.addEventListener("blur", clear);
        root.ownerDocument.addEventListener("keydown", cancel, true);
        const body = drag.source.closest(".rpg-body");
        drag.preview = body.ownerDocument.createElement("div");
        drag.preview.className = "rpg-drag-preview";
        drag.preview.textContent = drag.source.title;
        body.append(drag.preview);
        drag.bounds = body.getBoundingClientRect();
        drag.scale = body.offsetWidth / drag.bounds.width;
        drag.source.classList.add("rpg-dragging");
      }
      const x = (event.clientX - drag.bounds.left) * drag.scale + 12;
      const y = (event.clientY - drag.bounds.top) * drag.scale + 12;
      drag.preview.style.transform = `translate(${x}px, ${y}px)`;
      const target = destination(event);
      if (drag.target === target) return;
      drag.target?.classList.remove("rpg-drop");
      drag.target = target;
      target?.classList.add("rpg-drop");
    }, true);
    root.addEventListener("pointercancel", clear, true);
    root.addEventListener("lostpointercapture", event => {
      if (event.target === root && drag?.pointer === event.pointerId) clear();
    });
    root.addEventListener("pointerup", async event => {
      if (drag?.pointer !== event.pointerId) return;
      const { source, active } = drag;
      const target = active && destination(event);
      clear();
      if (!active || this.#moving || this.#editing || !root.contains(source)) return;
      event.preventDefault();
      if (!target || target === source) return;
      // Dragging a hand onto a reserve weapon is the inverse of dragging it into that hand.
      const reverse = target.matches(".rpg-reserve");
      const slot = reverse ? source.dataset.slot : target.matches(".rpg-floating") ? "slotless" : target.dataset.slot;
      const bag = target.dataset.bag ?? target.dataset.containerId
        ?? (target.dataset.page === "inventory" ? "all" : this.#bag);
      const reorder = !slot && source.closest(".rpg-grid") && target.closest(".rpg-grid") && !target.dataset.containerId;
      this.#moving = true;
      try {
        await moveItem(this.document, (reverse ? target : source).dataset.itemId, {
          slot, bag, sortTarget:reorder ? target.dataset.itemId ?? null : undefined
        });
        await this.render();
      } catch (error) {
        ui.notifications.warn(error.message);
      } finally {
        this.#moving = false;
      }
    }, true);
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const actor = this.document;
    const items = visibleItems(actor);
    const data = characterData(actor, this.#bag, CONFIG.DND5E, game.user.isGM, items);
    if (!canAct(actor)) this.#unlocked = this.#editing = false;
    if (!actor.limited) this.#bag = data.currentBag;
    const editing = this.#editing;
    const page = this.#page;
    const content = await pageData(actor, items, page, data.currentBag, CONFIG.DND5E, game.user.isGM, editing);
    if (content.actions && this.#filters.size) {
      content.actions = content.actions.filter(row => this.#filters.has(row.type));
    }
    return {
      ...context,
      unlocked:this.#unlocked,
      actorUuid:actor.uuid,
      canMove:canAct(actor) && !editing,
      acTooltip:await shieldTooltip(actor, items),
      filters:Object.entries({all:"全部", ...activations}).map(([id,label]) => ({
        id, label, active:id === "all" ? !this.#filters.size : this.#filters.has(id)
      })),
      ...data, ...content, editing,
      canAct: canAct(this.document),
      canRest: canRest(this.document),
      version: game.modules.get(MODULE_ID).version,
      pages: Object.entries(pages).map(([id, label]) => ({ id, label, active: id === page })),
      active: { [page]: true }
    };
  }

  static #item(event, button) {
    const actor = this.document;
    const { id, operation, activity } = button.dataset;
    const item = visibleItems(actor).get(id);
    if (!item) return;
    if (operation === "open") return item.sheet.render({ force: true });
    if (!canAct(actor) || item.isOwner === false) return;
    if (operation === "prepare" && this.#unlocked && canPrepare(item)) {
      return item.update({ "system.prepared": Number(!item.system.prepared) });
    }
    if (operation !== "use" || item.canUse === false || (!game.user.isGM && item.system.identified === false)) return;
    // Let 5e handle targets, dialogs, resource consumption and chat cards.
    const target = activity ? usableActivities(item).find(a => a.id === activity) : item;
    return target?.use({ event }, { options: { sheet: this } });
  }

  static async #edit(_event, button) {
    const actor = this.document;
    if (!canAct(actor) || !this.#unlocked || !["traits","background"].includes(this.#page)) return;
    const op = button.dataset.edit;
    if (op === "save" && this.#editing) {
      const controls = new Map(Array.from(this.element.querySelectorAll("[data-rpg-field]"),
        el => [el.dataset.rpgField, el]));
      const changes = {};
      for (const field of editFields(actor, this.#page, CONFIG.DND5E, true)) {
        const el = controls.get(field.path);
        if (!el || el.disabled || el.value === undefined) continue;
        if (el.reportValidity && !el.reportValidity()) return;
        const value = field.toggle ? el.checked : field.kind === "number" && el.value !== ""
          ? Number(el.value) : el.value;
        if (value === field.value) continue;
        if (field.path.startsWith("flags.dnd5e.") && (value === false || value === "")) {
          changes[field.path.replace("flags.dnd5e.", "flags.dnd5e.-=")] = null;
        } else changes[field.path] = value;
      }
      if (Object.keys(changes).length) await actor.update(changes);
    }
    this.#editing = op === "start";
    return this.render();
  }

  static #roll(event, button) {
    const actor = this.document;
    if (!canAct(actor)) return;
    const { roll, ability } = button.dataset;
    if (roll === "skill" && Object.hasOwn(actor.system.skills ?? {}, button.dataset.key)) {
      return actor.rollSkill({ event, skill:button.dataset.key });
    }
    if (roll === "tool" && Object.hasOwn(actor.system.tools ?? {}, button.dataset.key)) {
      return actor.rollToolCheck({ event, tool:button.dataset.key });
    }
    if (roll === "initiative") return actor.rollInitiativeDialog({ event });
    if (roll === "death") return actor.rollDeathSave({ event, legacy: false });
    if (!Object.hasOwn(abilities, ability)) return;
    if (roll === "save") return actor.rollSavingThrow({ ability, event });
    if (roll === "check") return actor.rollAbilityCheck({ ability, event });
  }

  static #rest(_event, button) {
    const type = button.dataset.rest;
    if (canRest(this.document) && ["short", "long"].includes(type)) {
      return this.document.initiateRest({ type });
    }
  }

  static #changeBag(_event, button) {
    this.#bag = button.dataset.bag;
    return this.render();
  }

  static #changePage(_event, button) {
    const id = button.dataset.page;
    if (this.#editing || !Object.hasOwn(pages, id) || id === this.#page) return;
    this.#page = id;
    return this.render();
  }
}

Hooks.once("init", () => {
  if (game.system.id !== "dnd5e") return;
  apps.DocumentSheetConfig.registerSheet(Actor, MODULE_ID, RPGCharacterSheet, {
    types: ["character"],
    label: "RPG 三栏人物卡",
    makeDefault: false,
    canConfigure: true
  });
});
