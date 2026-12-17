export const num=(n:number|null|undefined,d=2)=>n==null?'—':n.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
export const usd=(n:number|null|undefined,d?:number)=>n==null?'—':'$'+num(n,d??(n<10?4:n<100?2:0));
export const pct=(n:number|null|undefined,signed=false)=>n==null?'—':(signed&&n>0?'+':'')+num(n*100,Math.abs(n-.5)<.00005&&n!==.5?4:2)+'%';
export const compact=(n:number|null|undefined)=>n==null?'—':n>=1e6?'$'+num(n/1e6,2)+'M':usd(n);
export const time=(s:string|null|undefined)=>s?new Date(s).toISOString().replace('T',' ').slice(0,19)+' UTC':'—';
