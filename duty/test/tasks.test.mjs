// SPDX-FileCopyrightText: 2026 object not found
// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,unlinkSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'
import {nextTime,wall,period} from '../periods.mjs'
import {scheduler} from '../reminders.mjs'
import {suggest} from '../shared/planner.ts'

const site={id:1,zone:'Asia/Shanghai'}
const rule={...suggest('每天8点提醒我核查温度'),zone:site.zone}
const at=iso=>Date.parse(iso+'+08:00')
test('每月 31 日和闰年',()=>{
 for(const year of [2027,2028]){
  const plan={...rule,freq:'monthly',monthday:31}
  const due=nextTime(plan,at(year+'-01-31T08:00'))
  assert.equal(wall(due,site.zone),year+'-02-'+(year===2028?'29':'28')+' 08:00')
  assert.equal(wall(nextTime(plan,due),site.zone),year+'-03-31 08:00')
 }
})
test('跨年完整周与完整月',()=>{
 const start=at('2027-01-04T08:00')
 const prev=freq=>period({...rule,basis:'calendar',freq},start,'2026-08-21')
 assert.equal(prev('monthly').days.length,31)
 assert.equal(prev('weekly').start,'2026-12-28')
 assert.equal(prev('weekly').end,'2027-01-03')
 assert.equal(prev('daily').start,'2027-01-03')
})
test('自然语言解析',()=>{
 for(const [q,freq,time,ch] of [['每周一早八点发周报','weekly','08:00','app'],['每月31号晚上九点半邮箱月报','monthly','21:30','email'],['每日7:45微信提醒我巡检','daily','07:45','wechat'],['每周日17点用QQ发周报','weekly','17:00','qq']]){
  const v=suggest(q)
  assert.deepEqual([v.freq,v.time,v.channel],[freq,time,ch])
 }
 assert.equal(suggest('每天25:00发日报').time,'')
})
function mock(t,makeService=scheduler){
 const file=fileURLToPath(new URL('../output/task-test-'+randomUUID()+'.json',import.meta.url))
 let clock=at('2026-12-28T06:30')
 const opts={file,session:randomUUID(),now:()=>clock,get:async key=>key==='me'?{demo:true,role:'operator'}:[site],snapshot:async()=>{throw Error()}}
 const make=()=>makeService(opts)
 const service=make()
 t.after(()=>{try{unlinkSync(file)}catch{}})
 const body=(op,extra={})=>({op,rev:service.read(1).rev,session:opts.session,confirmed:true,form:rule,...extra})
 return {make,service,body,file,move:d=>clock=at(d)}
}
test('按时执行、去重、重启补一次、站点隔离',async t=>{
 const {body,service,move,make}=mock(t)
 await service.change(site,body('add'))
 await service.tick()
 assert.equal(service.read(1).items.length,0)
 move('2026-12-28T08:00')
 await Promise.all([service.tick(),service.tick(),service.tick()])
 assert.equal(service.read(1).items.length,1)
 const replay=make()
 move('2026-12-31T09:30')
 await replay.tick();await replay.tick()
 assert.equal(replay.read(1).items.length,2)
 assert.equal(wall(replay.read(1).list[0].next,site.zone),'2027-01-01 08:00')
 assert.equal(replay.read(2).items.length,0)
})
test('旧版本与无确认不写入，暂停不执行',async t=>{
 const {service,body,move}=mock(t)
 const request=body('add')
 await assert.rejects(service.change(site,{...request,confirmed:false}))
 const r=await service.change(site,request)
 await assert.rejects(service.change(site,request),e=>e.status===409)
 await assert.rejects(service.change(site,body('add')))
 const id=r.list[0].id
 await service.change(site,body('toggle',{id}))
 move('2026-12-30T09:00')
 await service.tick()
 assert.equal(service.read(1).items.length,0)
 await service.change(site,body('remove',{id}))
 assert.equal(service.read(1).list.length,0)
})
test('联系地址不写文件和响应，重启失效，试跑只进收件箱',async t=>{
 const {service,body,file,make}=mock(t)
 const contact='test@example.invalid'
 const request=body('add',{form:{...rule,channel:'email'},contact})
 const r=await service.change(site,request)
 assert.equal(JSON.stringify(r).includes(contact),false)
 assert.equal(readFileSync(file,'utf8').includes(contact),false)
 assert.equal(r.list[0].ready,true)
 assert.equal(make().read(1).list[0].ready,false)
 const tested=await service.change(site,body('run',{id:r.list[0].id}))
 assert.equal(tested.items[0].manual,true)
 assert.equal(tested.list[0].next,r.list[0].next)
})
test('数据不可用时保留失败回执',async t=>{
 const {service,body,move}=mock(t)
 await service.change(site,body('add',{form:{...rule,kind:'summary'}}))
 move('2026-12-28T08:10')
 await service.tick()
 assert.equal(service.read(1).items[0].failed,true)
})
test('仅已授权的定时任务可交给网关，试跑不转交',async t=>{
 const keys=['ONF_DUTY_RELAY_PORT','ONF_DUTY_RELAY_TOKEN']
 const saved=keys.map(k=>process.env[k])
 t.after(()=>keys.forEach((k,i)=>{if(saved[i]===undefined)delete process.env[k];else process.env[k]=saved[i]}))
 process.env[keys[0]]='9989'
 process.env[keys[1]]=randomUUID()
 let resultState='pending'
 const captured=t.mock.method(globalThis,'fetch',async()=>({ok:true,json:async()=>({challenge:'challenge',verified:true,status:resultState})}))
 const {scheduler:local}=await import('../reminders.mjs?simulated')
 const {service,body,move}=mock(t,local)
 const form={...rule,channel:'email'}
 const contact='test@example.invalid'
 await assert.rejects(service.change(site,body('add',{form,contact,allow:true})))
 const result=await service.change(site,body('add',{form,contact,allow:false}))
 const id=result.list[0].id
 await service.change(site,body('bind',{id}))
 await service.change(site,body('verify',{id,code:'simulation'}))
 await service.change(site,body('edit',{id,form,contact,allow:true}))
 captured.mock.resetCalls()
 await service.change(site,body('add',{form:{...form,title:'仅应用内'},contact,allow:false}))
 await service.change(site,body('run',{id:result.list[0].id}))
 assert.equal(captured.mock.callCount(),0)
 move('2026-12-28T08:00')
 await service.tick()
 assert.equal(captured.mock.callCount(),1)
 const [url,request]=captured.mock.calls[0].arguments
 assert.equal(url,'http://127.0.0.1:9989/notify')
 assert.equal(JSON.parse(request.body).recipient,contact)
 const msg=service.read(1).items.find(n=>n.status.includes('网关已接收'))
 assert.ok(msg)
 await assert.rejects(service.change(site,body('retry',{id:msg.id})))
 resultState='rejected'
 await service.change(site,body('receipt',{id:msg.id}))
 resultState='delivered'
 await service.change(site,body('retry',{id:msg.id}))
 assert.equal(service.read(1).items.find(m=>m.id===msg.id).delivery,'delivered')
 assert.equal(captured.mock.calls[2].arguments[1].headers['Idempotency-Key'],msg.id)
 await assert.rejects(service.change(site,body('retry',{id:msg.id})))
 await service.change(site,body('revoke',{id}))
 assert.equal(service.read(1).list.find(r=>r.id===id).ready,false)
})
test('个人可见、独立已读、团队知悉和失效的旧修改',async t=>{
 const {service,body,move}=mock(t)
 const r=await service.change(site,body('add',{form:{...rule,recipient:'a'}}))
 const id=r.list[0].id
 move('2026-12-28T08:00');await service.tick()
 const mid=service.read(1,'a').items[0].id
 assert.equal(service.read(1,'desk').items.length,0,'创建人不收其他人的私人提醒')
 assert.equal(service.read(1,'b').items.length,0)
 await assert.rejects(service.change(site,body('read',{id:mid}),'b'))
 await assert.rejects(service.change(site,body('remove',{id}),'a'))
 const old=body('toggle',{id})
 await service.change(site,body('read',{id:mid}),'a')
 await assert.rejects(service.change(site,old))
 assert.equal(service.read(1,'a').items[0].unread,false)
 const all=await service.change(site,body('add',{form:{...rule,title:'团队交接',recipient:'all'}}))
 assert.equal(all.list[0].recipient,'all')
 move('2026-12-29T08:00');await service.tick()
 const team=service.read(1,'desk')
 const shared=team.items[0].id
 await service.change(site,body('read',{id:shared}),'a')
 assert.equal(service.read(1,'desk').items[0].unread,true)
 await service.change(site,body('ack',{id:shared}),'a')
 assert.deepEqual(service.read(1,'desk').items[0].ackBy,['a'])
})
