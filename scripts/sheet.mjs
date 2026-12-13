import { abilities, characterData, MODULE_ID, usableActivities, visibleItems } from "./character.mjs";
import { canPrepare, editFields, pageData } from "./pages.mjs";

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

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const actor = this.document;
    const items = visibleItems(actor);
    const data = characterData(actor, this.#bag, CONFIG.DND5E, game.user.isGM, items);
    if (!canAct(actor)) this.#editing = false;
    const editing = this.#editing;
    const page = this.#page;
    const content = await pageData(actor, items, page, data.currentBag, CONFIG.DND5E, game.user.isGM, editing);
    return {
      ...context,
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
    if (operation === "prepare" && canPrepare(item)) {
      return item.update({ "system.prepared": Number(!item.system.prepared) });
    }
    if (operation !== "use" || item.canUse === false || (!game.user.isGM && item.system.identified === false)) return;
    // Let 5e handle targets, dialogs, resource consumption and chat cards.
    const target = activity ? usableActivities(item).find(a => a.id === activity) : item;
    return target?.use({ event }, { options: { sheet: this } });
  }

  static async #edit(_event, button) {
    const actor = this.document;
    if (!canAct(actor) || !["traits","background"].includes(this.#page)) return;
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
