export const MODULE_ID = "rpg-character-sheet";
export const abilities = {
  str: "力量", dex: "敏捷", con: "体质", int: "智力", wis: "感知", cha: "魅力"
};
const proficiencyRanks = {
  0:{mark:"○",label:"未熟练"}, 1:{mark:"●",label:"熟练"},
  0.5:{mark:"◐",label:"半熟练"}, 2:{mark:"◆",label:"专精"}
};

// The prepared multiplier can include effects, Jack of All Trades or Tool Expertise.
export function proficiency(actor, kind, key) {
  const save = kind === "save";
  if (save ? !Object.hasOwn(abilities,key) : !["skill","tool"].includes(kind)) return;
  const group = save ? "abilities" : kind+"s";
  const entries = actor.system?.[group] ?? {};
  if (!Object.hasOwn(entries,key) || !entries[key]) return;
  const entry = entries[key];
  const field = save ? "proficient" : "value";
  const source = actor.system._source ?? actor._source?.system;
  const base = (source ? source[group]?.[key] : entry)?.[field] ?? 0;
  const effective = (save ? entry.save?.prof : entry.prof)?.multiplier ?? entry[field] ?? base;
  return {
    kind, base, path:"system."+group+"."+key+"."+field,
    stored:proficiencyRanks[base], current:proficiencyRanks[effective] ?? proficiencyRanks[base],
    editable:/^[a-zA-Z0-9_][a-zA-Z0-9_-]*$/.test(key) && !["__proto__","constructor","prototype"].includes(key)
      && (!source || Object.hasOwn(source[group] ?? {},key)) && !!proficiencyRanks[base]
  };
}

const groups = {
  left: { head: "头部", neck: "颈部", cloak: "披风", armor: "盔甲", outer: "外衣", inner: "内衣" },
  hands: { mainHand: "主手", offHand: "副手" },
  ranged: { ranged: "远程" },
  right: { wrists: "护腕", hands: "手套", waist: "腰带", feet: "靴子", ring1: "戒指 1", ring2: "戒指 2" }
};
// 5e specifies armor and weapons, but most clothing and wondrous items
// have no body-slot field. Check stable identifiers before localized names.
const wearables = [
  ["wrists", /护腕|腕带|手镯|臂环|臂甲|護腕|手鐲|\b(?:bracers?|bracelets?|wristbands?|armbands?|vambraces?)\b/i],
  ["hands", /手套|护手|拳套|護手|\b(?:gauntlets?|gloves?|mittens?)\b/i],
  ["feet", /靴|鞋|足具|\b(?:boots?|shoes?|slippers?|sandals?|greaves?)\b/i],
  ["waist", /腰带|腰包|腰封|腰帶|\b(?:belts?|girdles?|sashes|sash)\b/i],
  ["head", /头盔|战盔|盔帽|冠冕|头环|头带|面具|眼镜|头饰|頭盔|頭環|頭帶|帽|头巾|王冠|\b(?:helms?|helmets?|hats?|hoods?|crowns?|circlets?|headbands?|goggles|masks?|tiaras?|diadems?)\b/i],
  ["neck", /项链|项圈|护符|挂坠|吊坠|項鍊|護符|\b(?:amulets?|necklaces?|pendants?|periapts?|chokers?|medallions?|talismans?)\b/i],
  ["cloak", /斗篷|披风|披肩|披風|\b(?:cloaks?|capes?|mantles?)\b/i],
  ["inner", /内衣|衬衫|內衣|襯衫|\b(?:undershirts?|underwear|shirts?)\b/i],
  ["outer", /祭袍|法袍|长袍|长衣|外套|服饰|服装|外衣|衣服|禮服|長袍|\b(?:vestments?|robes?|coats?|tunics?|vests?|outfits?|clothes|jackets?)\b/i],
  ["ring", /戒指|指环|指環|\brings?\b/i]
];

function bodySlot(item) {
  const {type,identifier} = item.system;
  for (const hint of [type?.baseItem,identifier,item.name]) {
    if (!hint) continue;
    const text = String(hint).replace(/([a-z])([A-Z])/g,"$1 $2").replace(/[-_]/g," ");
    const match = wearables.find(([,pattern])=>pattern.test(text));
    if (match) return match[0];
  }
  return type?.value==="clothing" ? "outer" : null;
}

