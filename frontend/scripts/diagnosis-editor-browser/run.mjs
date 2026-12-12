import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {mkdtemp,mkdir,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {build} from 'vite';
import vue from '@vitejs/plugin-vue';
const dir=path.dirname(fileURLToPath(import.meta.url)), out=await mkdtemp(path.join(tmpdir(),'aw-dx-browser-'));
const puppeteer=createRequire(new URL('../../../backend/package.json',import.meta.url))('puppeteer');
const pictures=process.argv[2];
if(!pictures)throw Error('Supply a directory for synthetic screenshots.');
await mkdir(pictures,{recursive:true});
let server,browser;
try{
  await build({root:dir,configFile:false,publicDir:false,logLevel:'warn',plugins:[vue()],resolve:{alias:[{find:/^(?:\.\.\/)+store\/agency(?:\.js)?$/,replacement:path.join(dir,'agency.js')},{find:'@',replacement:path.resolve(dir,'../../src')},{find:/^(?:\.\.\/)+services\/api(?:\.js)?$/,replacement:path.join(dir,'api.js')}]},build:{outDir:out,emptyOutDir:false}});
  server=createServer(async(req,res)=>{
    const base=new URL(req.url,'http://localhost').pathname;
    if(base!=='/' && !/^\/assets\/[\w.-]+$/.test(base)){res.writeHead(404).end();return;}
    try{const asset=base==='/'?'index.html':base.slice(1);res.setHeader('Content-Type',asset.endsWith('.js')?'text/javascript':asset.endsWith('.css')?'text/css':'text/html');res.end(await readFile(path.join(out,asset)));}
    catch{res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH || undefined,headless:true,pipe:true});
  const page=await browser.newPage();
  const origin='http://127.0.0.1:'+server.address().port;
  await page.setRequestInterception(true);page.on('request',r=>r.url().startsWith(origin+'/')?r.continue():r.abort());
  const click=async text=>{const buttons=await page.$$('button');for(const button of buttons){if((await button.evaluate(el=>el.textContent.trim())).includes(text)){await button.click();return;}}throw Error('Missing button '+text);};
  for (const [width,height] of [[1024,640],[390,730]]){
    await page.setViewport({width,height});await page.goto(origin);
    await page.waitForSelector('[aria-label="Diagnoses on file"]');
    for(const collapsed of [false,true]){
      if(collapsed)await click('Toggle header');
      const bounds=await page.evaluate(()=>{const actions=document.querySelector('.profile-quick-actions').getBoundingClientRect(),rail=document.querySelector('.cc-tab-rail').getBoundingClientRect(),next=document.querySelector('.cc-page-navigation').getBoundingClientRect();
        return {shown:actions.height>0 && actions.bottom<=innerHeight && actions.top>=0,joined:Math.abs(rail.bottom-next.top)<3};});
      assert.deepEqual(bounds,{shown:true,joined:true});
    }
    await click('Add diagnosis');
    await page.waitForFunction(()=>document.activeElement?.getAttribute('role')==='combobox');
    await page.screenshot({path:path.join(pictures,'diagnosis-action-'+width+'.png')});
  }
  await page.setViewport({width:1024,height:780});await page.goto(origin);
  await click('Edit current set');await page.waitForSelector('textarea');await page.screenshot({path:path.join(pictures,'chart-editor.png')});
  await click('Edit current set');await click('History');
  await page.click('[aria-label="Diagnosis set history"] summary');await page.screenshot({path:path.join(pictures,'set-history.png')});
  for(const action of ['enter','acknowledge']){
    await page.goto(origin);await click('Review treatment plan');await page.waitForSelector('input[type=checkbox]');
    await page.click('input[type=checkbox]');
    if(action==='enter'){await click('Enter month and year');await page.$eval('[type=month]',el=>{el.value='2026-09';el.dispatchEvent(new Event('input',{bubbles:true}));});}
    await page.screenshot({path:path.join(pictures,'plan-'+action+'.png')});
    await click(action==='enter'?'Sign plan and send':'Acknowledge and sign');
    await page.waitForFunction(()=>window.fixtureSignature);
    const body=await page.evaluate(()=>window.fixtureSignature);
    if(action==='enter')assert.deepEqual(body.eventMonths,[{code:'F43.22',month:'2026-09'}]);
    else assert.deepEqual(body.acknowledgedEventMonths,['F43.22']);
  }
  console.log('Passed desktop and mobile chart geometry (expanded and collapsed), direct Add diagnosis search focus at both widths, editor and history, and both provider choices using fixture HTTP responses.');
}finally{
  await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));await rm(out,{recursive:true,force:true});
}
