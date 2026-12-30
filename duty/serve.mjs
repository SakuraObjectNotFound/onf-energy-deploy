// SPDX-FileCopyrightText: 2026 object not found
// SPDX-License-Identifier: MIT
import {journal} from './journal.mjs'
import {moveDay} from './periods.mjs'
import http from 'node:http'
import { readFile } from 'node:fs/promises'
import { createHash, randomUUID } from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {scheduler} from './reminders.mjs'

const port=Number(process.argv[2]||8786), apiPort=Number(process.argv[3]||8787)
const host='127.0.0.1', origin=`http://${host}:${port}`, upstream=`http://${host}:${apiPort}`
const headers={'X-ONF-Energy':'1'}
const privateFile=prefix=>fileURLToPath(new URL('./output/private/'+prefix+'-'+port+'.json',import.meta.url))
const get=async url=>{
  const res=await fetch(upstream+'/api/'+url,{headers,signal:AbortSignal.timeout(7500),redirect:'error'})
  if(!res.ok)throw new Error('API '+res.status)
  return res.json()
}
const session=randomUUID()
const {state,change,maps:journals}=journal(privateFile('journal'),session)
const stamp=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0,20)
function dayOf(ts,zone){
  try{return new Intl.DateTimeFormat('sv-SE',{timeZone:zone}).format(ts)}
  catch{return new Date(ts).toISOString().slice(0,10)}
}
async function snapshot(id,query){
  const path='stations/'+id+'/'
  const [user,sites,devices,inc,latest]=await Promise.all([get('me'),get('stations'),get(path+'devices'),get(path+'incidents/page?size=50'),get(path+'telemetry/latest')])
  const site=sites.find(s=>s.id===id)
  if(!user.demo||!site)throw new Error('Not the demo')
  const book=state(id)
  const last=Math.max(0,...latest.map(s=>s.ts))
  const baseDay=last?dayOf(last,site.zone):'2026-08-21'
  const wanted=query.get('day')||baseDay
  if(!/^\d{4}-\d\d-\d\d$/.test(wanted)||!Number.isFinite(Date.parse(wanted))||new Date(wanted).toISOString().slice(0,10)!==wanted)throw Error('date')
  const day=await get(path+'market/'+wanted)
  const start=day.startMs
  const focus=inc.items.find(a=>!a.ackMs&&!a.historical&&!a.recoveredMs)??inc.items.find(a=>!a.ackMs)??inc.items.find(a=>!a.historical&&!a.recoveredMs)
  const ess=devices.find(d=>d.kind==='ESS')?.code||''
  const code=query.get('device')||focus?.deviceCode||ess||devices[0]?.code||''
  if(code&&!devices.some(x=>x.code===code))throw new Error('Unknown device')
  const fetchDay=device=>device?get(path+'telemetry?'+new URLSearchParams({deviceCode:device,from:start,to:start+86400000,limit:97})):Promise.resolve([])
  const [rows,extra]=await Promise.all([fetchDay(code),ess===code?Promise.resolve([]):fetchDay(ess)])
  const storage=ess===code?rows:extra
  const rev=day.latest,market=rev?{version:rev.meta.version,confirmed:rev.meta.confirmedAt,settled:rev.meta.settledAt,estimate:rev.plan.amount,amount:rev.settlement?.amount??null,source:rev.settlement?.origin?.kind||'',contributions:(rev.settlement?.lines||[]).map((line,index)=>({index,amount:line.adjustment})).filter(v=>Number.isFinite(v.amount)).sort((a,b)=>Math.abs(b.amount)-Math.abs(a.amount)).slice(0,3)}:null
  const reading={id,powerKw:site.powerKw,zone:site.zone,day:wanted,baseDay,start,code,ess,rows,storage,latest,devices,alerts:inc.items,pending:inc.pending,active:inc.active,total:inc.total,market}
  if(query.get('compare')==='week'){
    const monday=moveDay(baseDay,1-(new Date(baseDay).getUTCDay()||7))
    reading.compare=await Promise.all([moveDay(monday,-7),monday].map(async start=>{
      let count=0,sum=0
      const end=moveDay(start,6)
      for(let i=0;i<7;i++){
        const bill=(await get(path+'market/'+moveDay(start,i))).latest?.settlement
        if(Number.isFinite(bill?.amount)){count++;sum+=bill.amount}
      }
      return {start,end,sum,count}
    }))
  }
  return {...reading,role:user.role,signature:stamp(reading),book}
}

