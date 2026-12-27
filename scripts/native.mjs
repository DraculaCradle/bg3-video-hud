import { abilities, ammoAttacks, ammoGroups, ammunitionItems, rememberedAmmo, proficiency, currencyCodes, displayName, isPossession, originItem, remaining, usableActivities, visibleItems } from "./character.mjs";

export function canAct(actor) {
  return !!actor.isOwner && !actor.limited && !actor.pack;
}

// Only write explicit native resources. Never treat DOM keys as arbitrary paths.
export async function updateNumber(actor,key,value,unlocked) {
  if (!canAct(actor) || !Number.isSafeInteger(value) || value<0) return false;
  let path;
  if (key==="hp") {
    const hp=actor.system.attributes?.hp;
    const max=hp?.effectiveMax ?? hp?.max;
    if (!Number.isSafeInteger(max) || !Number.isSafeInteger(hp.value) || value>max
      || actor.canUserModify?.(game.user,"update")===false) return false;
    if (hp.value===value) return true;
    path="system.attributes.hp.value";
  } else if (key==="temp") path="system.attributes.hp.temp";
  else if (currencyCodes.includes(key)) path="system.currency."+key;
  else if (key==="xp" && unlocked && game.settings.get("dnd5e","levelingMode")!=="noxp") path="system.details.xp.value";
  else if (unlocked && Object.hasOwn(abilities,key) && actor.system.abilities?.[key]) path="system.abilities."+key+".value";
  else return false;
  const result = await actor.update({[path]:value});
  return result === actor && path.split(".").reduce((o,k)=>o?.[k],actor) === value;
}

// A fifth-level pact pool and spell5 are independent, even for the same actor.
export function canAdjustSlots(actor,key) {
  if (!canAct(actor) || actor.canUserModify?.(game.user,"update") === false
    || typeof key !== "string" || !/^(?:spell[1-9]|pact)$/.test(key)) return false;
  const slot = actor.system.spells?.[key];
  const max = slot?.override ?? slot?.max;
  return Number.isSafeInteger(max) && max >= 0 && Number.isSafeInteger(slot.value) && slot.value >= 0;
}

export async function updateSpellSlots(actor,key,previous,value) {
  if (!canAdjustSlots(actor,key) || !Number.isSafeInteger(value) || value < 0) return false;
  const slot = actor.system.spells[key];
  // Reject stale clicks. Temporary slots above the normal maximum can be spent,
  // but a manual adjustment must never create more of them.
  if (slot.value !== previous || value > Math.max(slot.override ?? slot.max, slot.value)) return false;
  if (value === previous) return true;
  const result = await actor.update({["system.spells."+key+".value"]:value});
  return result === actor && actor.system.spells?.[key]?.value === value;
}

// Resolve the native pool again on commit. Activity uses and item uses are
// independent even when both are present. Only the prepared maximum is numeric.
export function usageEditor(actor, items, {id, activityId, resource}) {
  if (!globalThis.game?.user?.isGM || !canAct(actor) || actor.canUserModify?.(game.user,"update") === false) return;
  let pool;
  if (resource !== undefined) {
    if (id !== undefined || activityId !== undefined || !["primary","secondary","tertiary"].includes(resource)) return;
    const entry = actor.system.resources?.[resource];
    if (!entry?.label?.trim()) return;
    pool = remaining(entry);
  } else {
    const item = items.get(id);
    if (!item || item.isOwner === false || item.flags?.dnd5e?.cachedFor
      || item.canUserModify?.(game.user,"update") === false) return;
    if (activityId !== undefined) {
      if (!activityId || !item.updateActivity) return;
      const activity = Array.from(item.system.activities ?? []).find(a=>a.id===activityId);
      if (!activity || activity.isHidden || activity.dependentOrigin?.active === false) return;
      pool = remaining(activity.uses);
    } else pool = remaining(item.system.uses);
  }
  if (!pool || !Number.isSafeInteger(pool.max) || !Number.isSafeInteger(pool.value)) return;
  return {...pool,id,activityId,resource};
}

