import { canAct, chooseAmmo, configure, controls, cycleProficiency, dasReport, editImage, effectDocuments, handleEffect, openItem, registerItemDetails, sceneToken, toggleFavorite, updateNumber, updateSpellSlots, updateUses, usageEditor, useItem } from "./native.mjs";
import { abilities, attunementState, characterData, displayName, isPossession, MODULE_ID, usableActivities, visibleItems } from "./character.mjs";
import { mergePlan, mergeStack, moveItem, quickSlot } from "./transfer.mjs";
import { activations, canPrepare, editFields, enrich, filterRows, pageData } from "./pages.mjs";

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
const pageFilters = {
  features:{all:"全部", ...activations, none:"无动作"},
  spells:{all:"全部", ...activations},
  preparation:{all:"全部", prepared:"已准备", unprepared:"未准备", ritual:"仪式"}
};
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

// Build a read-only copy in the sheet's own document. Keep the structure of
// enriched tables without importing inline styles, links, actions or handlers.
const previewTags = new Set(["p","div","br","strong","b","em","i","ul","ol","li",
  "table","caption","thead","tbody","tfoot","tr","th","td"]);
function previewBody(doc, html, gm) {
  const template = doc.createElement("template");
  template.innerHTML = html;
  const hidden = "script,style,template,noscript,iframe,[hidden]";
  template.content.querySelectorAll(gm ? hidden : hidden+",.secret,[data-visibility=gm],[data-visibility=owner]")
    .forEach(node=>node.remove());
  const body = doc.createElement("div");
  if (!template.content.textContent.trim()) {
    body.textContent = "暂无说明";
    return body;
  }
  function copy(source, parent) {
    for (const node of source.childNodes) {
      if (node.nodeType===3) {
        parent.append(node.data);
        continue;
      }
      if (node.nodeType!==1) continue;
      const tag = /^h[1-6]$/.test(node.localName) ? "p" : node.localName;
      if (!previewTags.has(tag)) {
        copy(node,parent);
        continue;
      }
      if (tag==="p" && !node.textContent.trim()) continue;
      const el = doc.createElement(tag);
      if (tag==="td" || tag==="th") {
        if (node.colSpan>1) el.colSpan=node.colSpan;
        if (node.rowSpan!==1) el.rowSpan=node.rowSpan;
      }
      copy(node,el);
      parent.append(el);
    }
  }
  copy(template.content,body);
  if (!body.querySelector("p,div,table,ul,ol,br")) body.className="rpg-preview-plain";
  return body;
}

