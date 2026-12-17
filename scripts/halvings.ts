import fs from 'node:fs/promises';
import path from 'node:path';
import {download,DATA} from '../server/store.js';
const records=[];
for(const height of [210000,420000,630000,840000]){
 const hash=(await download(`https://mempool.space/api/block-height/${height}`,30000)).trim();
 if(!/^[a-f0-9]{64}$/.test(hash))throw new Error('Invalid block hash');
 const source_url=`https://mempool.space/api/block/${hash}`;const block=JSON.parse(await download(source_url,30000));
 if(block.height!==height||block.id!==hash||!Number.isFinite(block.timestamp))throw new Error('Block verification failed');
 records.push({height,date_utc:new Date(block.timestamp*1000).toISOString(),source_url});
}
await fs.mkdir(DATA,{recursive:true});await fs.writeFile(path.join(DATA,'halvings.json'),JSON.stringify(records,null,2));console.log(records);