export function candidates(item) {
  if (item.type === "weapon") return item.ranged ? ["ranged"] : ["mainHand", "offHand"];
  if (item.type !== "equipment") return [];
  switch (item.kind) {
    case "shield": return ["offHand"];
    case "light": case "medium": case "heavy": case "natural": return ["armor"];
    case "ring": return ["ring1", "ring2"];
    case "wand": case "rod": return [];
  }
  if (item.bodySlot==="ring") return ["ring1","ring2"];
  return item.bodySlot ? [item.bodySlot] : [];
}

function held(item) {
  return item.type === "weapon" || (item.type === "equipment" && item.kind === "shield");
}

export function fits(item, slot) {
  const choices = candidates(item);
  if (slot === "slotless") return !choices.length;
  if (["rod","wand"].includes(item.kind) && ["mainHand","offHand"].includes(slot)) return true;
  return choices.includes(slot);
}

function equipment(items, flags) {
  const remaining = new Map(items.map(item => [item.id, item]));
  const slots = {};
  const available = new Map();
  for (const [group, labels] of Object.entries(groups)) {
    slots[group] = Object.entries(labels).map(([key, label]) => {
      const id = flags?.paperDoll?.[key];
      const assigned = remaining.get(id);
      const slot = { key, label, item: assigned && fits(assigned,key) ? assigned : undefined };
      if (slot.item) remaining.delete(id);
      else available.set(key, slot);
      return slot;
    });
  }
  const floating = [];
  if (Array.isArray(flags?.slotless)) {
    for (const id of flags.slotless) {
      if (!remaining.has(id) || !fits(remaining.get(id),"slotless")) continue;
      floating.push(remaining.get(id));
      remaining.delete(id);
    }
  }
  // Reserve single-purpose slots (especially shields) before allocating weapons.
  const pending = Array.from(remaining.values(), item => ({ item, keys: candidates(item) }));
  pending.sort((a, b) => a.keys.length - b.keys.length || Number(a.item.ranged) - Number(b.item.ranged));
  const reserve = [];
  for (const { item, keys } of pending) {
    const key = keys.find(k => available.has(k));
    if (!key && held(item)) reserve.push({ item, label:item.ranged ? "远程备用" : "备用" });
    else if (!key) floating.push(item);
    else {
      available.get(key).item = item;
      available.delete(key);
    }
  }
  return { slots, reserve, floating, emptyFloating: Array(Math.max(0, 5 - floating.length)).fill(null) };
}

const physicalTypes = new Set(["weapon", "equipment", "tool", "loot", "consumable", "container"]);

// 2014 and 2024 both use Weapon documents, with different weapon subtypes.
// Restrict this exception to inventory presentation; actions still use the original Item.
export function isUnarmedStrike(item) {
  if (item.type !== "weapon") return false;
  const { identifier, type } = item.system;
  if ([identifier, type?.baseItem].some(id => /^unarmed[-_ ]?strike$/i.test(id ?? ""))) return true;
  const source = item._stats?.compendiumSource ?? "";
  if (/^Compendium\.dnd5e\.[^.]+\.Item\.(?:phbUnarmedStrike|dmgUnarmedStrike|phbmnkUnarmedStr|phbbrbUnarmedStr|GsuvwoekKZatfKwF|eGxoNmSMWKNzChCO)$/.test(source)) return true;
  // Imported characters can lack both an identifier and a compendium reference.
  const name = item.name?.normalize("NFKC").replace(/[\s()·/\-]/g, "");
  return /^(?:徒手打[击擊](?:UnarmedStrike)?|UnarmedStrike(?:徒手打[击擊])?)$/i.test(name);
}

