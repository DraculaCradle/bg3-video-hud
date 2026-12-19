import { canAdjustSlots, controls, dasAdapter, effectData, favoriteKey, usageEditor } from "./native.mjs";
import { abilities, proficiency, attunementState, charges, isPossession, isBag, displayName, isUnarmedStrike, signed, usableActivities } from "./character.mjs";

const skillNames = {
  ath:"运动", acr:"特技", slt:"巧手", ste:"隐匿", arc:"奥秘", his:"历史", inv:"调查", nat:"自然", rel:"宗教",
  ani:"驯兽", ins:"洞悉", med:"医药", prc:"察觉", sur:"生存", dec:"欺瞒", itm:"威吓", prf:"表演", per:"游说"
};
export const activations = { action:"动作", bonus:"附赠动作", reaction:"反应" };
const join = values => values.filter(x => typeof x === "string" && x.length).join(" · ");
const byName = (a,b) => a.name.localeCompare(b.name,"zh-Hans",{numeric:true});
const keysOf = obj => Object.keys(obj ?? {});

function checks(actor, config) {
  const system = actor.system ?? {};
  const rows = (keys, type) => keys.map(key => {
    const entry = system[type]?.[key];
    const ability = entry?.ability ?? config[type]?.[key]?.ability;
    return {
      key, code: ability?.toUpperCase(), total:signed(entry?.total), missing:!entry,
      rank:proficiency(actor,type === "skills" ? "skill" : "tool",key),
      label: type === "skills" ? skillNames[key] ?? config.skills?.[key]?.label ?? key
        : traitName("tool",key,config.tools)
    };
  });
  return {
    skills: rows([...new Set([...keysOf(skillNames), ...keysOf(system.skills)])], "skills"),
    tools: rows(keysOf(system.tools), "tools")
  };
}

function uses(data) {
  const count = charges(data);
  return count ? "剩余 " + count : "";
}

function actionRows(actor,items, isGM,das) {
  const rows = [];
  for (const item of items.values()) {
    const s = item.system;
    if ((!isGM && s.identified === false) || item.flags?.dnd5e?.cachedFor) continue;
    if (item.type === "spell" && s.canPrepare && !s.prepared && s.level > 0) continue;
    const activities = usableActivities(item);
    const unarmed = isUnarmedStrike(item);
    const name = displayName(item, isGM);
    const tools = controls(actor,item,isPossession(item) ? undefined : das);
    const activityPrefix = favoriteKey(actor,item)+".Activity.";
    for (const a of activities) {
      const type = a.activation?.type || s.activation?.type || (unarmed ? "action" : "");
      if (!Object.hasOwn(activations, type)) continue;
      const labels = a.labels ?? {};
      const roll = Number.isFinite(labels.modifier) ? signed(labels.modifier) : labels.toHit;
      const damage = labels.damage?.map?.(part => part.label).filter(Boolean).join(" + ");
      const ownUses = uses(a);
      const editor = usageEditor(actor,items,{id:item.id,activityId:ownUses ? a.id ?? "" : undefined});
      rows.push({
        ...tools, editor,
        favorite:tools.favorite || actor.system?.favorites?.some(f=>f.type==="activity" && f.id===activityPrefix+a.id),
        id:item.id, activity:a.id, activityName:a.name, type, tag:activations[type],
        name:activities.length > 1 && a.name && a.name !== item.name ? name + " · " + a.name : name,
        verb:item.type === "spell" ? "施放" : a.type === "attack" ? "攻击" : "使用",
        info:join([roll && "命中 " + roll, damage, labels.range || item.labels?.range, !editor && (ownUses || uses(s))])
      });
    }
  }
  const order = keysOf(activations);
  return rows.sort((a,b) => order.indexOf(a.type)-order.indexOf(b.type) || byName(a,b));
}

export function canPrepare(item) {
  return item.type === "spell" && item.system.canPrepare && item.system.level > 0
    && item.system.prepared !== 2 && !item.hasRecharge && !item.flags?.dnd5e?.cachedFor;
}

