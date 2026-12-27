import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatConditionDuration as format } from '../scripts/condition-duration.js';
const fixtures = [
 ['rounds', {units:'rounds',remaining:3,label:'3 Rounds'}, '剩余 3 轮'],
 ['turns', {units:'turns',remaining:2,label:'2 Turns'}, '剩余 2 回合'],
 ['zero turns, no inferred expiration', {units:'turns',remaining:0,label:'0 Turns'}, '剩余 0 回合'],
 ['zero rounds, no inferred expiration', {units:'rounds',remaining:0,label:'0 Rounds'}, '剩余 0 轮'],
 ['negative but native not expired', {units:'rounds',remaining:-1,expired:false,label:'1 Round Ago'}, '已超时'],
 ['authoritative expired flag', {units:'turns',remaining:0,expired:true}, '已过期'],
 ['native time label', {units:'seconds',remaining:59,label:'59 秒'}, '59 秒'],
 ['indefinite', {units:'rounds',remaining:Infinity,label:'无'}, '无'],
 ['unknown unit', {units:'custom',remaining:2,label:'原生标签'}, '原生标签'],
 ['missing duration', undefined, undefined]
];
for(const [name,fixture,expected] of fixtures) test(name,()=>{if(fixture)Object.freeze(fixture); assert.equal(format(fixture),expected)});
test('never reads deprecated type',()=>{const fixture=Object.freeze({units:'turns',remaining:2,get type(){throw Error('deprecated getter was read')}}); assert.equal(format(fixture),'剩余 2 回合')});