const jobs=scheduler({file:fileURLToPath(new URL('./output/private/tasks-'+port+'.json',import.meta.url)),get,snapshot,session,journals})
const mime={html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml',json:'application/json',webmanifest:'application/manifest+json',png:'image/png',ico:'image/x-icon',txt:'text/plain',woff2:'font/woff2'}
const server=http.createServer(async(req,res)=>{
  const send=(status,data,type='json')=>{
    if(res.headersSent)return
    res.writeHead(status,{'Content-Type':mime[type]+'; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'SAMEORIGIN'})
    res.end(type==='json'?JSON.stringify(data):data)
  }
  try{
    if(req.headers.host!==origin.slice(7)||!req.url?.startsWith('/')||req.url.startsWith('//'))return send(403,{})
    const url=new URL(req.url,origin), path=url.pathname
    if(url.origin!==origin||req.headers.origin&&req.headers.origin!==origin)return send(403,{})
    const profile=req.headers['x-onf-profile']||'desk'
    if(!['desk','a','b'].includes(profile))return send(403,{})
    if(path==='/review-health')return send(200,{release:5,name:'ONF-AI',port,apiPort,tasks:true,entries:[...journals.values()].reduce((n,b)=>n+b.rev,0)})
    const taskPath=path.match(/^\/reminders\/([1-9]\d{0,8})$/)
    if(taskPath){
      if(req.headers['x-onf-energy']!=='1'||req.headers.authorization||!['GET','POST'].includes(req.method))return send(403,{})
      const id=Number(taskPath[1])
      const [actor,sites]=await Promise.all([get('me'),get('stations')])
      const site=sites.find(s=>s.id===id)
      if(!actor.demo||!site||!['operator','inspector'].includes(actor.role))return send(403,{})
      if(req.method==='GET')return send(200,jobs.read(id,profile))
      if(req.headers.origin!==origin||req.headers['content-type']!=='application/json')return send(403,{})
      let body=''
      req.setEncoding('utf8')
      for await(const chunk of req){body+=chunk;if(body.length>4096)return send(413,{})}
      try{return send(200,await jobs.change(site,JSON.parse(body),profile))}
      catch(e){if(e.status)return send(e.status,{message:e.message});throw e}
    }
    if(path.startsWith('/api/')||path.startsWith('/shift/')){
      if(req.headers['x-onf-energy']!=='1'||!['GET','POST','PUT','PATCH','DELETE'].includes(req.method))return send(403,{})
      if(path.startsWith('/api/')){
        const pass={...headers}
        for(const name of ['authorization','content-type','content-length','if-match','idempotency-key'])if(req.headers[name])pass[name]=req.headers[name]
        const proxy=http.request({hostname:host,port:apiPort,path:path+url.search,method:req.method,headers:pass,timeout:24000},reply=>{
          if(reply.statusCode<300&&req.method!=='GET')for(const book of journals.values())book.updates++
          res.writeHead(reply.statusCode,{'content-type':reply.headers['content-type']||'application/json','cache-control':'no-store'})
          reply.pipe(res)
        })
        proxy.on('error',()=>send(502,{message:'演示服务不可用'}))
        proxy.on('timeout',()=>proxy.destroy())
        req.pipe(proxy);return
      }
      const match=path.match(/^\/shift\/([1-9]\d{0,8})(\/revision)?$/)
      if(!match)return send(404,{})
      const id=Number(match[1])
      if(match[2]&&req.method==='GET'){
        const {rev,updates}=journals.get(id)||{rev:0,updates:0};const active=state(id).tasks.filter(t=>profile==='desk'?t.stage==='checked'||t.stage==='follow'&&Date.parse(t.due)<=Date.now():['open','follow'].includes(t.stage)&&t.assigned===profile)
        const feed=jobs.read(id,profile)
        return send(200,{session,rev,updates,alerts:active.map(t=>t.id),valid:state(id).tasks.filter(t=>t.assigned===profile&&!['cancelled','closed'].includes(t.stage)).map(t=>t.id),messages:feed.items.filter(i=>!i.manual).map(i=>({id:i.id,unread:i.unread})),notices:feed.items.filter(x=>x.unread).length,feed:feed.rev})
      }
      if(req.method==='GET')return send(200,await snapshot(id,url.searchParams))
      if(req.method!=='POST'||req.headers.origin!==origin||req.headers.authorization)return send(403,{})
      let payload=''
      req.setEncoding('utf8')
      for await(const chunk of req){payload+=chunk;if(payload.length>56000)return send(413,{})}
      const input=JSON.parse(payload), current=await snapshot(id,url.searchParams)
      const [status,result]=change(current,input,profile)
      return send(status,typeof result==='string'?{message:result}:result)
    }
    if(!['GET','HEAD'].includes(req.method))return send(405,{})
    if(path==='/mobile'){res.writeHead(302,{Location:'/mobile/'});res.end();return}
    const mobile=path.startsWith('/mobile/'),filename=path.slice(mobile?8:1)||'index.html'
    if(!/^(?:assets\/)?[A-Za-z0-9_.-]+$/.test(filename)||filename.includes('..'))return send(404,{})
    const ext=filename.split('.').at(-1)
    if(!Object.hasOwn(mime,ext))return send(404,{})
    const folder=['phone.html','phone.css','phone.js'].includes(filename)?'./':mobile?'../../onf-energy-app/dist/':'../../onf-energy-console/dist/'
    const file=await readFile(new URL(folder+filename,import.meta.url))
    send(200,filename==='index.html'?file.toString().replace('<head>','<head><meta name="onf-duty" content="5">'):file,ext)
  }catch(error){
    if(error.code==='ENOENT')return send(404,{})
    send(502,{message:'暂时无法核对站点数据，请刷新。'})
  }
})
if(!(await get('me')).demo)throw Error('Requires demo mode')
server.listen(port,host,()=>{
  console.log('ONF Energy · '+origin+' · local demo')
  const check=()=>jobs.tick().catch(()=>console.error('Unable to persist task changes.'))
  void check()
  setInterval(check,10000).unref()
})