// dnd5e 6.x marks both pact and standard casting methods as preparable.
// Resolve each spell's own class before consulting the actor-wide fallback.
function preparationApplies(actor, item) {
  const s = item.system;
  if (!s.canPrepare || !s.level || item.hasRecharge || item.flags?.dnd5e?.cachedFor) return false;
  const classes = actor.spellcastingClasses ?? actor.classes ?? {};
  const source = s.classIdentifier || s.sourceItem?.match?.(/^class:(.+)$/)?.[1]
    || s.advancementRootItem?.system?.classIdentifier || s.advancementRootItem?.system?.identifier;
  const ids = Object.keys(classes);
  const key = source || (ids.length===1 ? ids[0] : "");
  const cls = classes[key];
  const casting = cls?.spellcasting ?? cls?.system?.spellcasting;
  if (typeof casting?.prepares === "boolean") return casting.prepares;
  if (s.method==="pact" || s.preparation?.mode==="pact") return false;
  const known = /^(bard|sorcerer|warlock|ranger|fighter|rogue)$/i;
  if (key) return !known.test(cls?.system?.identifier || key);
  return !ids.length || ids.every(id=>!known.test(id));
}

function activationTypes(item) {
  const types = Array.from(item.system.activities ?? []).filter(a=>!a.isHidden)
    .map(a=>a.activation?.type || item.system.activation?.type || "none");
  if (item.system.activation?.type) types.push(item.system.activation.type);
  if (!types.length) types.push("none");
  return [...new Set(types)];
}

export function filterRows(content, action, preparation) {
  const match = row => action==="all" || row.types.includes(action);
  if (content.featureGroups && action!=="all") {
    content.featureGroups = content.featureGroups.map(g=>({...g, rows:g.rows.filter(match)})).filter(g=>g.rows.length);
  }
  if (!content.spellGroups) return;
  const rows = content.spellGroups.flatMap(g=>g.spells);
  content.showPreparation = rows.some(row=>row.requiresPreparation && row.canPrepare);
  content.showRitual = rows.some(row=>row.ritual);
  if (preparation==="ritual" ? !content.showRitual : !content.showPreparation) preparation="all";
  content.preparation = preparation;
  if (action==="all" && preparation==="all") return;
  const matchesSpell = row => match(row) && (preparation==="ritual" ? row.ritual
    : preparation==="all" || !row.requiresPreparation || row.prepared===(preparation==="prepared"));
  content.spellGroups = content.spellGroups.map(g=>({...g, spells:g.spells.filter(matchesSpell)})).filter(g=>g.spells.length);
}

