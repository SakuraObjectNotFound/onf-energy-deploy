// SPDX-FileCopyrightText: 2026 object not found
// SPDX-License-Identifier: MIT
import {randomUUID} from 'node:crypto'
import {existsSync,readFileSync,mkdirSync,writeFileSync,renameSync} from 'node:fs'
import {dirname} from 'node:path'
import {sensitive as personal,wall} from './shared/planner.ts'
import {nextTime,report} from './periods.mjs'

const formats={email:/^[^\s@<>]{1,64}@[A-Za-z\d.-]{1,150}\.[A-Za-z]{2,24}$/,wechat:/^[A-Za-z][A-Za-z0-9_-]{5,19}$/,qq:/^[1-9]\d{4,11}$/}
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})}
const sensitive=/(?:@|[0-9]{5,}|(?:微信号|邮箱|QQ号)\s*[:：]?\s*[a-z0-9_-]+)/i
const blank=()=>({rev:0,list:[],items:[]})
const relayPort=Number(process.env.ONF_DUTY_RELAY_PORT)
const token=process.env.ONF_DUTY_RELAY_TOKEN
const linked=!!token&&Number.isInteger(relayPort)&&relayPort>=1024&&relayPort<=65535
const overlaps=(r,rule,profile)=>r.id!==rule.id&&r.title===rule.title&&r.owner===profile&&r.freq===rule.freq&&r.recipient===rule.recipient&&[r.time,...r.extraTimes||[]].some(v=>[rule.time,...rule.extraTimes].includes(v))&&(r.freq!=='once'||r.atDate===rule.atDate)&&(r.freq!=='weekly'||[r.weekday,...r.moreDays||[]].some(v=>[rule.weekday,...rule.moreDays].includes(v)))&&(r.freq!=='monthly'||r.monthday===rule.monthday||r.endMonth&&rule.endMonth)
function fields(input,site){
 const {kind,title,time,weekday,monthday,channel,topics,freq,basis,note}=input
 if(!['summary','reminder'].includes(kind)||!['once','daily','weekly','monthly'].includes(freq)||!['calendar','demo'].includes(basis))fail('请检查周期和任务类型。')
 if(![title,note].every(v=>typeof v==='string'&&!personal(v)&&!sensitive.test(v)&&!/[<>\u0000-\u001f]/.test(v)))fail('标题与附言请勿含联系方式、长号码或特殊标记。')
 if(!title.trim()||title.length>40||note.length>160)fail('标题限 1 至 40 字，附言限 160 字。')
 if(typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)||![weekday,monthday].every(Number.isInteger)||monthday<1||monthday>31||weekday<1||weekday>7)fail('请检查执行时间。')
 if(!Array.isArray(topics)||topics.some(t=>!['alarms','quality','patrol','market'].includes(t))||kind==='summary'&&!topics.length)fail('请选择汇总范围。')
 if(!['app','email','wechat','qq'].includes(channel))fail('未知提醒方式。')
 const {startDate='',stopDate=''}=input
 const isDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d
 if(![startDate,stopDate].every(d=>d===''||isDate(d))||startDate&&stopDate&&stopDate<startDate)fail('请核对执行起止日期。')
 const {atDate='',moreDays=[],extraTimes=[],endMonth=false,span='auto'}=input
 if(!['day','week','month','auto'].includes(span)||typeof endMonth!=='boolean')fail('汇总范围无效。')
 if(!Array.isArray(moreDays)||moreDays.some(n=>!Number.isInteger(n)||n<1||n>7)||new Set([weekday,...moreDays]).size!==moreDays.length+1)fail('请核对星期。')
 if(!Array.isArray(extraTimes)||extraTimes.length>11||extraTimes.some(t=>typeof t!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(t))||new Set([time,...extraTimes]).size!==extraTimes.length+1)fail('请核对执行时刻，不能重复。')
 if(freq==='once'&&(typeof atDate!=='string'||!/^\d{4}-\d\d-\d\d$/.test(atDate)||!Number.isFinite(Date.parse(atDate))||new Date(atDate).toISOString().slice(0,10)!==atDate||extraTimes.length))fail('一次性提醒需要有效日期和一个执行时刻。')
 return {site:site.id,zone:site.zone,startDate:freq==='once'?'':startDate,stopDate:freq==='once'?'':stopDate,atDate:freq==='once'?atDate:'',moreDays:freq==='weekly'?moreDays:[],extraTimes,endMonth:freq==='monthly'&&endMonth,span,kind,title:title.trim(),note:note.trim(),freq,time,weekday,monthday,basis,topics:[...new Set(topics)],channel}
}
export function scheduler({file,get,snapshot,session,now=Date.now,journals=new Map()}){
 const state=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):{}
 const contacts=new Map(),running=new Set()
 const siteState=id=>state[id]||blank()
 const commit=(id,data)=>{
  const next={...data,rev:siteState(id).rev+1}
  mkdirSync(dirname(file),{recursive:true})
  writeFileSync(file+'.tmp',JSON.stringify({...state,[id]:next}),{mode:0o600})
  renameSync(file+'.tmp',file)
  state[id]=next
 }
 const verified=new Set(),challenges=new Map()
 const member=(r,p)=>!r.recipient||r.recipient==='all'||r.recipient===p||r.owner===p
 const inactive=(id,m)=>{
  if(!m.task)return false
  const t=journals.get(id)?.tasks.find(t=>t.id===m.task)
  return !t||t.stage!=='follow'||m.recipient!==t.assigned||m.version!==t.closing?.id||m.deadline!==t.due||m.due<Date.parse(t.due)&&now()>=Date.parse(t.due)
 }
 const read=(id,profile='desk')=>{
  const s=siteState(id)
  return {rev:s.rev,session,linked,
   acknowledgements:s.items.filter(m=>!m.manual&&m.owner===profile&&!inactive(id,m)).flatMap(m=>(m.ackBy||[]).map(by=>({title:m.title,at:m.at,by,ackAt:m.ackTimes?.[by]}))),
   receipts:s.items.filter(m=>m.delivery&&m.owner===profile&&m.recipient!=='all'&&m.recipient!==profile).map(({id,title,at,delivery,status})=>({id,title,at,delivery,status})),
   history:(s.history||[]).filter(e=>e.by===profile||e.shared).slice(0,12),
   deleted:(s.deleted||[]).filter(r=>r.owner===profile&&now()-r.deletedAt<86400000),
   list:s.list.filter(r=>member(r,profile)).map(r=>({...r,hint:r.owner===profile?r.hint:'',muted:r.mutedBy?.includes(profile),mutedBy:undefined,editable:(r.owner||'desk')===profile,verified:verified.has(r.id),ready:contacts.has(r.id),running:running.has(r.id)})),
   items:s.items.filter(m=>(m.recipient===profile||m.task&&profile==='desk'||m.recipient==='all'||!m.recipient)&&!m.ignored?.includes(profile)&&!m.hidden?.includes(profile)).map(({readBy,hidden,ignored,ackTimes,...m})=>({...m,inactive:inactive(id,m),unread:!m.manual&&!inactive(id,m)&&!readBy?.includes(profile)}))}
 }
 const gateway=async(path,body,key)=>{
  const res=await fetch('http://127.0.0.1:'+relayPort+'/'+path,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token,'Idempotency-Key':key},signal:AbortSignal.timeout(7000),redirect:'error',body:JSON.stringify(body)})
  if(!res.ok)throw Error('gateway')
  return res.json()
 }
 const statuses={delivered:'已送达',rejected:'发送失败，可重试',invalid:'账号失效，需重新绑定',unknown:'结果未知，请查回执',pending:'网关已接收，送达待核对'}
 async function deliver(rule,item,op){
  const key=item.id
  let delivery='unknown'
  try{
   const result=await gateway(op==='receipt'?'receipt':'notify',{site:rule.site,id:key,channel:rule.channel,...(op==='receipt'?{}:{recipient:contacts.get(rule.id),title:item.title,text:item.text})},key)
   if(Object.hasOwn(statuses,result.status))delivery=result.status
  }catch{}
  if(delivery==='invalid'){verified.delete(rule.id);contacts.delete(rule.id)}
  const after=siteState(rule.site)
  commit(rule.site,{...after,items:after.items.map(x=>x.id===key?{...x,delivery,status:statuses[delivery]}:x)})
 }
 async function run(rule,manual,test=false,shared=false){
  const id=rule.site
  if(running.has(rule.id))fail('任务正在执行，请稍后查看。',409)
  running.add(rule.id)
  try{
   const started=now(), scheduled=manual?started:rule.next
   const data=siteState(id)
   const latest={...rule,last:started,next:manual?rule.next:nextTime(rule,started)}
   if(!latest.next){latest.enabled=false;latest.done=true}
   // 先预留本次执行，刷新、重复点击和重启都不会重复投递。
   commit(id,{...data,list:data.list.map(r=>r.id===rule.id?latest:r)})
   const preview=manual&&!shared
   const item={id:randomUUID(),rule:rule.id,ignored:preview?[]:rule.mutedBy||[],binding:rule.binding,recipient:preview?(rule.owner||'desk'):rule.recipient||'all',owner:rule.owner||'desk',at:started,due:scheduled,title:rule.title,manual,sample:shared,channel:rule.channel,unread:true,failed:false,status:'应用内'}
   try{
    const [actor,sites]=await Promise.all([get('me'),get('stations')])
    if(!actor.demo||!['operator','inspector'].includes(actor.role)||!sites.some(s=>s.id===id&&s.zone===rule.zone))throw Error('site')
    item.text=test?'ONF Energy · 本人绑定测试，不含站点数据。':await report(rule,manual?started:scheduled,get,snapshot)
    if(test)item.title='绑定测试'
   }catch{
    item.failed=true;item.text='未能核对电站数据。本次没有生成结论，请检查演示服务后重试。';item.status='生成失败'
   }
   const addr=contacts.get(rule.id)
   const external=!item.failed&&linked&&!!addr&&verified.has(rule.id)&&(test||!manual&&rule.allow)&&rule.channel!=='app'
   if(!item.failed&&rule.channel!=='app')item.status=manual&&!test?'仅在应用内试跑':external?'转交结果待核对':!addr?'需重新绑定，仅应用内':'渠道预览，仅应用内'
   if(external){item.delivery='unknown';item.status='转交结果待核对'}
   const current=siteState(id)
   commit(id,{...current,items:[item,...current.items].slice(0,50)})
   if(external)await deliver(rule,item,'notify')
  }finally{running.delete(rule.id)}
 }
 async function change(site,body,profile='desk'){
  const id=site.id,s=siteState(id)
  if(body.session!==session||body.rev!==s.rev)fail('另一端已有更新，请核对最新列表。',409)
  const op=body.op
  if(!['add','edit','toggle','remove','mute','restore','run','sample','read','clear','ack','revoke','bind','verify','test','retry','receipt'].includes(op))fail('操作无效。')
  if(body.confirmed!==true)fail('请确认操作。')
  if(['read','clear','ack','retry','receipt'].includes(op)){
   const msg=s.items.find(m=>m.id===body.id)
   if(!msg||msg.ignored?.includes(profile)||msg.hidden?.includes(profile)||!member(msg,profile)||(!['receipt','retry'].includes(op)&&!read(id,profile).items.some(i=>i.id===msg.id)))fail('提醒不可见。',403)
   if(op==='ack'&&msg.manual)fail('预览无需知悉。')
   if(op==='ack'&&inactive(id,msg))fail('该提醒已失效，请查看最新任务。',409)
   if(op==='receipt'||op==='retry'){
    const rule=s.list.find(r=>r.id===msg.rule)
    if(!linked||!rule||rule.owner!==profile||rule.binding!==msg.binding||running.has(rule.id)||!msg.delivery)fail('请检查原渠道绑定。',409)
    if(op==='retry'&&(msg.delivery!=='rejected'||!verified.has(rule.id)||!rule.enabled))fail('仅明确失败的原渠道消息可重试。')
    if(op==='receipt'&&!['unknown','pending'].includes(msg.delivery))fail('当前已有最终结果。')
    running.add(rule.id)
    try{await deliver(rule,msg,op)}finally{running.delete(rule.id)}
   }else{
    const field=op==='clear'?'hidden':op==='read'?'readBy':'ackBy'
    const updated={...msg,[field]:[...new Set([...(msg[field]||[]),profile])]}
    if(op==='ack')updated.ackTimes={...msg.ackTimes,[profile]:msg.ackTimes?.[profile]??now()}
    commit(id,{...s,items:s.items.map(m=>m.id===body.id?updated:m)})
   }
   return read(id,profile)
  }
  const log=(rule)=>[{by:profile,at:now(),op,title:rule.title,shared:rule.recipient==='all'},...(s.history||[])].slice(0,60)
  if(op==='restore'){
   const saved=s.deleted?.find(r=>r.id===body.id&&r.owner===profile&&now()-r.deletedAt<86400000)
   if(!saved||s.list.length>=20||s.list.some(r=>overlaps(r,saved,profile)))fail('无法恢复，请核对 24 小时时限、重叠计划和剩余名额。')
   const {deletedAt,...rest}=saved
   commit(id,{...s,history:log(saved),deleted:s.deleted.filter(r=>r!==saved),list:[{...rest,enabled:false,next:null,allow:false},...s.list]})
   return read(id,profile)
  }
  const old=s.list.find(r=>r.id===body.id)
  if(op!=='add'&&!old)fail('任务已更新。',409)
  if(old&&running.has(old.id))fail('任务正在执行。',409)
  if(op==='mute'&&old?.recipient==='all'){
   const group=new Set(old.mutedBy||[])
   if(group.has(profile))group.delete(profile);else group.add(profile)
   commit(id,{...s,list:s.list.map(r=>r===old?{...r,mutedBy:[...group]}:r)})
   return read(id,profile)
  }
  if(op==='mute'||op==='add'&&body.id||old&&(old.owner||'desk')!==profile)fail('仅创建者可以管理该任务。',403)
  if(['bind','verify','test','revoke'].includes(op)){
   const address=contacts.get(old.id)
   if(old.owner!==profile||old.channel==='app')fail('仅本人可管理接收账号。',403)
   if(op==='revoke'){
    contacts.delete(old.id);verified.delete(old.id);challenges.delete(old.id)
    commit(id,{...s,list:s.list.map(r=>r.id===old.id?{...r,allow:false,hint:'',binding:randomUUID()}:r)})
   }else{
    if(!linked||!address)fail('网关或账号未连接。')
    if(op==='test'){
     if(!verified.has(old.id))fail('请先完成绑定。')
     await run(old,true,true)
    }else{
     const pending=challenges.get(old.id)
     if(op==='verify'&&(!pending||pending.until<now()||!body.code))fail('请重新获取绑定码。')
     running.add(old.id)
     try{
      const result=await gateway(op,{recipient:address,site:id,channel:old.channel,challenge:pending?.value,code:op==='verify'?body.code:undefined},randomUUID())
      if(op==='bind'&&result.challenge)challenges.set(old.id,{value:result.challenge,until:now()+300000})
      else if(op==='verify'&&result.verified===true){verified.add(old.id);challenges.delete(old.id)}
      else fail('未通过绑定校验。')
     }catch{fail('绑定未完成。请检查网关或验证码。')}
     finally{running.delete(old.id)}
    }
   }
  }else if(op==='run'||op==='sample'){
   if(!old.enabled)fail('请先恢复任务。')
   await run(old,true,false,op==='sample')
  }else if(op==='remove'){
   const record={...old,deletedAt:now(),allow:false,hint:'',binding:randomUUID(),enabled:false,next:null}
   commit(id,{...s,history:log(old),deleted:[record,...(s.deleted||[]).filter(r=>now()-r.deletedAt<86400000)].slice(0,20),list:s.list.filter(r=>r.id!==old.id)})
   contacts.delete(old.id);verified.delete(old.id);challenges.delete(old.id)
  }else if(op==='toggle'){
   const enabled=!old.enabled
   const next=enabled?nextTime(old,now()):null
   if(enabled&&!next)fail('已过执行时间，请编辑日期。')
   commit(id,{...s,history:log(old),list:s.list.map(r=>r.id===old.id?{...r,enabled,next,done:false}:r)})
  }else{
   if(op==='add'&&s.list.length>=20)fail('每站最多 20 个任务。')
   const src=fields(body.form||{},site)
   const same=op==='edit'&&src.channel===old.channel
   const contact=src.channel==='app'?'':String(body.contact||'').trim()||(same?contacts.get(old.id):'')
   if(src.channel!=='app'&&!formats[src.channel].test(contact||''))fail('请在专用栏填写有效的接收账号。')
   const hint=contact?contact.slice(0,1)+'•••'+contact.slice(-2):''
   const recipient=body.form.recipient||profile
   if(!['a','b','all','desk'].includes(recipient))fail('请选择接收身份。')
   if(old&&old.owner&&old.owner!==profile)fail('仅创建者可修改此任务。',403)
   const keep=same&&contacts.get(old.id)===contact
   if(body.allow&&!(keep&&verified.has(old.id)))fail('请先保存接收账号并验证绑定。')
   const rule={...src,mutedBy:recipient==='all'?old?.mutedBy||[]:[],recipient,owner:old?.owner||profile,binding:keep?old.binding:randomUUID(),id:op==='edit'?old.id:randomUUID(),last:op==='edit'?old.last:null,allow:!!(linked&&contact&&body.allow===true),hint,enabled:op==='add'||old.enabled}
   const next=nextTime(rule,now())
   if(!next)fail('执行时间已过，请选未来时间。')
   rule.enabled=!!(rule.enabled||old?.done)
   rule.next=rule.enabled?next:null
   if(s.list.some(r=>overlaps(r,rule,profile)))fail('同名任务时段重复，请编辑原任务。')
   commit(id,{...s,history:log(rule),list:op==='edit'?s.list.map(r=>r.id===rule.id?rule:r):[rule,...s.list]})
   if(!keep){verified.delete(rule.id);challenges.delete(rule.id)}
   if(contact)contacts.set(rule.id,contact)
   else contacts.delete(rule.id)
  }
  return read(id,profile)
 }
 // 直接按最新工单计算，延期或改派无需维护另一张定时规则。
 function followDue(id,book){
  const s=siteState(id),seen={...s.seen},items=[]
  for(const t of book.tasks){
   if(t.stage!=='follow'||!t.due)continue
   const end=Date.parse(t.due),lead=t.lead??15
   const due=now()>=end?end:end-lead*60000
   if(now()<due)continue
   const key=[t.id,t.closing?.id,t.assigned,t.due,due].join('/')
   if(seen[key])continue
   seen[key]=true
   items.push({id:randomUUID(),task:t.id,version:t.closing?.id,deadline:t.due,near:due<end&&t.closing?.at>due,owner:'desk',recipient:t.assigned,at:now(),due,
    title:'核查 #'+t.id+' · '+(due===end?'已到期':'即将到期'),text:t.code+' · 请复测并回传。期限 '+wall(end,t.zone||'Asia/Shanghai')+' '+(t.zone||'Asia/Shanghai'),manual:false,channel:'app',status:'应用内'})
  }
  if(items.length)commit(id,{...s,seen,items:[...items,...s.items].slice(0,50)})
 }
 async function tick(){
  for(const [id,book] of journals)followDue(id,book)
  for(const id of Object.keys(state)){
   for(const rule of [...siteState(id).list]){
    if(!rule.enabled||rule.next>now()||running.has(rule.id)||!siteState(id).list.includes(rule))continue
    if(rule.stopDate&&wall(now(),rule.zone).slice(0,10)>rule.stopDate){
     const s=siteState(id)
     commit(id,{...s,list:s.list.map(r=>r.id===rule.id?{...r,done:true,enabled:false,next:null}:r)})
     continue
    }
    await run(rule,false)
   }
  }
 }
 return {read,change,tick}
}
