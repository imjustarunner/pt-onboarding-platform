import {readFile,access} from 'node:fs/promises';
import assert from 'node:assert/strict';
const dist=new URL('../frontend/dist/',import.meta.url),source=await readFile(new URL('itsco-public.nginx.conf',dist),'utf8');
assert.ok(!source.includes('\\nlocation'),'Nginx directives must have real newlines.');
for(const [host,target]of [['www.itsco.health','itscoreferrals'],['nextleveluplcc.com','nlureferrals'],['theinnerstrengthinstitute.com','innerstrengthreferrals']]){
 const headers=[...source.matchAll(/server_name\s+([^;]+);/g)],header=headers.find(item=>item[1].split(/\s+/).includes(host));assert.ok(header,`Missing ${host} server`);
 const next=headers[headers.indexOf(header)+1],block=source.slice(header.index,next?.index);
 for(const page of ['referral','referrals','make-a-referral'])for(const suffix of ['','/']){
  const path=`/${page}${suffix}`,match=block.match(new RegExp(`location = ${path.replaceAll('/','\\/')} \\{([^}]+)\\}`));
  assert.ok(match,`Missing ${host}${path}`);assert.equal(block.split(`location = ${path} {`).length-1,1,`Duplicate ${host}${path}`);assert.ok(match[1].includes(`return 302 https://auricwell.com/${target};`));assert.ok(match[1].includes('Referrer-Policy "no-referrer"'));assert.ok(!match[1].includes('$args'));
 }
}
const auricwell=source.slice(source.indexOf('server_name auricwell.com;'));
for(const path of ['/itscoreferrals','/nlureferrals','/innerstrengthreferrals','/tisireferrals','/referrals/review']){
 const match=auricwell.match(new RegExp(`location = ${path.replaceAll('/','\\/')} \\{([^}]+)\\}`));assert.ok(match,`Missing ${path}`);
 assert.ok(match[1].includes('Cache-Control "no-store"'));assert.ok(match[1].includes('Referrer-Policy "no-referrer"'));assert.ok(match[1].includes('X-Robots-Tag "noindex, nofollow"'));
 const file=match[1].match(/try_files (\S+) =404/)[1];await access(new URL('.'+file,dist));
}
console.log('Validated 18 agency referral redirects and 5 private AuricWell entry routes with existing HTML targets.');
