// SPDX-FileCopyrightText: 2026 object not found
// SPDX-License-Identifier: MIT
import {readFileSync,existsSync,writeFileSync,renameSync,mkdirSync} from 'node:fs'
import {mask,wall} from './shared/planner.ts'
import {requiresReason,taskConflict,matchesQueue,readingError,shouldMeasure,taskVersion} from './shared/duty.ts'
import {dirname} from 'node:path'
export function journal(file,session){
 const cache=existsSync(file)?JSON.parse(readFileSync(file,'utf8'),(k,v)=>k==='text'&&typeof v==='string'?mask(v):v):{}
 const maps=new Map(Object.keys(cache).map(key=>[Number(key),{...cache[key],session}]))
 function state(id){
  if(!maps.has(id))maps.set(id,{session,since:Date.now(),rev:0,updates:0,entries:[],tasks:[],report:null})
  return maps.get(id)
 }
 function change(s,body,profile){
  const {id,day,code,role,signature}=s,book=state(id)
  const {type,revision,source,taskId,metric,point,assigned}=body
  const desk=profile==='desk'&&role==='operator'&&source==='console'
  const phone=['a','b'].includes(profile)&&source==='mobile'&&['operator','inspector'].includes(role)
  if(!(desk||phone)||body.confirmed!==true||body.id!==id)return [403,'请核对值班身份与电站。']
  const prior=book.tasks.find(t=>t.id===taskId)
  // 只在本单及采样依据均未变化时容许不同工单并行回传。
  const parallel=type==='check'&&phone&&prior&&revision<book.rev&&Number.isInteger(revision)&&revision>=taskVersion(prior)&&body.taskVersion===taskVersion(prior)
  if(prior&&body.session===session&&revision!==book.rev&&!parallel&&type==='check'&&taskVersion(prior)>revision){
   const when=book.entries.find(e=>e.taskId===prior.id)?.at
   return [409,taskConflict(prior)+(when?' 变更于 '+wall(when,s.zone||'Asia/Shanghai')+'。':'')]
  }
  if(body.session!==session||revision!==book.rev&&!parallel||body.signature!==signature||code!==body.code||day!==body.day)
   return [409,'站点资料或协作记录已变化，请刷新并重新核对。']
  const content=typeof body.text==='string'?body.text.trim():''
  if(mask(content)!==content)return [400,'共享记录含联系方式，请先遮盖。']
  if(!content||content.length>(type==='handover'?40000:1200))return [400,'请核对内容与长度。']
  const entry={id:book.rev+1,site:id,type,source,profile,snapshot:signature,text:content,day,code,at:Date.now()}
  const next={...book,rev:entry.id,entries:[entry,...book.entries],tasks:[...book.tasks]}
  const conflict=[409,'任务、接收人或采样已变化，请重新定位核查单。']
  if(type==='handover'){
   const tasks=book.tasks.filter(t=>!['closed','cancelled'].includes(t.stage)&&(desk||t.assigned===profile))
   if(!matchesQueue(content,tasks,desk))return [409,'交班中的数量、状态或负责人已变化，请核对最新清单。']
   entry.taskIds=tasks.map(t=>t.id)
   next.reports={...book.reports,[profile]:entry}
   if(desk)next.report=entry
  }else if(type==='dispatch'&&desk&&code){
   if(!Number.isInteger(point)||point<0||point>95||!['temperatureC','powerKw','soc','pvKw','gridKw','loadKw'].includes(metric)||!['a','b'].includes(assigned))return [400,'请核对指标、接收人和时点。']
   if(book.tasks.some(t=>!['closed','cancelled'].includes(t.stage)&&t.day===day&&t.code===code&&t.metric===metric&&t.point===point))return [409,'同一时点已有核查单，不能重复派发。']
   const value=s.rows.find(r=>r.ts===s.start+point*900000)?.[metric]??null
   if(body.value!==value)return conflict
   Object.assign(entry,{taskId:entry.id,assignee:assigned,point,metric,value})
   next.tasks.unshift({...entry,metric,point,value,assigned,stage:'open',report:null,owner:'',due:'',alert:s.alerts.find(a=>a.deviceCode===code&&!a.ackMs)?.id??null})
  }else{
   if(!prior||prior.code!==code||prior.day!==day||prior.metric!==metric||prior.point!==point||prior.value!==body.value)return conflict
   entry.taskId=prior.id
   const updated={...prior}
   if(type==='check'&&phone&&prior.assigned===profile&&['open','follow'].includes(prior.stage)&&['follow','match'].includes(body.result)){
    if(shouldMeasure(prior)){
     const measured=Date.parse(body.measuredAt)
     if(!Number.isFinite(measured)||measured>Date.now()+60000||measured<Math.max(prior.closing?.at||0,prior.amendment?.at||0)-60000||!Number.isFinite(body.reading))return [400,'请填写本次复测时间和读数。']
     const warning=readingError(metric,body.reading,s.powerKw)
     if(warning)return [400,warning]
     if(prior.report)updated.previous=prior.report
     entry.measuredAt=measured;entry.reading=body.reading
     entry.text='复测 '+wall(measured,s.zone||'Asia/Shanghai')+' '+(s.zone||'Asia/Shanghai')+' · '+body.reading+' '+(metric==='soc'?'%':metric==='temperatureC'?'°C':'kW')+' · '+content
     updated.owner='';updated.due=''
    }
    entry.result=body.result
    updated.retest=false;updated.stage='checked';updated.report=entry
   }else if(!desk)return conflict
   else if(type==='cancel'&&prior.stage==='open'&&!book.entries.some(e=>e.taskId===prior.id&&e.type==='check')){
    updated.stage='cancelled';updated.closing=entry
   }else if(type==='reassign'&&prior.stage==='open'&&['a','b'].includes(assigned)&&prior.assigned!==assigned){
    updated.assigned=entry.assignee=assigned;updated.amendment=entry
   }else if(type==='return'&&prior.stage==='checked'){
    updated.stage='open';updated.amendment=entry;updated.reason=content
    updated.retest=body.retest===true||/复测|重测|重新测|重新录入.*读数/.test(content)||prior.report?.measuredAt!=null
    entry.retest=updated.retest
   }else if(type==='reschedule'&&prior.stage==='follow'||type==='close'&&prior.stage==='checked'){
    if(prior.report.result==='follow'){
     const owner=String(body.owner||'').trim(),due=body.due
     const target=owner.replace(/^巡站\s*/,'').toLowerCase()
     if(!['a','b'].includes(target)||![0,5,15,30,60].includes(body.lead??15)||!Number.isFinite(Date.parse(due))||Date.parse(due)<=Date.now())return [400,'请填写跟进人和有效的未来期限。']
     updated.assigned=entry.assignee=target;updated.lead=entry.lead=body.lead??15
     updated.zone=s.zone||'Asia/Shanghai';updated.stage='follow';updated.owner=entry.owner='巡站 '+target.toUpperCase();updated.due=entry.due=due
    }else{
     if(requiresReason(prior)&&/^已阅读巡站回执/.test(content))return [400,'请补充复测条件和结单依据。']
     updated.stage='closed'
    }
    updated.closing=entry
   }else if(type==='resolve'&&prior.stage==='follow'){
    entry.recordedBy='desk';updated.stage='closed';updated.closing=entry
   }else return conflict
   next.tasks[next.tasks.indexOf(prior)]=updated
  }
  mkdirSync(dirname(file),{recursive:true})
  writeFileSync(file+'.tmp',JSON.stringify({...Object.fromEntries(maps),[id]:next}),{mode:0o600})
  renameSync(file+'.tmp',file)
  maps.set(id,next)
  return [200,next]
 }
 return {state,change,maps}
}
