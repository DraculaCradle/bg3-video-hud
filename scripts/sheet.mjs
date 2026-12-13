import { abilities, characterData, MODULE_ID } from "./character.mjs";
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
    actions: {
      rpgPage: RPGCharacterSheet.#changePage,
      rpgBag: RPGCharacterSheet.#changeBag,
      rpgRoll: RPGCharacterSheet.#roll,
      rpgRest: RPGCharacterSheet.#rest
    }
  };

  static PARTS = {
    workspace: { template: `modules/${MODULE_ID}/templates/sheet.hbs` }
  };

  // Local to each window, including when a document update forces a re-render.
  #page = "inventory";
  #bag = "all";

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    return {
      ...context,
      ...characterData(this.document, this.#bag, CONFIG.DND5E, game.user.isGM),
      canAct: canAct(this.document),
      canRest: canRest(this.document),
      version: game.modules.get(MODULE_ID).version,
      pages: Object.entries(pages).map(([id, label]) => ({ id, label, active: id === this.#page })),
      active: { [this.#page]: true },
      skills: "运动 特技 巧手 隐匿 奥秘 历史 调查 自然 宗教 驯兽 洞悉 医药 察觉 生存 欺瞒 威吓 表演 游说".split(" "),
      featureGroups: ["职业特性", "种族特质", "背景特性", "专长"],
      biography: ["性格", "理念", "羁绊", "缺陷"]
    };
  }

  static #roll(event, button) {
    const actor = this.document;
    if (!canAct(actor)) return;
    const { roll, ability } = button.dataset;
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
    if (!Object.hasOwn(pages, id) || id === this.#page) return;
    this.#page = id;
    for (const control of this.element.querySelectorAll('[data-action="rpgPage"]')) {
      control.setAttribute("aria-pressed", String(control.dataset.page === id));
    }
    for (const panel of this.element.querySelectorAll("[data-rpg-panel]")) {
      panel.hidden = panel.dataset.rpgPanel !== id;
    }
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