// Do not expose hidden contents through "all", actions, or a nested container.
export function visibleItems(actor) {
  if (actor.limited) return new Map();
  const items = new Map(Array.from(actor.items ?? [], item => [item.id, item]));
  const visible = new Map();
  for (const item of items.values()) {
    if (!item.system || actor.hiddenItems?.has(item.id) || item.isHidden) continue;
    const origin = item.dependentOrigin;
    if (origin?.active === false && origin.parent !== item) continue;
    let parent = items.get(item.system.container);
    const seen = new Set();
    while (parent && !seen.has(parent.id) && parent.system?.canViewContents !== false
      && !parent.isHidden && !actor.hiddenItems?.has(parent.id)) {
      seen.add(parent.id);
      parent = items.get(parent.system.container);
    }
    if (!parent) visible.set(item.id, item);
  }
  return visible;
}

export function usableActivities(item) {
  if (item.canUse === false) return [];
  return Array.from(item.system.activities ?? []).filter(a => a.canUse !== false && !a.isHidden);
}

export function isPossession(item) {
  return physicalTypes.has(item.type) && item.system.isPhysical !== false && !isUnarmedStrike(item);
}

export function displayName(item, isGM) {
  const s = item.system;
  if (!isGM && s.identified === false) return s.unidentified?.name || "未鉴定物品";
  // Some translations give the mundane shield the name of the spell.
  if (item.type === "equipment" && s.type?.value === "shield"
    && /^[護护]盾[术術](?:\s*shield)*$/i.test(item.name.trim())) return "盾牌 Shield";
  return item.name;
}

// The HUD counts every compatible stack, even when a different stack is selected.
export function ammunitionItems(item,items) {
  const s=item.system, type=s.ammunition?.type;
  const ids=s.ammunitionOptions?.filter(o=>!o.disabled).map(o=>o.item?.id ?? o.value)
    ?? Array.from(items.values()).filter(i=>!type || i.system.type?.subtype===type).map(i=>i.id);
  return Array.from(new Set(ids),id=>items.get(id)).filter(i=>i?.type==="consumable"
    && i.system.type?.value==="ammo" && i.dependentOrigin?.active!==false
    && Number.isFinite(Number(i.system.quantity)) && i.system.quantity>0);
}

// A menu entry represents a type in one bag. Keep the existing selected
// native stack when possible, otherwise use the first compatible record.
export function ammoGroups(options,selected) {
  const stacks=inventoryStacks(new Map(options.map(i=>[i.id,i])));
  const seen=new Set(), groups=[];
  for (const stack of options) {
    const group=stacks.get(stack.id);
    if (group && seen.has(group)) continue;
    if (group) seen.add(group);
    const item=group?.ids.includes(selected?.id) ? selected : stack;
    groups.push({item, quantity:group?.quantity ?? stack.system.quantity});
  }
  return groups;
}

export function ammoAttacks(item) {
  if (item.type!=="weapon") return [];
  return usableActivities(item).filter(a=>a.type==="attack" && a.id && !a.id.includes("."));
}

export function rememberedAmmo(item,activity) {
  return item.flags?.dnd5e?.last?.[activity.id]?.ammunition;
}

function ammunition(item, items, isGM) {
  const s=item.system;
  if (item.type!=="weapon" || !(s.properties?.has?.("amm") || s.properties?.includes?.("amm") || s.ammunition?.type)) return;
  const options=ammunitionItems(item,items);
  const count=options.reduce((total,i)=>total+Number(i.system.quantity),0);
  const lines=["匹配弹药总量 "+count];
  const attacks=ammoAttacks(item);
  const active=new Set(attacks.map(a=>rememberedAmmo(item,a)));
  const selected=active.size===1 && options.find(i=>active.has(i.id));
  const ammo={count,img:(selected || options[0])?.img};
  if (attacks.length && options.length && item.isOwner!==false && s.ammunitionOptions) {
    ammo.weapon=item.id;
    if (selected) lines.push("默认弹药 · "+displayName(selected,isGM));
    else if (active.size>1) lines.push("不同攻击的默认弹药不同");
    lines.push("点击选择默认弹药");
  }
  for (const {item:stack,quantity} of ammoGroups(options,selected)) lines.push(displayName(stack,isGM)+" × "+quantity);
  return {...ammo,label:lines.join("\n")};
}

