import WebSocket from 'ws';
import https from 'node:https';
import {EventEmitter} from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import {acceptQuote,type Quote} from '../src/model.js';
import {DATA} from './store.js';
import {proxyAgent} from './network.js';
export type QuoteStatus='connecting'|'live'|'reconnecting'|'polling'|'delayed'|'unavailable';
export class QuoteHub extends EventEmitter{
 quote:Quote|null=null;status:QuoteStatus='connecting';points:{time:number;price:number|null}[]=[];private ws:WebSocket|null=null;private heartbeat=0;private attempt=0;private retry:ReturnType<typeof setTimeout>|null=null;private checking:ReturnType<typeof setInterval>|null=null;private polling=false;private lastRest=0;private blockedUntil=0;private wsReady=false;private stopped=false;
 setStatus(s:QuoteStatus){if(s!==this.status){this.status=s;this.emit('status',s)}}
 start(){this.stopped=false;this.connect();void this.snapshot();this.checking=setInterval(()=>this.check(),1000)}
 stop(){this.stopped=true;if(this.retry)clearTimeout(this.retry);if(this.checking)clearInterval(this.checking);this.ws?.terminate()}
 check(){const now=Date.now();if(this.wsReady&&now-this.heartbeat>5000)this.reconnect();const stale=!!this.quote&&now-Date.parse(this.quote.tradeTime)>15000;if(stale){this.setStatus('delayed');void this.snapshot()}else if(!this.wsReady)void this.snapshot();}
 ingest(raw:Record<string,unknown>,transport:'websocket'|'rest'){
  const q:Quote={source:'Coinbase Exchange',symbol:String(raw.product_id??'BTC-USD'),price:Number(raw.price),tradeId:String(raw.trade_id),tradeTime:String(raw.time),receivedAt:new Date().toISOString(),transport};
  if(!acceptQuote(this.quote,q))return false;
  this.quote=q;const second=Math.floor(Date.parse(q.tradeTime)/1000)*1000;const prev=this.points.at(-1);if(prev?.time===second)prev.price=q.price;else{if(prev&&second-prev.time>1500)this.points.push({time:prev.time+1000,price:null});this.points.push({time:second,price:q.price})}this.points=this.points.filter(p=>p.time>=second-899000).slice(-900);
  if(transport==='websocket'){this.wsReady=true;this.attempt=0;this.heartbeat=Date.now()}
  this.setStatus(Date.now()-Date.parse(q.tradeTime)>15000?'delayed':transport==='websocket'?'live':'polling');
  fs.appendFile(path.join(DATA,'quotes.jsonl'),JSON.stringify(q)+'\n',()=>{});this.emit('quote',q);return true;
 }
 private connect(){if(this.stopped)return;this.heartbeat=Date.now();const ws=new WebSocket('wss://ws-feed.exchange.coinbase.com',{handshakeTimeout:10000,agent:proxyAgent});this.ws=ws;
  ws.on('open',()=>{this.heartbeat=Date.now();ws.send(JSON.stringify({type:'subscribe',product_ids:['BTC-USD'],channels:['ticker','heartbeat']}))});
  ws.on('message',data=>{if(ws!==this.ws)return;try{const m=JSON.parse(data.toString());if(m.product_id!=='BTC-USD')return;if(m.type==='heartbeat')this.heartbeat=Date.now();if(m.type==='ticker')this.ingest(m,'websocket')}catch{}});
  ws.on('error',()=>this.reconnect());ws.on('close',()=>this.reconnect());
 }
 private reconnect(){if(this.stopped||this.retry)return;this.wsReady=false;this.setStatus('reconnecting');const wait=Math.min(30000,1000*2**Math.min(this.attempt++,5))*(1+Math.random()*.2);this.retry=setTimeout(()=>{this.retry=null;this.connect()},wait);const ws=this.ws;this.ws=null;ws?.terminate();void this.snapshot()}
 async snapshot(){const now=Date.now();if(this.polling||now-this.lastRest<5000||now<this.blockedUntil)return;this.polling=true;this.lastRest=now;
  try{const raw=await new Promise<Record<string,unknown>>((resolve,reject)=>{const req=https.get('https://api.exchange.coinbase.com/products/BTC-USD/ticker',{headers:{'User-Agent':'SatoshiTerminal/1.1'},timeout:8000,agent:proxyAgent},res=>{if(res.statusCode===429){const value=res.headers['retry-after'];const seconds=Number(value);this.blockedUntil=Number.isFinite(seconds)?Date.now()+seconds*1000:Math.max(Date.now()+5000,Date.parse(String(value))||0)}if(res.statusCode!==200){res.resume();reject(new Error(`Coinbase HTTP ${res.statusCode}`));return}let str='';res.on('data',s=>str+=s);res.on('end',()=>{try{resolve(JSON.parse(str))}catch(e){reject(e)}})});req.on('timeout',()=>req.destroy(new Error('timeout')));req.on('error',reject)});this.ingest(raw,'rest');if(!this.wsReady&&this.quote&&Date.now()-Date.parse(this.quote.tradeTime)<=15000)this.setStatus('polling')}
  catch{if(!this.quote)this.setStatus('unavailable')}finally{this.polling=false}
 }
}
