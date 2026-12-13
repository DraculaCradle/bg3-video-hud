import { canAct, configure, controls, dasReport, editImage, effectDocuments, handleEffect, openItem, sceneToken, toggleFavorite, updateNumber } from "./native.mjs";
import { abilities, characterData, displayName, MODULE_ID, usableActivities, visibleItems } from "./character.mjs";
import { moveItem } from "./transfer.mjs";
import { activations, canPrepare, editFields, enrich, pageData } from "./pages.mjs";

const pages = {
  actions: "技能与动作",
  inventory: "背包",
  features: "特性",
  spells: "法术书",
  background: "背景与笔记",
  effects: "效应",
  traits: "特殊选项"
};
const filters = {all:"全部", ...activations, favorite:"收藏"};
const searchable = new Set(["inventory","actions","features","spells","effects"]);

function searchPanel(root, text) {
  const normalize = value=>value.normalize("NFKC").toLowerCase().replace(/\s/g,"");
  const query = normalize(text);
  let count = 0;
  for (const row of root.querySelectorAll("[data-match]")) {
    const name = normalize(row.dataset.match);
    let start = 0;
    for (const ch of query) {
      const index = name.indexOf(ch,start);
      if (index<0) { start=-1; break; }
      start = index+ch.length;
    }
    row.hidden = start<0;
    if (!row.hidden) count++;
  }
  for (const group of root.querySelectorAll("[data-search-group]")) {
    group.hidden = !!query && !group.querySelector("[data-match]:not([hidden])");
  }
  const empty = root.querySelector(".rpg-no-results");
  if (empty) empty.hidden = !query || count>0;
  const grid = root.querySelector(".rpg-grid");
  if (grid) {
    let blanks = (8-count%8)%8+16;
    const cells = grid.querySelectorAll(":scope > div:not([data-item-id])");
    for (let i=cells.length; i<blanks; i++) grid.append(grid.ownerDocument.createElement("div"));
    cells.forEach((cell,i)=>{ cell.hidden = i>=blanks; });
    const label = root.querySelector("[data-result-count]");
    if (label) label.textContent = count;
  }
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
      rpgConfigure: RPGCharacterSheet.#configure,
      rpgEffect: RPGCharacterSheet.#effect,
      rpgClear: RPGCharacterSheet.#clear,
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
  #filterType = "all";
  #queries = new Map();
  #moving = false;
  #cancelDrag;

  static #lock() {
    if (!canAct(this.document) || this.#editing || this.#moving) return;
    this.#unlocked = !this.#unlocked;
    return this.render();
  }

  static #filter(_event, button) {
    const type = button.dataset.filter;
    if (!Object.hasOwn(filters,type)) return;
    this.#filterType = type;
    return this.render();
  }

  static #configure(event, button) {
    if (!this.#unlocked || this.#editing) return;
    const {config,upload}=button.dataset;
    if (upload || ["portrait","prototype","scene"].includes(config)) {
      return editImage(this.document,button,()=>this.#unlocked && !this.#editing && this.element?.isConnected)
        .catch(error=>ui.notifications.warn(error.message));
    }
    return configure(this.document,event,button);
  }

  static #effect(_event, button) {
    if (button.dataset.operation==="delete" && !this.#unlocked) return;
    return handleEffect(this.document,button.dataset);
  }

  static #clear() {
    const input = this.element.querySelector(".rpg-search input");
    input.value = "";
    this.#queries.delete(this.#page);
    searchPanel(this.element,"");
    input.focus();
  }

  _onRender(context,options) {
    super._onRender(context,options);
    // The standard frame survives Handlebars part redraws. Keep one switch in it.
    const header = this.element.querySelector(".window-header");
    const mode = this.element.querySelector(".rpg-top > .rpg-mode");
    if (header && (mode || this.document.limited)) {
      header.querySelector(".rpg-mode")?.remove();
      if (mode) header.prepend(mode);
    }
    const text = this.#queries.get(this.#page);
    if (text) searchPanel(this.element,text);
  }

  _onClose(options) {
    this.#cancelDrag?.();
    this.#cancelDrag = null;
    return super._onClose(options);
  }

  _onFirstRender(context, options) {
    super._onFirstRender(context, options);
    const root = this.element;
    root.addEventListener("keydown", event=>{
      const input = event.target;
      if (!input.matches("input[data-rpg-number]") || !["Enter","Escape"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key==="Escape") input.value=input.defaultValue;
      input.blur();
    },true);
    root.addEventListener("change", async event=>{
      const input = event.target;
      if (!input.matches("input[data-rpg-number]")) return;
      event.stopPropagation();
      if (input.value===input.defaultValue) return;
      const reset = ()=>{input.value=input.defaultValue;};
      if (this.#editing || !input.checkValidity()) return reset();
      try {
        if (await updateNumber(this.document,input.dataset.rpgNumber,input.valueAsNumber,this.#unlocked)) {
          input.defaultValue=input.value;
        } else reset();
      } catch (error) {
        reset();
        ui.notifications.warn(error.message);
      }
    },true);
    root.addEventListener("input", event=>{
      if (!event.target.matches(".rpg-search input")) return;
      this.#queries.set(this.#page,event.target.value);
      searchPanel(root,event.target.value);
    });
    root.addEventListener("contextmenu",event=>{
      const cell = event.target.closest(".rpg-equipment [data-item-id],.rpg-grid [data-item-id]");
      if (!cell || this.#editing) return;
      event.preventDefault();
      RPGCharacterSheet.#item.call(this,event,cell.querySelector(".rpg-quick") ??
        {dataset:{id:cell.dataset.itemId,operation:"more"}});
    });
    root.addEventListener("click", async event=>{
      const toggle = event.target.closest("[data-expand]");
      if (!toggle) return;
      const detail = toggle.closest(".rpg-entry").querySelector(".rpg-description");
      detail.hidden = !detail.hidden;
      toggle.setAttribute("aria-expanded",String(!detail.hidden));
      // Enrich a long spell or feature only when opened, once per render.
      if (detail.hidden || detail.dataset.loaded) return;
      const actor = this.document;
      const items = visibleItems(actor);
      const effect = this.#page==="effects";
      const doc = (effect ? effectDocuments(actor,items) : items).get(toggle.dataset.expand);
      if (!doc || actor.limited || (!game.user.isGM && doc.system?.identified===false)) return;
      const value = effect ? doc.description : doc.system.description?.value;
      if (!value) return;
      detail.dataset.loaded="true";
      try {
        const html = await enrich(value,doc,doc.isOwner);
        if (root.contains(detail) && !actor.limited) detail.innerHTML=html;
      } catch {
        delete detail.dataset.loaded;
        detail.textContent="无法载入说明，请点击名称查看原生条目。";
      }
    });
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
      if (!source || event.target.closest(".rpg-quick")) return;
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
      const bag = target.dataset.bag
        ?? (target.dataset.page === "inventory" ? "all" : this.#bag);
      const reorder = !slot && source.closest(".rpg-grid") && target.closest(".rpg-grid");
      this.#moving = true;
      try {
        await moveItem(this.document, (reverse ? target : source).dataset.itemId, {
          slot, bag, sortTarget:reorder ? target.dataset.itemId ?? null : undefined
        });
        await this.render();
        if (slot==="slotless") {
          const strip = root.querySelector(".rpg-floating > div");
          if (strip) strip.scrollLeft = strip.scrollWidth;
        }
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
    const token = !actor.limited && sceneToken(actor);
    if (token) {
      data.tokenImg = token.texture?.src ?? data.tokenImg;
      data.sceneToken = token.id;
    }
    if (!canAct(actor)) this.#unlocked = this.#editing = false;
    if (!actor.limited) this.#bag = data.currentBag;
    const editing = this.#editing;
    const page = this.#page;
    const content = await pageData(actor, items, page, data.currentBag, CONFIG.DND5E, game.user.isGM, editing);
    if (content.actions && this.#filterType!=="all") {
      content.actions = content.actions.filter(row => this.#filterType==="favorite" ? row.favorite : row.type===this.#filterType);
    }
    if (page==="inventory") {
      for (const cell of data.cells ?? []) if (cell) {
        const {badge,...actions} = controls(actor,items.get(cell.id),content.das);
        Object.assign(cell,actions,{badgeInfo:badge});
      }
      delete content.das;
    }
    return {
      ...context,
      unlocked:this.#unlocked,
      actorUuid:actor.uuid,
      noXP:game.settings.get("dnd5e","levelingMode")==="noxp",
      search:searchable.has(page) ? pages[page] : "",
      query:this.#queries.get(page) ?? "",
      canMove:canAct(actor) && !editing,
      acTooltip:await shieldTooltip(actor, items),
      filters:Object.entries(filters).map(([id,label]) => ({
        id, label, active:id === this.#filterType
      })),
      ...data, ...content, editing,
      canAct: canAct(this.document),
      canRest: canRest(this.document),
      pages: Object.entries(pages).map(([id, label]) => ({ id, label, active: id === page })),
      active: { [page]: true }
    };
  }

  static async #item(event, button) {
    const actor = this.document;
    const { id, activity } = button.dataset;
    let {operation} = button.dataset;
    const item = visibleItems(actor).get(id);
    if (!item) return;
    if (this.#editing) return;
    if (operation === "more") {
      const actions = {open:"查看详情"};
      if (canAct(actor) && item.isOwner!==false) {
        if (item.displayCard) actions.share="发送到聊天";
        if (actor.system.addFavorite) actions.favorite=controls(actor,item).favorite ? "取消收藏" : "收藏";
        if (this.#unlocked) {
          actions.edit="编辑";
          if (item.canDelete!==false && !item.flags?.dnd5e?.cachedFor) actions.delete="删除";
        }
        if (button.dataset.das) actions.das="DAS 问题标记";
      }
      operation=await foundry.applications.api.DialogV2.wait({
        window:{title:displayName(item,game.user.isGM)},content:"",rejectClose:false,
        buttons:Object.entries(actions).map(([action,label])=>({action,label,callback:()=>action}))
      });
      if (!operation || !visibleItems(actor).has(id)) return;
    }
    if (operation === "open") return openItem(item);
    if (!canAct(actor) || item.isOwner === false) return;
    if (operation==="edit" && this.#unlocked) return openItem(item,true);
    if (operation==="delete" && this.#unlocked && item.canDelete!==false && !item.flags?.dnd5e?.cachedFor) return item.deleteDialog();
    if (operation==="favorite") return toggleFavorite(actor,item);
    if (operation==="share") return item.displayCard?.();
    if (operation==="das") {
      await dasReport(item);
      return this.render();
    }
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
    if (roll==="concentration") return actor.rollConcentration({event});
    if (roll==="hitDie" && actor.system.attributes.hd?.value>0) return actor.rollHitDie({event});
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
