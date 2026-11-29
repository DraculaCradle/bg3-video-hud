import { MODULE_ID, values, selectActor, canUseActor, slotPools, actorStats, usesLabel, toggleId, reorder } from './model.js';
import { useOwnedItem, endTurn, canEndTurn, restActor } from './actions.js';
import { LayoutStore } from './persistence.js';
import { portraitConditions } from './conditions.js';
import { TurnLedger } from './turn-ledger.js';
import { categories, makeRows, filterRows, hpView, hpText } from './view-model.js';

const ID=MODULE_ID, ledger=new TurnLedger();
let root, dock, actor, token, store, active=true, queued=false, busy=false, currentKey='', sidebarObserver;
let mode='type', tab='all', library=false, search='', level='all', prepared='ready', ritual=false, concentration=false, editing=false, statusOpen=false, linkedPending=null;
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=String(text);return e;}
function btn(label,fn,cls='',disabled=false){const b=el('button','pw-button '+cls,label);b.type='button';b.disabled=disabled;b.addEventListener('click',fn);return b;}
function append(e,...children){e.append(...children.filter(Boolean));return e;}
function image(src,cls){const i=el('img',cls);i.alt='';if(src)i.src=src;return i;}
function warn(e){ui.notifications?.warn?.('战术工作台：'+(e?.message??e));}
function clear(){root?.remove();root=null;dock=null;sidebarObserver?.disconnect();sidebarObserver=null;document.body.classList.remove('pw-workspace-active');}
function fit(){if(!root)return;const bar=document.querySelector('#sidebar');const rect=bar?.getBoundingClientRect();const width=rect&&rect.width>30&&rect.left>innerWidth/2&&getComputedStyle(bar).visibility!=='hidden'?Math.min(420,Math.max(0,innerWidth-rect.left)):0;root.style.setProperty('--pw-sidebar',width+'px');}
function schedule(){if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;try{render()}catch(e){clear();console.error(ID,e);warn(e)}});}
function resetFilters(){mode='type';tab='all';library=false;search='';level='all';prepared='ready';ritual=false;concentration=false;editing=false;statusOpen=false;linkedPending=null;}
function selectTab(t){tab=t;level='all';search='';ritual=false;concentration=false;schedule();}
function create(){
 root=el('section','pw-root');root.id=ID;root.setAttribute('aria-label','D&D 战术工作台');
 dock=el('div','pw-dock');root.append(dock);document.body.append(root);document.body.classList.add('pw-workspace-active');
 sidebarObserver=new ResizeObserver(fit);const sidebar=document.querySelector('#sidebar');if(sidebar)sidebarObserver.observe(sidebar);fit();
}
function openNative(){actor?.sheet?.render?.(true);}
function stat(label,value){return append(el('div','pw-stat'),el('span','pw-muted',label),el('strong','',value));}
function actionLabel(r){return categories[r.kind]??({legendary:'传奇动作',lair:'巢穴动作',mythic:'神话动作'}[r.kind]??'其他');}
function opts(label,choices,value,callback){const wrap=el('label','pw-filter');wrap.append(el('span','pw-muted',label));const s=el('select');for(const [v,n] of choices){const o=el('option','',n);o.value=v;s.append(o)}s.value=value;s.onchange=()=>{callback(s.value);schedule()};wrap.append(s);return wrap;}
function chip(label,callback,on){return btn(label,callback,'pw-chip'+(on?' pw-selected':''));}
function statusPanel(a,t){
 const h=hpView(a), attributes=a.system?.attributes??{}, s=actorStats(a), box=el('div','pw-identity');
 const portrait=image(t?.document?.texture?.src||a.img,'pw-portrait');portrait.addEventListener('click',openNative);portrait.title='打开原生人物卡';
 const details=el('div','pw-health');const name=el('div','pw-name',a.name);
 const bar=el('div','pw-hp-bar');const fill=el('span');fill.style.width=h.percent+'%';bar.append(fill);
 const hp=append(el('div','pw-hp-numbers'),el('strong','',h.current+' / '+h.max),el('span','pw-muted',' HP'));
 if(h.temp)hp.append(el('span','pw-temp','⬡ 临时 '+h.temp));
 append(details,name,bar,hp);
 append(box,portrait,details,stat('AC',s.ac),stat('速度',attributes.movement?.walk!=null?attributes.movement.walk+' '+(attributes.movement.units||'ft'):'—'));
 const conditions=portraitConditions(a,t);
 const statuses=el('div','pw-conditions');
 for(const effect of conditions.slice(0,4)){const c=el('span','pw-condition',effect.img?'':effect.name);if(effect.img)c.append(image(effect.img));c.title=effect.name;statuses.append(c);}
 if(conditions.length>4)statuses.append(el('span','pw-muted','+'+(conditions.length-4)));
 box.append(statuses);return box;
}
function resources(a){
 const box=el('div','pw-resources'), combat=game.combat;
 const economy=el('div','pw-economy');
 for(const [key,label] of [['action','动作'],['bonus','附赠'],['reaction','反应']]){
  const s=ledger.state(a,key,combat);const b=append(el('div','pw-econ pw-'+key),el('span','pw-dot'),el('span','',label),el('strong','',combat?.started?' '+s.label:'探索'));
  b.title='当前客户端观察到的系统使用次数，不代表规则授权的剩余次数。';economy.append(b);
 }
 const move=a.system?.attributes?.movement??{};
 const moves=Object.entries(move).filter(([k,v])=>['walk','fly','climb','swim','burrow'].includes(k)&&Number(v)>0);
 economy.append(el('span','pw-muted','移动：'+(moves.map(([k,v])=>({walk:'步行',fly:'飞行',climb:'攀爬',swim:'游泳',burrow:'掘进'}[k]+v)).join(' / ')||'—')+'（速度）'));
 box.append(economy);
 const pools=el('div','pw-slots');
 for(const p of slotPools(a)){const c=append(el('div','pw-slot'),el('span','pw-muted',p.label),el('b','',(p.value??'?')+'/'+(p.max??'?')));if(!p.value)c.classList.add('pw-empty');pools.append(c);}
 const limited=makeRows(a).filter(r=>r.group!=='Spells'&&r.uses);
 for(const r of limited.slice(0,3))pools.append(append(el('div','pw-slot pw-limited'),el('span','pw-muted',r.name),el('b','',r.uses)));
 if(limited.length>3)pools.append(btn('资源 +'+(limited.length-3),()=>{statusOpen=!statusOpen;schedule()},'pw-small'));
 const general=actorStats(a).resources;
 for(const r of general.slice(0,2))pools.append(append(el('div','pw-slot pw-limited'),el('span','pw-muted',r.label||'资源'),el('b','',(r.value??'?')+'/'+(r.max??'?'))));
 if(a.type==='npc'){const res=a.system?.resources??{};for(const [k,label] of [['legact','传奇动作'],['legres','传奇抗性']])if(res[k])pools.append(stat(label,(res[k].value??'?')+'/'+(res[k].max??'?')));}
 box.append(pools);return box;
}
function combatStrip(){
 const combat=game.combat;if(!combat?.started)return null;
 const strip=el('div','pw-initiative');strip.append(el('span','pw-round','第 '+combat.round+' 轮'));
 for(const c of values(combat.turns??combat.combatants)){
  if(!game.user.isGM&&(c.hidden||c.token?.hidden))continue;
  const b=btn('',()=>{const p=canvas.tokens?.get?.(c.tokenId);if(p&&canUseActor(p.actor,game.user))p.control({releaseOthers:true});},'pw-initiative-person'+(c.id===combat.combatant?.id?' pw-current':''),!canUseActor(c.actor,game.user));
  append(b,image(c.img||c.token?.texture?.src||c.actor?.img,'pw-initiative-img'),el('span','',c.name||'角色'),el('b','',c.initiative??'—'));strip.append(b);
 }
 return strip;
}
async function perform(row,event,manualLinked=false){
 if(row.linked&&!manualLinked){linkedPending=row.id;schedule();return;}
 if(busy)return;
 const subject=actor, key=currentKey;
 if(!subject||!canUseActor(subject,game.user))return;
 if(row.spell&&!row.prepared){warn('此法术未准备；请通过原生人物卡检查仪式或特殊施法资格。');subject.sheet?.render?.(true);return;}
 busy=true;try{if(currentKey!==key)return;await useOwnedItem(subject,row.id,game.user,event);}
 catch(e){warn(e)}finally{busy=false;schedule()}
}
function tile(row,a){
 const cell=el('div','pw-tile pw-'+row.kind);const b=btn('',e=>perform(row,e),'pw-use');
 b.title=row.name+' · '+actionLabel(row)+(row.spell?' · '+(row.level?row.level+'环':'戏法'):'')+(row.uses?' · '+row.uses:'');
 append(b,image(row.item.img,'pw-item-img'),append(el('div','pw-item-info'),el('strong','',row.name),el('span','pw-muted',(row.spell?(row.level?row.level+'环':'戏法')+' · ':'')+actionLabel(row)),row.uses?el('span','pw-muted',row.uses):null,row.spell&&(row.ritual||row.concentration||!row.prepared)?el('span','pw-tags',[row.ritual?'仪式':'',row.concentration?'专注':'',!row.prepared?'未准备':''].filter(Boolean).join(' · ')):null));
 const star=btn(row.pinned?'★':'☆',async()=>{try{await store.update(a,l=>({...l,pinned:toggleId(l.pinned,row.id)}));schedule()}catch(e){warn(e)}},'pw-star'+(row.pinned?' pw-star-on':''));star.title=row.pinned?'取消收藏':'收藏';
 append(cell,b,star);
 if(row.linked)cell.append(el('span','pw-linked-mark','附加'));
 if(editing){const link=btn(row.linked?'取消附加':'标记附加',async()=>{try{await store.update(a,l=>({...l,attackLinked:toggleId(l.attackLinked,row.id)}));schedule()}catch(e){warn(e)}},'pw-link-edit');link.title='仅改变显示分类，不改变行动消耗或自动化规则';cell.append(link);}
 if(editing&&row.pinned){cell.draggable=true;cell.ondragstart=e=>e.dataTransfer.setData('text/plain',row.id);cell.ondragover=e=>e.preventDefault();cell.ondrop=async e=>{e.preventDefault();const id=e.dataTransfer.getData('text/plain');try{await store.update(a,l=>({...l,order:reorder([...new Set([...l.order,...l.pinned])],id,row.id)}));schedule()}catch(e){warn(e)}};}
 return cell;
}
function filters(a,rows){
 const bar=el('div','pw-filters');
 for(const [k,label] of [['all','全部'],...(mode==='type'?[['Weapons','武器'],['Spells','法术'],['Features','能力'],['Items','物品']]:[['action','动作'],['bonus','附赠动作'],['reaction','反应'],['none','无动作'],['special','特殊'],['other','其他']]),['linked','攻击附加']])bar.append(chip(label,()=>selectTab(k),tab===k));
 bar.append(btn(mode==='type'?'按能力类型 ↔':'按行动经济 ↔',()=>{mode=mode==='type'?'economy':'type';tab='all';schedule()},'pw-mode'));
 bar.append(btn(library?'收起能力库':'完整能力库 · '+rows.length,()=>{library=!library;editing=false;schedule()},'pw-emphasis'));
 bar.append(btn(editing?'完成编辑':'编辑收藏 / 附加',()=>{editing=!editing;schedule()},'pw-small'));
 const input=el('input','pw-search');input.type='search';input.placeholder='搜索名称';input.value=search;input.setAttribute('aria-label','搜索能力');input.oninput=()=>{search=input.value;library=true;schedule()};bar.append(input);return bar;
}
function spellFilters(a){
 const wrap=el('div','pw-spell-filters');
 const levels=Array.from({length:10},(_,i)=>[String(i),i?i+'环':'戏法']);
 wrap.append(opts('环位',[['all','全部'],...levels],level,v=>level=v));
 wrap.append(opts('准备状态',[['ready','可用 / 已准备'],['all','全部法术'],['unprepared','未准备']],prepared,v=>prepared=v));
 wrap.append(chip('仪式',()=>{ritual=!ritual;schedule()},ritual),chip('专注',()=>{concentration=!concentration;schedule()},concentration));
 return wrap;
}
function render(){
 if(!active||game.system?.id!=='dnd5e'||!canvas?.ready||game.modules.get('bg3-video-hud')?.active){clear();return;}
 const selected=values(canvas.tokens?.controlled), next=selectActor(selected,game.user,true);
 if(!next){clear();return;}
 const nextToken=selected.find(t=>t.actor===next)??null;
 const key=next.uuid+(nextToken?.id??'');if(key!==currentKey){resetFilters();currentKey=key;}
 actor=next;token=nextToken;
 if(!root)create();
 const oldInput=document.activeElement?.classList?.contains('pw-search')?document.activeElement:null;
 const cursor=oldInput?.selectionStart, previousList=dock.querySelector('.pw-grid')?.scrollTop??0;
 dock.replaceChildren();
 const initiative=combatStrip();if(initiative)dock.append(initiative);
 const head=el('div','pw-head');head.append(statusPanel(actor,token),resources(actor));
 const buttons=el('div','pw-controls');
 append(buttons,btn('人物卡 ↗',openNative),btn('属性 / 检定',openNative),btn('资源 / 状态',()=>{statusOpen=!statusOpen;schedule()}),btn('结束回合',async()=>{try{await endTurn(actor,token,game.user,game.combat)}catch(e){warn(e)}},'pw-emphasis',!canEndTurn(actor,token,game.user,game.combat)),btn('收起',()=>{active=false;clear()},'pw-small'));
 head.append(buttons);dock.append(head);
 const rows=makeRows(actor,store.read(actor));dock.append(filters(actor,rows));
 dock.classList.toggle('pw-expanded',library||editing);
 const isSpells=mode==='type'&&tab==='Spells';if(library&&isSpells)dock.append(spellFilters(actor));
 let filtered=filterRows(rows,{mode,tab,query:search,level:isSpells?level:'all',prepared:isSpells?prepared:'ready',ritual:isSpells&&ritual,concentration:isSpells&&concentration,pinned:!editing&&!library&&tab==='all'&&rows.some(r=>r.pinned)});
 const deck=el('div','pw-grid'+(library?' pw-library':''));deck.setAttribute('aria-label',library?'完整能力库':'常用能力');
 if(!library&&!editing&&tab==='all'&&!rows.some(r=>r.pinned))filtered=filtered.slice(0,12);
 for(const r of filtered)deck.append(tile(r,actor));
 if(!filtered.length)deck.append(el('div','pw-empty-message','没有匹配项目。可切换完整能力库、准备状态或搜索。'));
 dock.append(deck);deck.scrollTop=previousList;
 if(linkedPending){const row=rows.find(r=>r.id===linkedPending);if(row){const p=el('div','pw-link-popup');append(p,el('strong','',row.name+' · 攻击附加'),el('p','pw-muted','请确认已满足触发条件，且原生系统或自动化模组未结算此能力。Demo 不会自动修改上一笔攻击、伤害或动作次数。'),btn('手动调用原生活动',e=>{linkedPending=null;perform(row,e,true);schedule()},'pw-emphasis'),btn('取消',()=>{linkedPending=null;schedule()}));dock.append(p)}else linkedPending=null;}
 if(statusOpen){const p=el('div','pw-detail');p.append(el('strong','',''));p.lastChild.textContent='角色资源、状态与休息';
  for(const r of rows.filter(x=>x.uses))p.append(stat(r.name,r.uses));
  for(const r of actorStats(actor).resources)p.append(stat(r.label||'资源',(r.value??'?')+'/'+(r.max??'?')));
  for(const e of portraitConditions(actor,token))p.append(el('span','pw-condition-text',e.name));
  const traits=actor.system?.traits??{};for(const [k,label] of [['dr','抗性'],['di','免疫'],['dv','易伤'],['ci','状态免疫']])if(traits[k])p.append(stat(label,[...values(traits[k].value),traits[k].custom].filter(Boolean).map(x=>globalThis.CONFIG?.DND5E?.damageTypes?.[x]?.label??x).join('、')||'无'));
  p.append(btn('短休',()=>restActor(actor,'short',game.user).catch(warn)),btn('长休',()=>restActor(actor,'long',game.user).catch(warn)),btn('关闭',()=>{statusOpen=false;schedule()}));dock.append(p);}
 if(oldInput){const input=dock.querySelector('.pw-search');input?.focus();try{input?.setSelectionRange(cursor,cursor)}catch{}}
 fit();
}
function toggle(){active=!active;if(active&&game.modules.get('bg3-video-hud')?.active){warn('请在测试世界手动关闭 BG3 视频界面，避免两个 HUD 重叠。');return;}schedule();}
function autoSelect(){if(game.user.isGM||values(canvas.tokens?.controlled).length)return;const ch=game.user.character;if(!canUseActor(ch,game.user))return;const owned=values(canvas.tokens?.placeables).filter(t=>t.visible&&t.actor?.id===ch.id&&canUseActor(t.actor,game.user));if(owned.length===1)owned[0].control({releaseOthers:true});}
Hooks.once('init',()=>game.keybindings.register(ID,'toggle',{name:'战术工作台 · 显示/隐藏',editable:[{key:'KeyW',modifiers:['Alt']}],onDown:()=>{toggle();return true}}));
Hooks.once('ready',()=>{store=new LayoutStore(game.user);game.modules.get(ID).api={toggle,refresh:schedule};if(game.modules.get('bg3-video-hud')?.active)warn('检测到 BG3 视频界面。Demo 不自动修改模组状态，请在测试世界只启用一个。');else{autoSelect();schedule()}});
Hooks.on('canvasReady',()=>{if(store){autoSelect();schedule()}});
Hooks.on('canvasTearDown',()=>clear());
for(const event of ['controlToken','updateToken','deleteToken','updateActor','deleteActor','createItem','updateItem','deleteItem','createActiveEffect','updateActiveEffect','deleteActiveEffect','updateCombat','createCombat','deleteCombat','updateUser'])Hooks.on(event,()=>{if(store)schedule()});
Hooks.on('dnd5e.postUseActivity',(activity,config,results)=>{ledger.observe(activity,config,results,game.user,game.combat);if(store)schedule()});
window.addEventListener('resize',fit);window.addEventListener('beforeunload',clear);
