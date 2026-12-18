import { candidates, fits, gearItem, isBag, isContainer, isPossession, MODULE_ID, visibleItems, wornPositions } from "./character.mjs";

function validateBag(actor, item, bag) {
  if (!isBag(bag) || bag.isOwner === false) {
    throw new Error("无法放入这个容器。");
  }
  // Check both the new ancestors and the deepest item already inside the moving bag.
  const children = new Map();
  const parents = new Map();
  for (const doc of actor.items) {
    const parent = doc.system?.container;
    if (!parent) continue;
    parents.set(doc.id, parent);
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(doc.id);
  }
  let depth = 0;
  for (let id = bag.id; id; id = parents.get(id)) {
    if (id === item.id) throw new Error("不能把容器放进自身或其子容器。");
    if (++depth > 5) throw new Error("容器嵌套超过 5 层。");
  }
  function checkDepth(id, level) {
    if (level > 5) throw new Error("容器嵌套超过 5 层。");
    for (const child of children.get(id) ?? []) checkDepth(child, level + 1);
  }
  checkDepth(item.id, depth);
}

// Use the same sort field and integer spacing as the dnd5e inventory.
// Dropping on an empty grid cell appends, without changing the container.
async function reorder(actor, items, item, bag, targetId) {
  const list = Array.from(items.values()).filter(i => isPossession(i) && !isContainer(i) && !i.system.equipped
    && (bag === "all" || (isBag(items.get(i.system.container)) ? i.system.container : "loose") === bag))
    .sort((a,b) => (a.sort ?? 0) - (b.sort ?? 0));
  const target = targetId === null ? list.at(-1) : items.get(targetId);
  if (!list.includes(item) || !list.includes(target) || target === item) return;
  const updates = foundry.utils.performIntegerSort(item, {
    target, siblings:list.filter(i => i !== item), sortBefore:list.indexOf(item) > list.indexOf(target)
  });
  if (updates.some(u => u.target.isOwner === false)) throw new Error("没有物品排序权限。");
  if (updates.length) await actor.updateEmbeddedDocuments("Item",
    updates.map(u => ({ _id:u.target.id, sort:u.update.sort })));
}

// Use the same inferred positions and atomic item update as manual drops.
export function quickSlot(actor, items, item) {
  if (!["weapon","equipment"].includes(item.type) || !("equipped" in item.system)) return;
  const choices = candidates(gearItem(item));
  if (!choices.length) return "slotless";
  const positions = Object.values(wornPositions(actor,items).slots).flat();
  return choices.find(key => positions.some(p => p.key === key && !p.item)) ?? choices[0];
}

// Positions are presentation metadata. Never write the inferred positions of
// unrelated equipment, including assignments the current user cannot see.
export async function moveItem(actor, id, { slot, bag, sortTarget, extract = false }) {
  if (!actor.isOwner || actor.limited || actor.pack) throw new Error("没有编辑权限。");
  const items = visibleItems(actor);
  const item = items.get(id);
  if (!item || !isPossession(item) || item.isOwner === false) throw new Error("物品不可用。");
  if (extract) {
    if (!item.system.container) return;
    // The nested bag's own contents, worn state and flags remain intact.
    return actor.updateEmbeddedDocuments("Item", [{_id:id, "system.container":null}]);
  }
  if (sortTarget !== undefined) return reorder(actor, items, item, bag, sortTarget);
  const changes = [], undo = [];
  const patch = {};
  const flags = actor.flags?.[MODULE_ID] ?? {};
  const slots = { ...flags.paperDoll };
  const floating = new Set(Array.isArray(flags.slotless) ? flags.slotless : []);
  function remove(key) {
    floating.delete(key);
    for (const [position, assigned] of Object.entries(slots)) {
      if (assigned === key) slots[position] = null;
    }
  }
  function update(doc, delta) {
    if (!Object.keys(delta).length) return;
    if (doc.isOwner === false) throw new Error("没有物品编辑权限。");
    const next = { _id: doc.id }, prev = { _id: doc.id };
    for (const [key, value] of Object.entries(delta)) {
      next["system." + key] = value;
      prev["system." + key] = doc.system[key] ?? null;
    }
    changes.push(next);
    undo.push(prev);
  }

  if (slot) {
    const candidate = gearItem(item);
    const view = wornPositions(actor, items);
    const positions = Object.values(view.slots).flat();
    const target = positions.find(p => p.key === slot);
    const source = positions.find(p => p.item?.id === id);
    if ((!target && slot !== "slotless") || !fits(candidate, slot)
      || !["weapon","equipment","tool","container"].includes(item.type) || !("equipped" in item.system)) {
      throw new Error("这件物品不适合该槽位。");
    }
    if (target?.item?.id === id) return;
    remove(id);
    if (target?.item) {
      const other = target.item;
      remove(other.id);
      if (source && fits(other, source.key)) slots[source.key] = other.id;
      else if (!view.reserve.some(p => p.item.id === id)) update(items.get(other.id), { equipped:false });
    }
    if (slot === "slotless") {
      for (const other of view.floating) if (other.id !== id && fits(other,"slotless")) floating.add(other.id);
      floating.add(id);
    }
    else slots[slot] = id;
    if (!item.system.equipped) patch.equipped = true;
  } else if (bag) {
    if (bag !== "all") {
      const container = bag === "loose" ? null : bag;
      if (container) validateBag(actor, item, items.get(container));
      if (container !== (item.system.container ?? null)) patch.container = container;
    }
    if (item.system.equipped) {
      remove(id);
      patch.equipped = false;
    }
  } else return;
  update(item, patch);
  if (changes.length) await actor.updateEmbeddedDocuments("Item", changes);
  if (!slot && !("equipped" in patch)) return;
  try {
    await actor.update({
      [`flags.${MODULE_ID}.paperDoll`]: slots,
      [`flags.${MODULE_ID}.slotless`]: Array.from(floating)
    });
  } catch (error) {
    if (undo.length) await actor.updateEmbeddedDocuments("Item", undo);
    throw error;
  }
}
