import fs from 'node:fs/promises';
import path from 'node:path';
import {Store} from '../server/store.js';

const store=new Store();
await store.init();
if(!store.bundle) throw new Error('No snapshot available for static export');
const out=path.resolve('public/api');
await fs.mkdir(out,{recursive:true});
for(const mode of ['total','issuance'] as const){
  const meta=store.meta(mode);
  await fs.writeFile(path.join(out,`snapshot-${mode}.json`),JSON.stringify({...store.bundle.snapshots[mode],...meta}));
  await fs.writeFile(path.join(out,`history-${mode}.json`),JSON.stringify({...meta,days:store.bundle.series[mode].map(d=>({...d,halving:store.bundle!.halvings.some(h=>h.date_utc.slice(0,10)===d.date)}))}));
  const events=store.bundle.events[mode];
  await fs.writeFile(path.join(out,`events-${mode}.json`),JSON.stringify({...meta,events,summary:{count:events.length,incomplete:events.filter(e=>e.state==='incomplete').length,return90Median:null,return90N:0,downside90Median:null,downside90N:0},coverage:{from:store.bundle.series[mode][0]?.date,to:store.bundle.series[mode].at(-1)?.date,validDays:store.bundle.series[mode].length,belowDays:store.bundle.series[mode].filter(d=>d.M!==null&&d.M<.5).length},belowDays:store.bundle.series[mode].filter(d=>d.M!==null&&d.M<.5).map(d=>({date:d.date,ratio:d.M,event:null,halving:false}))}));
}
await fs.writeFile(path.join(out,'comparison.json'),JSON.stringify({...store.meta('total'),rows:store.bundle.comparison}));
console.log(`Exported static API from ${store.bundle.version}`);
