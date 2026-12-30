// SPDX-FileCopyrightText: 2026 object not found
// SPDX-License-Identifier: MIT
import {wall,period} from './shared/planner.ts'
export {wall,period,moveDay,nextTime} from './shared/planner.ts'
export async function report(rule,at,get,snapshot){
 if(rule.kind==='reminder')return rule.note||rule.title
 const s=await snapshot(rule.site,new URLSearchParams())
 const {start,end,days}=period(rule,at,s.baseDay)
 const lines=[(rule.basis==='calendar'?'上个完整周期':'截至演示回放日')+' · '+start+(start===end?'':' 至 '+end)]
 const has=k=>rule.topics.includes(k)
 const within=d=>d>=start&&d<=end
 if(has('alarms')){
  const list=s.alerts.filter(a=>within(wall(a.openedMs,rule.zone).slice(0,10)))
  lines.push('告警 · '+(list.length?'期间触发 '+list.length+' 条':'该期间未查到告警记录，不能据此判断运行正常')+'，目前仍待确认 '+list.filter(a=>!a.ackMs).length+' 条。'+(s.total>s.alerts.length?'仅统计最近 '+s.alerts.length+' 条。':'')+'本站当前未恢复 '+s.active+' 条。')
 }
 const base='stations/'+rule.site+'/'
 if(has('quality')||has('market')){
  let points=0,coverage=0,full=0,sum=0,bills=0,drafts=0
  for(let i=0;i<days.length;i+=3){
   await Promise.all(days.slice(i,i+3).map(async d=>{
    const day=await get(base+'market/'+d)
    const startMs=day.startMs
    if(day.latest?.settlement){sum+=day.latest.settlement.amount;bills++}
    else if(day.latest)drafts++
    if(!s.ess||!has('quality'))return
    const rows=await get(base+'telemetry?'+new URLSearchParams({deviceCode:s.ess,from:startMs,to:startMs+86400000,limit:97}))
    const count=new Set(rows.filter(r=>Number.isFinite(r.powerKw)&&r.ts>=startMs&&r.ts<startMs+86400000&&(r.ts-startMs)%900000===0).map(r=>r.ts)).size
    if(count)coverage++
    if(count===96)full++
    points+=count
   }))
  }
  if(has('quality'))lines.splice(1,0,!s.ess?'采样 · 未找到储能总表。':'采样 · '+s.ess+' 有读数 '+coverage+'/'+days.length+' 天，完整 '+full+' 天。有效 '+points+'/'+(96*days.length)+' 点。'+(coverage<days.length?'缺少数据的日期未按零值计算。':''))
  if(has('market'))lines.push('交易 · '+(bills?bills+' 天已模拟结算，合计 '+sum.toFixed(2)+' 元。':'无已结算账单。')+(drafts?drafts+' 天有申报待结算。':''))
 }
 if(has('patrol')){
  const entries=s.book.entries.filter(e=>within(e.day))
  lines.splice(1,0,'协作档案从 '+wall(s.book.since||at,rule.zone)+' 开始保存。建档前历史不全，以下仅含已归档记录。')
  if(!entries.length)lines.push('核查 · 本周期未查到归档，无法推断实际任务数量。')
  else
  lines.push('核查 · 按核查日期统计，派发 '+entries.filter(e=>e.type==='dispatch').length+'，回传 '+entries.filter(e=>e.type==='check').length+'，复核 '+entries.filter(e=>e.type==='close').length+'，标记跟进 '+entries.filter(e=>e.result==='follow').length+'。')
 }
 if(!s.devices?.length)lines.splice(1,0,'尚未登记设备，请先接入设备。')
 if(rule.note)lines.push('附言 · '+rule.note)
 return lines.join('\n')
}
