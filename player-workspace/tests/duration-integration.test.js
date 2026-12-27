import test from 'node:test';
import assert from 'node:assert/strict';
import {portraitConditions} from '../scripts/conditions.js';
for(const mode of [{active:false},{disabled:true},{isSuppressed:true},{suppressed:true},{isTemporary:false}])test('skip '+Object.keys(mode)[0],()=>{
const e=Object.freeze({...mode,name:'qa',get duration(){throw Error('forbidden')}});assert.deepEqual(portraitConditions({temporaryEffects:[e]}),[])});
for(const [units,remaining,label] of [['turns',0,'剩余 0 回合'],['rounds',1,'剩余 1 轮'],['turns',-1,'已超时'],['seconds',3,'native']])test(units+remaining,()=>{
const e=Object.freeze({name:'qa',duration:Object.freeze({units,remaining,label:'native',get type(){throw Error('deprecated')}})});
const actor=Object.freeze({temporaryEffects:[e],get effects(){throw Error('fallback')}});
assert.equal(portraitConditions(actor)[0].duration,label)});