export function gearItem(item) {
  const s = item.system;
  return {
    id: item.id, type: item.type, kind: s.type?.value,
    bodySlot:item.type==="equipment" ? bodySlot(item) : null,
    ranged: item.type === "weapon" && (s.attackType === "ranged" || ["simpleR","martialR"].includes(s.type?.value))
  };
}

export function wornPositions(actor, items) {
  const worn = Array.from(items.values()).filter(i => isPossession(i) && i.system.equipped).map(gearItem);
  return equipment(worn, actor.flags?.[MODULE_ID]);
}

// These packs contain dnd5e Container documents for ordinary accessories.
const pouchSources = new Set(["phbagComponentPo","phbagPouch000000","eZGmdOhaTWMicXPW","9bWTRRDym06PzSAf","dQaOdm9dbVN0RZYP"]);
export function isBag(item) {
  return isContainer(item) && item.system.canViewContents !== false;
}

export function isContainer(item) {
  if (item?.type !== "container") return false;
  if (/腰包|waist[- ]?pouch|belt[- ]?pouch/i.test(item.name ?? "")) return true;
  const source = item._stats?.compendiumSource ?? "";
  if (source.startsWith("Compendium.dnd5e.") && pouchSources.has(source.split(".").at(-1))) return false;
  const id = item.system.identifier?.toLowerCase().replace(/[ _-]/g,"");
  if (id && /^[a-z0-9]+$/.test(id)) return !["pouch","coinpouch","componentpouch","wallet"].includes(id);
  const name = (item.name ?? "").normalize("NFKC").replace(/[ ()·/-]/g,"").toLowerCase();
  return !/^(?:钱袋|钱包|錢袋|錢包|施法材料包|法术材料包|法術材料包|材料包)?(?:coinpouch|pouch|componentpouch|wallet)?$/.test(name);
}

function loadData(system, config) {
  const e = system.attributes?.encumbrance ?? {};
  const max = e.max ?? e.thresholds?.maximum;
  const value = e.value;
  const mid = e.thresholds?.encumbered ?? max/3;
  const heavy = e.thresholds?.heavilyEncumbered ?? max*2/3;
  const size = system.traits?.size;
  return {
    value:value ?? "—", max:max ?? "—", pct:percentage(value,max),
    mid:percentage(mid,max), heavy:percentage(heavy,max),
    thresholds:Number.isFinite(heavy) ? "中载 > " + mid + " · 重载 > " + heavy + " · 最大 " + max : "",
    tier:!Number.isFinite(value) || !Number.isFinite(max) ? "—" : value>max ? "超载" : value>heavy ? "重载" : value>mid ? "中载" : "轻载",
    str:system.abilities?.str?.value ?? "—", size:config.actorSizes?.[size]?.label ?? size ?? "—", mod:e.mod ?? 1
  };
}

export const currencyCodes = ["pp","gp","ep","sp","cp"];

export function remaining(u) {
  if (!(u?.max > 0) || !Number.isFinite(Number(u.max))) return;
  const value = u.value ?? Math.max(0, u.max - (u.spent ?? 0));
  if (Number.isFinite(Number(value))) return {value:Number(value),max:Number(u.max)};
}

export function charges(data) {
  const pool = remaining(data?.uses);
  if (pool) return pool.value + "/" + pool.max;
}

// Display the pools themselves, never each activity that consumes a shared pool.
function resourceList(system, items, isGM) {
  const rows = [], gear = [];
  function add(name, pool, source, ref, list = rows) {
    if (!pool || !name) return;
    const {value,max} = pool;
    const pips = Number.isInteger(max) && max <= 8 && Number.isInteger(value) && value <= max
      ? Array.from({length:max}, (_,i)=>i<value) : [];
    list.push({name,source,...ref,value,max,pips});
  }
  for (const key of ["primary","secondary","tertiary"]) {
    const resource = system.resources?.[key];
    if (resource?.label?.trim()) add(resource.label,remaining(resource),"角色资源",{resource:key});
  }
  const kinds = {feat:"特性",spell:"法术",class:"职业",subclass:"子职业"};
  for (const item of items.values()) {
    const s = item.system;
    if ((!isGM && s.identified === false) || item.flags?.dnd5e?.cachedFor) continue;
    const name = displayName(item,isGM);
    const list = isPossession(item) ? gear : rows;
    add(name,remaining(s.uses),kinds[item.type] ?? "物品",{id:item.id},list);
    for (const activity of Array.from(s.activities ?? [])) {
      if (activity.isHidden) continue;
      add(activity.name || name,remaining(activity.uses),name,{id:item.id,activityId:activity.id ?? ""},list);
    }
  }
  rows.push(...gear);
  return {rows,preview:rows.slice(0,2)};
}

