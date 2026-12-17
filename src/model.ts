export type Mode='total'|'issuance';
export type InputDay={date:string;P:number|null;I:number|null;F:number|null};
export type Day=InputDay & {Q:number|null;R:number|null;S:number|null;A:number|null;M:number|null;reason:string|null;status:'below'|'touch'|'above'|'missing';targets:{p34:number;p49:number;p50:number}|null;halving?:boolean};
export type Halving={height:number;date_utc:string;source_url:string};
export const DAY=86400000;
export const addDays=(date:string,n:number)=>new Date(Date.parse(date)+n*DAY).toISOString().slice(0,10);
export const diffDays=(a:string,b:string)=>Math.round((Date.parse(a)-Date.parse(b))/DAY);
export const utcToday=()=>new Date().toISOString().slice(0,10);
export const validDate=(s:string)=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
export const positive=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>0;
export function target(S:number,Q:number,x:number){return x*S/((365-x)*Q)}
export function scenario(S:number,Q:number,p:number){return 365*Q*p/(S+Q*p)}
export function compute(input:InputDay[],mode:Mode,cutoff=utcToday()):Day[]{
 const map=new Map(input.filter(d=>d.date<cutoff).map(d=>[d.date,d]));
 const dates=[...map.keys()].sort(); if(!dates.length)return [];
 const out:Day[]=[]; let queue:(number|null)[]=[];let sum=0;let invalid=0;
 for(let date=dates[0];date<=dates.at(-1)!;date=addDays(date,1)){
  const r=map.get(date);const base=r??{date,P:null,I:null,F:null};
  let reason=!r?'缺日期':!positive(base.P)?'缺失或异常价格':!positive(base.I)?'缺失或异常发行量':mode==='total'&&!(typeof base.F==='number'&&Number.isFinite(base.F)&&base.F>=0)?'缺失或异常手续费':null;
  const Q=reason?null:base.I!+(mode==='total'?base.F!:0);const R=Q===null?null:Q*base.P!;
  const S=queue.length===364&&invalid===0&&R!==null?sum:null;
  const A=S===null?null:(S+R!)/365;const M=A===null?null:R!/A;
  if(!reason&&S===null)reason=queue.length<364?'不足连续 365 天':'365 日窗口含缺口';
  out.push({...base,Q,R,S,A,M,reason,status:M===null?'missing':M<.5?'below':M===.5?'touch':'above',targets:S===null?null:{p34:target(S,Q!,.34),p49:target(S,Q!,.49),p50:target(S,Q!,.5)}});
  queue.push(R);if(R===null)invalid++;else sum+=R;
  if(queue.length>364){const old=queue.shift()!;if(old===null)invalid--;else sum-=old;}
 }
 return out;
}
export type Observation={value:number|null;state:'complete'|'pending'|'missing'};
export type EventRow={id:string;start:string;end:string;days:number;startKnown:boolean;endKnown:boolean;state:'complete'|'ongoing'|'incomplete';minRatio:number;minDate:string;entryPrice:number|null;return30:Observation;return90:Observation;low90:Observation;downside90:Observation;daysToLow:Observation;halving:boolean;halvingDate:string|null};
export function events(days:Day[],halvings:Halving[]=[],asOf=days.at(-1)?.date??utcToday()):EventRow[]{
 const result:EventRow[]=[];const map=new Map(days.map(d=>[d.date,d]));let active:EventRow|null=null;
 function observation(d:string,n:number,kind:'return'|'low'|'down'|'days'):Observation{
  if(addDays(d,n)>asOf)return {value:null,state:'pending'};
  const values:Day[]=[];for(let i=0;i<=n;i++){const row=map.get(addDays(d,i));if(!row||!positive(row.P))return {value:null,state:'missing'};values.push(row)}
  const min=values.reduce((a,b)=>b.P!<a.P!?b:a);const p=values[0].P!;
  return {state:'complete',value:kind==='return'?values[n].P!/p-1:kind==='low'?min.P:kind==='days'?diffDays(min.date,d):min.P!/p-1};
 }
 days.forEach((d,i)=>{
  if(d.M!==null&&d.M<.5){
   if(!active){const prev=days[i-1];const known=!!prev&&prev.M!==null&&prev.M>=.5&&addDays(prev.date,1)===d.date;const h=known?halvings.find(h=>Math.abs(diffDays(d.date,h.date_utc.slice(0,10)))<=7):undefined;
    const unknown:Observation={value:null,state:'missing'};
    active={id:d.date,start:d.date,end:d.date,days:0,startKnown:known,endKnown:false,state:'ongoing',minRatio:d.M,minDate:d.date,entryPrice:known?d.P:null,return30:known?observation(d.date,30,'return'):unknown,return90:known?observation(d.date,90,'return'):unknown,low90:known?observation(d.date,90,'low'):unknown,downside90:known?observation(d.date,90,'down'):unknown,daysToLow:known?observation(d.date,90,'days'):unknown,halving:!!h,halvingDate:h?.date_utc??null};result.push(active);
   }
   active.end=d.date;active.days++;if(d.M<active.minRatio){active.minRatio=d.M;active.minDate=d.date}
  }else if(active){active.endKnown=d.M!==null;active.state=active.startKnown&&active.endKnown?'complete':'incomplete';active=null;}
 });
 if(active){const a=active as EventRow;a.state=a.startKnown?'ongoing':'incomplete'}
 return result;
}
export function median(values:number[]){if(!values.length)return null;const a=[...values].sort((a,b)=>a-b);const m=Math.floor(a.length/2);return a.length%2?a[m]:(a[m-1]+a[m])/2}
export function summarize(es:EventRow[]){const r=es.flatMap(e=>e.return90.value===null?[]:[e.return90.value]);const d=es.flatMap(e=>e.downside90.value===null?[]:[e.downside90.value]);return {count:es.filter(e=>e.startKnown).length,incomplete:es.filter(e=>e.state!=='complete').length,return90Median:median(r),return90N:r.length,downside90Median:median(d),downside90N:d.length}}
export function snapshot(days:Day[]){
 const last=[...days].reverse().find(d=>d.M!==null);if(!last)return null;
 const i=days.indexOf(last);let streak=0;let unknown=false;
 if(last.M!<.5){let j=i;while(j>=0&&days[j].M!==null&&days[j].M!<.5){streak++;j--}unknown=j<0||days[j].M===null}
 const win=days.filter(d=>d.date>=addDays(last.date,-364)&&d.date<=last.date&&d.M!==null);
 const min=win.reduce((a,b)=>b.M!<=a.M!?b:a);
 return {...last,asOf:last.date,streak:{days:streak,atLeast:unknown},min365:{ratio:min.M,date:min.date,validDays:win.length},changePP:i>0&&days[i-1].M!==null?(last.M!-days[i-1].M!)*100:null};
}
export function comparisons(total:Day[],issuance:Day[]){return ['2015-01','2018-12','2022-06','2022-11'].map(month=>({month,...Object.fromEntries(([['total',total],['issuance',issuance]] as const).map(([mode,days])=>{const slice=days.filter(d=>d.date.startsWith(month));const ratios=slice.filter(d=>d.M!==null);const prices=slice.filter(d=>positive(d.P));const min=ratios.reduce<Day|null>((a,b)=>a===null||b.M!<a.M!?b:a,null);const low=prices.reduce<Day|null>((a,b)=>a===null||b.P!<a.P!?b:a,null);return [mode,{minRatio:min?.M??null,minDate:min?.date??null,lowPrice:low?.P??null,lowDate:low?.date??null,dateDifference:min&&low?diffDays(min.date,low.date):null,validDays:ratios.length,complete:ratios.length===new Date(Number(month.slice(0,4)),Number(month.slice(5)),0).getDate()}]}))}))}
export function eventsCsv(es:EventRow[],mode:Mode,version:string){const keys=['mode','version','start','end','days','startKnown','endKnown','state','minRatio','minDate','entryPrice','return30','return30State','return90','return90State','low90','low90State','downside90','downside90State','daysToLow','daysToLowState','halving','halvingDate'];const escape=(v:unknown)=>v===null||v===undefined?'':'"'+String(v).replaceAll('"','""')+'"';return '\uFEFF'+[keys.join(','),...es.map(e=>{const row:Record<string,unknown>={...e,mode,version};for(const key of ['return30','return90','low90','downside90','daysToLow'] as const){row[key]=e[key].value;row[key+'State']=e[key].state}return keys.map(k=>escape(row[k])).join(',')})].join('\r\n')}
export type Quote={source:string;symbol:string;price:number;tradeId:string;tradeTime:string;receivedAt:string;transport:'websocket'|'rest'};
export function acceptQuote(previous:Quote|null,next:Quote){if(next.symbol!=='BTC-USD'||!positive(next.price)||!Number.isFinite(Date.parse(next.tradeTime))||!/^\d+$/.test(next.tradeId))return false;if(!previous)return true;const t=Date.parse(next.tradeTime),p=Date.parse(previous.tradeTime);return t>=p&&BigInt(next.tradeId)>BigInt(previous.tradeId)}
export function liveEstimate(day:Day|null,quote:Quote|null,connected:boolean,now=Date.now()) {if(!day||day.S===null||day.Q===null||!quote||!connected||now-Date.parse(quote.tradeTime)>15000||day.date!==addDays(new Date(now).toISOString().slice(0,10),-1))return null;const threshold=target(day.S,day.Q,.5);return {ratio:scenario(day.S,day.Q,quote.price),delta:threshold-quote.price,change:threshold/quote.price-1,band:quote.price<day.targets!.p34?'下方':quote.price>day.targets!.p49?'上方':'区间内'}}