// Keep the tip in the sheet's document (including pop-outs) and in the top
// layer so the scrollable equipment and spell lists cannot clip it.
function bindDescriptions(root, actor) {
  const selector = ".rpg-cell-icon,.rpg-primary .rpg-thumb,.rpg-equipment [data-item-id]>img,.rpg-bags img";
  let current, tip, timer, titled, title, owner;
  const onFocus = event => { if (!root.contains(event.target)) hide(); };
  const hide = () => {
    clearTimeout(timer);
    owner?.removeEventListener("focusin",onFocus,true);
    owner = null;
    if (titled && !titled.hasAttribute("title")) titled.title = title;
    titled = current = null;
    tip?.remove();
    tip = null;
  };
  root.addEventListener("pointerover", event => {
    const anchor = event.target.closest(selector);
    if (!anchor || anchor===current || event.buttons) return;
    hide();
    current = anchor;
    // Manual popovers sit above ordinary Foundry windows. Dismiss even when
    // the pointer stays still while a roll prompt takes focus or enrichment waits.
    owner = root.ownerDocument;
    owner.addEventListener("focusin",onFocus,true);
    titled = anchor.closest("[title]");
    if (titled && root.contains(titled)) {
      title = titled.title;
      titled.removeAttribute("title");
    } else titled = null;
    const {id,itemId,containerId} = anchor.closest("[data-id],[data-item-id],[data-container-id]").dataset;
    const key = id ?? itemId ?? containerId;
    timer = setTimeout(async () => {
      const item = visibleItems(actor).get(key);
      if (!item || !anchor.isConnected) return;
      const doc = root.ownerDocument;
      const gm = game.user.isGM;
      const concealed = !gm && item.system.identified===false;
      const raw = concealed ? item.system.unidentified?.description : item.system.description?.value;
      let body;
      try {
        body = previewBody(doc,await enrich(raw,item,gm),gm);
      } catch { /* Keep the visible name if native enrichment failed. */ }
      if (current!==anchor || !anchor.isConnected || visibleItems(actor).get(key)!==item ||
          (!game.user.isGM && (gm || !concealed && item.system.identified===false))) return;
      tip = doc.createElement("aside");
      tip.className = "rpg-item-preview";
      tip.popover = "manual";
      tip.setAttribute("role","tooltip");
      const heading = doc.createElement("strong");
      heading.textContent = displayName(item,gm);
      tip.append(heading,body ?? "暂无说明");
      root.querySelector(".rpg-body").append(tip);
      tip.showPopover();
      if (tip.scrollHeight > tip.clientHeight) heading.append(" · Shift + 滚轮阅读");
      const rect = anchor.getBoundingClientRect(), view = doc.defaultView;
      const x = rect.right+10+tip.offsetWidth <= view.innerWidth-8 ? rect.right+10 : rect.left-tip.offsetWidth-10;
      tip.style.left = Math.max(8,x)+"px";
      tip.style.top = Math.max(8,Math.min(rect.top,view.innerHeight-tip.offsetHeight-8))+"px";
    },180);
  });
  root.addEventListener("pointerout", e=>{
    if (current?.contains(e.target) && !current.contains(e.relatedTarget)) hide();
  });
  root.addEventListener("wheel", event => {
    if (!tip || !event.shiftKey || tip.scrollHeight<=tip.clientHeight) return;
    event.preventDefault();
    event.stopPropagation();
    tip.scrollTop += event.deltaY || event.deltaX;
  }, {capture:true,passive:false});
  root.addEventListener("scroll", e=>{ if (e.target!==tip) hide(); },true);
  root.addEventListener("keydown", e=>{ if (e.key!=="Shift") hide(); },true);
  root.addEventListener("pointerdown",hide,true);
  return hide;
}

function canDeleteItem(actor, item) {
  return !!item && canAct(actor) && item.isOwner !== false && item.canDelete !== false
    && !item.flags?.dnd5e?.cachedFor && typeof item.deleteDialog === "function"
    && item.canUserModify?.(game.user,"delete") !== false;
}

