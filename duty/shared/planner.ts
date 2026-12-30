// SPDX-FileCopyrightText: 2026 object not found
// SPDX-License-Identifier: MIT
export const labels={app:'应用内',email:'邮箱',wechat:'微信',qq:'QQ'}
export const parts={alarms:'告警',quality:'采样完整度',market:'模拟结算',patrol:'现场核查'}
export const cycles={once:'仅一次',daily:'每日',weekly:'每周',monthly:'每月'}
export const people={all:'全站团队',desk:'值班控制台',a:'巡站 A',b:'巡站 B'}
export type Config={
 atDate:string;moreDays:number[];extraTimes:string[];endMonth:boolean;span:'auto'|'day'|'week'|'month'
 recipient:keyof typeof people
 title:string;note:string;time:string;channel:keyof typeof labels;topics:(keyof typeof parts)[]
 freq:keyof typeof cycles;monthday:number;weekday:number;kind:'summary'|'reminder';basis:'demo'|'calendar'
}
export type Rule=Config&{done?:boolean;verified:boolean;muted?:boolean;editable:boolean;owner:string;id:string;enabled:boolean;ready:boolean;hint:string;allow:boolean;next:number;last:number|null;running:boolean}
export type Notice={deadline?:number;inactive?:boolean;near?:boolean;task?:number;delivery?:string;ackBy?:(keyof typeof people)[];owner:string;id:string;title:string;failed:boolean;manual:boolean;at:number;due:number;status:string;channel:keyof typeof labels;unread:boolean;text:string}
export type Feed={receipts?:Notice[];rev:number;session:string;list:Rule[];items:Notice[];deleted?:Rule[];history?:{at:number;by:keyof typeof people;op:string;title:string}[];linked:boolean}
export const week='一二三四五六日'
export const names={daily:'日报',weekly:'周报',monthly:'月报'}
export const privatePattern=/(?:(?<!\d)(?:\+?86[ -]?)?(?:\(?0\d{2,3}\)?[-－— ]+|\(0\d{2,3}\))\d{3,4}[- ]?\d{4}(?!\d)|[a-z0-9.!#$%&'*+/=?^_{}~_-]+@[a-z\d.-]+\.[a-z]{2,}|(?:微信号?|微讯|wxid|邮箱|qq号?|电话|手机号?)(?:\s*(?:是|为|[:：]))?\s*[a-z0-9_-]{4,}|(?:\+?86[- ]?)?1[3-9](?:[- ]?\d){9}|(?<![\d.-])\d{7,12}(?![\d.-]))/gi
export const mask=(s:string)=>s.replace(privatePattern,'〔已遮盖〕')
export const sensitive=(q:string)=>mask(q)!==q||/@|(?:微信号?|邮箱|qq号?)\s*(?:是|为|[:：])?\s*[a-z0-9_-]{3,}/i.test(q)
export const plans=(q:string)=>/定时|提醒|订阅|每日|每天|每晚|每早|每周|每星期|每月|日报|周报|月报|收件箱|通知|工作日/.test(q)
export function clearQuestions(){
 try{for(const k of Object.keys(sessionStorage))if(/^onf:(preview|note|notice|resume|notify):/.test(k))sessionStorage.removeItem(k)}catch{}
}
export const ranges={auto:'跟随执行周期',day:'一天',week:'一周',month:'一个月'}
export type Person=Exclude<Config['recipient'],'all'>
const digit=(s:string)=>'零一二三四五六七八九'.indexOf(s.replace('两','二'))
function numberOf(s:string){
 if(/^\d+$/.test(s))return Number(s)
 const [hi,lo]=s.split('十')
 return s.includes('十')?(hi?digit(hi):1)*10+(lo?digit(lo):0):digit(s)
}
const persons=/(?:巡站|改派给|转交给|(?:提醒|通知|发给|交给|给|和|与|、)(?:巡站)?)\s*([AB])(?![a-z])/gi
export function planProblem(q:string){
 const unknown=q.match(/(?:巡站|提醒|发给|通知|交给)\s*([a-z])(?![a-z])/i)
 if(unknown&&!/^[ab]$/i.test(unknown[1])||/巡站\s*(?![AB](?![a-z]))[a-z\d]/i.test(q)||/只发给|仅发给/.test(q)&&!assignments(q).length&&!/本人|给我|控制台|全站/.test(q))
  return '未找到接收人。请指定巡站 A、巡站 B 或值班控制台。已保留原计划。'
 if(assignments(q).length>1||assignments(q).length&&/全站团队|发给全站/.test(q))return '有多个接收人。请分开创建，或明确选择全站团队。'
 if([/邮箱|邮件|email/i,/微信/,/qq/i].filter(r=>r.test(q)).length>1)return '一份任务只能绑定一个外部渠道。请分别设置邮箱、微信或 QQ，应用内始终保留。'
 if(/节假日|法定假日|调休|下班前/.test(q))return '当前没有节假日和排班日历。请指定实际日期与时间，或明确选择周一至周五。'
 if(/每隔|每([一二两三四五六七八九十\d]+个?)?(小时|分钟)/.test(q))return '间隔任务需要明确起点。请列出每天执行的时刻，例如每天 08:00、10:00、12:00。'
 if(/每月.*(?:倒数|第.{1,3}(?:周|星期))/.test(q))return '每月目前支持固定日期或月末。请选择实际日期，或改为一次提醒。'
 if(/每月.*\d{1,2}[号日].*(?:月底|月末|最后一天|\d{1,2}[号日])/.test(q))return '检测到多个执行日。请分成两份月度任务，分别核对日期。'
 return ''
}
export const assignments=(q:string)=>[...new Set([...q.matchAll(persons)].map(m=>m[1].toLowerCase() as 'a'|'b'))]
export function estimate(q:string,profile:Person,zone:string,now=Date.now(),old?:Config):Config{
 if(old?.title){
  const edit=q.replace(old.title,'')
  const parts=edit.split(/改(?:为|成|到)|更改为|调整为|换成/)
  q=parts.length>1&&/每天|每日|每周|每月|每星期|工作日|下周/.test(parts[parts.length-1])?parts[parts.length-1]:edit
 }
 const targetDay=q.match(/(下周|下星期|本周|这周|(?<!每)周)([一二三四五六日天])/)
 const relative=q.match(/(?:(\d+|[零一二两三四五六七八九十]{1,3}|半)个?小时(?:零|又|和)?)?(?:(\d+|[零一二两三四五六七八九十]{1,3})分钟)?后/g)?.find(x=>x.length>1)
 const nextWeek=targetDay&&!/每|工作日|上周/.test(q)
 const date=q.match(/\d{4}-\d{2}-\d{2}/)?.[0]
 const once=!!(relative||nextWeek||date||/明天|明早|明晚|后天|仅一次|一次性|今天|今晚/.test(q)&&!/每|工作日/.test(q))
 const freq=once?'once':/每月/.test(q)?'monthly':/每周|每星期|工作日/.test(q)?'weekly':/每天|每日|每晚|每早/.test(q)?'daily':old?.freq||(/月报/.test(q)?'monthly':/周报/.test(q)?'weekly':'daily')
 const incoming=assignments(q)
 const recipient=incoming.length===1?incoming[0]:/全站团队|所有人|全员|全体|发给全站|通知全站|提醒全站|全站接收|全站值班|给全站/.test(q)?'all':/值班控制台|发给控制台/.test(q)?'desk':/给我|提醒我|通知我|本人/.test(q)?profile:old?.recipient||profile
 const clean=q.replace(/巡站\s*[AB](?![a-z])/gi,'').replace(/(提醒|通知|发给|给)\s*[AB](?![a-z])/gi,'$1').replace(/值班控制台/g,'')
 const kind=old?.kind||(/提醒|通知/.test(q)&&!/汇总|报告|总结|[日周月]报/.test(q)?'reminder':'summary')
 const days:number[]=[]
 if(/周末|周六日|星期六日/.test(q))days.push(6,7)
 if(freq==='weekly'&&/工作日/.test(q))days.push(1,2,3,4,5)
 const weekExpr=q.replace(/星期/g,'周').replace(/周天/g,'周日')
 for(const m of weekExpr.matchAll(/(?:周|[、,，和])([一二三四五六日])(?:[至到~-]周?([一二三四五六日]))?/g)){
  let n=week.indexOf(m[1])+1
  days.push(n)
  if(m[2])while(n!==week.indexOf(m[2])+1){n=n%7+1;days.push(n)}
 }
 const set=[...new Set(days)]
 const last=/最后一[天日]|月末|月底/.test(q)
 const day=q.match(/每月\s*(\d{1,2})\s*(?:日|号)/)
 const channel=/邮箱|邮件|email/i.test(q)?'email':/微信/.test(q)?'wechat':/qq/i.test(q)?'qq':/仅应用内/.test(q)?'app':old?.channel||'app'
 const times:string[]=[]
 let phase=''
 for(const m of q.replace(/个?小时后|分钟后/g,'后').matchAll(/(凌晨|半夜|早上|下午|傍晚|晚上|晚|夜里|上午|中午)?\s*(?:(\d{1,2})[:：](\d\d)|(\d{1,2}|[零一二两三四五六七八九十]{1,3})\s*[点时](半|\d{1,2})?)/g)){
  let h=numberOf(m[2]||m[4])
  const n=Number(m[3]||(m[5]==='半'?30:m[5])||0)
  if(m[1])phase=m[1]
  if(/早晚/.test(q)&&times.length===0&&h>0&&h<12)times.push(String(h).padStart(2,'0')+':'+String(n).padStart(2,'0'))
  if(/下午|傍晚|晚|夜里/.test(phase)&&h<12)h+=12
  if(/凌晨|半夜/.test(m[1]||'')&&h===12)h=0
  times.push(h<0||h>23||n>59?'':String(h).padStart(2,'0')+':'+String(n).padStart(2,'0'))
 }
 const today=wall(now,zone).slice(0,10)
 let atDate=once?date||moveDay(today,/后天/.test(q)?2:/明天|明早|明晚/.test(q)?1:0):old?.atDate||''
 if(nextWeek&&targetDay){
  const delta=week.indexOf(targetDay[2].replace('天','日'))+1-weekDay(today)
  atDate=moveDay(today,delta+(targetDay[1].startsWith('下')||targetDay[1]==='周'&&delta<0?7:0))
 }
 if(relative){
  const hs=relative.match(/^(.+?)个?小时/)?.[1],ms=relative.match(/([\d零一二两三四五六七八九十]+)分钟/)?.[1]
  const delta=(hs==='半'?30:hs?numberOf(hs)*60:0)+(ms?numberOf(ms):0)
  const when=wall(Math.ceil(now/60000+delta)*60000,zone)
  atDate=when.slice(0,10);times.splice(0,times.length,when.slice(11))
 }
 const topics:Config['topics']=[]
 if(/告警|警报/.test(clean))topics.push('alarms')
 if(/巡站|巡检|回执|核查/.test(clean))topics.push('patrol')
 if(/完整度|采样|断流|缺测/.test(clean))topics.push('quality')
 if(/账单|结算|交易|收益/.test(clean))topics.push('market')
 const task=clean.match(/(?:提醒|通知)(?:我|给)?([^，。；@]*)/)?.[1]?.trim()
 const span=/昨日|昨天|前一天/.test(q)?'day':/上周/.test(q)?'week':/上月/.test(q)?'month':old?.span||'auto'
 const selected=topics.length&&(!old||/内容|主题|汇总|增加|移除|去掉|只报/.test(q))
  ?/增加|添加/.test(q)&&old?[...new Set([...old.topics,...topics])]:/移除|去掉/.test(q)&&old?old.topics.filter(k=>!topics.includes(k)):topics
  :old?.topics.slice()
 return {recipient,kind,freq,atDate,weekday:set[0]||old?.weekday||1,moreDays:set.length?set.slice(1):old?.moreDays||[],
  monthday:day?Number(day[1]):old?.monthday||1,endMonth:last||(!day&&!!old?.endMonth),time:times[0]??old?.time??(once?'':'08:00'),
  extraTimes:times.length?times.slice(1):old?.extraTimes||[],basis:/上周|上月|昨天|昨日|前一天|完整周期/.test(q)?'calendar':old?.basis||'demo',span,
  title:old?.title||(kind==='summary'?'值班'+(freq==='once'?'汇总':names[freq]):(task||'巡站提醒').slice(0,40)),channel,note:old?.note||'',
  topics:selected||['alarms','quality','market','patrol']}
}
export function suggest(q=''){return estimate(q,'desk','Asia/Shanghai')}

const clocks=new Map<string,Intl.DateTimeFormat>()
export function wall(ms:number,zone:string){
 if(!clocks.has(zone))clocks.set(zone,new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}))
 return clocks.get(zone)!.format(ms)
}
export const moveDay=(day:string,n:number)=>new Date(Date.parse(day)+86400000*n).toISOString().slice(0,10)
const weekDay=(day:string)=>new Date(day).getUTCDay()||7
// 每个站点时刻只触发一次。跳时采用之后第一个有效分钟。
export function instant(day:string,at:string,zone:string){
 const target=day+' '+at
 const naive=Date.parse(day+'T'+at+'Z')
 let guess=naive
 for(let j=0;j<4;j++){
  const actual=wall(guess,zone)
  if(actual===target)return guess
  guess+=naive-Date.parse(actual.replace(' ','T')+'Z')
 }
 for(let m=-180;m<=180;m++)if(wall(guess+m*60000,zone)>=target)return guess+m*60000
 throw Error('invalid time')
}
export function nextTime(rule:Config & {zone:string},now:number):number|null{
 const local=wall(now,rule.zone)
 for(let i=0;i<(rule.freq==="once"?1:64);i++){
  const day=rule.freq==='once'?rule.atDate:moveDay(local.slice(0,10),i)
  if(rule.freq==='weekly'&&![rule.weekday,...rule.moreDays||[]].includes(weekDay(day)))continue
  const n=Number(day.slice(-2))
  if(rule.freq==='monthly'&&(rule.endMonth?!moveDay(day,1).endsWith('-01'):n!==rule.monthday&&!(n<rule.monthday&&moveDay(day,1).endsWith('-01'))))continue
  for(const at of [rule.time,...rule.extraTimes||[]].sort()){
   if(day+' '+at<=local)continue
   const ms=instant(day,at,rule.zone)
   if(ms>now)return ms
  }
 }
 return null
}
export function period(source:Config & {zone:string},at:number,baseDay:string){
 const freq=source.span==='week'?'weekly':source.span==='day'?'daily':source.span==='month'?'monthly':source.freq
 const rule={...source,freq}
 const today=wall(at,rule.zone).slice(0,10)
 let end=baseDay
 if(rule.basis==='calendar'){
  const start=rule.freq==='monthly'?today.slice(0,8)+'01':rule.freq==='weekly'?moveDay(today,1-weekDay(today)):today
  end=moveDay(start,-1)
 }
 const start=rule.freq==='monthly'?end.slice(0,8)+'01':rule.freq==='weekly'?moveDay(end,-6):end
 const days=[]
 for(let d=start;d<=end;d=moveDay(d,1))days.push(d)
 return {start,end,days}
}

export function reconcilePack(actor:string,id:number,valid:number[]){
 try{
  const key='onf:pack:'+actor+':'+id
  const stored=localStorage.getItem(key)
  if(!stored)return
  const item=JSON.parse(stored)
  if(!valid.includes(item.id)||item.expires<=Date.now()){
   localStorage.removeItem(key);window.dispatchEvent(new Event('onf-pack'))
  }
 }catch{}
}
