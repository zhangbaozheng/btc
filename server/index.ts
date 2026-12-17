import express from 'express';
import path from 'node:path';
import {Store} from './store.js';
import {QuoteHub} from './quotes.js';
import {eventsCsv,summarize,validDate,utcToday,addDays,type Mode} from '../src/model.js';
const app=express();app.disable('x-powered-by');const store=new Store();await store.init();const quotes=new QuoteHub();quotes.start();
app.use(express.json({limit:'16kb'}));
app.get('/api/quotes/stream',(req,res)=>{res.set({'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no'});res.flushHeaders();const send=(event:string,payload:unknown)=>res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);send('initial',{quote:quotes.quote,status:quotes.status,points:quotes.points,serverTime:Date.now()});const q=(v:unknown)=>send('quote',v),s=(v:unknown)=>send('status',v);quotes.on('quote',q);quotes.on('status',s);const keep=setInterval(()=>send('ping',{serverTime:Date.now(),status:quotes.status}),3000);req.on('close',()=>{clearInterval(keep);quotes.off('quote',q);quotes.off('status',s)})});
app.get('/api/quotes/snapshot',async(_req,res)=>{await quotes.snapshot();res.json({quote:quotes.quote,status:quotes.status,points:quotes.points,serverTime:Date.now()})});
app.post('/api/refresh',async(req,res)=>{if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host){res.status(403).json({error:'仅允许同源刷新'});return}try{await store.refresh();res.json({ok:!store.error,error:store.error,version:store.bundle?.version})}catch{res.status(502).json({error:store.error,retained:!!store.bundle})}});
app.get('/api/:kind',(req,res)=>{try{
 const kind=req.params.kind;if(!['snapshot','history','events','comparison'].includes(kind)){res.status(404).json({error:'接口不存在'});return}
 const mode=(req.query.mode??'total') as Mode;if(!['total','issuance'].includes(mode))throw new Error('mode 必须为 total 或 issuance');
 const from=String(req.query.from??(kind==='events'?'2012-01-01':'0001-01-01')),to=String(req.query.to??'9999-12-31');if(!validDate(from)||!validDate(to)||from>to)throw new Error('日期范围无效');
 const halving=String(req.query.halving??'all');if(!['all','near','other'].includes(halving))throw new Error('halving 必须为 all / near / other');if(req.query.format&&!['json','csv'].includes(String(req.query.format)))throw new Error('format 必须为 json / csv');
 const b=store.bundle;if(!b){res.status(503).json({error:store.error??'没有有效日线快照。请重试同步，或用 npm run import -- 文件路径 导入规范 CSV。'});return}
 const meta=store.meta(mode);res.set('Cache-Control','no-store');
 if(kind==='snapshot'){const s=b.snapshots[mode];if(!s){res.status(503).json({...meta,error:'此口径没有连续 365 天有效数据'});return}res.json({...s,...meta})}
 else if(kind==='history')res.json({...meta,days:b.series[mode].filter(d=>d.date>=from&&d.date<=to).map(d=>({...d,halving:b.halvings.some(h=>h.date_utc.slice(0,10)===d.date)}))});
 else if(kind==='comparison')res.json({...meta,rows:b.comparison});
 else {const es=b.events[mode].filter(e=>e.start>=from&&e.start<=to&&(halving==='all'||(halving==='near'?e.halving:!e.halving)));const range=b.series[mode].filter(d=>d.date>='2012-01-01');const valid=range.filter(d=>d.M!==null);if(req.query.format==='csv'){res.set('Content-Type','text/csv; charset=utf-8').set('Content-Disposition',`attachment; filename="btc-events-${mode}-${b.version}.csv"`).send(eventsCsv(es,mode,b.version));return}res.json({...meta,events:es,summary:summarize(es),coverage:{from:valid[0]?.date,to:valid.at(-1)?.date,validDays:valid.length,belowDays:valid.filter(d=>d.M!<.5).length},belowDays:valid.filter(d=>d.M!<.5).map(d=>({date:d.date,ratio:d.M,event:es.find(e=>d.date>=e.start&&d.date<=e.end)?.id??null,halving:b.halvings.some(h=>h.date_utc.slice(0,10)===d.date)}))})}
 }catch(e){res.status(400).json({error:(e as Error).message})}});
const production=process.argv.includes('--production');if(production){app.use(express.static(path.resolve('dist')));app.get('*',(_req,res)=>res.sendFile(path.resolve('dist/index.html')))}else {const {createServer}=await import('vite');const vite=await createServer({server:{middlewareMode:true},appType:'spa'});app.use(vite.middlewares)}
const port=Number(process.env.PORT??4317);const server=app.listen(port,'127.0.0.1',()=>console.log(`SATOSHI http://localhost:${port} | ${store.bundle?.version??'no daily data'}`));
// One scheduler per long-running process; UTC 02:00 + up to three 15-minute retries.
let scheduledDay='';let retries=0;let retryAt=0;setInterval(()=>{const now=new Date();const day=utcToday();if(now.getUTCHours()===2&&scheduledDay!==day){scheduledDay=day;retries=0;retryAt=Date.now()}if(retryAt&&Date.now()>=retryAt){retryAt=0;void store.refresh(true).catch(()=>{if(retries++<3)retryAt=Date.now()+15*60000})}},30000).unref();
if(!store.bundle)void store.refresh().catch(()=>{});
process.on('SIGTERM',()=>{quotes.stop();server.close()});
