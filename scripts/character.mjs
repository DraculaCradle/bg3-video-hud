export const MODULE_ID = "rpg-character-sheet";
export const abilities = {
  str: "力量", dex: "敏捷", con: "体质", int: "智力", wis: "感知", cha: "魅力"
};
const groups = {
  left: { head: "头部", neck: "颈部", cloak: "披风", armor: "盔甲", outer: "外衣", inner: "内衣" },
  hands: { mainHand: "主手", offHand: "副手" },
  right: { wrists: "护腕", hands: "手套", waist: "腰带", feet: "靴子", ring1: "戒指 1", ring2: "戒指 2" }
};
// 5e tracks worn items, but most wondrous items have no anatomical slot.
// Infer display positions only. Opening a character must never rewrite equipment.
function candidates(item) {
  if (item.type === "weapon") return ["mainHand", "offHand"];
  if (item.type !== "equipment") return [];
  switch (item.kind) {
    case "shield": return ["offHand"];
    case "light": case "medium": case "heavy": return ["armor"];
    case "ring": return ["ring1", "ring2"];
  }
  return [];
}

function equipment(items, flags) {
  const remaining = new Map(items.map(item => [item.id, item]));
  const slots = {};
  const available = new Map();
  for (const [group, labels] of Object.entries(groups)) {
    slots[group] = Object.entries(labels).map(([key, label]) => {
      const id = flags?.paperDoll?.[key];
      const slot = { key, label, item: remaining.get(id) };
      if (slot.item) remaining.delete(id);
      else available.set(key, slot);
      return slot;
    });
  }
  const floating = [];
  if (Array.isArray(flags?.slotless)) {
    for (const id of flags.slotless) {
      if (remaining.has(id)) floating.push(remaining.get(id));
      remaining.delete(id);
    }
  }
  // Reserve single-purpose slots (especially shields) before allocating weapons.
  const pending = Array.from(remaining.values(), item => ({ item, keys: candidates(item) }));
  pending.sort((a, b) => a.keys.length - b.keys.length);
  for (const { item, keys } of pending) {
    const key = keys.find(k => available.has(k));
    if (!key) floating.push(item);
    else {
      available.get(key).item = item;
      available.delete(key);
    }
  }
  return { slots, floating, emptyFloating: Array(Math.max(0, 5 - floating.length)).fill(null) };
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

function possessions(actor, bag, isGM, items) {
  const worn = [], carried = [], containers = new Map();
  for (const item of items.values()) {
    const data = item.system;
    if (!(data.isPhysical ?? physicalTypes.has(item.type)) || isUnarmedStrike(item)) continue;
    const concealed = !isGM && data.identified === false;
    const view = {
      usable: !concealed && usableActivities(item).length > 0,
      id: item.id, name: concealed ? data.unidentified?.name || "未鉴定物品" : item.name,
      img: item.img, type: item.type, kind: data.type?.value,
      attuned: !concealed && data.attuned, quantity: data.quantity ?? 1, container: data.container
    };
    // A worn container is still a destination; its contents have their own equipped states.
    if (item.type === "container" && data.canViewContents !== false) containers.set(item.id, view.name);
    if (data.equipped === true) worn.push(view);
    else carried.push(view);
  }

  const bags = [{id:"all", name:"全部"}, {id:"loose", name:"随身 / 未装袋"},
    ...Array.from(containers, ([id, name]) => ({id, name}))];
  const current = bags.find(entry => entry.id === bag) ?? bags[0];
  current.active = true;
  const cells = [];
  for (const item of carried) {
    const parent = containers.has(item.container) ? item.container : "loose";
    if (current.id !== "all" && current.id !== parent) continue;
    item.bag = containers.get(parent) ?? "随身";
    item.badge = current.id === "all" ? Array.from(item.bag)[0] : null;
    cells.push(item);
  }
  const count = cells.length;
  while (cells.length < (Math.ceil(count / 8) + 2) * 8) cells.push(null);
  return { ...equipment(worn, actor.flags?.[MODULE_ID]), bags, count, cells, currentBag: current.id };
}

export function signed(n) {
  return Number.isFinite(n) ? (n >= 0 ? "+" : "") + n : "—";
}
function distance(n, units) {
  return Number.isFinite(n) ? [n, units].filter(v => v != null).join(" ") : "—";
}
const speedLabels = { walk: "步行", fly: "飞行", swim: "游泳", climb: "攀爬", burrow: "掘穴" };

function movementStats({ speeds = {}, units, hover }, types = {}) {
  const keys = new Set([...Object.keys(speedLabels), ...Object.keys(types)]);
  const modes = [];
  for (const key of keys) {
    if (types[key]?.hidden || key === "jump") continue;
    const speed = speeds[key];
    if (!Number.isFinite(speed) || (key !== "walk" && speed <= 0)) continue;
    const label = key === "fly" && hover ? "飞行·悬浮" : speedLabels[key] ?? types[key]?.label ?? key;
    modes.push({ mode: key, label, value: distance(speed, units) });
  }
  if (!modes.length) return [{ label: "移速", value: "—" }];
  const detail = modes.map(m => m.label + " " + m.value).join(" · ");
  if (modes.length === 1 && modes[0].mode === "walk") modes[0].label = "移速";
  // Keep the standard five modes visible even if another module registers more.
  const visible = modes.slice(0, 5);
  if (modes.length > 5) visible[4].label += " +" + (modes.length - 5);
  return visible.map(m => ({ ...m, detail }));
}

function percentage(value, max) {
  return max > 0 && Number.isFinite(value) ? Math.min(100, Math.max(0, value * 100 / max)) : 0;
}
function dots(n) {
  return [1, 2, 3].map(i => n >= i ? "●" : "○").join(" ");
}

export function characterData(actor, bag, config, isGM, items = visibleItems(actor)) {
  const identity = { name: actor.name, img: actor.img, limited: actor.limited };
  if (actor.limited) return identity;
  const system = actor.system ?? {};
  const { attributes: a = {}, details = {} } = system;
  const { hp = {}, movement = {}, senses = {}, encumbrance = {} } = a;
  const max = hp.effectiveMax ?? hp.max;
  const classes = Object.values(actor.classes ?? {}).sort((a,b) => b.system.levels - a.system.levels);
  const summary = [details.race?.name,
    ...classes.map(c => c.name + " Lv." + c.system.levels + (c.subclass ? "（" + c.subclass.name + "）" : ""))];
  if (!classes.length && details.level) summary.push("Lv." + details.level);

  const ranges = Object.entries(senses.ranges ?? {}).filter(([, value]) => value > 0)
    .map(([k, value]) => (config.senses?.[k]?.label ?? k) + " " + distance(value, senses.units));
  const dr = system.traits?.dr;
  const resistances = Array.from(dr?.value ?? [], k => config.damageTypes?.[k]?.label ?? k);
  const effects = Array.from(actor.appliedEffects ?? actor.effects ?? [])
    .filter(e => !e.disabled && !e.isSuppressed && e.active !== false && e.name)
    .map(e => e.name);
  const capacity = encumbrance.max ?? encumbrance.thresholds?.maximum;
  return {
    ...identity,
    summary: summary.filter(Boolean).join(" · ") || "—",
    inspiration: a.inspiration, exhaustion: system.conditions?.exhaustion ?? 0,
    hp: { value: hp.value ?? "—", max: max ?? "—", temp: hp.temp ?? 0, pct: percentage(hp.value, max) },
    death: { success: dots(a.death?.success), failure: dots(a.death?.failure) },
    effects, stats: [
      {label:"护甲 AC", value:a.ac?.value ?? "—"},
      {label:"先攻", value:signed(a.init?.total), roll:"initiative"},
      ...movementStats(movement, config.movementTypes),
      {label:"熟练", value:signed(a.prof)}
    ],
    abilities: Object.entries(abilities).map(([key, label]) => {
      const ability = system.abilities?.[key];
      return {
        key, code: key.toUpperCase(), label, score: ability?.value ?? "—",
        mod: signed(ability?.mod), save: signed(ability?.save?.value),
        proficient: (ability?.save?.prof?.multiplier ?? ability?.proficient ?? 0) >= 1
      };
    }),
    attunement: a.attunement,
    senses: [...ranges, senses.special].filter(Boolean).join(" / ") || "—",
    passive: system.skills?.prc?.passive ?? "—",
    resistances: [...resistances, dr?.custom].filter(Boolean).join(" / ") || "—",
    currencies: ["pp", "gp", "ep", "sp", "cp"].map(key => ({
      label: key.toUpperCase(), value: system.currency?.[key] ?? 0
    })),
    weight: { value: encumbrance.value ?? "—", max: capacity ?? "—", pct: percentage(encumbrance.value, capacity) },
    ...possessions(actor, bag, isGM, items)
  };
}
