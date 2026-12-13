import { abilities, visibleItems } from "./character.mjs";

export function canAct(actor) {
  return !!actor.isOwner && !actor.limited && !actor.pack;
}

export function favoriteKey(actor, doc) {
  const relative = doc.uuid && globalThis.foundry?.utils?.buildRelativeUuid?.(doc, actor);
  const key = relative || ".Item." + doc.id;
  return actor.system?.favorites?.some(f=>f.id===doc.uuid && f.type==="item") ? doc.uuid : key;
}

export async function toggleFavorite(actor, item) {
  if (!canAct(actor) || item.isOwner === false) return;
  const key = favoriteKey(actor,item);
  return actor.system.hasFavorite(key) ? actor.system.removeFavorite(key)
    : actor.system.addFavorite({type:"item",id:key});
}

// DAS decorates only renderBaseActorSheet. Its badge classifier is exported
// separately from the public reports panel. Do not invoke its global render hook.
const DAS = "dnd5e-combat";
export async function dasAdapter() {
  const game = globalThis.game;
  if (!game?.user?.isGM) return;
  const mod = game.modules.get(DAS);
  if (!mod?.active || !mod.api?.active || game.modules.get("midi-qol")?.active) return;
  try {
    if (!game.settings.get(DAS,"automationBadges")) return;
    const path = foundry.utils.getRoute("modules/"+DAS+"/scripts/adapter/content/automation.mjs");
    return await import(new URL(path,document.baseURI).href);
  } catch { return undefined; }
}

export function controls(actor,item,das) {
  const key = favoriteKey(actor,item);
  let badge;
  if (das) {
    try {
      const auto = das.automationOfItem(item);
      const label = {rule:"DAS",auto:"自动",passive:"被动",manual:"手动"}[auto.level];
      const report = das.reportOf(item);
      badge = {label,level:auto.level,hint:auto.rules?.join(" · "),reported:!!report,note:report?.note};
    } catch { /* Unsupported DAS versions retain native controls. */ }
  }
  return {
    img:item.img, badge, owner:canAct(actor) && item.isOwner !== false,
    favorite:actor.system?.favorites?.some(f=>f.type==="item" && f.id===key),
    favoritable:!!actor.system?.addFavorite && !!actor.system?.removeFavorite,
    deletable:item.canDelete!==false && !item.flags?.dnd5e?.cachedFor
  };
}

export async function dasReport(item) {
  const das = await dasAdapter();
  if (!das?.setReport || !item.uuid) return;
  const previous = das.reportOf(item);
  const buttons = [{action:"save",label:"保存",callback:(_e,b)=>({note:b.form.elements.note.value})}];
  if (previous) buttons.push({action:"clear",label:"取消标记",callback:()=>({clear:true})});
  const answer = await foundry.applications.api.DialogV2.wait({
    window:{title:"DAS · "+item.name},buttons,
    content:'<label>问题说明<input name="note" type="text"></label>',
    render:(_event,dialog)=>{ dialog.element.querySelector("[name=note]").value = previous?.note ?? ""; },
    rejectClose:false
  });
  if (answer?.clear) return das.clearReport(item.uuid);
  if (answer?.note !== undefined) return das.setReport(item,answer.note);
}

export function effectDocuments(actor, items) {
  const docs = new Map();
  for (const effect of actor.allApplicableEffects?.() ?? actor.effects ?? []) {
    if (effect.isConcealed || effect.isHidden || !effect.id) continue;
    if (effect.parent && effect.parent !== actor && !items.has(effect.parent.id)) continue;
    if (effect.type==="condition" && !actor.concentration?.effects?.has(effect)) continue;
    docs.set(effect.uuid ?? effect.id,effect);
  }
  return docs;
}

export function effectData(actor,items,config) {
  const groups = {active:[],passive:[],inactive:[]};
  for (const [id,e] of effectDocuments(actor,items)) {
    const inactive = e.disabled || e.isSuppressed || e.duration?.expired;
    const group = inactive ? "inactive" : e.isTemporary ? "active" : "passive";
    const origin = e.parent && e.parent!==actor ? e.parent : items.get(e.origin?.split(".Item.")[1]?.split(".")[0]);
    const source = origin && (globalThis.game?.user?.isGM || origin.system.identified!==false) ? origin.name : null;
    const concentration = actor.concentration?.effects?.has(e);
    groups[group].push({
      id,name:e.name,img:e.img,source:source ?? (e.origin && e.origin!==actor.uuid ? "外部效应" : actor.name),
      duration:e.duration?.label,disabled:e.disabled,concentration,
      reason:e.isSuppressed ? "受抑制" : e.duration?.expired ? "已过期" : "",
      owner:canAct(actor) && e.isOwner!==false
    });
  }
  const conditions = Object.entries(config.conditionTypes ?? {}).filter(([,c])=>!c.pseudo && !c.hidden)
    .map(([id,c])=>({
      id,img:c.img,name:globalThis.game?.i18n?.localize?.(c.name) ?? c.label ?? c.name ?? id,
      active:actor.statuses?.has(id),levels:c.levels,level:actor.system.conditions?.[id] ?? 0,
      immune:actor.system.traits?.ci?.value?.has?.(id)
    }));
  return {effectGroups:Object.entries(groups).map(([key,rows])=>({
    label:{active:"主动效应",passive:"被动效应",inactive:"停用效应"}[key],rows
  })),conditions};
}