function spellbook(actor, items, config, das) {
  const {attributes:a={}, spells={}, abilities:stats={}} = actor.system ?? {};
  const casters = [];
  for (const cls of Object.values(actor.spellcastingClasses ?? {})) {
    const sc = cls.spellcasting;
    if (sc?.ability) casters.push({
      ability:abilities[sc.ability] ?? sc.ability,
      dc:sc.save ?? stats[sc.ability]?.dc ?? "—", attack:signed(sc.attack ?? stats[sc.ability]?.attack?.value)
    });
  }
  if (!casters.length) casters.push({
    ability:abilities[a.spellcasting] || a.spell?.abilityLabel || "—",
    dc:a.spellcasting ? a.spell?.dc ?? stats[a.spellcasting]?.dc ?? "—" : "—",
    attack:a.spellcasting ? signed(a.spell?.attack ?? stats[a.spellcasting]?.attack?.value) : "—"
  });
  // A pact slot's level is its casting level, not a key shared with regular slots.
  const pactLevel=Number(spells.pact?.level ?? 0);
  const pactLabel=pactLevel>0 ? "契约魔法 — "+pactLevel+" 环" : "契约魔法";
  const groups=new Map();
  function section(key,level) {
    if (!groups.has(key)) groups.set(key,{
      key,level,
      label:key==="pact" ? pactLabel : level ? level+" 环" : "戏法",
      order:key==="pact" ? 0.5 : level,
      slots:[],spells:[]
    });
    return groups.get(key);
  }
  const slots=[],otherSlots=[];
  for (const [key,slot] of Object.entries(spells)) {
    if (!slot || key === "spell0") continue;
    const max=slot.override ?? slot.max ?? 0;
    if (!(max > 0 || slot.value > 0)) continue;
    const level = /^spell([1-9])$/.exec(key)?.[1];
    const label = level ? level+"环" : key === "pact" ? pactLabel
      : config.spellcasting?.[key]?.label ?? key;
    const value=slot.value ?? 0;
    const limit=Math.max(max,value);
    // Match dnd5e: select the number remaining, or click the last filled pip to spend one.
    const pips=Array.from({length:Math.min(12,limit)},(_,i)=>({
      filled:i<value, next:i+1===value ? i : i+1
    }));
    const pool={label,key,pips,adjustable:canAdjustSlots(actor,key),limit,overflow:limit>pips.length,level:Number(level ?? slot.level ?? 0),
      prefix:level || key==="pact" ? "" : label, order:Number(level ?? 10),max,value};
    slots.push(pool);
    if (key==="pact") section(key,pactLevel).slots.push(pool);
    else if (pool.level>0) section("spell"+pool.level,pool.level).slots.push(pool);
    else otherSlots.push(pool);
  }
  for (const item of items.values()) {
    if (item.type !== "spell") continue;
    const s=item.system;
    if (item.flags?.dnd5e?.cachedFor && !s.linkedActivity?.displayInSpellbook) continue;
    const level=Number(s.level ?? 0);
    const pact=level>0 && !item.flags?.dnd5e?.cachedFor && (s.method || s.preparation?.mode)==="pact";
    const group=pact ? section("pact",pactLevel) : section("spell"+level,level);
    const labels = item.labels ?? {};
    const prep = !level ? "戏法" : s.prepared===2 ? "始终准备" : canPrepare(item) ? s.prepared ? "已准备" : "未准备"
      : item.flags?.dnd5e?.cachedFor ? "关联法术" : item.hasRecharge ? "充能" : "无需准备";
    const acts=Array.from(s.activities ?? []).filter(activity=>!activity.isHidden);
    const save=acts.find(act=>act.save?.dc?.value)?.save;
    const mod=acts.find(act=>act.type==="attack")?.labels?.modifier ?? labels.modifier;
    const roll=save ? Array.from(save.ability ?? [],v=>v.toUpperCase()).join("/")+" "+save.dc.value
      : Number.isFinite(mod) ? signed(mod) : labels.save || labels.toHit || "—";
    const target=labels.target || acts[0]?.labels?.target || config.individualTargetTypes?.[s.target?.affects?.type]?.label;
    const concentration = s.properties?.has?.("concentration") || s.duration?.concentration;
    const tools=controls(actor,item,das);
    const editor = usageEditor(actor,items,{id:item.id});
    group.spells.push({
      ...tools,editor,level,id:item.id, name:item.name, prep, roll, concentration,
      types:activationTypes(item), requiresPreparation:preparationApplies(actor,item),
      ritual:!!(s.properties?.has?.("ritual") || s.properties?.includes?.("ritual") || s.components?.ritual),
      time:labels.activation || activations[s.activation?.type] || "—", range:labels.range || "—",target:target || "—",
      canPrepare:canPrepare(item), prepared:!!s.prepared,
      directUse:tools.owner && item.canUse !== false && typeof item.use === "function",
      info:join([pact && level+" 环",concentration && "专注",
        labels.components?.vsm,labels.duration,s.properties?.has?.("ritual") && "仪式",!editor && uses(s)])
    });
  }
  const spellGroups=Array.from(groups.values()).sort((a,b)=>a.order-b.order);
  for (const group of spellGroups) group.spells.sort((a,b)=>a.level-b.level || byName(a,b));
  return {casters,otherSlots,spellSlots:slots.sort((a,b)=>a.order-b.order),spellGroups};
}

export async function enrich(value, document, owner) {
  if (!value) return "";
  return foundry.applications.ux.TextEditor.implementation.enrichHTML(value,{
    relativeTo:document, secrets:!!owner
  });
}