// Only an actual drop on the surrounding play surface counts. In particular,
// leaving the browser, crossing another sheet or dropping on UI is a cancel.
function outsideSheet(root, hit, x, y) {
  if (!hit || !hit.matches("html,body,#board,#interface,#canvas,canvas")
    || hit.closest(".application,.app,dialog,[data-action],#sidebar,#hotbar")) return false;
  const rect = root.getBoundingClientRect();
  return x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom;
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
      rpgSpellSlot(_event,button) {
        return this.#changeSlots(button,Number(button.dataset.remaining));
      },
      rpgClear: RPGCharacterSheet.#clear,
      rpgInspire() {
        const actor = this.document;
        if (canAct(actor)) return actor.update({"system.attributes.inspiration":!actor.system.attributes.inspiration});
      },
      rpgLock: RPGCharacterSheet.#lock,
      rpgFilter: RPGCharacterSheet.#filter,
      rpgPage: RPGCharacterSheet.#changePage,
      rpgBag: RPGCharacterSheet.#changeBag,
      rpgStacks() {
        this.#expandedStacks=!this.#expandedStacks;
        return this.render();
      },
      rpgRoll: RPGCharacterSheet.#roll,
      rpgProficiency: RPGCharacterSheet.#proficiency,
      rpgRest: RPGCharacterSheet.#rest,
      rpgItem: RPGCharacterSheet.#item
    }
  };

  static PARTS = {
    workspace: { template: `modules/${MODULE_ID}/templates/sheet.hbs` }
  };

  // Local to each window, including when a document update forces a re-render.
  #page = "inventory";
  #bag = "all";
  #expandedStacks = false;
  #saving = false;
  #baseline = new Map();
  #unlocked = false;
  #filterType = "all";
  #selection = {features:"all",spells:"all",preparation:"all"};
  #queries = new Map();
  #moving = false;
  #cancelDrag;
  #hideDescription;
  #useView;
  #slotPending = false;

  static async #lock() {
    if (!canAct(this.document) || this.#saving || this.#moving) return;
    if (this.#unlocked && !await this.#savePage()) return;
    this.#unlocked = !this.#unlocked;
    return this.render();
  }

  static #filter(_event, button) {
    const type = button.dataset.filter;
    const group = button.dataset.group;
    if (group) {
      if (!Object.hasOwn(pageFilters,group) || !Object.hasOwn(pageFilters[group],type)) return;
      this.#selection[group] = type;
      return this.render();
    }
    if (!Object.hasOwn(filters,type)) return;
    this.#filterType = type;
    return this.render();
  }

  static async #proficiency(event, button) {
    if (this.#saving || button.disabled) return;
    const {kind,key} = button.dataset;
    button.disabled = true;
    try {
      await cycleProficiency(this.document,kind,key,this.#unlocked,event.type==="contextmenu" || event.shiftKey);
    } catch (error) {
      ui.notifications.warn(error.message);
    } finally {
      button.disabled = false;
    }
  }

  static #configure(event, button) {
    if (!this.#unlocked || this.#saving) return;
    const {config,upload}=button.dataset;
    if (upload || ["portrait","prototype","scene"].includes(config)) {
      return editImage(this.document,button,()=>this.#unlocked && !this.#saving && this.element?.isConnected,event.shiftKey)
        .catch(error=>ui.notifications.warn(error.message));
    }
    return configure(this.document,event,button);
  }

  static #effect(_event, button) {
    if (button.dataset.operation==="delete" && !this.#unlocked) return;
    return handleEffect(this.document,button.dataset);
  }

  #rememberUseView() {
    const root = this.element;
    this.#useView = {
      page:this.#page, top:root.querySelector("[data-rpg-panel]")?.scrollTop ?? 0,
      resourceTop:root.querySelector(".rpg-resource-panel")?.scrollTop ?? 0,
      expanded:new Set(Array.from(root.querySelectorAll('[data-expand][aria-expanded="true"]'),b=>b.dataset.expand))
    };
  }

  async #changeSlots(control,value) {
    const group = control.closest(".rpg-spellslot");
    if (!group || this.#page!=="spells" || !this.isEditable || this.#saving || this.#slotPending) return false;
    const {pool,current} = group.dataset;
    this.#slotPending = true;
    this.#rememberUseView();
    try {
      if (await updateSpellSlots(this.document,pool,Number(current),value)) return true;
      ui.notifications.warn("未确认法术位更新，请重新打开人物卡核对。");
    } catch (error) {
      ui.notifications.warn(error.message);
    } finally {
      this.#slotPending = false;
    }
    this.#useView = undefined;
    return false;
  }

  static #clear() {
    const input = this.element.querySelector(".rpg-search input");
    input.value = "";
    this.#queries.delete(this.#page);
    searchPanel(this.element,"");
    input.focus();
  }

  _toggleDisabled(disabled) {
    super._toggleDisabled(disabled);
    if (!disabled || this.isEditable || this.document.limited) return;
    // DocumentSheetV2 also disables navigation buttons. These controls only
    // change this window's view, never the Actor or its embedded documents.
    const pages = this.element.querySelector(".rpg-pages");
    if (!pages) return;
    for (const control of pages.querySelectorAll(`
      .rpg-nav > button[data-action=rpgPage],
      .rpg-search > input:not([name]), .rpg-search > button[data-action=rpgClear],
      .rpg-filters > button[data-action=rpgFilter],
      .rpg-bags > button[data-action=rpgBag],
      .rpg-heading > button[data-action=rpgStacks],
      .rpg-entry button.rpg-icon[data-expand]:not([data-action])
    `)) control.disabled = false;
  }

  _onRender(context,options) {
    super._onRender(context,options);
    this.#hideDescription?.();
    // The standard frame survives Handlebars part redraws. Keep one switch in it.
    const header = this.element.querySelector(".window-header");
    const mode = this.element.querySelector(".rpg-top > .rpg-mode");
    if (header && (mode || this.document.limited)) {
      header.querySelector(".rpg-mode")?.remove();
      if (mode) header.prepend(mode);
    }
    const text = this.#queries.get(this.#page);
    if (text) searchPanel(this.element,text);
    // A resource or spell slot update redraws the whole sheet. Keep the user's
    // place without reusing old descriptions or resource values.
    const view = this.#useView;
    this.#useView = undefined;
    if (view?.page === this.#page) {
      const panel = this.element.querySelector("[data-rpg-panel]");
      for (const button of panel?.querySelectorAll("button.rpg-icon[data-expand]") ?? []) {
        if (view.expanded.has(button.dataset.expand)) button.click();
      }
      if (panel) panel.scrollTop = view.top;
      const resources = this.element.querySelector(".rpg-resources[open]");
      if (resources) {
        resources.querySelector(".rpg-resource-panel").scrollTop = view.resourceTop;
        const doc = this.element.ownerDocument;
        if (doc.activeElement === doc.body) resources.querySelector("summary").focus({preventScroll:true});
      }
    }
  }

  async close(options = {}) {
    // Commit while the form and its rich text editor are still mounted.
    if (this.#unlocked && canAct(this.document) && !await this.#savePage()) return this;
    this.#baseline.clear();
    this.#unlocked = false;
    return super.close(options);
  }

  _onClose(options) {
    this.#useView = undefined;
    this.#cancelDrag?.();
    this.#cancelDrag = null;
    this.#hideDescription?.();
    return super._onClose(options);
  }

  _onFirstRender(context, options) {
    super._onFirstRender(context, options);
    const root = this.element;
    this.#hideDescription = bindDescriptions(root,this.document);
    root.addEventListener("pointerdown", event=>{
      const menu = root.querySelector(".rpg-resources[open]");
      if (menu && !menu.contains(event.target)) menu.open = false;
    },true);
    const inlineInputs = "input[data-rpg-number],input[data-rpg-name],input[data-rpg-uses],input[data-rpg-slots]";
    root.addEventListener("focusin",event=>{
      if (event.target.matches("input[data-rpg-uses],input[data-rpg-number=hp]")) event.target.select();
    });
    root.addEventListener("keydown", event=>{
      if (event.isComposing || event.keyCode===229) return;
      const menu = event.key==="Escape" && !event.target.matches(inlineInputs) && root.querySelector(".rpg-resources[open]");
      if (menu) {
        event.preventDefault();
        event.stopPropagation();
        menu.open = false;
        menu.querySelector("summary").focus();
        return;
      }
      const input = event.target;
      if (!input.matches(inlineInputs) || !["Enter","Escape"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key==="Escape") input.value=input.defaultValue;
      input.blur();
      input.closest(".rpg-resources[open]")?.querySelector("summary").focus({preventScroll:true});
    },true);
    root.addEventListener("change", async event=>{
      const input = event.target;
      if (!input.matches(inlineInputs)) return;
      event.stopPropagation();
      if (input.value===input.defaultValue) return;
      const reset = ()=>{input.value=input.defaultValue;};
      if (this.#saving || !input.checkValidity()) return reset();
      try {
        if (input.hasAttribute("data-rpg-slots")) {
          if (input.valueAsNumber === Number(input.defaultValue)) return reset();
          if (!await this.#changeSlots(input,input.valueAsNumber)) return reset();
        } else if (input.hasAttribute("data-rpg-uses")) {
          const {rpgUses,useActivity:activityId,resource} = input.dataset;
          const ref = {id:rpgUses || undefined,activityId,resource};
          if (input.valueAsNumber === Number(input.defaultValue)) return reset();
          this.#rememberUseView();
          if (!await updateUses(this.document,ref,input.valueAsNumber)) {
            ui.notifications.warn("未确认资源更新，请重新打开人物卡核对。");
            this.#useView = undefined;
            return reset();
          }
        } else if (input.hasAttribute("data-rpg-name")) {
          const name = input.value.trim();
          if (!name || !this.#unlocked || !canAct(this.document)) return reset();
          if (name!==this.document.name) await this.document.update({name});
          input.value = this.document.name;
        } else if (!await updateNumber(this.document,input.dataset.rpgNumber,input.valueAsNumber,this.#unlocked)) {
          ui.notifications.warn("未确认数值更新，请重新打开人物卡核对。");
          return reset();
        }
        input.defaultValue=input.value;
      } catch (error) {
        this.#useView = undefined;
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
      const rank = event.target.closest("[data-action=rpgProficiency]");
      if (rank) {
        event.preventDefault();
        return RPGCharacterSheet.#proficiency.call(this,event,rank);
      }
      if (event.target.closest(".rpg-attune,.rpg-quick,.rpg-ammo")) return;
      const cell = event.target.closest("[data-item-id],[data-container-id]");
      if (!cell || this.#saving) return;
      event.preventDefault();
      event.stopPropagation();
      const id = cell.dataset.itemId ?? cell.dataset.containerId;
      const item = visibleItems(this.document).get(id);
      if (!item || this.#moving) return;
      const gear = ["equipment","weapon"].includes(item.type) && "equipped" in item.system;
      const operation = item.type==="container" || !canAct(this.document) || item.isOwner===false ? "more"
        : gear ? "equip" : "use";
      RPGCharacterSheet.#item.call(this,event,{dataset:{id,operation}}).catch(error=>ui.notifications.warn(error.message));
    });
    root.addEventListener("dblclick", event=>{
      const cell = event.target.closest("[data-item-id]");
      if (!cell || this.#moving || this.#saving || event.button!==0 || event.target.closest(".rpg-quick,.rpg-attune,.rpg-ammo")) return;
      event.preventDefault();
      RPGCharacterSheet.#item.call(this,event,{dataset:{id:cell.dataset.itemId,operation:"open"}});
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
    const discard = Symbol("discard");
    let drag, movedPointer;
    const clear = () => {
      if (!drag) return;
      const { pointer, source, target, preview } = drag;
      drag = null;
      preview?.remove();
      root.ownerDocument.removeEventListener("keydown", cancel, true);
      root.ownerDocument.defaultView.removeEventListener("blur", clear);
      source.classList.remove("rpg-dragging");
      if (target !== discard) target?.classList.remove("rpg-drop");
      if (root.hasPointerCapture(pointer)) root.releasePointerCapture(pointer);
    };
    this.#cancelDrag = clear;
    const cancel = event => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      event.preventDefault();
      clear();
    };
    const previewPosition = (point, size, limit) => point + 12 + size <= limit
      ? point + 12 : Math.max(0, point - size - 12);
    const destination = event => {
      const hit = root.ownerDocument.elementFromPoint(event.clientX, event.clientY);
      if (!root.contains(hit)) {
        return drag.deletable && outsideSheet(root,hit,event.clientX,event.clientY) ? discard : null;
      }
      if (drag.source.matches("[data-container-id]")) return null;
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
      if (event.button !== 0 || !event.isPrimary || this.#moving || this.#saving || !canAct(this.document)) return;
      const source = event.target.closest("[data-rpg-movable]");
      if (!source || event.target.closest(".rpg-quick,.rpg-attune,.rpg-ammo")) return;
      clear();
      // Capture on the original element until the threshold is crossed so
      // even one fast move beyond the frame is seen without stealing clicks.
      event.target.setPointerCapture(event.pointerId);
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
        drag.preview.popover = "manual";
        drag.item = visibleItems(this.document).get(drag.source.dataset.itemId ?? drag.source.dataset.containerId);
        drag.deletable = canDeleteItem(this.document,drag.item) && isPossession(drag.item);
        const icon = drag.source.querySelector(":scope > img, .rpg-cell-icon img");
        if (icon) {
          const copy = icon.cloneNode(false);
          copy.loading = "eager";
          drag.preview.append(copy);
        } else if (drag.item?.img) {
          const image = body.ownerDocument.createElement("img");
          image.src = drag.item.img;
          drag.preview.append(image);
        }
        const label = body.ownerDocument.createElement("span");
        label.textContent = drag.source.title;
        drag.preview.append(label);
        body.append(drag.preview);
        // A manual popover stays under .rpg-sheet for styles but escapes
        // the clipped, possibly scaled window and follows viewport coordinates.
        drag.preview.showPopover();
        drag.source.classList.add("rpg-dragging");
      }
      const target = destination(event);
      if (drag.target !== target) {
        if (drag.target !== discard) drag.target?.classList.remove("rpg-drop");
        drag.target = target;
        if (target !== discard) target?.classList.add("rpg-drop");
        drag.preview.classList.toggle("rpg-discard",target === discard);
      }
      const view = root.ownerDocument.defaultView;
      const x = previewPosition(event.clientX,drag.preview.offsetWidth,view.innerWidth);
      const y = previewPosition(event.clientY,drag.preview.offsetHeight,view.innerHeight);
      drag.preview.style.transform = `translate(${x}px, ${y}px)`;
    }, true);
    root.addEventListener("pointercancel", clear, true);
    root.addEventListener("lostpointercapture", event => {
      if (event.target === root && drag?.pointer === event.pointerId) clear();
    });
    root.addEventListener("pointerup", async event => {
      if (drag?.pointer !== event.pointerId) return;
      const { source, active, item } = drag;
      const target = active && destination(event);
      clear();
      if (!active || this.#moving || this.#saving || !root.contains(source)) return;
      event.preventDefault();
      if (!target || target === source || event.button !== 0) return;
      if (target === discard) {
        await this.#confirmDeletion(item,source.dataset.stackSize);
        return;
      }
      // Dragging a hand onto a reserve weapon is the inverse of dragging it into that hand.
      const reverse = target.matches(".rpg-reserve");
      const slot = reverse ? source.dataset.slot : target.matches(".rpg-floating") ? "slotless" : target.dataset.slot;
      const bag = target.dataset.bag
        ?? (target.dataset.page === "inventory" ? "all" : this.#bag);
      const reorder = !slot && source.closest(".rpg-grid") && target.closest(".rpg-grid");
      // Expanded stacks can be combined by dropping one onto another.
      // Never turn an empty-cell drop or a normal reorder into a merge.
      if (reorder && target.dataset.itemId) {
        const actor=this.document, to=visibleItems(actor).get(target.dataset.itemId);
        if (to && item && item.type===to.type && item.name===to.name && ["consumable","loot"].includes(item.type)) {
          const plan=mergePlan(actor,to.id);
          if (plan && [plan.id,...plan.remove].includes(item.id)) return this.#confirmMerge(to,plan);
          if (item.system.type?.value==="ammo" && to.system.type?.value==="ammo") {
            return ui.notifications.warn("无法合并这些弹药，请检查所在容器、加值、附魔、独立引用和权限。");
          }
        }
      }
      this.#moving = true;
      try {
        await moveItem(this.document, (reverse ? target : source).dataset.itemId, {
          slot, bag, grouped:!this.#expandedStacks, sortTarget:reorder ? target.dataset.itemId ?? null : undefined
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
    const page = this.#page;
    const data = characterData(actor, this.#bag, CONFIG.DND5E, game.user.isGM, items, this.#expandedStacks,
      {inventory:page==="inventory"});
    if (game.user.isGM && data.resources) {
      for (const row of data.resources.rows) row.editor = usageEditor(actor,items,row);
    }
    const token = !actor.limited && sceneToken(actor);
    if (token) {
      data.tokenImg = token.texture?.src ?? data.tokenImg;
      data.sceneToken = token.id;
    }
    if (!canAct(actor)) this.#unlocked = false;
    if (!actor.limited && page==="inventory") this.#bag = data.currentBag;
    const editing = this.#unlocked && ["traits","background"].includes(page);
    const fields = editing ? editFields(actor,page,CONFIG.DND5E,true) : [];
    // Keep only local edits across an unrelated native actor refresh.
    const draft = editing && !this.#saving ? this.#changedFields() : new Map();
    this.#baseline = new Map(fields.map(f=>[f.path,f.value]));
    for (const field of fields) if (draft.has(field.path)) field.value = draft.get(field.path);
    const content = await pageData(actor, items, page, data.currentBag, CONFIG.DND5E, game.user.isGM, editing, editing ? fields : undefined);
    if (content.actions && this.#filterType!=="all") {
      content.actions = content.actions.filter(row => this.#filterType==="favorite" ? row.favorite : row.type===this.#filterType);
    }
    if (page==="features" || page==="spells") {
      filterRows(content,this.#selection[page],this.#selection.preparation);
      const choices = group => Object.entries(pageFilters[group]).map(([id,label])=>({
        id,label,group,active:id===(group==="preparation" ? content.preparation : this.#selection[group])
      }));
      content.actionChoices = choices(page);
      if (page==="spells" && (content.showPreparation || content.showRitual)) {
        content.preparationChoices = choices("preparation").filter(c=>c.id==="all" || c.id==="ritual" || content.showPreparation);
      }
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
      deathOpen:!!this.element?.querySelector(".rpg-death-panel[open]"),
      resourceOpen:!!this.element?.querySelector(".rpg-resources[open]"),
      actorUuid:actor.uuid,
      noXP:game.settings.get("dnd5e","levelingMode")==="noxp",
      search:searchable.has(page) ? pages[page] : "",
      query:this.#queries.get(page) ?? "",
      canMove:canAct(actor),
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

  async #confirmMerge(item,plan) {
    if (this.#moving || this.#saving) return;
    const actor=this.document;
    this.#moving=true;
    try {
      const ok=await api.DialogV2.confirm({
        window:{title:"合并数量 · "+displayName(item,game.user.isGM)},
        content:"<p>将同一位置的 "+(plan.remove.length+1)+" 叠合并为 × "+plan.quantity+
          "。保留已被引用的物品或当前物品，移除其余记录。指向这些记录的快捷键或宏可能失效。</p>",
        defaultYes:false,rejectClose:false
      });
      if (!ok) return;
      await mergeStack(actor,plan);
      this.#expandedStacks=false;
      return await this.render();
    } catch (error) { ui.notifications.warn(error.message); }
    finally { this.#moving=false; }
  }

  async #confirmDeletion(item,stackSize) {
    if (this.#moving || this.#saving || !canDeleteItem(this.document,item)) return;
    if (visibleItems(this.document).get(item.id) !== item || (!this.#unlocked && !isPossession(item))) return;
    this.#moving = true;
    try {
      // Let dnd5e handle advancement and the special container contents prompt.
      const quantity = item.system.quantity;
      const label = displayName(item,game.user.isGM) + (quantity > 1 ? " × "+quantity : "");
      await item.deleteDialog({window:{title:(stackSize ? "仅删除首叠 · " : "删除物品 · ")+label},defaultYes:false,rejectClose:false});
    } catch (error) {
      ui.notifications.warn(error.message);
    } finally {
      this.#moving = false;
    }
  }

  static async #item(event, button) {
    const actor = this.document;
    const { id, activity } = button.dataset;
    let {operation} = button.dataset;
    const item = visibleItems(actor).get(id);
    if (!item) return;
    if (this.#saving) return;
    const stackSize=button.closest?.("[data-stack-size]")?.dataset.stackSize;
    if (operation === "more") {
      const plan=this.#page==="inventory" && isPossession(item) && !item.system.equipped ? mergePlan(actor,id) : null;
      const actions = {open:"查看详情"};
      if (canAct(actor) && item.isOwner!==false) {
        if (item.type==="container" && item.system.container) actions.extract="取出到随身";
        if (isPossession(item) && item.type!=="container" && item.canUse!==false && usableActivities(item).length
          && (game.user.isGM || item.system.identified!==false)) actions.use="使用";
        if (plan) actions.merge="合并为一叠 × "+plan.quantity;
        if (item.displayCard) actions.share="发送到聊天";
        if (actor.system.addFavorite) actions.favorite=controls(actor,item).favorite ? "取消收藏" : "收藏";
        if (this.#unlocked) actions.edit="编辑";
        if ((this.#unlocked || isPossession(item)) && canDeleteItem(actor,item)) actions.delete=stackSize ? "删除首叠 × "+item.system.quantity : "删除";
        if (button.dataset.das) actions.das="DAS 问题标记";
      }
      operation=await foundry.applications.api.DialogV2.wait({
        window:{title:displayName(item,game.user.isGM)},content:"",rejectClose:false,
        buttons:Object.entries(actions).map(([action,label])=>({action,label,callback:()=>action}))
      });
      if (!operation || visibleItems(actor).get(id)!==item) return;
      if (operation==="merge" && plan) return this.#confirmMerge(item,plan);
    }
    if (operation==="inspect" && event.detail!==0) return;
    if (operation === "open" || operation==="inspect") return openItem(item);
    if (!canAct(actor) || item.isOwner === false) return;
    if (operation==="equip" || operation==="extract") {
      if (this.#moving || this.#saving) return;
      const extract = operation==="extract";
      if (extract && item.type!=="container") return;
      const slot = !extract && !item.system.equipped && quickSlot(actor,visibleItems(actor),item);
      if (!extract && !slot && !item.system.equipped) return;
      this.#moving=true;
      try {
        await moveItem(actor,id,extract ? {extract:true} : slot ? {slot} : {bag:"all"});
        await this.render();
      } catch (error) { ui.notifications.warn(error.message); }
      finally { this.#moving=false; }
      return;
    }
    if (operation==="attune") {
      const state = attunementState(item,game.user.isGM);
      if (!state.attuneType || this.#moving || button.disabled) return;
      button.disabled = true;
      try {
        // 5e derives the actor's slot count and active effects on document update.
        return await item.update({"system.attuned":!state.attuned});
      } finally {
        button.disabled = false;
      }
    }
    if (operation==="edit" && this.#unlocked) return openItem(item,true);
    if (operation==="delete") return this.#confirmDeletion(item,stackSize);
    if (operation==="ammo" && !this.#moving && !button.disabled) {
      try { await chooseAmmo(actor,item); }
      catch (error) { ui.notifications.warn(error.message); }
      return;
    }
    if (operation==="favorite") return toggleFavorite(actor,item);
    if (operation==="share") return item.displayCard?.();
    if (operation==="das") {
      await dasReport(item);
      return this.render();
    }
    if (operation === "prepare" && canPrepare(item)) {
      return item.update({ "system.prepared": Number(!item.system.prepared) });
    }
    if (operation==="use") return useItem(actor,item,activity,event);
  }

  #changedFields() {
    const draft = new Map();
    if (!this.#baseline.size) return draft;
    for (const el of this.element.querySelectorAll("[data-rpg-field]")) {
      const path = el.dataset.rpgField;
      if (!this.#baseline.has(path) || el.disabled || el.value === undefined) continue;
      const value = el.type === "checkbox" ? el.checked :
        el.type === "number" && el.value !== "" ? Number(el.value) : el.value;
      if (value !== this.#baseline.get(path)) draft.set(path,value);
    }
    return draft;
  }

  async #savePage() {
    if (!this.#unlocked || !this.#baseline.size) return true;
    const actor = this.document;
    if (this.#saving || !canAct(actor)) return false;
    for (const el of this.element.querySelectorAll("[data-rpg-field]")) {
      if (el.reportValidity && !el.reportValidity()) return false;
    }
    const draft = this.#changedFields();
    const changes = {};
    for (const field of editFields(actor,this.#page,CONFIG.DND5E,true)) {
      if (!draft.has(field.path)) continue;
      const value = draft.get(field.path);
      if (field.path.startsWith("flags.dnd5e.") && (value === false || value === "")) {
        changes[field.path.replace("flags.dnd5e.", "flags.dnd5e.-=")] = null;
      } else changes[field.path] = value;
    }
    if (!Object.keys(changes).length) return true;
    this.#saving = true;
    try {
      await actor.update(changes);
      this.#baseline.clear();
      return true;
    } catch (error) {
      ui.notifications.warn(error.message);
      return false;
    } finally {
      this.#saving = false;
    }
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

  static async #changePage(_event, button) {
    const id = button.dataset.page;
    if (this.#saving || !Object.hasOwn(pages, id) || id === this.#page) return;
    if (!await this.#savePage()) return;
    this.#baseline.clear();
    this.#page = id;
    return this.render();
  }
}

Hooks.once("init", () => {
  if (game.system.id !== "dnd5e") return;
  registerItemDetails();
  apps.DocumentSheetConfig.registerSheet(Actor, MODULE_ID, RPGCharacterSheet, {
    types: ["character"],
    label: "RPG 三栏人物卡",
    makeDefault: false,
    canConfigure: true
  });
});