export async function handleEffect(actor, data) {
  if (actor.limited) return;
  const {operation,id} = data;
  if (operation==="condition") {
    if (!canAct(actor) || !Object.hasOwn(CONFIG.DND5E.conditionTypes,id)) return;
    const cfg = CONFIG.DND5E.conditionTypes[id];
    if (cfg.pseudo || cfg.hidden || actor.system.traits?.ci?.value?.has?.(id)) return;
    if (!cfg.levels) return actor.toggleStatusEffect(id);
    const levels = data.delta==="-1" ? -1 : 1;
    const next = (actor.system.conditions?.[id] ?? 0)+levels;
    if (next>=0 && next<=cfg.levels) return actor.toggleStatusEffect(id,{levels});
    return;
  }
  const effect = effectDocuments(actor,visibleItems(actor)).get(id);
  if (!effect) return;
  if (operation==="open") return effect.sheet.render({force:true});
  if (!canAct(actor) || effect.isOwner===false) return;
  if (actor.concentration?.effects?.has(effect)) {
    if (operation==="end") return actor.endConcentration(effect);
    return;
  }
  if (operation==="toggle" && !effect.isSuppressed && !effect.duration?.expired) {
    return effect.update({disabled:!effect.disabled});
  }
  if (operation==="delete") return effect.deleteDialog();
}

export function openItem(item,edit=false) {
  const sheet = item.sheet;
  const mode = sheet.constructor.MODES?.[edit?"EDIT":"PLAY"];
  return sheet.render({force:true,...(mode ? {mode} : {})});
}

// A linked actor can have many tokens. Never pick one by scene order.
export function sceneToken(actor) {
  if (actor.token) return actor.token;
  const selected = globalThis.canvas?.tokens?.controlled?.filter(t=>t.actor===actor);
  return selected?.length===1 ? selected[0].document : null;
}

export async function configure(actor,event,button) {
  if (!canAct(actor)) return;
  const {config,key} = button.dataset;
  const apps = (globalThis.dnd5e ?? game.dnd5e).applications.actor;
  const options = {document:actor};
  if (config==="ability" && Object.hasOwn(abilities,key)) {
    return new apps.AbilityConfig({...options,key}).render({force:true});
  }
  if (["skill","tool"].includes(config) && Object.hasOwn(actor.system[config+"s"] ?? {},key)) {
    return new apps.SkillToolConfig({...options,trait:config==="skill"?"skills":"tool",key}).render({force:true});
  }
  if (config==="portrait" || config==="prototype") {
    const prototype = config==="prototype";
    if (prototype && actor.prototypeToken?.randomImg) {
      return ui.notifications.warn("此角色使用随机 Token，请在原型 Token 配置中修改图像集合。");
    }
    const field = prototype ? "prototypeToken.texture.src" : "img";
    const current = prototype ? actor.prototypeToken?.texture?.src : actor.img;
    const Picker=foundry.applications.apps.FilePicker.implementation;
    return new Picker({type:prototype ? "imagevideo" : "image",current,callback:path=>{
      if (path && canAct(actor) && !(prototype && actor.prototypeToken?.randomImg)) return actor.update({[field]:path});
    }}).render({force:true});
  }
  if (config==="token") {
    const token = sceneToken(actor);
    if (!token || token.id!==button.dataset.id || token.isOwner===false || token.canUserModify?.(game.user,"update")===false) return ui.notifications.warn("没有此 Token 的配置权限。");
    return token.sheet.render({force:true});
  }
  if (config==="origin" && ["race","background"].includes(key)) {
    const items=visibleItems(actor);
    const doc=items.get(actor.system.details?.[key]?.id) ?? Array.from(items.values()).find(i=>i.type===key);
    if (doc && doc.type===key && doc.isOwner!==false) return openItem(doc,true);
    // Use the native compendium selector and advancement flow for missing origins.
    if (!doc) {
      const Native=apps.CharacterActorSheet;
      return Native.DEFAULT_OPTIONS.actions.findItem.call(new Native(options),event,button);
    }
  }
}