// Imported basic actions are often untyped Feat documents. Keep their Activities,
// but never use a partial name match that could hide a class feature.
const basics = new Set([
  "help","dash","hide","improvisedweapon","dodge","search","disengage","ready","utilize",
  "useanobject","influence","study","attack","grapple","shove","unarmedstrike","magic",
  "帮助","协助","冲刺","疾走","躲藏","隐藏","临时武器","闪避","搜索","搜寻",
  "脱离战斗","撤离","撤退","脱离","预备","准备","准备动作","使用物件","使用物品","使用物体","利用","影响","研究","攻击","擒抱","推撞","徒手打击","魔法"
]);
function basicAction(item) {
  const s=item.system;
  if (item.flags?.["dnd5e-combat"]?.basicAction || s.identifier?.startsWith("dnd5e-combat-")) return true;
  if (["action","basic","basicAction"].includes(s.type?.value)) return true;
  if (["feat","class","background","race","species"].includes(s.type?.value)
    || ["race","background","class","subclass"].includes(s.advancementRootItem?.type)) return false;
  const normalize = value => value?.toLowerCase().replace(/[\s_()（）-]/g,"");
  if (basics.has(normalize(s.identifier)) || basics.has(normalize(item.name))) return true;
  const parts = item.name.match(/^([\u3400-\u9fff]+)\s*[(（]?([a-z -]+)[)）]?$/i);
  return parts && basics.has(parts[1]) && basics.has(normalize(parts[2]));
}

function features(actor,items, isGM,das) {
  const groups = { professions:"职业与子职业", class:"职业特性",race:"种族特质",background:"背景特性",feat:"专长",other:"其他特性" };
  const entries = [];
  for (const item of items.values()) {
    if (!isGM && item.system.identified === false) continue;
    if (["class","subclass"].includes(item.type)) {
      entries.push({group:"professions",item});
      continue;
    }
    if (item.type !== "feat" || basicAction(item)) continue;
    const s=item.system;
    const root=s.advancementRootItem;
    const source = root && root.id !== item.id ? root.type : s.type?.value;
    const group = source === "subclass" ? "class" : source === "species" ? "race"
      : Object.hasOwn(groups,source) ? source : "other";
    entries.push({ group, item });
  }
  const rows = entries.map(({group,item}) => ({
    ...controls(actor,item,das), group, id:item.id, name:item.name,
    types:item.type==="feat" ? activationTypes(item) : [],
    editor:item.type==="feat" ? usageEditor(actor,items,{id:item.id}) : undefined,
    order:item.type==="subclass" ? 1 : 0,
    info:item.type==="class" ? "职业 Lv." + item.system.levels : item.type==="subclass" ? "子职业 · " + (actor.classes?.[item.system.classIdentifier]?.name ?? item.system.classIdentifier ?? "") : uses(item.system),
    directUse:actor.isOwner && !actor.pack && item.isOwner!==false && usableActivities(item).length>0
  }));
  return Object.entries(groups).map(([key,label])=>({
    label, rows:rows.filter(r=>r.group===key).sort((a,b)=>a.order-b.order||byName(a,b))
  })).filter(group=>group.rows.length);
}

function traitName(trait,key,config) {
  const data=config?.[key];
  return globalThis.dnd5e?.documents?.Trait?.keyLabel?.(key,{trait})
    ?? data?.label ?? (typeof data === "string" ? data : key);
}

function proficiencies(system,config) {
  const traits=system.traits ?? {};
  const list=(key, settings) => {
    const data=traits[key];
    return [...Array.from(data?.value ?? [], k=>traitName(key.replace(/Prof$/, ""),k,settings)),data?.custom].filter(Boolean).join("、");
  };
  const languages = traits.languages?.labels;
  const tools = keysOf(system.tools).filter(k=>system.tools[k].value>0).map(k=>traitName("tool",k,config.tools));
  return [
    ["语言",languages ? [...(languages.languages ?? []),...(languages.ranged ?? [])].join("、") : list("languages",config.languages)],
    ["护甲",list("armorProf",config.armorProficiencies)],["武器",list("weaponProf",config.weaponProficiencies)],
    ["工具",tools.join("、")]
  ].map(([label,value])=>({label,value:value || "—"}));
}

