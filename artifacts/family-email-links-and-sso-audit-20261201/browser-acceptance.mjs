import {writeFileSync} from 'node:fs';import {fileURLToPath} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE || new URL('../../node_modules/playwright/index.mjs',import.meta.url).href);
const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL,timeout:15000});
let page=await browser.newPage({viewport:{width:1000,height:1000}});const errors=[];
page.on('pageerror',error=>errors.push(error.message));
await page.route('**/*',route=>new URL(route.request().url()).protocol==='file:'?route.continue():route.abort());
const folder=fileURLToPath(new URL('.',import.meta.url));
try {
 await page.goto(new URL('cancellation-preview.html',import.meta.url).href);
 const expected='https://auricwell.com/itsco/guardian?panel=appointments&clientId=22&appointmentId=44&serviceId=7';
 const button=page.locator('[data-appointment-action="primary"]');
 if(await button.getAttribute('href')!==expected)throw Error('Wrong clinical family button destination.');
 if(!(await button.isVisible()))throw Error('Appointment button is not visible.');
 const fallback=page.locator('[data-appointment-fallback="true"] a');
 if(await fallback.getAttribute('href')!==expected)throw Error('Fallback differs from button.');
 if(await page.locator('a[href*="app.itsco.health"]').count())throw Error('Legacy app host leaked into the family email.');
 await page.screenshot({path:folder+'cancellation-desktop.png',fullPage:true});
 await page.close();page=await browser.newPage({viewport:{width:375,height:900}});
 await page.route('**/*',route=>new URL(route.request().url()).protocol==='file:'?route.continue():route.abort());
 await page.goto(new URL('cancellation-preview.html',import.meta.url).href);await page.evaluate(()=>document.fonts.ready);
 await page.screenshot({path:folder+'cancellation-mobile.png',fullPage:true});
 const box=await page.locator('[data-appointment-action="primary"]').boundingBox(),overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
 if(!box || box.width<180 || box.x<0 || box.x+box.width>375 || overflow)throw Error('Mobile button or fallback overflows the viewport.');
 if(errors.length)throw Error(errors.join('; '));
 const result={passed:true,syntheticOnly:true,viewportWidths:[1000,375],checks:['Canonical AuricWell button preserves appointment/client/service context','Visible fallback matches the button','No legacy app host remains in family links','Desktop and phone layouts render without overflow'],network:'External requests blocked; no application sign-in or email send.'};
 writeFileSync(folder+'browser-acceptance.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({passed:true,checks:result.checks.length}));
} finally {await browser.close();}
