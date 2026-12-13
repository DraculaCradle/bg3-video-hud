const MODULE_ID = "rpg-character-sheet";
const pages = {
  actions: "技能与动作",
  inventory: "背包",
  features: "特性",
  spells: "法术书",
  traits: "特殊选项",
  background: "背景与笔记"
};
const abilities = {
  str: "力量", dex: "敏捷", con: "体质", int: "智力", wis: "感知", cha: "魅力"
};
const slots = {
  left: ["头部", "颈部", "披风", "盔甲", "外衣", "内衣"],
  hands: ["主手", "副手"],
  right: ["护腕", "手套", "腰带", "靴子", "戒指 1", "戒指 2"]
};

const { api, sheets, apps } = foundry.applications;

class RPGCharacterSheet extends api.HandlebarsApplicationMixin(sheets.ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["rpg-sheet"],
    position: { width: 1160, height: 720 },
    window: { resizable: false },
    sheetConfig: true,
    actions: { rpgPage: RPGCharacterSheet.#changePage }
  };

  static PARTS = {
    workspace: { template: `modules/${MODULE_ID}/templates/sheet.hbs` }
  };

  // Local to each window, including when a document update forces a re-render.
  #page = "inventory";

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    return {
      ...context,
      name: this.document.name,
      version: game.modules.get(MODULE_ID).version,
      pages: Object.entries(pages).map(([id, label]) => ({ id, label, active: id === this.#page })),
      active: { [this.#page]: true },
      stats: ["护甲 AC", "先攻", "移速", "熟练"],
      abilities: Object.entries(abilities).map(([key, label]) => ({ code: key.toUpperCase(), label })),
      slots,
      floating: Array(5).fill(null),
      cells: Array(16).fill(null),
      currencies: ["PP", "GP", "EP", "SP", "CP"],
      skills: "运动 特技 巧手 隐匿 奥秘 历史 调查 自然 宗教 驯兽 洞悉 医药 察觉 生存 欺瞒 威吓 表演 游说".split(" "),
      featureGroups: ["职业特性", "种族特质", "背景特性", "专长"],
      biography: ["性格", "理念", "羁绊", "缺陷"]
    };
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
