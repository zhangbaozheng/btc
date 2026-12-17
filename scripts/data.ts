import fs from 'node:fs/promises';
import path from 'node:path';
import {Store,parseCsv,DATA} from '../server/store.js';
import {addDays,utcToday,type InputDay} from '../src/model.js';
const store=new Store();await store.init();const cmd=process.argv[2];
if(cmd==='sync'){await store.refresh(true)}
else if(cmd==='import'){const file=process.argv[3];if(!file)throw new Error('npm run import -- path/to/normalized.csv [--coinmetrics]');const upstream=process.argv.includes('--coinmetrics');await store.commit(parseCsv(await fs.readFile(file,'utf8'),upstream),upstream?'Coin Metrics · IssTotNtv / PriceUSD / FeeTotNtv':`本地 CSV · ${path.basename(file)}`)}
else if(cmd==='demo'){
 if(!process.env.DATA_DIR)throw new Error('演示必须隔离存储。PowerShell: $env:DATA_DIR="./data/demo"; npm run demo');
 const rows:InputDay[]=[];for(let date='2010-01-01',i=0;date<utcToday();date=addDays(date,1),i++){const P=100*Math.exp(i/1200)*(1+.35*Math.sin(i/180)+.12*Math.sin(i/17));rows.push({date,P,I:date<'2012-11-28'?7200:date<'2016-07-09'?3600:date<'2020-05-11'?1800:date<'2024-04-20'?900:450,F:5+3*Math.sin(i/11)})}await store.commit(rows,'模拟数据 · 确定性测试序列',true);
}else throw new Error('命令：sync / import / demo');
console.log(JSON.stringify({dataDir:DATA,version:store.bundle?.version,total:store.bundle?.snapshots.total,issuance:store.bundle?.snapshots.issuance},null,2));