const appearance = {alignment:"阵营",eyes:"瞳色",height:"身高",faith:"信仰",hair:"发色",weight:"体重",gender:"性别",skin:"肤色",age:"年龄"};
const personality = {appearance:"外貌",trait:"性格", ideal:"理念", bond:"羁绊", flaw:"缺陷"};
const bonuses = {
  "bonuses.spell.dc":"法术豁免 DC", "rolls.attack.bonus":"所有攻击",
  "rolls.ability.check.bonus":"属性检定", "rolls.ability.save.bonus":"豁免检定",
  "rolls.ability.skill.bonus":"技能检定", "rolls.ability.tool.bonus":"工具检定"
};
for (const [key,name] of Object.entries({mwak:"近战武器",rwak:"远程武器",msak:"近战法术",rsak:"远程法术"})) {
  bonuses["rolls.attack."+key+".bonus"]=name+"攻击";
  bonuses["rolls.damage."+key+".bonus"]=name+"伤害";
}

// Construct the edit allowlist from native configuration, never from arbitrary DOM paths.
export function editFields(actor,page,config,editing) {
  const source=editing && actor._source ? actor._source : actor;
  if (page === "background") {
    const details=source.system?.details ?? {};
    return [...Object.entries({...appearance,...personality}).map(([key,label])=>({
      label,path:"system.details."+key,value:details[key] ?? "",kind:"text"
    })),{path:"system.details.biography.value",value:details.biography?.value ?? "",kind:"html"}];
  }
  if (page !== "traits") return [];
  const fields=[];
  for (const [key,cfg] of Object.entries(config.characterFlags ?? {})) {
    const value=source.flags?.dnd5e?.[key];
    if ((cfg.deprecated && !value) || ![Boolean,Number].includes(cfg.type)) continue;
    const toggle=cfg.type===Boolean;
    fields.push({
      label:cfg.name, hint:cfg.hint, path:"flags.dnd5e."+key, toggle, kind:toggle?"checkbox":"number",
      value:toggle ? !!value : value ?? "", placeholder:cfg.placeholder ?? ""
    });
  }
  for (const [key,label] of Object.entries(bonuses)) {
    const value=key.split(".").reduce((obj,k)=>obj?.[k],source.system);
    fields.push({label,path:"system."+key,value:value ?? "",kind:"text"});
  }
  return fields;
}

async function containerData(item, isGM) {
  if (!isBag(item)) return {};
  const s=item.system;
  const capacity=await s.computeCapacity?.();
  if (capacity?.hidden) return {};
  const max=capacity?.max;
  const coins=Object.entries(s.currency ?? {}).filter(([,n])=>n>0).map(([k,n])=>k.toUpperCase()+" "+n);
  return {container:{
    name:!isGM && s.identified === false ? s.unidentified?.name || "未鉴定物品" : item.name,
    ...(!s.equipped && attunementState(item,isGM)),
    id:item.id, coins:coins.join(" · "),
    weightless:s.properties?.has?.("weightlessContents"),
    capacity:Number.isFinite(max) ? capacity.value+" / "+max+" "+(capacity.units ?? "") : "不限"
  }};
}

export async function pageData(actor,items,page,bag,config,isGM,editing,formFields) {
  if (actor.limited) return {};
  const das = ["actions","features","spells","inventory"].includes(page) ? await dasAdapter() : undefined;
  switch (page) {
    case "effects": return effectData(actor,items,config);
    case "actions": return {...checks(actor,config), actions:actionRows(actor,items,isGM,das)};
    case "inventory": return {...await containerData(items.get(bag),isGM),das};
    case "features": return {featureGroups:features(actor,items,isGM,das)};
    case "spells": return spellbook(actor,items,config,das);
    case "traits": {
      const fields=formFields ?? editFields(actor,page,config,editing);
      return {toggles:fields.filter(f=>f.toggle),bonuses:fields.filter(f=>!f.toggle)};
    }
    case "background": {
      const fields=formFields ?? editFields(actor,page,config,editing);
      const notes=fields.pop();
      return {proficiencies:proficiencies(actor.system ?? {},config), appearance:fields.splice(0,keysOf(appearance).length), biography:fields,
        notes:editing ? notes.value : await enrich(notes.value,actor,actor.isOwner),uuid:actor.uuid};
    }
    default: return {};
  }
}
