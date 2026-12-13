import { abilities, characterData, MODULE_ID, usableActivities, visibleItems } from "./character.mjs";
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
  #dragId;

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

  _onFirstRender(context, options) {
    super._onFirstRender(context, options);
    const root = this.element;
    const clear = () => {
      this.#dragId = null;
      root.querySelector(".rpg-drop")?.classList.remove("rpg-drop");
    };
    root.addEventListener("dragstart", event => {
      const src = event.target.closest("[data-item-id][draggable=true]");
      if (!src || !this.#unlocked || this.#moving || this.#editing || !canAct(this.document)) return;
      event.stopPropagation();
      this.#dragId = src.dataset.itemId;
      event.dataTransfer.setData("application/x-rpg-item", this.#dragId);
      event.dataTransfer.effectAllowed = "move";
    }, true);
    root.addEventListener("dragend", clear, true);
    const target = e => e.target.closest("[data-slot], .rpg-floating, .rpg-grid, [data-bag]");
    root.addEventListener("dragover", event => {
      if (!this.#dragId) return;
      const dest = target(event);
      const prev = root.querySelector(".rpg-drop");
      if (prev !== dest) prev?.classList.remove("rpg-drop");
      if (!dest) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "move";
      dest.classList.add("rpg-drop");
    }, true);
    root.addEventListener("drop", async event => {
      if (!this.#dragId) return;
      event.stopPropagation();
      event.preventDefault();
      const dest = target(event);
      const id = this.#dragId;
      clear();
      if (!dest || event.dataTransfer.getData("application/x-rpg-item") !== id
        || !this.#unlocked || this.#moving || this.#editing) return;
      const slot = dest.matches(".rpg-floating") ? "slotless" : dest.dataset.slot;
      const bag = dest.dataset.bag ?? root.querySelector('[data-bag][aria-pressed="true"]')?.dataset.bag;
      this.#moving = true;
      try {
        await moveItem(this.document, id, { slot, bag });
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
