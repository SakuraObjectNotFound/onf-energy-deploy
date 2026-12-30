// SPDX-FileCopyrightText: 2026 object not found
// SPDX-License-Identifier: MIT
import type {Task,Snapshot,Metric} from './analysis'

const digit=(x:string)=>'零一二三四五六七八九'.indexOf(x.replace('两','二'))
function numberOf(x:string){
 if(/^\d+$/.test(x))return Number(x)
 if(!x.includes('十'))return Number([...x].map(digit).join(''))
 const [a,b]=x.split('十')
 return (a?digit(a):1)*10+(b?digit(b):0)
}
export function timePoints(q:string){
 q=q.replace(/(?:[零一二两三四五六七八九十\d]+|半)个?小时(?:内|后|前)?/g,'')
 const points:number[]=[]
 let phase=''
 for(const m of q.matchAll(/(凌晨|早上|上午|中午|下午|傍晚|晚上|晚)?\s*(?:(\d{1,2})[:：](\d+)|(\d{1,2}|[零一二两三四五六七八九十]{1,3})(?:点(?:钟)?|时(?!间|长|段|点|刻))(半|[\d零一二两三四五六七八九十]{1,3})?分?)/g)){
  let h=numberOf(m[2]||m[4])
  const n=m[5]==='半'?30:numberOf(m[3]||m[5]||'0')
  if(m[1])phase=m[1]
  if(/下午|晚/.test(phase)&&h<12)h+=12
  if(h===12&&/凌晨/.test(phase))h=0
  if(h>23||n>59||m[3]&&m[3].length!==2)return {points:[],issue:'时间无效，请按 00:00 至 23:59 输入。'}
  if(n%15)return {points:[],issue:'没有该分钟的采样。请选择相邻的 15 分钟时刻。',near:Math.floor((h*60+n)/15)}
  points.push(h*4+n/15)
 }
 return {points:[...new Set(points)],issue:''}
}
export function devicesFor(q:string,devices:Snapshot['devices']){
 const exactNames=devices.filter(d=>/[.:]/.test(d.code)&&q.toUpperCase().includes(d.code.toUpperCase()))
 for(const d of exactNames)q=q.replace(new RegExp(d.code.replaceAll('.','\\.'),'ig'),' ')
 const words=q.match(/[a-z][a-z\d]*(?:[-_][a-z\d]+)*/gi)||[]
 const compact=(s:string)=>s.toUpperCase().replace(/[-_]/g,'')
 const known=new Set([...exactNames,...devices.filter(d=>q.includes(d.name))])
 const unknown:string[]=[]
 for(const word of words){
  const exact=devices.filter(d=>d.code.toUpperCase()===word.toUpperCase())
  if(!exact.length&&!/\d|[-_]/.test(word))continue
  const matches=exact.length?exact:devices.filter(d=>compact(d.code)===compact(word))
  if(!matches.length)unknown.push(word)
  for(const d of matches)known.add(d)
 }
 return {known:[...known],unknown:unknown[0]}
}
export function readingError(metric:Metric,value:unknown,rating?:number){
 if(typeof value!=='number'||!Number.isFinite(value))return '请填写本次复测读数。'
 if(metric==='soc')return value<0||value>100?'荷电状态应在 0–100% 之间。':''
 if(metric==='temperatureC')return value< -273.15||value>1000?'温度超出演示量程，请核实 °C 和读数。':''
 if((metric==='loadKw'||metric==='pvKw')&&value<0)return '请核对功率方向和单位。'
 if(Math.abs(value)>((metric==='powerKw'||metric==='pvKw')&&rating?rating*2:10000000))return '超出演示复测量程，请核对设备额定值及 kW 单位。'
 return ''
}
export const taskVersion=(t:Task)=>Math.max(t.id,t.amendment?.id||0,t.report?.id||0,t.closing?.id||0)
export const shouldMeasure=(t:Task)=>t.stage==='follow'||!!t.retest
export function manualNotes(value:string){
 return value.split(/\r?\n/).filter(s=>!/^(\s*【.*】.*交班|告警快照：|采样：|计量：|交易：|(?:本人|全站)未结核查 |#\d+ · .* · (等待巡站|等待复核|待跟进) · |下一步：|人工补充[：:]?$)/.test(s)).join('\n').trim()
}
export function withNotes(base:string,notes:string){
 return base+(notes.trim()?'\n人工补充：\n'+notes.trim():'')
}
export function matchesQueue(text:string,tasks:Task[],desk:boolean){
 const lines=text.split(/\r?\n/)
 const counts=lines.filter(s=>/^(全站|本人)未结核查 /.test(s))
 const rows=lines.filter(s=>/^#\d+ · .* · (等待巡站|等待复核|待跟进) · /.test(s))
 if(!counts.length&&!rows.length&&!tasks.length)return true
 if(counts.length!==1||counts[0]!== (desk?'全站':'本人')+'未结核查 '+tasks.length+' 单'||rows.length!==tasks.length)return false
 return tasks.every(t=>{
  const stage={open:'等待巡站',checked:'等待复核',follow:'待跟进',closed:'已完成',cancelled:'已撤回'}[t.stage]
  return rows.some(s=>s.startsWith('#'+t.id+' · '+t.code+' · '+stage+' · 巡站 '+t.assigned.toUpperCase()+' · '+t.day+' '))
 })
}

// 无年份日期以本站回放年为准。禁止让无效的日期退回最近读数。
export function questionDay(q:string,base:string){
 const m=q.match(/(?:(\d{4})(?:年|[-/]))?(\d{1,2})(?:月|[-/])(\d{1,2})[日号]?/)
 if(!m||!m[1]&&!m[0].includes('月')&&!m[0].includes('/'))return ''
 return [m[1]||base.slice(0,4),m[2].padStart(2,'0'),m[3].padStart(2,'0')].join('-')
}
export function energyRange(q:string,points:number[]){
 if(/前天|昨天|昨日/.test(q)&&/今天|当日|回放日/.test(q))return {issue:'请分别查询两个日期，不能把单日数值当作两日差额。'}
 if(points.length===2&&/到|至|~|～|—|\d\s*-\s*\d/.test(q)){
  if(points[0]>=points[1])return {issue:'结束时刻须晚于开始时刻，请分日查询。'}
  return {first:points[0],end:points[1]}
 }
 if(points.length)return {issue:'请提供完整区间，如 15:00 到 17:00。单个采样点只能核对功率。'}
 if(/上午|午前|上半天/.test(q))return {first:0,end:48}
 if(/下午|晚上|小时|时段|清晨|傍晚|早上|夜间|分钟/.test(q))return {issue:'请指定起止时刻，例如 14:00 到 18:00。'}
 return {first:0,end:96}
}
export function samplingWindow(q:string){
 return /那时|同一时段|那个点|当时|那一刻|同一时刻|同一时间|这时候|此时|同时刻|那时候|那会儿|同一刻/.test(q)
}
export function requestedMetrics(q:string){
 const pairs:[RegExp,Metric][]=[[/温度|温升/,'temperatureC'],[/SOC|荷电/i,'soc'],[/光伏|屋顶/,'pvKw'],[/负荷|用电/,'loadKw'],[/并网|电网/,'gridKw']]
 return pairs.filter(([p])=>p.test(q)).map(([,k])=>k)
}
export function requiresReason(t?:Task){
 return t?.stage==='checked'&&t.report?.result==='match'&&t.report?.reading!=null
}
export function taskConflict(t?:Task){
 if(!t)return ''
 const label='核查单 #'+t.id
 if(t.stage==='cancelled'||t.stage==='closed')return label+(t.stage==='cancelled'?' 已撤回':' 已完成')+'，请停止提交。'
 return label+' 已更新，现由巡站 '+t.assigned.toUpperCase()+' 负责。请刷新查看最新安排。'
}
