import {createHash} from 'node:crypto';
import {readFile,writeFile,stat} from 'node:fs/promises';
import {dirname} from 'node:path';

const [input,destination]=process.argv.slice(2);
if(!input || !destination)throw Error('Specify a protected reviewed scope JSON and a new protected output file.');
if(((await stat(dirname(destination))).mode & 0o077)!==0)throw Error('Use a private output directory.');
const keys=JSON.parse(await readFile(input,'utf8'));
if(!Array.isArray(keys) || !keys.length || keys.some(k=>typeof k!=='string'||!/^\d+:\d+:intake_(confirmed|suggested):\d+$/.test(k)) || new Set(keys).size!==keys.length)throw Error('Invalid or duplicate review scope.');
const hash=text=>createHash('sha256').update(text).digest('hex');
const records=keys.sort().map(key=>({key,proof:[]}));
let group=records.map((r,i)=>({hash:hash('record:'+r.key),members:[i]}));
while(group.length>1){
  const next=[];
  for(let i=0;i<group.length;i+=2){
    const a=group[i],b=group[i+1];
    if(!b){next.push(a);continue;}
    for(const k of a.members)records[k].proof.push(b.hash);
    for(const k of b.members)records[k].proof.push(a.hash);
    next.push({hash:hash('pair:'+ [a.hash,b.hash].sort().join(':')),members:[...a.members,...b.members]});
  }
  group=next;
}
await writeFile(destination,JSON.stringify({version:1,root:group[0].hash,records}),{mode:0o600,flag:'wx'});
console.log(group[0].hash);
