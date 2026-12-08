import { getBotMove } from '../Bot.js';
import assert from 'node:assert/strict';
const c=(s,r)=>({id:s+r,suit:s,rank:r});
// leading: normally plays lowest (3H); with 3H avoided plays next lowest
const hand=[c('H',3),c('D',7),c('S',9)];
assert.equal(getBotMove(hand,{plays:[]},false,false).id,'H3');
assert.equal(getBotMove(hand,{plays:[]},false,false,new Set(['H3'])).id,'D7');
// forced: only card is avoided
assert.equal(getBotMove([c('H',3)],{plays:[]},false,false,new Set(['H3'])).id,'H3');
// following: must follow hearts; lead 9H, hand 3H,5H (lower: plays 5H highest-below); avoid 5H -> 3H
const tr={plays:[{playerIdx:0,card:c('H',9)}]};
const h2=[c('H',3),c('H',5),c('S',14)];
assert.equal(getBotMove(h2,tr,false,false,new Set(),h2.slice(0,2)).id,'H5');
assert.equal(getBotMove(h2,tr,false,false,new Set(['H5']),h2.slice(0,2)).id,'H3');
// legal restriction respected: avoid both hearts -> still a heart (legal), not the spade
assert.equal(getBotMove(h2,tr,false,false,new Set(['H3','H5']),h2.slice(0,2)).suit,'H');
console.log('All passed');