export async function updateUses(actor, ref, value) {
  if (!Number.isSafeInteger(value) || value < 0) return false;
  const items = visibleItems(actor);
  const pool = usageEditor(actor,items,ref);
  if (!pool || value > pool.max) return false;
  if (value === pool.value) return true;
  let confirmed;
  if (pool.resource) confirmed = (await actor.update({["system.resources."+pool.resource+".value"]:value})) === actor;
  else {
    const item = items.get(pool.id);
    const spent = pool.max - value;
    const result = pool.activityId
      ? await item.updateActivity(pool.activityId,{"uses.spent":spent})
      : await item.update({"system.uses.spent":spent});
    confirmed = result === item;
  }
  return confirmed && usageEditor(actor,visibleItems(actor),ref)?.value === value;
}

export async function cycleProficiency(actor,kind,key,unlocked,reverse=false) {
  if (!unlocked || !canAct(actor)) return false;
  const rank = proficiency(actor,kind,key);
  if (!rank?.editable) return false;
  // Match the order of dnd5e's proficiency-cycle element.
  const levels = kind === "save" ? [0,1] : [0,1,0.5,2];
  const index = levels.indexOf(rank.base);
  if (index < 0) return false;
  const next = levels[(index + (reverse ? levels.length-1 : 1)) % levels.length];
  await actor.update({[rank.path]:next});
  return true;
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
      duration:e.duration?.label,enabled:!inactive,concentration,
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

// dnd5e remembers a stack id per attack. Write only that leaf so attack
// mode, mastery, ability and the choices on other weapons remain untouched.
export async function chooseAmmo(actor,item) {
  const allowed=()=>canUseItem(actor,item) && item.canUserModify?.(game.user,"update")!==false;
  const items=visibleItems(actor);
  if (!allowed() || items.get(item.id)!==item || !item.system.ammunitionOptions) return;
  const attacks=ammoAttacks(item), options=ammunitionItems(item,items);
  if (!attacks.length || !options.length) return;
  const last=new Set(attacks.map(a=>rememberedAmmo(item,a)));
  const select=document.createElement("select");
  select.name="ammunition";
  select.setAttribute("aria-label","默认弹药");
  const selected=last.size===1 && options.find(i=>last.has(i.id));
  const groups=ammoGroups(options,selected);
  for (const {item:stack,quantity} of groups) {
    const bag=items.get(stack.system.container);
    const option=document.createElement("option");
    option.value=stack.id;
    option.textContent=displayName(stack,game.user.isGM)+" × "+quantity+" · "+
      (bag ? displayName(bag,game.user.isGM) : "随身");
    option.defaultSelected=last.size===1 && last.has(stack.id);
    select.append(option);
  }
  const choice=await foundry.applications.api.DialogV2.wait({
    window:{title:"默认弹药 · "+displayName(item,game.user.isGM)},rejectClose:false,
    content:"<p>用于这把武器的所有攻击。掷骰时仍可改选。</p>"+select.outerHTML,
    buttons:[{action:"select",label:"设为默认",callback:(_e,b)=>b.form.elements.ammunition.value},
      {action:"cancel",label:"取消",callback:()=>null}]
  });
  if (!choice || !groups.some(g=>g.item.id===choice)) return;
  const current=visibleItems(actor);
  if (!allowed() || current.get(item.id)!==item || !item.system.ammunitionOptions
    || !ammunitionItems(item,current).some(i=>i.id===choice && items.get(i.id)===i)) {
    return ui.notifications.warn("弹药或权限已变化，请重新选择。");
  }
  const changes={};
  for (const a of ammoAttacks(item)) changes[`flags.dnd5e.last.${a.id}.ammunition`]=choice;
  if (Object.keys(changes).length) await item.update(changes);
}

// The dnd5e dialog factories call sheet._renderChild if a parent is supplied.
// Core ActorSheetV2 does not provide that dnd5e mixin. Let the system open
// standalone choice and configuration windows, preserving the original event.
export async function useItem(actor, item, activityId, event) {
  if (!canUseItem(actor,item)) return;
  const target = activityId ? usableActivities(item).find(a=>a.id===activityId) : item;
  if (!target) return;
  try {
    return await target.use({event});
  } catch (error) {
    console.error("RPG 三栏人物卡 · 使用失败",error);
    ui.notifications.error("使用失败，请查看控制台中的错误信息。");
  }
}

function canUseItem(actor,item) {
  return actor && canAct(actor) && item.isOwner!==false && item.canUse!==false
    && (game.user.isGM || item.system.identified!==false);
}

// Only enhance owned inventory details opened from this sheet. dnd5e 6.1
// renders the activity name as plain text even in play mode.
const details = new WeakSet();

export function registerItemDetails() {
  Hooks.on("closeItemSheet5e", app=>{ details.delete(app); });
  Hooks.on("renderItemSheet5e", (app,root)=>{
    if (!details.has(app)) return;
    const item=app.document, actor=item.actor;
    for (const button of root.querySelectorAll("[data-rpg-use-activity]")) {
      button.replaceWith(button.lastElementChild);
    }
    if (app.isEditMode || !app.isEditable || !canUseItem(actor,item) || visibleItems(actor).get(item.id)!==item) return;
    const available = new Set(usableActivities(item).map(a=>a.id));
    for (const row of root.querySelectorAll("dnd5e-activities li.activity[data-activity-id]")) {
      const id = row.dataset.activityId;
      const name = row.querySelector(":scope > .item-row .activity-name .name > .title");
      if (!available.has(id) || !name || name.closest("button,a,[data-action]")) continue;
      const button=root.ownerDocument.createElement("button");
      button.type="button";
      button.className="unbutton always-interactive";
      button.dataset.rpgUseActivity=id;
      button.title="使用 · "+name.textContent.trim();
      const icon=root.ownerDocument.createElement("i");
      icon.className="fa-solid fa-play fa-xs";
      icon.setAttribute("aria-hidden","true");
      name.replaceWith(button);
      button.append(icon,name);
      button.addEventListener("click",async event=>{
        event.stopPropagation();
        if (event.detail>1 || button.disabled || !details.has(app) || app.isEditMode || !app.isEditable
          || app.document!==item || item.actor!==actor || visibleItems(actor).get(item.id)!==item) return;
        button.disabled=true;
        try { await useItem(actor,item,id,event); }
        finally { button.disabled=false; }
      });
    }
  });
}

export function openItem(item,edit=false) {
  const sheet = item.sheet;
  if (!edit && isPossession(item) && canUseItem(item.actor,item)) details.add(sheet);
  const mode = sheet.constructor.MODES?.[edit?"EDIT":"PLAY"];
  return sheet.render({force:true,...(mode ? {mode} : {})});
}

// A linked actor can have many tokens. Never pick one by scene order.
export function sceneToken(actor) {
  if (actor.token) return actor.token;
  const selected = globalThis.canvas?.tokens?.controlled?.filter(t=>t.actor===actor);
  return selected?.length===1 ? selected[0].document : null;
}

// Keep the exact document selected when opening the picker. A linked scene
// token and its actor's prototype may intentionally have different artwork.
function imageTarget(actor,kind,id) {
  if (!canAct(actor)) throw new Error("没有此角色的编辑权限。");
  if (kind==="portrait") return {doc:actor,field:"img",current:actor.img};
  if (kind==="scene") {
    const token = sceneToken(actor);
    if (!token || token.id!==id || token.isOwner===false || token.canUserModify?.(game.user,"update")===false) {
      throw new Error("请重新选中有编辑权限的场景 Token 并打开人物卡。");
    }
    return {doc:token,field:"texture.src",current:token.texture?.src};
  }
  if (kind!=="prototype") throw new Error("无效的图像目标。");
  const base=actor.isToken ? actor.token?.baseActor ?? game.actors?.get(actor.token?.actorId) : actor;
  if (!base || !canAct(base)) throw new Error("没有原型 Token 的编辑权限。");
  if (base.prototypeToken?.randomImg) throw new Error("此角色使用随机 Token，请在原型 Token 配置中修改图像集合。");
  return {doc:base,field:"prototypeToken.texture.src",current:base.prototypeToken?.texture?.src};
}

function checkUploadPermission() {
  if (game.user.can?.("FILES_UPLOAD")===false) {
    throw new Error("当前用户没有文件上传权限。请联系 GM 开启「上传文件」，或从文件浏览器选择已有图像。");
  }
}

export async function editImage(actor,button,editing,browse=false) {
  const {config,upload,id}=button.dataset;
  const kind=upload || config;
  const {doc,field,current}=imageTarget(actor,kind,id);
  const Picker=foundry.applications.apps.FilePicker.implementation;
  const dest="worlds/"+game.world.id;
  const check=()=>{
    if (!editing() || imageTarget(actor,kind,id).doc!==doc) throw new Error("编辑状态或图像目标已改变，未修改图片。");
  };
  const save=async path=>{
    if (typeof path!=="string" || !path.trim()) return;
    check();
    await doc.update({[field]:path});
  };
  if (browse || !upload) {
    if (game.user.can?.("FILES_BROWSE")===false) throw new Error("当前用户没有浏览文件权限，请联系 GM 或点击图片上传。");
    const fp=new Picker({
      type:kind==="portrait" ? "image" : "imagevideo",document:doc,
      current:current && !/^(icons|modules|systems)\//.test(current) ? current : dest+"/",
      callback:path=>save(path).catch(error=>ui.notifications.warn(error.message))
    });
    return fp.browse();
  }
  checkUploadPermission();
  const input=button.ownerDocument.createElement("input");
  input.type="file";
  input.accept=".png,.webp,.jpg,.jpeg,.gif,.avif";
  input.addEventListener("change",async()=>{
    const file=input.files[0];
    if (!file) return;
    try {
      const ext=/\.(png|webp|jpe?g|gif|avif)$/i.exec(file.name)?.[1];
      if (!ext || !file.size) throw new Error("请选择有效的 PNG、WebP、JPEG、GIF 或 AVIF 图片。");
      check();
      checkUploadPermission();
      // Never overwrite an existing file (including another actor's image).
      const name="rpg-"+kind+"-"+foundry.utils.randomID()+"."+ext.toLowerCase();
      const result=await Picker.upload("data",dest,new File([file],name,{type:file.type}),{},{notify:false});
      if (!result?.path || result.error) throw new Error(result?.error || "上传失败，请检查世界目录写入权限。");
      await save(result.path);
      ui.notifications.info("图片已更新。");
    } catch (error) {
      ui.notifications.warn(error.message);
    }
  },{once:true});
  input.click();
}

export async function configure(actor,event,button) {
  if (!canAct(actor)) return;
  const {config,key} = button.dataset;
  const apps = (globalThis.dnd5e ?? game.dnd5e)?.applications?.actor;
  const options = {document:actor};
  if (config==="hitPoints" && apps?.HitPointsConfig && actor.canUserModify?.(game.user,"update")!==false) {
    return new apps.HitPointsConfig(options).render({force:true});
  }
  if (config==="tools" && apps?.ToolsConfig) return new apps.ToolsConfig(options).render({force:true});
  if (["skill","tool"].includes(config) && Object.hasOwn(actor.system[config+"s"] ?? {},key)) {
    return new apps.SkillToolConfig({...options,trait:config==="skill"?"skills":"tool",key}).render({force:true});
  }
  if (config==="token") {
    const token = sceneToken(actor);
    if (!token || token.id!==button.dataset.id || token.isOwner===false || token.canUserModify?.(game.user,"update")===false) return ui.notifications.warn("没有此 Token 的配置权限。");
    return token.sheet.render({force:true});
  }
  if (config==="origin" && ["race","background"].includes(key)) {
    const items=visibleItems(actor);
    const doc=originItem(actor,items,key);
    if (doc && doc.type===key && doc.isOwner!==false) return openItem(doc,true);
    // Use the native compendium selector and advancement flow for missing origins.
    if (!doc) {
      const Native=apps.CharacterActorSheet;
      return Native.DEFAULT_OPTIONS.actions.findItem.call(new Native(options),event,button);
    }
  }
}
