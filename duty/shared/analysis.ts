// SPDX-FileCopyrightText: 2026 object not found
// SPDX-License-Identifier: MIT

export type Tool='overview'|'devices'|'market'|'activity'|'incidents'|'ack'|'switch'|'create'
export type Jump={tool:Tool;site?:number;day?:string;code?:string;alert?:number;metric?:string;at?:number}
export type Site={id:number;name:string;zone:string;powerKw:number;capacityKwh:number}
export type Screen='compare'|'stop'|'brief'|'power'|'alarm'|'records'|'trade'|'handover'|'patrol'|'help'|'actions'|'boundary'
export type Scene='base'|'lost'|'late'|'repeat'|'unavailable'
export type Action='reschedule'|'dispatch'|'check'|'close'|'handover'|'reassign'|'cancel'|'return'|'resolve'
export const kinds={temperatureC:['温度','°C'],soc:['荷电状态','%'],powerKw:['设备功率','kW'],pvKw:['光伏功率','kW'],gridKw:['电网功率','kW'],loadKw:['负荷功率','kW']}
export type Metric=keyof typeof kinds
export const metrics=Object.keys(kinds) as Metric[]
export type Sample={ts:number; deviceCode:string} & Record<Metric,number|null>
export type Incident={note?:string;ackBy?:string;id:number;deviceCode:string;openedMs:number;ackMs:number|null;recoveredMs:number|null;rule:string;reading:number;historical?:boolean}
export type Assignment='a'|'b'
export const team={a:'巡站 A',b:'巡站 B',desk:'控制台'}
export const stages={open:'等待巡站',checked:'等待复核',follow:'待跟进',closed:'已完成',cancelled:'已撤回'}
export type Entry={reading?:number;measuredAt?:number;snapshot?:string;profile?:keyof typeof team;taskId?:number;assignee?:Assignment;owner?:string;due?:string;id:number;site:number;source:string;at:number;type:Action;day:string;code:string;text:string;result?:string}
export type Task=Entry&{retest?:boolean;reason?:string;previous?:Entry;stage:keyof typeof stages;assigned:Assignment;amendment?:Entry;owner:string;due:string;lead?:number;value:number|null;metric:Metric;point:number;report:Entry|null;alert:number|null;closing?:Entry}
export type Journal={reports?:Partial<Record<keyof typeof team,Entry>>;rev:number;session:string;updates:number;since:number;entries:Entry[];tasks:Task[];report:Entry|null}
export type Snapshot={
 zone:string;
 compare?:{start:string;end:string;sum:number;count:number}[];id:number;role:string;day:string;baseDay:string;start:number;code:string;ess:string;rows:Sample[];storage:Sample[];latest:Sample[];
 devices:{code:string;name:string;kind:string}[];alerts:Incident[];pending:number;active:number;total:number;
 market:{contributions?:{index:number;amount:number}[];version:number;confirmed:number|null;settled:number|null;estimate:number;amount:number|null;source:string}|null;
 signature:string;book:Journal
}
export const step=900000
export const num=(n:number|null|undefined)=>n==null?'—':n.toLocaleString('zh-CN',{maximumFractionDigits:6})
export const incidentName=(a:Incident)=>a.rule==='HIGH_TEMP'?'温度偏高':a.rule==='LOW_SOC'?'荷电状态偏低':a.rule
export const alertMetric=(a:Incident):Metric=>a.rule==='HIGH_TEMP'?'temperatureC':'soc'
export function relevant(list:Incident[]){
 return list.find(a=>!a.ackMs&&!a.historical&&!a.recoveredMs)??list.find(a=>!a.ackMs)??list.find(a=>!a.historical&&!a.recoveredMs)
}
export function slots(rows:Sample[],start:number,scene:Scene,field:Metric){
 const map=new Map<number,Sample>()
 let offgrid=0,duplicates=0
 const data=rows.slice()
 if(scene==='repeat'&&data[28])data.push(data[28])
 for(const point of data){
   const i=(point.ts-start)/step
   if(!Number.isInteger(i)||i<0||i>=96){offgrid++;continue}
   if(map.has(i)){duplicates++;continue}
   if(scene==='lost'&&i>=46&&i<=50)continue
   map.set(i,point)
 }
 const values=Array.from({length:96},(_,i)=>map.get(i)?.[field]??null)
 const found=values.filter((v):v is number=>v!==null)
 const gaps=values.flatMap((v,i)=>v===null?[i]:[])
 return {values,gaps,count:found.length,max:found.length?Math.max(...found):null,
 min:found.length?Math.min(...found):null,offgrid,duplicates,late:scene==='late'&&map.has(28)}
}
export const preferred=(kind?:string):Metric=>kind==='BMS'?'temperatureC':kind==='PV'?'pvKw':kind==='METER'?'gridKw':'powerKw'
export function intent(raw:string){
 const q=raw.toLowerCase().trim().replace(/能不能|可不可以|是否可以/g,'可以')
 let screen:Screen|'same'='help'
 let metric:Metric|undefined,tool:Tool|undefined
 if(/温度|温升|高温|°c/.test(q))metric='temperatureC'
 else if(/soc|荷电|剩余电量/.test(q))metric='soc'
 else if(/并网|电网|双向|关口/.test(q))metric='gridKw'
 else if(/负荷|用电/.test(q))metric='loadKw'
 else if(/光伏|屋顶/.test(q))metric='pvKw'
 else if(/功率|充电|充放|放电|待机|电量/.test(q))metric='powerKw'
 if(/不需要|不要|不用|请勿|暂不|别再|别给|别发|别派|禁止|不能|先不|如果|除非|若.{1,30}(则|才|就)|没有.+就/.test(q))screen='stop'
 else if(/功率.{0,9}(调到|调为|调至|设为|改成|改为|设置|设成)|打开.*(开关|接触器)|关掉|启动.*(pcs|逆变器|设备)|关闭.*(pcs|设备|开关)|切断|下发|启停|开机|关机|自动.*确认|直接确认|报单|付款|调度|控制设备|清空|删除|帮我确认|代我确认|设置功率|执行充|执行放/.test(q))screen='boundary'
 else if(/对比|比较|相比|环比|上周|本周|同比|和今天比|与今天比|和昨天比|功率差/.test(q))screen='compare'
 else if(/接班.*先|先看什么|手里.*(没|待)|先做哪|最重要的|谁该做|优先处理|还有哪些事|最急|当前风险/.test(q))screen='brief'
 else if(/事情要做|要做什么|待处理事项|没做|没办完|逾期|待办|任务数量|几项|还剩|未完成|未完|需跟进|待跟进|待处理|哪些任务|先处理|当班|下一步|优先级/.test(q))screen='brief'
 else if(/影响哪些|原因|为什么报警|告警依据|影响范围/.test(q))screen='alarm'
 else if(/交班|交接|班报|小结|值班记录|总结/.test(q))screen='handover'
 else if(/派给|巡站|去现场|派发|现场|回执|手机|派单|核查单|交给|任务进度/.test(q))screen='patrol'
 else if(/结算|申报|交易|收益|96|账单|偏差|计量/.test(q))screen='trade'
 else if(/告警|报警|未处理|异常|警报|处置|待确认|恢复|故障/.test(q))screen='alarm'
 else if(/审计|操作日志|谁操作|谁改/.test(q)){screen='actions';tool='activity'}
 else if(/台账|登记|添加设备|设备列表|注册/.test(q)){screen='actions';tool='devices'}
 else if(/建站|新建.*站|添加电站/.test(q)){screen='actions';tool='create'}
 else if(/能量流|总览|大屏/.test(q)){screen='actions';tool='overview'}
 else if(/依据|证据|明细|原始|数据来源|哪条|记录|列表|样本/.test(q))screen='records'
 else if(metric||/曲线|走势|没了|缺|断流|中断|数据|补传|重复|趋势|最高|最低|峰值|几点|升高|下降|骤降|\d{1,2}[:：]\d{2}/.test(q))screen='power'
 else if(/值班|今天先|这班|当班|开始|先做|下一步|怎么办|关注|建议|情况|待办|概览|站况|你好|首页/.test(q))screen='brief'
 else if(/这台|这一台|只看|昨天|昨日|前一日|今天|当日|当天|切回|上一天|回放日|换到|换成|切换|切到|[a-z]+-\d+|\d{4}-\d\d-\d\d/.test(q))screen='same'
 return {screen,metric,tool}
}
export function seriesPath(values:(number|null)[],low:number,high:number){
 let path='',pen=false
 values.forEach((value,i)=>{
  if(value===null){pen=false;return}
  path+=(pen?'L':'M')+(i*900/95).toFixed(2)+' '+(142-(value-low)*126/(high-low||1)).toFixed(2)+' '
  pen=true
 })
 return path
}
export function hour(ts:number,zone:string){
 try{return new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:zone}).format(ts)}
 catch{return new Date(ts).toISOString().slice(11,16)+' UTC'}
}
export const actionName={reschedule:'调整跟进',resolve:'解决跟进',return:'退回补充',cancel:'撤回核查',reassign:'改派核查',dispatch:'派发核查',check:'巡站回执',close:'值班复核',handover:'保存交班'}
export const scenes:Record<Scene,string>={base:'原始回放',lost:'缺测演练',late:'迟到演练',repeat:'重复演练',unavailable:'AI 不可用'}
