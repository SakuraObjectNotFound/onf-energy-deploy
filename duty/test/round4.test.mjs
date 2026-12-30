// SPDX-FileCopyrightText: 2026 object not found
// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {journal} from '../journal.mjs'
import {scheduler} from '../reminders.mjs'
import {mask,planProblem,estimate,nextTime,wall} from '../shared/planner.ts'
import {devicesFor,timePoints,readingError,manualNotes,withNotes,matchesQueue} from '../shared/duty.ts'

const zone='Asia/Shanghai',base=Date.parse('2026-12-30T14:00:00+08:00'),site={zone,id:1}
const parse=(q,old)=>estimate(q,'desk',zone,base,old)
function isolated(t){
 const folder=mkdtempSync(join(tmpdir(),'onf-duty-'))
 t.after(()=>rmSync(folder,{force:true,recursive:true}))
 const j=journal(join(folder,'journal.json'),'test')
 const jobs=scheduler({file:join(folder,'tasks.json'),journals:j.maps,session:'test',now:()=>base})
 const change=(op,opts={},p='desk')=>jobs.change(site,{rev:jobs.read(1,p).rev,session:'test',confirmed:true,op,...opts},p)
 const s={...site,signature:'sample',start:0,code:'ESS-01',day:'2026-08-21',powerKw:1000,role:'operator',rows:[{ts:0,powerKw:3}],alerts:[]}
 const post=(type,more={},p='desk')=>j.change(s,{...s,type,confirmed:true,session:'test',source:p==='desk'?'console':'mobile',revision:j.state(1).rev,taskId:1,assigned:'a',metric:'powerKw',point:0,value:3,text:'核对完成',result:'match',...more},p)[0]
 return {j,jobs,change,post}
}
test('按台账匹配连字符、别名和歧义',()=>{
 const records=['ESS-01','PV-01','TESTABC01'].map(code=>({code,name:'设备'+code}))
 assert.equal(devicesFor('TESTABC01 12:00',records).known[0].code,'TESTABC01')
 assert.equal(devicesFor('查 PV01 的功率',records).known[0].code,'PV-01')
 assert.equal(devicesFor('PV-010',records).unknown,'PV-010')
 assert.equal(devicesFor('PV01',[...records,{code:'PV_01',name:'屋顶'}]).known.length,2)
})
test('时点表达支持并列和中文，拒绝错位时刻',()=>{
 assert.deepEqual(timePoints('12:00 和下午三点半').points,[48,62])
 for(const q of ['12点05分','9:5','25:05'])assert.ok(timePoints(q).issue)
})
test('隐私过滤保留设备号和时间',()=>{
 for(const q of ['回电 010-55556666','(021)5555 6666','手机 138 0000 0000'])assert.notEqual(mask(q),q)
 for(const q of ['PV-01','2026-08-21 15:30','13.456 kW'])assert.equal(mask(q),q)
})
test('核对本周、下周、持续时间和早晚班',()=>{
 assert.equal(parse('下周一早上8点提醒我').atDate,'2027-01-04')
 assert.equal(parse('下周一早上8点提醒我').freq,'once')
 assert.equal(parse('两小时三十分钟后提醒我').time,'16:30')
 assert.deepEqual(parse('每天早晚八点提醒巡站 A 交接').extraTimes,['20:00'])
 assert.equal(parse('每天早晚八点提醒巡站 A 交接').title,'交接')
 const weekend=parse('每周末早7点提醒我')
 assert.deepEqual([weekend.weekday,...weekend.moreDays],[6,7])
 assert.equal(wall(nextTime({...weekend,zone},base),zone),'2027-01-02 07:00')
})
test('提醒先识别冲突，再编辑指定字段',()=>{
 for(const q of ['提醒巡站 C','提醒A和B','邮件和微信','节假日不发','每月第一个周一','每隔2小时','每月15号和月底'])assert.ok(planProblem(q),q)
 for(const title of ['交接','工作日交接'])assert.equal(parse('把工作日交接这个定时任务改为每天9点',{...parse('工作日18点提醒我交接'),title}).freq,'daily')
 const r=parse('把值班日报改成每天09:00、18:00只汇总告警',parse('每天9点发日报'))
 assert.deepEqual(r.topics,['alarms'])
 assert.equal(r.extraTimes[0],'18:00')
})
test('不同工单可并行提交，本单变化后禁止旧回传',t=>{
 const {post}=isolated(t)
 assert.equal(post('dispatch'),200)
 assert.equal(post('dispatch',{point:1,value:null,assigned:'b'}),200)
 assert.equal(post('check',{revision:1,taskVersion:1},'a'),200)
 assert.equal(post('return',{retest:true}),200)
 assert.equal(post('check',{revision:1,taskVersion:1},'a'),409)
 assert.equal(post('check',{},'a'),400)
 const stamp={measuredAt:new Date().toISOString()}
 assert.equal(post('check',{...stamp,reading:99999999},'a'),400)
 assert.ok(readingError('soc',105))
 assert.equal(post('check',{...stamp,reading:4},'a'),200)
 assert.equal(post('close'),200)
})
test('交班按单号重建状态，保留人工补充和各自范围',t=>{
 const {post,j}=isolated(t)
 const text='全站未结核查 1 单\n#1 · ESS-01 · 等待巡站 · 巡站 A · 2026-08-21 00:00 · 巡站回传'
 assert.equal(post('dispatch'),200)
 assert.equal(post('handover',{text}),200)
 assert.equal(post('handover',{text:text.replace('全站','本人')},'a'),200)
 assert.equal(j.state(1).report.profile,'desk')
 assert.equal(j.state(1).reports.a.profile,'a')
 assert.equal(post('check',{},'a'),200)
 const current=text.replace('等待巡站','等待复核')
 assert.equal(post('handover',{text}),409)
 assert.equal(matchesQueue(current+'\n'+text,j.state(1).tasks,true),false)
 assert.equal(withNotes(current,manualNotes(text+'\n请留意天气')),current+'\n人工补充：\n请留意天气')
})
test('同名不同执行时间可以单独恢复为暂停',async t=>{
 const {change}=isolated(t)
 const form=parse('每天九点发日报')
 const id=(await change('add',{form})).list[0].id
 await change('add',{form:{...form,time:'10:00'}})
 await change('remove',{id})
 assert.equal((await change('restore',{id})).list.find(r=>r.id===id).enabled,false)
})
test('跟进移交后旧消息不计未读、不能知悉',async t=>{
 const {jobs,j,change}=isolated(t)
 const job={id:1,code:'ESS-01',stage:'follow',assigned:'a',due:new Date(base+300000).toISOString(),closing:{id:3,at:base}}
 j.state(1).tasks=[job];await jobs.tick()
 const first=jobs.read(1,'a').items[0]
 assert.equal(first.near,true)
 job.assigned='b'
 assert.equal(jobs.read(1,'a').items[0].unread,false)
 await assert.rejects(change('ack',{id:first.id},'a'),e=>e.status===409)
})