// Use the prepared 5e fields. Identification, magic properties and effects
// can change eligibility without changing the source item.
export function attunementState(item, isGM) {
  const system = item.system;
  const mode = system.attunement;
  if (!isPossession(item) || (!isGM && system.identified === false) || system.canAttune === false
    || (mode !== "required" && mode !== "optional")) return {attuned:false};
  return {
    attuneType:mode === "required" ? "需要同调" : "可选同调",
    attuned:!!system.attuned, attuneOwner:item.isOwner !== false
  };
}

// dnd5e 2024 builds +N ammunition by applying a fresh enchantment to
// mundane ammunition. Only permanent, self-contained bonus enchantments
// can discard per-application bookkeeping when comparing stacks.
const ammoChanges = new Set(["name","system.description.value","system.properties",
  "system.magicalBonus","system.rarity","system.price.value"]);
function ammoEnchantment(item,effect) {
  const duration=effect.duration ?? {}, data=effect.system ?? {};
  const changes=data.changes ?? effect.changes;
  if (effect.type!=="enchantment" || effect.disabled || effect.transfer===false || effect.isSuppressed || duration.expired
      || duration.value!=null || duration.rounds!=null || duration.turns!=null || duration.seconds!=null
      || duration.expiry || effect.flags?.dnd5e?.dependentOn || effect.statuses?.length
      || Object.values(data.rider ?? {}).some(list=>list?.length || list?.size)
      || effect.flags?.dnd5e?.riders?.statuses?.length
      || !Array.isArray(changes) || !changes.some(c=>c.key==="system.magicalBonus" && Number(c.value)>0)
      || changes.some(c=>!ammoChanges.has(c.key))) return;
  const live=item.effects?.get?.(effect._id);
  if (live && (live.active===false || live.isSuppressed || live.isTemporary)) return;
  const {origin,changes:ignored,...rules}=data;
  return {type:effect.type,transfer:effect.transfer,flags:effect.flags,
    rules,changes:changes.map(({_id,...change})=>change)};
}

export function stackableAmmo(item) {
  if (item.type!=="consumable" || item.system.type?.value!=="ammo") return;
  const raw=item._source ?? item;
  const enchantment=raw.effects?.length===1 && ammoEnchantment(item,raw.effects[0]);
  if (!enchantment && (raw.effects?.length || item.effects?.size)) return;
  const flags={...raw.flags};
  if (flags.dnd5e) {
    const dnd={...flags.dnd5e};
    // When the enchantment created the ammunition, this local reference
    // points to the enchantment on this very item, not an external grant.
    if (dnd.dependentOn) {
      if (!enchantment || !raw.effects[0]._id || dnd.dependentOn!==".ActiveEffect."+raw.effects[0]._id) return;
      delete dnd.dependentOn;
    }
    delete dnd.gearSource;
    if (Object.keys(dnd).length) flags.dnd5e=dnd;
    else delete flags.dnd5e;
  }
  return {flags, effects:enchantment ? [enchantment] : [], selfBound:!!raw.flags?.dnd5e?.dependentOn};
}

