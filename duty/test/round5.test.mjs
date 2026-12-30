// SPDX-FileCopyrightText: 2026 object not found
// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {journal} from '../journal.mjs'
import {scheduler} from '../reminders.mjs'
import {mask,planProblem,estimate,nextTime,wall,period,inquiry,acknowledgement,splitPlans,untilDue,plans,dateChoices,scheduleLookup} from '../shared/planner.ts'
import {timePoints,energyRange,questionDay,requiresReason,samplingWindow,requestedMetrics,taskConflict} from '../shared/duty.ts'

import {intent} from '../shared/analysis.ts'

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
test('设备编号与采样日期分开，跨设备追问能识别原时刻',()=>{
 assert.equal(questionDay('PV-01 8月20日 15:00','2026-08-21'),'2026-08-20')
 assert.equal(questionDay('ESS-01 15:00','2026-08-21'),'')
 assert.ok(samplingWindow('那时候光伏呢'))
 assert.deepEqual(requestedMetrics('温度和 SOC 同时看'),['temperatureC','soc'])
 assert.equal(intent('今天有哪些任务没做完').screen,'brief')
})
test('发电量按左闭右开区间统计，起止不完整则询问',()=>{
 const q='下午三点到五点发电量'
 assert.deepEqual(energyRange(q,timePoints(q).points),{first:60,end:68})
 assert.ok(energyRange('下午发电量',[]).issue)
 assert.ok(energyRange('17:00 至 15:00',[68,60]).issue)
})
test('全角和带空格的联系方式不进入团队记录',t=>{
 for(const text of ['１９９００００１２３４','199 0000 1234','ｕｓｅｒ＠ｅｘａｍｐｌｅ．ｏｒｇ'])assert.match(mask(text),/已遮盖/)
 assert.equal(isolated(t).post('dispatch',{text:'联系 １９９００００１２３４'}),400)
})
test('单次完整日期和半小时口语都不会变为每日循环',()=>{
 for(const [q,at] of [['2027年1月5日9点提醒我','2027-01-05 09:00'],['一个半小时后提醒我','2026-12-30 15:30'],['半小时后提醒我','2026-12-30 14:30']]){
  const rule={...parse(q),zone}
  assert.equal(rule.freq,'once')
  const time=nextTime(rule,base)
  assert.equal(wall(time,zone),at)
  assert.equal(nextTime(rule,time),null)
 }
})
test('排除结算保留其他项，上周与上月按站点日历取值',()=>{
 const rule=parse('每月1日09:00汇总上个月，不含结算')
 assert.deepEqual(rule.topics,['alarms','quality','patrol'])
 assert.equal(period({...rule,zone},base,'2026-08-21').start,'2026-11-01')
 const week=period({...parse('周一汇总上一周'),zone},base,'2026-08-21')
 assert.equal(week.start,'2026-12-21')
 assert.equal(week.end,'2026-12-27')
})
test('工作日与周末分别核对，指定两人时分别生成草稿',()=>{
 const q='工作日8点，周末10点提醒我交班'
 assert.ok(planProblem(q))
 const [a,b]=splitPlans(q).map(s=>parse(s))
 assert.deepEqual([a.time,a.weekday,...a.moreDays],['08:00',1,2,3,4,5])
 assert.deepEqual([b.time,b.weekday,...b.moreDays],['10:00',6,7])
 assert.ok(plans('每个周末9点'))
 assert.equal(parse('每个周末9点').freq,'weekly')
 assert.deepEqual(splitPlans('每天8点提醒巡站 A 和巡站 B 交班').map(s=>parse(s).recipient),['a','b'])
})
test('连续七天只执行七次，跨年自动停止',()=>{
 const rule={...parse('从明天起连续七天每天8点提醒我'),zone}
 assert.equal(rule.startDate,'2026-12-31')
 assert.equal(rule.stopDate,'2027-01-06')
 let time=base
 for(let i=0;i<7;i++){time=nextTime(rule,time);assert.ok(time)}
 assert.equal(nextTime(rule,time),null)
})
test('数据条件、隔周和特殊工作日不套用普通周期，查询不建单',()=>{
 for(const q of ['告警超过三条才提醒我','隔周周一9点提醒我','每月最后一个工作日8点汇总','每两周一次提醒'])assert.ok(planProblem(q))
 assert.ok(inquiry('今天有哪些提醒'))
 assert.ok(scheduleLookup('下次日报什么时候执行'))
 const dates=q=>dateChoices(q,zone,base).map(x=>parse(x)).map(r=>[r.freq,r.atDate,r.time])
 assert.deepEqual(dates('每个月最后一个工作日17:00发送月报'),[['once','2026-12-31','17:00'],['once','2027-01-29','17:00']])
 assert.deepEqual(dates('每2周的周一早8点做周报'),[['once','2027-01-04','08:00'],['once','2027-01-18','08:00']])
 assert.deepEqual(dates('每个月最后一个工作日告警超过三条提醒我'),[])
})
test('临期时长兼容时间字符串，测试、预览和定时推送分开',()=>{
 assert.match(untilDue({deadline:new Date(base+61000).toISOString(),at:base}),/2 分钟/)
 assert.equal(untilDue({deadline:'未知',at:base}),'')
 assert.equal(acknowledgement({manual:true}),'本人预览')
 assert.match(acknowledgement({owner:'desk',sample:true,manual:true}),/控制台.*测试/)
 assert.equal(acknowledgement({manual:false}),'定时送达')
})
test('复测读数为零仍需要依据，默认说明不能直接结单',t=>{
 const {post,j}=isolated(t)
 assert.equal(post('dispatch'),200)
 assert.equal(post('check',{},'a'),200)
 assert.equal(post('return',{retest:true}),200)
 assert.equal(post('check',{measuredAt:new Date().toISOString(),reading:0},'a'),200)
 assert.ok(requiresReason(j.state(1).tasks[0]))
 assert.equal(post('close',{text:'已阅读巡站回执'}),400)
 assert.equal(post('close',{text:'已核对测量日期与仪表记录，原时刻记录无误。'}),200)
})
test('冲突给出单号与新负责人或终态',()=>{
 assert.match(taskConflict({id:4,stage:'open',assigned:'b'}),/#4.*巡站 B/)
 assert.match(taskConflict({id:4,stage:'cancelled'}),/#4.*已撤回/)
})
