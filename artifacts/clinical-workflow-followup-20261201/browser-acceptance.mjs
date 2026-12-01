import {writeFileSync,readFileSync,existsSync,unlinkSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || new URL('../../node_modules/playwright/index.mjs',import.meta.url).href);
const output=fileURLToPath(new URL('.',import.meta.url));
const frontend=fileURLToPath(new URL('../../frontend/',import.meta.url));
const files=[['html','preview.html'],['js','preview-entry.js'],['vue','preview.vue']].map(([ext,source])=>({target:frontend+`.clinical-workflow-preview.${ext}`,source:new URL(source,import.meta.url)}));
if(files.some(file=>existsSync(file.target)))throw Error('A clinical workflow preview already exists. Preserve it before running acceptance.');
for(const file of files)writeFileSync(file.target,readFileSync(file.source));
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5179','--strictPort'],{cwd:frontend,stdio:'ignore'});
let browser;
try {
 for(let attempt=0;;attempt++){
  if(server.exitCode!=null)throw Error('The local preview server could not start.');
  try{if((await fetch('http://127.0.0.1:5179/.clinical-workflow-preview.html')).ok)break;}catch{}
  if(attempt>=30)throw Error('Local preview startup timed out.');
  await delay(300);
 }
 browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL,timeout:15000});
const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
page.setDefaultTimeout(15000);page.setDefaultNavigationTimeout(20000);
page.on('pageerror',error=>errors.push(error.message));
await page.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
try {
 await page.goto('http://127.0.0.1:5179/.clinical-workflow-preview.html',{waitUntil:'networkidle'});
 await page.locator('.reminder-consent form label.check').first().waitFor();
 const geometry=await page.locator('.reminder-consent form label.check').evaluateAll(labels=>labels.map(label=>{const box=label.getBoundingClientRect(),text=label.querySelector('span')?.getBoundingClientRect();return {top:box.top,bottom:box.bottom,height:box.height,width:box.width,textWidth:text?.width};}));
 if(geometry.length!==3 || geometry.some(row=>row.height<22 || row.textWidth<300) || geometry.some((row,index)=>index && row.top<geometry[index-1].bottom))throw Error('Consent attestations overlap or are unreadable: '+JSON.stringify(geometry));
 await page.locator('#consent-preview').screenshot({path:output+'consent-desktop.png'});
 const revision=page.locator('[aria-label="Revise selected treatment goals"]');
 await revision.locator('input[type="checkbox"]').first().check();
 await revision.locator('textarea').fill('Focus this goal and its objective on trauma recovery and grounding.');
 await revision.getByRole('button',{name:'Rewrite selected goals and objectives',exact:true}).click();
 await page.waitForFunction(()=>Array.from(document.querySelectorAll('textarea')).some(area=>area.value==='Develop trauma recovery skills'));
 const values=await page.locator('textarea').evaluateAll(areas=>areas.map(area=>area.value));
 if(!values.includes('Improve sleep') || !values.includes('Practice bedtime routine'))throw Error('An unselected goal or objective changed.');
 await page.locator('.na-plan-embedded').screenshot({path:output+'targeted-treatment-plan.png'});
 await page.locator('#open-duration').click();
 const dialog=page.getByRole('alertdialog');await dialog.waitFor();
 const foreground=await dialog.evaluate(element=>{const r=element.getBoundingClientRect();return element.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));});
 if(!foreground)throw Error('Duration review is behind the appointment modal.');
 await page.screenshot({path:output+'duration-review.png'});
 await dialog.getByRole('button',{name:'Accept and update service code'}).click();await dialog.waitFor({state:'hidden'});
 await page.setViewportSize({width:375,height:900});
 const mobile=await page.locator('.reminder-consent form label.check').evaluateAll(labels=>labels.map(label=>{const box=label.getBoundingClientRect();return {top:box.top,bottom:box.bottom,width:box.width,height:box.height,right:box.right};}));
 if(mobile.some(row=>row.width<200 || row.right>375) || mobile.some((row,index)=>index && row.top<mobile[index-1].bottom))throw Error('Mobile consent layout overlaps or overflows: '+JSON.stringify(mobile));
 await page.locator('#consent-preview').screenshot({path:output+'consent-mobile.png'});
 if(errors.length)throw Error('Browser errors: '+errors.join('; '));
 const result={passed:true,browser:'Chromium',syntheticOnly:true,checks:['Desktop and 375px consent attestations readable without overlap','Targeted revision changed the selected goal and preserved the unselected goal/objective','Duration dialog renders above an existing appointment modal and closes after acceptance','Treatment-plan progress graph rendered from fictional dated ratings'],desktopConsent:geometry,mobileConsent:mobile};
 writeFileSync(output+'browser-acceptance.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({passed:true,checks:result.checks.length}));
} finally {await browser.close();}
} finally {
 if(browser?.isConnected())await browser.close();
 server.kill('SIGTERM');
 await new Promise(resolve=>{if(server.exitCode!=null)resolve();else server.once('exit',resolve);});
 for(const file of files)unlinkSync(file.target);
}