// Compare saved data, not derived actor values or translated display names.
// Item ids, document history, sort order and quantity belong to each copy.
function stackKey(item) {
  const system=item.system;
  if (!isPossession(item) || item.type==="container" || system.equipped || system.attuned
      || system.attunement || system.identified===false || item.flags?.dnd5e?.cachedFor
      || !Number.isSafeInteger(system.quantity) || system.quantity<=0) return;
  const spent = u => u?.spent>0 || (u?.max>0 && u.value!=null && u.value<u.max);
  if (spent(system.uses) || Array.from(system.activities ?? []).some(a=>spent(a.uses))) return;
  const raw=item._source ?? item;
  const {quantity,...properties}=raw.system;
  const ammo=stackableAmmo(item);
  if (system.type?.value==="ammo" && !ammo) return;
  const effects=ammo?.effects ?? raw.effects ?? [];
  const flags=ammo?.flags ?? raw.flags ?? {};
  const bonus=ammo ? system.magicalBonus : undefined;
  const source=raw._stats?.compendiumSource ?? raw.flags?.core?.sourceId ?? null;
  return JSON.stringify([item.type,item.name,item.img,source,system.container ?? null,system.rarity,
    system.uses?.max,item.canUse,item.isOwner,bonus,properties,effects,flags],
    (key,value)=>{
      if (value instanceof Set) return Array.from(value).sort();
      if (value && typeof value==="object" && !Array.isArray(value)) {
        return Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]]));
      }
      return value;
    });
}

// Only materialize comparison keys for names repeated in the same container.
// This is a view over existing documents. Opening a sheet never writes inventory.
export function inventoryStacks(items) {
  const candidates=new Map(), stacks=new Map();
  for (const item of items.values()) {
    if (!isPossession(item) || item.system.equipped || item.type==="container") continue;
    const key=JSON.stringify([item.type,item.name,item.system.container ?? null]);
    if (!candidates.has(key)) candidates.set(key,[]);
    candidates.get(key).push(item);
  }
  for (const copies of candidates.values()) {
    if (copies.length<2) continue;
    const groups=new Map();
    for (const item of copies) {
      const key=stackKey(item);
      if (!key) continue;
      if (!groups.has(key)) groups.set(key,{ids:[],quantity:0});
      const group=groups.get(key);
      group.ids.push(item.id);
      group.quantity+=item.system.quantity;
    }
    for (const group of groups.values()) {
      if (group.ids.length>1 && Number.isSafeInteger(group.quantity)) {
        for (const id of group.ids) stacks.set(id,group);
      }
    }
  }
  return stacks;
}

function possessions(actor, bag, isGM, items, expanded, inventory) {
  const worn = [], carried = [], containers = new Map();
  for (const item of items.values()) {
    const data = item.system;
    if ((!inventory && !data.equipped) || !isPossession(item)) continue;
    if (isContainer(item)) {
      if (isBag(item)) {
        containers.set(item.id, displayName(item,isGM));
        if (!data.equipped) continue;
      }
    }
    const concealed = !isGM && data.identified === false;
    const view = {
      usable: !concealed && usableActivities(item).length > 0,
      ...gearItem(item), name: displayName(item, isGM), img: item.img,
      rarity:concealed ? null : data.rarity,
      charges: concealed ? undefined : charges(data),
      ammo: concealed ? undefined : ammunition(item, items, isGM),
      ...attunementState(item,isGM), quantity: data.quantity ?? 1, container: data.container
    };
    if (data.equipped === true) worn.push(view);
    else carried.push(view);
  }

  // Only the inventory tab uses stacks, container filters and grid cells.
  const gear = equipment(worn, actor.flags?.[MODULE_ID]);
  if (!inventory) return gear;
  const bags = [{id:"all", name:"全部"}, {id:"loose", name:"随身 / 未装袋"},
    ...Array.from(containers, ([id, name]) => ({id, name, real:true, img:items.get(id).img}))];
  const current = bags.find(entry => entry.id === bag) ?? bags[0];
  current.active = true;
  const cells = [], stacks = inventoryStacks(items), seen = new Set();
  let hasStacks = false;
  carried.sort((a,b) => (items.get(a.id).sort ?? 0) - (items.get(b.id).sort ?? 0));
  for (const item of carried) {
    const parent = containers.has(item.container) ? item.container : "loose";
    if (current.id !== "all" && current.id !== parent) continue;
    const group = stacks.get(item.id);
    if (group) {
      hasStacks = true;
      if (!expanded) {
        if (seen.has(group)) continue;
        seen.add(group);
        item.stackSize = group.ids.length;
        item.quantity = group.quantity;
      }
    }
    item.bag = containers.get(parent) ?? (item.container && items.get(item.container) ? displayName(items.get(item.container), isGM) : "随身");
    item.badge = current.id === "all" ? Array.from(item.bag)[0] : null;
    cells.push(item);
  }
  const count = cells.length;
  while (cells.length < (Math.ceil(count / 8) + 2) * 8) cells.push(null);
  return { ...gear, bags, count, cells, hasStacks, expanded, currentBag: current.id };
}

