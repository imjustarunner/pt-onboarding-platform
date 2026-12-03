// Local compiled-page smoke test. No application sign-in, real API, email or external network.
import http from 'node:http';
import {readFile,mkdtemp,rm,stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const puppeteer=require('puppeteer');
const profile=await mkdtemp(path.join(process.env.RUNNER_TEMP||'/private/tmp','pt-provider-referrals-browser-'));
let browser;
const server=http.createServer(async(req,res)=>{
 try{
  const pathname=new URL(req.url,'http://localhost').pathname;
  const relative=pathname.replace(/^\/+/,''),dist=path.resolve(root,'frontend/dist'),publicDir=path.resolve(root,'frontend/public');
  let file=path.resolve(dist,relative);
  if(!file.startsWith(dist+'/'))file=path.join(dist,'index.html');
  if(!await stat(file).then(value=>value.isFile()).catch(()=>false)){
   const asset=path.resolve(publicDir,relative);
   file=asset.startsWith(publicDir+'/')&&await stat(asset).then(value=>value.isFile()).catch(()=>false)?asset:path.join(dist,'index.html');
  }
  const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};
  res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Cache-Control','no-store');res.end(await readFile(file));
 }catch{res.writeHead(500).end();}
});
try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin=`http://127.0.0.1:${server.address().port}`;
 const chrome=process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
 browser=await puppeteer.launch({headless:true,userDataDir:profile,args:process.env.CI?['--no-sandbox']:[],...(await stat(chrome).catch(()=>null)?{executablePath:chrome}:{})});
 const page=await browser.newPage();await page.setViewport({width:1100,height:900});await page.setRequestInterception(true);
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 page.on('request',request=>{
  const url=new URL(request.url());if(url.origin!==origin)return request.abort();
  if(!url.pathname.startsWith('/api/'))return request.continue();
  let status=200,body={};
  if(url.pathname.startsWith('/api/public/secure-referrals/config/'))body={agency:{id:1,name:'Synthetic Practice'},referralAvailable:true,services:[{key:'counseling',label:'Counseling'}],captcha:{siteKey:'synthetic',enterprise:false}};
  else if(url.pathname==='/api/public/secure-referrals/review')body={reference:'00000000-0000-4000-8000-000000000001',personName:'Synthetic River',agencyName:'Synthetic Practice',referrerName:'Synthetic Professional',referrerOrganization:'Synthetic Clinic',service:'counseling',expiresOn:'2026-12-16',consentText:'Synthetic permission for local browser validation only.',consentVersion:'2026-12-02',reviewHash:'synthetic'};
  else if(url.pathname.includes('/auth/'))status=401;
  return request.respond({status,contentType:'application/json',body:JSON.stringify(body)});
 });
 for(const [url,fax]of [['/itscoreferrals','719-431-8895'],['/nlureferrals','919-750-0350'],['/innerstrengthreferrals','719-302-2551']]){
  await page.goto(origin+url,{waitUntil:'networkidle0'});await page.waitForSelector('main.secure-referral form');
  const content=await page.$eval('main',element=>element.textContent);assert.ok(content.includes(fax));assert.ok(content.includes('AuricWell facilitates'));
  assert.equal(await page.$('input[type=date]'),null);assert.equal(await page.$('input[type=file]'),null);
  await page.click('input[value="existing_roi"]');await page.waitForSelector('input[type=file]');
  console.log(JSON.stringify({page:url,passed:true}));
 }
 await page.goto(origin+'/referrals/review#'+'a'.repeat(64),{waitUntil:'networkidle0'});await page.waitForSelector('main.referral-sign form');
 assert.equal(new URL(page.url()).hash,'');assert.ok((await page.$eval('main',element=>element.textContent)).includes('Synthetic River'));
 assert.deepEqual(errors,[]);console.log(JSON.stringify({page:'/referrals/review',passed:true,uncaughtErrors:errors.length}));
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));await rm(profile,{recursive:true});}
