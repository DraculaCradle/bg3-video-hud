import { candidates, fits, gearItem, inventoryStacks, isBag, isContainer, isPossession, MODULE_ID, stackableAmmo, visibleItems, wornPositions } from "./character.mjs";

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

// A native merge removes the redundant document ids. Keep referenced items,
// rechargeable equipment and independent effects in separate native records.
export function mergePlan(actor,id) {
  if (!actor.isOwner || actor.limited || actor.pack || typeof actor.performBulkUpdate!=="function") return;
  const items=visibleItems(actor), item=items.get(id);
  if (!item || !["consumable","loot"].includes(item.type) || item.isOwner===false
    || item.canUserModify?.(game.user,"update")===false) return;
  const group=inventoryStacks(items).get(id);
  if (!group) return;
  // Keep a referenced document as the survivor. Multiple references to
  // different stacks cannot be preserved by a single native quantity.
  const references=JSON.stringify([actor._source?.system ?? actor.system, actor.flags, actor._source?.effects,
    Array.from(actor.items, doc=>[doc._source?.system,doc.flags,doc._source?.effects])]);
  const linked=group.ids.filter(key=>references.includes('"'+key+'"') || references.includes(".Item."+key));
  if (linked.length>1) return;
  const keep=linked[0] ?? id;
  for (const key of group.ids) {
    const doc=items.get(key), u=doc.system.uses;
    const ammo=stackableAmmo(doc);
    if (doc.isOwner===false || (doc.dependentOrigin && !ammo?.selfBound)
        || (!ammo && (doc.effects?.size || doc.effects?.length || doc._source?.effects?.length))
        || (doc._source && doc._source.system.quantity!==doc.system.quantity)
        || (u?.max>0 && !(Number(u.max)===1 && u.autoDestroy))
        || Array.from(doc.system.activities ?? []).some(a=>a.uses?.max>0)
        || (key!==keep && doc.canDelete===false)
        || doc.canUserModify?.(game.user,key===keep ? "update" : "delete")===false) return;
  }
  return {id:keep,remove:group.ids.filter(key=>key!==keep),quantity:group.quantity,
    name:item.name,container:item.system.container};
}

export async function mergeStack(actor,plan) {
  const current=mergePlan(actor,plan.id);
  if (!current || JSON.stringify(current)!==JSON.stringify(plan)) throw new Error("库存或权限已变化，请重新选择。");
  return actor.performBulkUpdate({
    item:[{_id:current.id,"system.quantity":current.quantity}], delete:current.remove
  });
}

// Use the same sort field and integer spacing as the dnd5e inventory.
// Dropping on an empty grid cell appends, without changing the container.
async function reorder(actor, items, item, bag, targetId, stacks) {
  const seen=new Set();
  const list = Array.from(items.values()).filter(i => isPossession(i) && !isContainer(i) && !i.system.equipped
    && (bag === "all" || (isBag(items.get(i.system.container)) ? i.system.container : "loose") === bag))
    .sort((a,b) => (a.sort ?? 0) - (b.sort ?? 0)).filter(i=>{
      const group=stacks?.get(i.id);
      if (!group) return true;
      if (seen.has(group)) return false;
      seen.add(group);
      return true;
    });
  const target = targetId === null ? list.at(-1) : items.get(targetId);
  if (!list.includes(item) || !list.includes(target) || target === item) return;
  const updates = foundry.utils.performIntegerSort(item, {
    target, siblings:list.filter(i => i !== item), sortBefore:list.indexOf(item) > list.indexOf(target)
  });
  const changes = updates.flatMap(u => (stacks?.get(u.target.id)?.ids ?? [u.target.id])
    .map(id=>({_id:id,sort:u.update.sort})));
  if (changes.some(u=>items.get(u._id).isOwner===false)) throw new Error("没有物品排序权限。");
  if (changes.length) await actor.updateEmbeddedDocuments("Item",changes);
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
export async function moveItem(actor, id, { slot, bag, sortTarget, grouped = false, extract = false }) {
  if (!actor.isOwner || actor.limited || actor.pack) throw new Error("没有编辑权限。");
  const items = visibleItems(actor);
  const item = items.get(id);
  if (!item || !isPossession(item) || item.isOwner === false) throw new Error("物品不可用。");
  if (extract) {
    if (!item.system.container) return;
    // The nested bag's own contents, worn state and flags remain intact.
    return actor.updateEmbeddedDocuments("Item", [{_id:id, "system.container":null}]);
  }
  const stacks = grouped && !slot ? inventoryStacks(items) : undefined;
  if (sortTarget !== undefined) return reorder(actor, items, item, bag, sortTarget, stacks);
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
  for (const key of stacks?.get(id)?.ids ?? [id]) update(items.get(key),patch);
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
