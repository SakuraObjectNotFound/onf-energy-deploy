// SPDX-FileCopyrightText: 2026 object not found
// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {unlinkSync} from 'node:fs'
import {estimate,mask,sensitive,nextTime,period,wall} from '../shared/planner.ts'
import {scheduler} from '../reminders.mjs'
import {report} from '../periods.mjs'
import {journal} from '../journal.mjs'
const zone='Asia/Shanghai',site={id:1,zone}
const at=t=>Date.parse(t+':00+08:00')
const base=at('2026-12-30T07:00')
const parse=(q,who='desk',old)=>({...estimate(q,who,zone,base,old),zone})
function make(t,books=new Map()){
 const file=fileURLToPath(new URL('../output/playwright/r3-'+randomUUID()+'.json',import.meta.url))
 const session=randomUUID()
 let now=base
 t.after(()=>{try{unlinkSync(file)}catch{}})
 const makeService=()=>scheduler({file,session,journals:books,now:()=>now,get:async p=>p==='stations'?[site]:{demo:true,role:'operator'}})
 const engine=makeService()
 const send=(op,fields={},who='desk')=>engine.change(site,{op,session,confirmed:true,rev:engine.read(1).rev,...fields},who)
 return {engine,send,file,session,makeService,move(n){now=n}}
}
test('单次、相对延时和不同接收人',()=>{
 const one=parse('明天上午十点提醒我核查温升','a')
 assert.equal(one.freq,'once')
 assert.equal(one.recipient,'a')
 assert.equal(nextTime(one,base),at('2026-12-31T10:00'))
 assert.equal(nextTime(one,at('2026-12-31T10:00')),null)
 assert.equal(nextTime(parse('一个小时后提醒我复测'),base),base+3600000)
 assert.equal(parse('每天早上八点提醒巡站 A 检查仪表').recipient,'a')
 assert.equal(parse('每周五18:00汇总巡站和告警并告诉巡站B').recipient,'b')
})
test('工作日和多个时间逐一计算，不漏晚班',()=>{
 for(const [q,n] of [['每周一到周五18:00提醒我交班',5],['每天8点和20点各提醒我巡检',14]]){
  const plan=parse(q)
  let count=0,due=base
  while((due=nextTime(plan,due))<=base+604800000&&due!==null){count++;assert.ok(count<20)}
  assert.equal(count,n)
 }
})
test('月末识别大小月与闰年，执行日和统计日分开',()=>{
 const plan=parse('每月最后一天17:30发月报')
 for(const [month,day] of [['2027-02','28'],['2028-02','29'],['2027-04','30'],['2027-05','31']])
  assert.equal(wall(nextTime(plan,at(month+'-01T00:00')),zone),month+'-'+day+' 17:30')
 const r=parse('每周一上午八点生成昨天的结算报告')
 assert.deepEqual(period(r,nextTime(r,base),'2026-08-21').days,['2027-01-03'])
})
test('修改时间和对象保留报告主题、任务 ID 与唯一性',async t=>{
 const {send}=make(t)
 const all=parse('每日8点给全站团队发日报')
 const old=(await send('add',{form:all})).list[0]
 const form=parse('把值班日报改为每天9点，只发给巡站 B','desk',old)
 const result=await send('edit',{form,id:old.id})
 assert.equal(result.list.length,1)
 const r=result.list[0]
 assert.deepEqual([r.id,r.time,r.recipient,r.topics],[old.id,'09:00','b',old.topics])
})
test('只有创建者能停止全站规则，退订不影响其他人，恢复默认暂停',async t=>{
 const {engine,send}=make(t)
 const form=parse('每天8点提醒全站团队交班')
 const {id}=(await send('add',{form})).list[0]
 for(const op of ['edit','remove','toggle','run'])await assert.rejects(send(op,{id,form},'b'),e=>e.status===403)
 await send('mute',{id},'b')
 await send('run',{id})
 assert.equal(engine.read(1,'a').items.length,0)
 assert.equal(engine.read(1,'desk').items[0].unread,false)
 await send('sample',{id})
 assert.equal(engine.read(1,'b').items.length,0)
 assert.equal(engine.read(1,'a').items.length,1)
 await send('remove',{id})
 await assert.rejects(send('restore',{id},'a'))
 const saved=await send('restore',{id})
 assert.equal(saved.list[0].enabled,false)
 assert.equal(saved.history[0].op,'restore')
})
test('到点只执行一次，重启和补执行不重复',async t=>{
 const {send,engine,move,makeService}=make(t)
 const form=parse('一个小时后提醒巡站 B 查表')
 await send('add',{form})
 move(base+3600000)
 await engine.tick()
 const restored=makeService()
 move(base+86400000*3)
 await restored.tick()
 assert.equal(restored.read(1,'b').items.length,1)
 assert.equal(restored.read(1,'a').items.length,0)
 assert.equal(restored.read(1,'desk').items.length,0)
 assert.equal(restored.read(1,'desk').list[0].enabled,false)
})
test('到期前、改派、延期、销项同步，不重复通知原人',async t=>{
 const task={id:5,code:'ESS-01',assigned:'a',stage:'follow',due:new Date(base+1800000).toISOString(),lead:15,zone}
 const {engine,move}=make(t,new Map([[1,{tasks:[task]}]]))
 const count=p=>engine.read(1,p).items.length
 await engine.tick();assert.equal(count('a'),0)
 move(base+900000);await engine.tick();await engine.tick();assert.equal(count('a'),1)
 task.assigned='b';task.due=new Date(base+3600000).toISOString()
 move(base+1800000);await engine.tick();assert.equal(count('a'),1);assert.equal(count('b'),0)
 move(base+2700000);await engine.tick();assert.equal(count('b'),1)
 move(base+3600000);await engine.tick();assert.equal(count('b'),2)
 task.stage='closed';task.due=new Date(base+7200000).toISOString()
 move(base+7200000);await engine.tick();assert.equal(count('b'),2)
})
test('联系方式遮盖且服务端拒绝共享记录中的原文',t=>{
 const {session,file}=make(t)
 const j=journal(file,session)
 const content='微信是 WX_Demo_Only，联系 demo@example.invalid'
 assert.ok(sensitive(content))
 assert.ok(!mask(content).includes('Demo_Only'))
 assert.ok(!sensitive(mask(content)))
 assert.equal(mask('ESS-01 2026-08-21 12:00 -446 kW'),'ESS-01 2026-08-21 12:00 -446 kW')
 const data={id:1,role:'operator',signature:'s',code:'ESS-01',day:'2026-08-21'}
 assert.equal(j.change(data,{...data,source:'console',session,revision:0,confirmed:true,type:'handover',text:content},'desk')[0],400)
})
test('空站优先披露覆盖范围，零告警不推断运行正常',async()=>{
 const form=parse('每天8点发日报')
 const r=await report({...form,site:1},base,async()=>({startMs:base}),async()=>({baseDay:'2026-08-21',alerts:[],active:0,total:0,devices:[],book:{entries:[]}}))
 assert.match(r,/未登记设备/)
 assert.match(r,/未查到告警记录/)
 assert.ok(r.indexOf('建档前')<r.indexOf('未查到告警记录'))
})
