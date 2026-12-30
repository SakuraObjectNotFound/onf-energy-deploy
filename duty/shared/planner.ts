// SPDX-FileCopyrightText: 2026 object not found
// SPDX-License-Identifier: MIT
export const labels={app:'应用内',email:'邮箱',wechat:'微信',qq:'QQ'}
export const parts={alarms:'告警',quality:'采样完整度',market:'模拟结算',patrol:'现场核查'}
export const cycles={once:'仅一次',daily:'每日',weekly:'每周',monthly:'每月'}
export const people={all:'全站团队',desk:'值班控制台',a:'巡站 A',b:'巡站 B'}
export type Config={
 startDate?:string;stopDate?:string;atDate:string;moreDays:number[];extraTimes:string[];endMonth:boolean;span:'auto'|'day'|'week'|'month'
 recipient:keyof typeof people
 title:string;note:string;time:string;channel:keyof typeof labels;topics:(keyof typeof parts)[]
 freq:keyof typeof cycles;monthday:number;weekday:number;kind:'summary'|'reminder';basis:'demo'|'calendar'
}
export type Rule=Config&{done?:boolean;verified:boolean;muted?:boolean;editable:boolean;owner:string;id:string;enabled:boolean;ready:boolean;hint:string;allow:boolean;next:number;last:number|null;running:boolean}
export type Notice={deadline?:number|string;sample?:boolean;inactive?:boolean;near?:boolean;task?:number;delivery?:string;ackBy?:(keyof typeof people)[];owner:string;id:string;title:string;failed:boolean;manual:boolean;at:number;due:number;status:string;channel:keyof typeof labels;unread:boolean;text:string}
export type Feed={acknowledgements?:{title:string;at:number;by:Person;ackAt?:number}[];receipts?:Notice[];rev:number;session:string;list:Rule[];items:Notice[];deleted?:Rule[];history?:{at:number;by:keyof typeof people;op:string;title:string}[];linked:boolean}
export const week='一二三四五六日'
export const names={daily:'日报',weekly:'周报',monthly:'月报'}
export const privatePattern=/(?:(?<!\d)(?:\+?86[ -]?)?(?:\(?0\d{2,3}\)?[-－— ]+|\(0\d{2,3}\))\d{3,4}[- ]?\d{4}(?!\d)|[a-z0-9.!#$%&'*+/=?^_{}~_-]+@[a-z\d.-]+\.[a-z]{2,}|(?:微信号?|微讯|wxid|邮箱|qq号?|电话|手机号?)(?:\s*(?:是|为|[:：]))?\s*[a-z0-9_-]{4,}|(?:\+?86[- ]?)?1[3-9](?:[- ]?\d){9}|(?<![\d.-])\d{7,12}(?![\d.-]))/gi
export function mask(s:string){
 const canonical=s.normalize('NFKC').replace(/[\u200b-\u200d\ufeff]/g,'').replace(/(?<=\d)[\s−–—‐‑]+(?=\d)/g,' ')
 const hidden=canonical.replace(privatePattern,'〔已遮盖〕')
 return hidden===canonical?s:hidden
}
export const sensitive=(q:string)=>mask(q)!==q||/@|(?:微信号?|邮箱|qq号?)\s*(?:是|为|[:：])?\s*[a-z0-9_-]{3,}/i.test(q)
export const plans=(q:string)=>/定时|提醒|订阅|每日|每天|每晚|每早|每个?周|每个?星期|每个?月|日报|周报|月报|收件箱|通知|工作日/.test(q)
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
// 日历日期和口语时长先统一，无法表达的条件交给用户核对。
export function normalizePlan(raw:string){
 return raw.normalize('NFKC').replace(/上一个?月|上个月/g,'上月').replace(/上一周|上星期|上个星期/g,'上周')
  .replace(/(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})[日号]?/g,(_,y,m,d)=>y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0'))
  .replace(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/g,(_,y,m,d)=>y+'-'+m.padStart(2,'0')+'-'+d.padStart(2,'0'))
  .replace(/(\d+|[零一二两三四五六七八九十]+)个?半小时/g,'$1小时30分钟')
  .replace(/(\d{4}-\d\d-\d\d)(?=\d)/g,'$1 ')
  .replace(/(小时|分钟)(?:以|之)后/g,'$1后').replace(/星期/g,'周').replace(/每个([月周])/g,'每$1')
}
export const scheduleLookup=(q:string)=>/下次|下一次|何时执行|什么时候执行|什么时候发|执行时间表/.test(q)&&/提醒|发送|通知|定时|任务|[日周月]报/.test(q)&&!/修改|调整|创建|新建|设置|改为/.test(q)
export function inquiry(q:string){
 return /我的提醒|今天的提醒|收件箱|收到|提醒记录|未读|提醒有(什么|哪些|几)|有哪些提醒|查看提醒|查提醒|提醒列表|有没有提醒|提醒历史|历史提醒|(?:最近|上次|上一份|查看|看一下|查一下).{0,12}(?:提醒|通知|[日周月]报)(?:的?结果|历史|记录)?$|[日周月]报的?(?:结果|历史|记录)/.test(q)
}
export function splitPlans(q:string){
 const groups=q.split(/[,，；;。]/).map(x=>x.trim()).filter(Boolean)
 if(groups.length===2&&groups.every(x=>/工作日|周末|周[一二三四五六日天]/.test(x)&&/\d\s*(?:[:：点时])/.test(x))){
  const tail=q.match(/(?:提醒|通知|发送|汇总|给巡站|发给).+$/)?.[0]||''
  if(tail&&groups[1].includes(tail)&&!/(?:提醒|通知|发送|汇总|给巡站|发给)/.test(groups[0]))return [groups[0]+tail,groups[1]]
 }
 const recipients=q.match(/(值班控制台|值班台|控制台|值班员|巡站\s*[AB])\s*(?:和|、|及)\s*(值班控制台|值班台|控制台|值班员|巡站\s*[AB])/i)
 if(recipients)return recipients.slice(1).map(x=>q.replace(recipients[0],x))
 return []
}
const limits=/(?:从(明天|今天)起)?连续\s*(\d+|[一二两三四五六七八九十]+)\s*天/
function categories(text:string){
 const topics:Config['topics']=[]
 if(/告警|警报/.test(text))topics.push('alarms')
 if(/巡站|巡检|回执|核查/.test(text))topics.push('patrol')
 if(/完整度|采样|断流|缺测/.test(text))topics.push('quality')
 if(/账单|结算|交易|收益/.test(text))topics.push('market')
 return topics
}
export function excluded(text:string){
 return [...new Set([...text.matchAll(/(?:不含|排除|不要包含|不包括|不包含|去掉|移除|不带|不要汇总|不汇总|剔除|不统计)([^，,。；;]+)/g)].flatMap(m=>categories(m[1])))]
}
export function acknowledgement(n:Notice){
 if(!n.manual)return '定时送达'
 if(n.sample)return (people[n.owner as Person]||'创建人')+' 发来的测试'
 return '本人预览'
}
export function untilDue(n:Notice){
 const ms=typeof n.deadline==='string'?Date.parse(n.deadline):n.deadline
 return ms&&Number.isFinite(ms)&&ms>n.at?'，提醒时距截止约 '+Math.ceil((ms-n.at)/60000)+' 分钟':''
}
export function planProblem(raw:string){
 const q=normalizePlan(raw)
 if(inquiry(q))return ''
 if(/告警.{0,12}(?:超过|大于|低于|至少|多于|达到|[><≥≤])|仅当|只有.+才|如果|一旦|满足.{0,6}时|(?:高于|超过|低于).{0,10}(?:时|才)/.test(q))return '暂不支持按数据条件触发。可另行设置固定时间检查，未创建提醒。'
 if(/元旦|国庆|春节|节假日|法定假日|调休|每月.*工作日|每月.*(?:倒数|第.{0,4}周)|每(?:隔)?(?:[2-9]\d*|1\d+|[两二三四五六七八九十]+)周|隔周|双周/.test(q))return '当前没有工作日日历或隔周规则。请选择实际日期，或按单次日期分别安排。'
 if(/(?:秒钟?|刻钟|天|日)后|(?:之前|以前)(?:提醒|通知)|(?:\d+|半)小时半/.test(q))return '请明确要执行的日期与时刻，或使用“90分钟后”。'
 if(/连续/.test(q)&&(!limits.test(q)||!/每天|每日/.test(q)||numberOf(q.match(limits)?.[2]||'0')<1||numberOf(q.match(limits)?.[2]||'0')>365))return '连续提醒请指定 1 至 365 天及每日时刻。'
 if(/(?:\d{1,2}月\d{1,2}[号日]|[一二三四五六七八九十]+月.{1,4}[号日])/.test(q))return '请补全年份和日期，例如 2027-01-05。'
 if(/周[一二三四五六日天]到周?[一二三四五六日天]/.test(q)&&!/每/.test(q))return '请明确仅本周还是每周执行。'
 if(/(?:周末|周[一二三四五六日天])[^，,。]*?\d.+工作日|工作日[^，,。]*?\d.+(?:周末|周[一二三四五六日天])\s*\d/.test(q)||splitPlans(q).length&&/工作日/.test(q))return '不同日期对应不同时刻，请分别核对两份计划。'
 if((assignments(q).length&&/值班台|控制台|值班员|全站|全体|所有人/.test(q))||/全站/.test(q)&&/控制台|值班台/.test(q))return '有多个接收人，请分开创建，逐一确认。'
 if(/(?:排除|不含|去掉|移除|不包括|不包含|剔除|不统计|不汇总)/.test(q)&&!excluded(q).length&&!/(?:不含|排除)周[一二三四五六日]/.test(q))return '无法判断要排除的内容，请指定汇总项或星期。'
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
 q=normalizePlan(q)
 const limited=q.match(limits)
 const targetDay=q.match(/(下周|下星期|本周|这周|(?<!每)周)([一二三四五六日天])/)
 const relative=q.match(/(?:(\d+|[零一二两三四五六七八九十]{1,3}|半)个?小时(?:零|又|和)?)?(?:(\d+|[零一二两三四五六七八九十]{1,3})分钟)?后/g)?.find(x=>x.length>1)
 const nextWeek=targetDay&&!/每|工作日|上周/.test(q)
 const date=q.match(/\d{4}-\d{2}-\d{2}/)?.[0]
 const once=!limited&&!!(relative||nextWeek||date||/明天|明早|明晚|后天|仅一次|一次性|今天|今晚/.test(q)&&!/每|工作日/.test(q))
 const freq=once?'once':/每月/.test(q)?'monthly':/每周|每星期|工作日/.test(q)?'weekly':/每天|每日|每晚|每早/.test(q)?'daily':old?.freq||(/月报/.test(q)?'monthly':/周报/.test(q)?'weekly':'daily')
 const incoming=assignments(q)
 const recipient=incoming.length===1?incoming[0]:/全站团队|所有人|全员|全体|发给全站|通知全站|提醒全站|全站接收|全站值班|给全站/.test(q)?'all':/值班控制台|控制台|值班台|值班员/.test(q)?'desk':/给我|提醒我|通知我|本人/.test(q)?profile:old?.recipient||profile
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
 const skip=[...q.matchAll(/(?:不含|排除)周([一二三四五六日])/g)].map(m=>week.indexOf(m[1])+1)
 const set=[...new Set(days)].filter(n=>!skip.includes(n))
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
 const omit=excluded(clean)
 const topics=categories(clean.replace(/(?:排除|不含|不要包含|不包括|不包含|去掉|移除|不带|不汇总|剔除|不统计)[^，,。；;]+/g,''))
 const startDate=limited?moveDay(today,limited[1]==='明天'||/明天起/.test(q)?1:0):freq==='once'?'':old?.startDate||''
 const stopDate=limited?moveDay(startDate,numberOf(limited[2])-1):freq==='once'?'':old?.stopDate||''
 const task=clean.match(/(?:提醒|通知)(?:我|给)?([^，。；@]*)/)?.[1]?.trim()
 const span=/昨日|昨天|前一天/.test(q)?'day':/上周/.test(q)?'week':/上月/.test(q)?'month':old?.span||'auto'
 const selected=topics.length&&(!old||/内容|主题|汇总|增加|移除|去掉|只报/.test(q))
  ?/增加|添加/.test(q)&&old?[...new Set([...old.topics,...topics])]:/移除|去掉/.test(q)&&old?old.topics.filter(k=>!topics.includes(k)):topics
  :old?.topics.slice()
 return {recipient,kind,freq,startDate,stopDate,atDate,weekday:set[0]||old?.weekday||1,moreDays:set.length?set.slice(1):old?.moreDays||[],
  monthday:day?Number(day[1]):old?.monthday||1,endMonth:last||(!day&&!!old?.endMonth),time:times[0]??old?.time??(once?'':'08:00'),
  extraTimes:times.length?times.slice(1):old?.extraTimes||[],basis:/上周|上月|昨天|昨日|前一天|完整周期/.test(q)?'calendar':old?.basis||'demo',span,
  title:old?.title||(kind==='summary'?'值班'+(freq==='once'?'汇总':names[freq]):(task||'巡站提醒').slice(0,40)),channel,note:old?.note||'',
  topics:(selected||(['alarms','quality','market','patrol'] as Config['topics'])).filter(t=>!omit.includes(t))}
}
export function suggest(q=''){return estimate(q,'desk','Asia/Shanghai')}

const clocks=new Map<string,Intl.DateTimeFormat>()
export function wall(ms:number,zone:string){
 if(!clocks.has(zone))clocks.set(zone,new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}))
 return clocks.get(zone)!.format(ms)
}
export const moveDay=(day:string,n:number)=>new Date(Date.parse(day)+86400000*n).toISOString().slice(0,10)
const weekDay=(day:string)=>new Date(day).getUTCDay()||7
// 只建议单次日期，工作日候选未经节假日历校正。
export function dateChoices(raw:string,zone:string,now=Date.now()){
 const q=normalizePlan(raw)
 const weekly=q.match(/(?:每(?:隔)?(?:2|两|二)周|双周|隔周)(?:的)?(?:周)?([一二三四五六日天])/)
 const monthly=/每月(?:的)?最后一?个?工作日/.test(q)
 if(!weekly&&!monthly||/调休|节假日|超过|低于|仅当|如果|只有|每隔\d+小时/.test(q))return []
 const local=wall(now,zone),today=local.slice(0,10)
 const dates:string[]=[]
 for(let n=0;n<70&&dates.length<2;n++){
  const d=moveDay(today,n),w=weekDay(d)
  if(weekly){
   if(w===week.indexOf(weekly[1].replace('天','日'))+1&&(!dates.length||d===moveDay(dates[0],14)))dates.push(d)
  }else if(w<=5&&moveDay(d,w===5?3:1).slice(0,7)!==d.slice(0,7))dates.push(d)
 }
 const prefix=weekly?weekly[0]:q.match(/每月(?:的)?最后一?个?工作日/)![0]
 return dates.map(d=>q.replace(prefix,d+' ')).filter(text=>{
  const rule=estimate(text,'desk',zone,now)
  return rule.freq==='once'&&rule.time&&rule.atDate+' '+rule.time>local&&!planProblem(text)
 })
}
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
  const from=rule.startDate&&rule.startDate>local.slice(0,10)?rule.startDate:local.slice(0,10)
  const day=rule.freq==='once'?rule.atDate:moveDay(from,i)
  if(rule.freq!=='once'&&rule.stopDate&&day>rule.stopDate)return null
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
