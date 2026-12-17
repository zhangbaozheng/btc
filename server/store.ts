import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import initSqlJs from 'sql.js';
import {parse} from 'csv-parse/sync';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {addDays,compute,events,comparisons,snapshot,utcToday,validDate,type InputDay,type Mode,type Halving} from '../src/model.js';
import {proxyUrl} from './network.js';
const exec=promisify(execFile);
export const DATA=path.resolve(process.env.DATA_DIR??'data');
export const CSV_URL='https://raw.githubusercontent.com/coinmetrics/data/master/csv/btc.csv';
export const API_URL='https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=PriceUSD,IssTotNtv,FeeTotNtv&frequency=1d&page_size=10000&start_time=2009-01-01';
export const mapping={date:'time',price_usd:'PriceUSD',issuance_btc:'IssTotNtv',fees_btc:'FeeTotNtv'};
export type Bundle=ReturnType<typeof makeBundle>;
function makeBundle(rows:InputDay[],source:string,syncedAt:string,version:string,demo:boolean,halvings:Halving[]){
 const total=compute(rows,'total'),issuance=compute(rows,'issuance');
 return {source,syncedAt,version,demo,halvings,mapping,rows,series:{total,issuance},snapshots:{total:snapshot(total),issuance:snapshot(issuance)},events:{total:events(total,halvings,addDays(utcToday(),-1)),issuance:events(issuance,halvings,addDays(utcToday(),-1))},comparison:comparisons(total,issuance)};
}
export function parseCsv(text:string,upstream=false):InputDay[]{
 const records=parse(text,{columns:true,skip_empty_lines:true,bom:true}) as Record<string,string>[];
 if(!records.length)throw new Error('CSV 无数据');
 const cols=upstream?mapping:{date:'date',price_usd:'price_usd',issuance_btc:'issuance_btc',fees_btc:'fees_btc'};
 for(const name of Object.values(cols))if(!(name in records[0]))throw new Error(`缺少必需字段 ${name}；请使用 date,price_usd,issuance_btc,fees_btc 规范 CSV`);
 const num=(s:string)=>s.trim()===''?null:Number.isFinite(Number(s))?Number(s):null;
 const map=new Map<string,InputDay>();
 for(const r of records){const date=r[cols.date];if(!validDate(date))throw new Error(`非法日期 ${date}`);if(date>=utcToday())continue;const row={date,P:num(r[cols.price_usd]),I:num(r[cols.issuance_btc]),F:num(r[cols.fees_btc])};const prev=map.get(date);if(prev&&JSON.stringify(prev)!==JSON.stringify(row))throw new Error(`冲突行：${date}；整个导入已拒绝`);map.set(date,row)}
 return [...map.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
export async function download(url:string,timeout=180000){
 // Honor existing proxy; same-source direct retry handles destinations excluded by proxy policy.
 for(const proxy of proxyUrl?[proxyUrl,undefined]:[undefined]){try{const {stdout}=await exec(process.platform==='win32'?'curl.exe':'curl',['--fail','--silent','--show-error','--location','--max-time',String(timeout/1000),...(proxy?['--proxy',proxy]:[]),url],{maxBuffer:30*1024*1024,timeout:timeout+2000,windowsHide:true});return stdout}catch{/* do not leak proxy credentials from command errors */}}
 throw new Error(`${new URL(url).hostname} 下载失败或超时；已有快照未覆盖`);
}
export async function fetchDaily(){
 let url=API_URL;const records:Record<string,string>[]=[];
 for(let page=0;url&&page<30;page++){const obj=JSON.parse(await download(url,60000));if(!Array.isArray(obj.data))throw new Error('Coin Metrics 响应缺少 data');records.push(...obj.data);const next=obj.next_page_url as string|undefined;if(next&&!next.startsWith('https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?'))throw new Error('分页地址不符合固定来源');url=next??''}
 if(url)throw new Error('分页未完成，拒绝不完整快照');
 const fields=['time','PriceUSD','IssTotNtv','FeeTotNtv'];if(!records.length||!fields.every(k=>k in records[0]))throw new Error('API 必需字段缺失');
 const csv=fields.join(',')+'\n'+records.map(r=>fields.map(k=>k==='time'?r[k].slice(0,10):r[k]??'').join(',')).join('\n');
 return {rows:parseCsv(csv,true),raw:JSON.stringify(records)};
}
export class Store{
 bundle:Bundle|null=null;error:string|null=null;private lastAttempt=0;private inflight:Promise<void>|null=null;
 async init(){await fs.mkdir(DATA,{recursive:true});try{const SQL=await initSqlJs();const db=new SQL.Database(await fs.readFile(path.join(DATA,'terminal.sqlite')));const item=db.exec('SELECT payload FROM snapshots WHERE id=1')[0]?.values[0]?.[0];db.close();if(item){const p=JSON.parse(String(item));this.bundle=makeBundle(p.rows,p.source,p.syncedAt,p.version,p.demo,p.halvings)}}catch(e){if((e as NodeJS.ErrnoException).code!=='ENOENT')this.error=String(e)}}
 async commit(rows:InputDay[],source:string,demo=false){
  let halvings:Halving[]=[];try{halvings=JSON.parse(await fs.readFile(path.join(DATA,'halvings.json'),'utf8'))}catch{/* unverified means unknown */}
  const version=createHash('sha256').update(JSON.stringify({rows,source,demo,halvings,formula:'1.1'})).digest('hex').slice(0,16);const syncedAt=new Date().toISOString();const next=makeBundle(rows,source,syncedAt,version,demo,halvings);
  if(!next.snapshots.total&&!next.snapshots.issuance)throw new Error('无连续 365 天有效数据；保留原快照');
  if(this.bundle&&!demo&&!this.bundle.demo&&next.snapshots.total&&this.bundle.snapshots.total&&next.snapshots.total.date<this.bundle.snapshots.total.date)throw new Error('上游有效覆盖回退，保留原快照');
  const SQL=await initSqlJs();const db=new SQL.Database();db.run('CREATE TABLE snapshots(id INTEGER PRIMARY KEY,payload TEXT NOT NULL)');db.run('CREATE TABLE daily(date TEXT PRIMARY KEY,price_usd REAL,issuance_btc REAL,fees_btc REAL)');db.run('BEGIN');const st=db.prepare('INSERT INTO daily VALUES(?,?,?,?)');for(const row of rows)st.run([row.date,row.P,row.I,row.F]);st.free();db.run('INSERT INTO snapshots VALUES (1,?)',[JSON.stringify({rows,source,version,syncedAt,demo,halvings})]);db.run('COMMIT');const bytes=db.export();db.close();await fs.writeFile(path.join(DATA,'terminal.sqlite.tmp'),bytes);await fs.rename(path.join(DATA,'terminal.sqlite.tmp'),path.join(DATA,'terminal.sqlite'));this.bundle=next;this.error=null;
  await fs.appendFile(path.join(DATA,'sync.jsonl'),JSON.stringify({syncedAt,version,source,rows:rows.length,mapping})+'\n');
 }
 async refresh(force=false){if(this.inflight)return this.inflight;if(!force&&Date.now()-this.lastAttempt<300000)return;this.lastAttempt=Date.now();this.inflight=(async()=>{try{const {raw,rows}=await fetchDaily();await this.commit(rows,'Coin Metrics Community API · IssTotNtv / PriceUSD / FeeTotNtv');await fs.writeFile(path.join(DATA,'community.json'),raw)}catch(e){this.error=String(e);await fs.appendFile(path.join(DATA,'sync.jsonl'),JSON.stringify({at:new Date().toISOString(),error:this.error})+'\n');throw e}finally{this.inflight=null}})();return this.inflight}
 meta(mode:Mode){const b=this.bundle!;const s=b.snapshots[mode];return {source:b.source,version:b.version,syncedAt:b.syncedAt,stale:!s||s.date<addDays(utcToday(),-1),demo:b.demo,mapping:b.mapping,error:this.error,halvingsVerified:b.halvings.length}}
}