export function signed(n) {
  return Number.isFinite(n) ? (n >= 0 ? "+" : "") + n : "—";
}
function distance(n, units) {
  return Number.isFinite(n) ? [n, units].filter(v => v != null).join(" ") : "—";
}
const speedLabels = { walk: "步行", fly: "飞行", swim: "游泳", climb: "攀爬", burrow: "掘穴" };

function movementStats(movement, types = {}) {
  const { speeds, units, hover } = movement;
  const keys = new Set([...Object.keys(speedLabels), ...Object.keys(types)]);
  const breakdown = [];
  for (const key of keys) {
    if (types[key]?.hidden || key === "jump") continue;
    // Only consult legacy fields on actors without the prepared 6.1 speeds map.
    const raw = (speeds ?? movement)[key];
    const speed = typeof raw === "string" && raw.trim() ? Number(raw) : raw;
    const known = Number.isFinite(speed);
    const active = known && (key === "walk" || speed > 0);
    const label = key === "fly" && hover ? "飞行·悬浮" : speedLabels[key] ?? types[key]?.label ?? key;
    breakdown.push({mode:key,label,active,value:known ? distance(speed,units) : "—"});
  }
  const modes = breakdown.filter(m=>m.active);
  const detail = breakdown.map(m => m.label + " " + m.value).join(" · ");
  const visible = modes.slice(0,5).map(m=>({...m,detail}));
  if (!visible.length) visible.push({label:"移速",value:"—",mode:"unknown",detail});
  if (visible.length === 1 && visible[0].mode === "walk") visible[0].label = "移速";
  if (modes.length > 5) visible[4].label += " +" + (modes.length - 5);
  return {visible,breakdown};
}

function percentage(value, max) {
  return max > 0 && Number.isFinite(value) ? Math.min(100, Math.max(0, value * 100 / max)) : 0;
}
function dots(n) {
  return [1, 2, 3].map(i => n >= i ? "●" : "○").join(" ");
}

export function originItem(actor, items, key) {
  const current = items.get(actor.system?.details?.[key]?.id);
  return current?.type === key ? current : Array.from(items.values()).find(i=>i.type===key);
}

