// SPDX-FileCopyrightText: 2026 object not found
// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {journal} from '../journal.mjs'
import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'
import {unlinkSync} from 'node:fs'

function fixture(t){
 const file=fileURLToPath(new URL('../output/journal-'+randomUUID()+'.json',import.meta.url))
 const session=randomUUID()
 const data={id:1,role:'operator',signature:'demo',start:0,day:'2026-08-21',code:'ESS-01',alerts:[],rows:[{ts:900000,powerKw:0}]}
 const manager=journal(file,session)
 const state=()=>manager.state(1)
 const send=(type,extra={},profile='desk')=>manager.change(data,{
  id:1,session,signature:data.signature,confirmed:true,revision:state().rev,
  source:profile==='desk'?'console':'mobile',type,taskId:1,code:data.code,
  metric:'powerKw',point:1,value:0,assigned:'a',day:data.day,text:'演示',...extra
 },profile)[0]
 t.after(()=>{try{unlinkSync(file)}catch{}})
 return {file,state,send}
}
test('旧页面、重复派发、错时点、错读数、错接收人均被拦截',t=>{
 const {send,state}=fixture(t)
 assert.equal(send('dispatch'),200)
 assert.equal(send('dispatch',{revision:0}),409)
 assert.equal(send('dispatch'),409)
 for(const patch of [{point:5},{value:null},{metric:'soc'},{signature:'old'},{taskId:2}])
  assert.equal(send('check',{result:'match',...patch},'a'),409)
 assert.equal(send('check',{result:'match'},'b'),409)
 assert.equal(send('reassign',{assigned:'b'}),200)
 assert.equal(send('check',{result:'match'},'a'),409)
 assert.equal(send('check',{result:'match'},'b'),200)
 assert.equal(send('return'),200)
 assert.equal(send('cancel'),409)
 assert.equal(send('check',{result:'match'},'b'),200)
 assert.equal(send('close'),200)
 assert.equal(state().entries.filter(e=>e.type==='check').length,2)
})
test('跟进需负责人和期限，重启保留全部事件和解决依据',t=>{
 const {send,state,file}=fixture(t)
 assert.equal(send('dispatch'),200)
 assert.equal(send('check',{result:'follow'},'a'),200)
 assert.equal(send('close'),400)
 assert.equal(send('close',{owner:'A',due:new Date(Date.now()+86400000).toISOString()}),200)
 assert.equal(state().tasks[0].stage,'follow')
 assert.equal(send('resolve',{text:' '}),400)
 assert.equal(send('resolve',{text:'复测正常'}),200)
 for(let i=0;i<32;i++)assert.equal(send('handover'),200)
 const restored=journal(file,randomUUID())
 assert.equal(restored.state(1).entries.length,36)
 assert.equal(restored.state(1).tasks[0].closing.text,'复测正常')
 assert.equal(restored.state(2).entries.length,0)
})
