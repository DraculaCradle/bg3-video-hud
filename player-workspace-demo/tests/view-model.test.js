import test from 'node:test';
import assert from 'node:assert/strict';
import { hpView, hpText, filterRows, makeRows } from '../scripts/view-model.js';
test('temporary HP stays separate from normal health',()=>{
 const h=hpView({system:{attributes:{hp:{value:92,max:106,temp:18}}}});
 assert.equal(h.current,92);assert.equal(h.temp,18);assert.equal(h.max,106);assert.equal(hpText(h),'92 / 106 · 临时 18');
});
test('zero HP with temp HP is not shown as healed',()=>assert.equal(hpView({system:{attributes:{hp:{value:0,max:40,temp:8}}}}).percent,0));
test('large spell library, filters and independent action modes',()=>{
 const rows=Array.from({length:120},(_,i)=>({name:'法术'+i,spell:true,level:i%10,group:'Spells',prepared:i%2===0,types:[i%3?'action':'bonus'],ritual:i%5===0,concentration:i%7===0,pinned:i%4===0}));
 assert.equal(filterRows(rows,{tab:'Spells',prepared:'all'}).length,120);
 assert.equal(filterRows(rows,{tab:'Spells',level:'8',prepared:'ready'}).length,12);
 assert.equal(filterRows(rows,{mode:'economy',tab:'bonus',prepared:'all'}).length,40);
 assert.ok(filterRows(rows,{tab:'Spells',prepared:'all',ritual:true,concentration:true}).every(r=>r.ritual&&r.concentration));
 assert.equal(filterRows(rows,{query:'法术119',prepared:'all'}).length,1);
});
test('owned actor item groups use real documents',()=>{
 const a={items:[{id:'a',name:'法术',type:'spell',system:{level:0,activities:[],properties:new Set(['ritual'])}},{id:'b',name:'隐藏',type:'spell',isHidden:true,system:{}}]};
 assert.deepEqual(makeRows(a,{pinned:['a']}).map(r=>[r.id,r.pinned,r.ritual]),[['a',true,true]]);
});

test('action cost and attack-linked timing are independent classifications',()=>{
 const rows=[{name:'偷袭',types:['none'],group:'Features',linked:true,spell:false},{name:'反击',types:['reaction'],group:'Features',linked:true,spell:false},{name:'未知',types:[],group:'Features',spell:false}];
 assert.deepEqual(filterRows(rows,{mode:'economy',tab:'none'}).map(r=>r.name),['偷袭']);
 assert.deepEqual(filterRows(rows,{mode:'type',tab:'linked'}).map(r=>r.name),['偷袭','反击']);
 assert.deepEqual(filterRows(rows,{mode:'economy',tab:'other'}).map(r=>r.name),['未知']);
});