export function characterData(actor, bag, config, isGM, items = visibleItems(actor), expanded = false, {inventory = true} = {}) {
  const identity = { name: actor.name, img: actor.img, limited: actor.limited };
  if (actor.limited) return identity;
  const system = actor.system ?? {};
  const { attributes: a = {}, details = {} } = system;
  const { hp = {}, movement = {}, senses = {} } = a;
  const speeds = movementStats(movement,config.movementTypes);
  const max = hp.effectiveMax ?? hp.max;
  const classes = Object.values(actor.classes ?? {}).sort((a,b) => b.system.levels - a.system.levels);
  const summary = [details.race?.name,
    ...classes.map(c => c.name + " Lv." + c.system.levels + (c.subclass ? "（" + c.subclass.name + "）" : ""))];
  if (!classes.length && details.level) summary.push("Lv." + details.level);

  const ranges = Object.entries(senses.ranges ?? {}).filter(([, value]) => value > 0)
    .map(([k, value]) => (config.senses?.[k]?.label ?? k) + " " + distance(value, senses.units));
  const dr = system.traits?.dr;
  const resistances = Array.from(dr?.value ?? [], k => config.damageTypes?.[k]?.label ?? k);
  // Passive benefits (such as Unarmored Defense) belong on the effects page.
  const statusNames = new Set();
  for (const id of actor.statuses ?? []) {
    const condition = config.conditionTypes?.[id];
    if (id!=="exhaustion" && condition && !condition.pseudo && !condition.hidden) {
      statusNames.add(condition.name ?? condition.label ?? id);
    }
  }
  for (const effect of actor.appliedEffects ?? actor.effects ?? []) {
    if (effect.isConcealed || effect.isHidden || effect.disabled || effect.isSuppressed ||
        effect.active===false || effect.duration?.expired || !effect.name) continue;
    if (effect.isTemporary && !effect.statuses?.size) statusNames.add(effect.name);
  }
  const effects = [...statusNames];
  const level = details.level ?? classes.reduce((total,c)=>total+(c.system.levels ?? 0),0);
  const xp = details.xp ?? {};
  const xpMax = xp.max===Infinity ? "满级" : xp.max ?? "—";
  const type = details.type ?? {};
  const hd = a.hd ?? {};
  const origins = ["race","background"].map(key=>{
    const doc = originItem(actor,items,key);
    const editable = doc?.isOwner !== false;
    return { key, id:doc?.id, label:key==="race"?"种族":"背景", name:doc?.name ?? details[key]?.name ?? "未选择",
      editable, deletable:!!doc && editable && doc.canDelete!==false && !doc.flags?.dnd5e?.cachedFor };
  });
  return {
    ...identity, level, origins,
    creature:[type.value==="custom" ? type.custom : config.creatureTypes?.[type.value]?.label ?? type.value,type.subtype].filter(Boolean).join(" · ") || "—",
    xp:{value:xp.value ?? 0, max:xpMax,
      text:(xp.value ?? 0).toLocaleString("zh-CN"), target:xpMax.toLocaleString("zh-CN"),
      pct:Math.max(0,Math.min(100,xp.pct ?? percentage(xp.value-xp.min,xp.max-xp.min)))},
    hd:{value:hd.value ?? 0,max:hd.max ?? level,pct:percentage(hd.value,hd.max ?? level), dice:Object.entries(hd.bySize ?? {}).map(([die,count])=>({die,count}))},
    tokenImg:actor.token?.texture?.src ?? actor.prototypeToken?.texture?.src ?? actor.img,
    summary: summary.filter(Boolean).join(" · ") || "—",
    concentration: signed(a.concentration?.save),
    inspiration: a.inspiration, exhaustion: system.conditions?.exhaustion ?? 0,
    hp: { value: hp.value ?? "—", max: max ?? "—", hasValues: Number.isSafeInteger(hp.value) && Number.isSafeInteger(max) && max>=0, temp: hp.temp ?? 0, pct: percentage(hp.value, max) },
    death: { success: dots(a.death?.success), failure: dots(a.death?.failure) },
    resources:resourceList(system,items,isGM),
    speedDetail:speeds.breakdown,
    effects, stats: [
      {label:"AC", ac:true, value:a.ac?.value ?? "—"},
      {label:"先攻", value:signed(a.init?.total), roll:"initiative"},
      ...speeds.visible,
      {label:"熟练", value:signed(a.prof)}
    ],
    abilities: Object.entries(abilities).map(([key, label]) => {
      const ability = system.abilities?.[key];
      return {
        key, code: key.toUpperCase(), label, score: ability?.value ?? "—",
        base:actor._source?.system?.abilities?.[key]?.value ?? ability?.value,
        mod: signed(ability?.mod), save: signed(ability?.save?.value),
        rank:proficiency(actor,"save",key),
        proficient: (ability?.save?.prof?.multiplier ?? ability?.proficient ?? 0) >= 1
      };
    }),
    attunement: a.attunement, overAttuned:a.attunement?.value > a.attunement?.max,
    senses: [...ranges, senses.special].filter(Boolean).join(" / ") || "—",
    passive: system.skills?.prc?.passive ?? "—",
    resistances: [...resistances, dr?.custom].filter(Boolean).join(" / ") || "—",
    currencies: currencyCodes.map(key => ({
      key, icon:config.currencies?.[key]?.icon,
      label: key.toUpperCase(), value: system.currency?.[key] ?? 0
    })),
    weight: loadData(system, config),
    ...possessions(actor, bag, isGM, items, expanded, inventory)
  };
}
