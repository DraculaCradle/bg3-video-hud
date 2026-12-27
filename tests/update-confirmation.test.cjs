const test=require("node:test"),assert=require("node:assert/strict");
const {updateNumber,updateUses,updateSpellSlots}=require("../scripts/native.mjs");
async function update(){return (await this.constructor.updateDocuments())[0]}
async function updateActivity(){return this.update()}
globalThis.game={user:{isGM:true}};
for(const mode of ['item','activity','resource','hp','spell'])test('veto must not return success: '+mode,async()=>{
 let calls=0;const doc={constructor:{async updateDocuments(){calls++;return []}},update};
 const pool={max:3,value:0,label:'mock'};
 const activities=[{id:'a',uses:pool}];activities.has=id=>id==='a';
 const item={...doc,id:'i',system:{uses:pool,activities},type:'feat',updateActivity};
 const actor={...doc,isOwner:true,id:'actor',items:[item],system:{resources:{primary:pool},attributes:{hp:pool},spells:{spell1:pool}}};
 const ref={item:{id:'i'},activity:{id:'i',activityId:'a'},resource:{resource:'primary'}}[mode];
 const result=await (ref?updateUses(actor,ref,3):mode==='hp'?updateNumber(actor,'hp',3):updateSpellSlots(actor,'spell1',0,3));
 assert.equal(calls,1);assert.equal(pool.value,0);assert.equal(result,false,'vetoed update incorrectly reported successful');
});
for(const mode of ['success','player','throw','null','empty','wrong','stale'])test('GM resource '+mode,async()=>{
 globalThis.game={user:{isGM:mode!=='player'}};
 let writes=0;const pool={max:3,value:0,label:'mock'};
 const actor={isOwner:true,id:'actor',items:[],system:{resources:{primary:pool}},async update(v){
 writes++;if(mode==='throw')throw Error('blocked');
 if(mode==='success')pool.value=v['system.resources.primary.value'];
 return ({null:null,empty:undefined,wrong:{},success:this,stale:this})[mode]}};
 const result=updateUses(actor,{resource:'primary'},3);
 if(mode==='throw')await assert.rejects(result,/blocked/);else assert.equal(await result,mode==='success');
 assert.equal(pool.value,mode==='success'?3:0);assert.equal(writes,mode==='player'?0:1);
});
