import { values, nativeItemVisible, groupFor, spellLevel, spellPreparedForHUD, activationTypes, usesLabel } from './model.js';
export const categories = {all:'全部', action:'动作', bonus:'附赠动作', reaction:'反应', other:'其他', Weapons:'武器', Spells:'法术', Features:'特性', Items:'物品'};
export function hpView(actor) {
  const hp=actor?.system?.attributes?.hp ?? {};
  const num=n=>Math.max(0,Number(n)||0);
  const current=num(hp.value), max=num(hp.max), temp=num(hp.temp);
  return {current,max,temp,percent:max?Math.min(100,current/max*100):0};
}
export function spellFlags(item) {
  const p=item?.system?.properties;
  const has=k=>p?.has?.(k) || (Array.isArray(p) && p.includes(k));
  return {ritual:Boolean(has('ritual')),concentration:Boolean(has('concentration'))};
}
export function makeRows(actor, layout={}) {
  const pinned=new Set(layout.pinned??[]), order=new Map((layout.order??[]).map((id,i)=>[id,i]));
  return values(actor?.items).filter(i=>i.id && nativeItemVisible(i,actor) && groupFor(i)).map(item=>{
    const group=groupFor(item), spell=group==='Spells', types=activationTypes(item);
    return {item,id:item.id,name:String(item.name??''),group,spell,level:spell?spellLevel(item):null,
      prepared:!spell||spellPreparedForHUD(item,actor),types,kind:types.find(t=>['action','bonus','reaction','legendary','lair','mythic'].includes(t))??'other',
      uses:usesLabel(item),...spellFlags(item),pinned:pinned.has(item.id)};
  }).sort((a,b)=>(order.get(a.id)??1e9)-(order.get(b.id)??1e9)||a.name.localeCompare(b.name,'zh-CN'));
}
export function filterRows(rows,{tab='all',mode='type',query='',level='all',prepared='ready',ritual=false,concentration=false,pinned=false}={}) {
  const q=query.trim().toLocaleLowerCase();
  return rows.filter(r=>{
    if(pinned&&!r.pinned)return false;
    if(q&&!r.name.toLocaleLowerCase().includes(q))return false;
    if(tab!=='all' && (mode==='economy'?(tab==='other'?!r.types.some(t=>['action','bonus','reaction'].includes(t)):!r.types.includes(tab)):r.group!==tab))return false;
    if(r.spell){
      if(level!=='all' && r.level!==Number(level))return false;
      if(prepared==='ready'&&!r.prepared)return false;
      if(prepared==='unprepared'&&r.prepared)return false;
      if(ritual&&!r.ritual)return false;
      if(concentration&&!r.concentration)return false;
    }
    return true;
  });
}
export function hpText(h){return h.current+' / '+h.max+(h.temp?' · 临时 '+h.temp:'');}
