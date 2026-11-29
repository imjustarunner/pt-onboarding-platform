// Run against the local Vite preview. All appointment traffic is intercepted in process.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import { chromium } from 'playwright';
import { ids } from '../frontend/src/config/teachingTools/catalog.js';
import { createInstance, applyToolAction } from '../frontend/src/config/teachingTools/instances.js';
const port = Number(process.env.PREVIEW_PORT || 5197);
const base = new URL('http://127.0.0.1:' + port);
const session = '/previews/session-hub/';
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
  headless: true,
});
async function capture(page,name) {
  if (!process.env.HUB_EVIDENCE_DIR) return;
  await mkdir(process.env.HUB_EVIDENCE_DIR,{recursive:true});
  await page.screenshot({path:join(process.env.HUB_EVIDENCE_DIR,name+'.jpg'),quality:80});
}
const events = [],
  states = new Map(),
  errors = [];
async function open(role, options = {}) {
  const context = await browser.newContext(options);
  await context.route('**/*', async (r) => {
    const url = new URL(r.request().url());
    if (url.origin !== base.origin) return r.abort();
    if (!url.pathname.startsWith('/__qa/')) return r.continue();
    let data = { materials: [], library: [], items: [] };
    if (url.pathname.endsWith('/workspace')) {
      const actor = role === 'tutor' ? 'staff-qa' : 'student-qa';
      if (r.request().method() === 'POST') {
        const { type, payload } = r.request().postDataJSON();
        const id = events.length + 1;
        if (type === 'board_prompt' && payload.teachingTool) {
          const { toolId, mode } = payload.teachingTool;
          payload.teachingTool = payload.duplicateOf ? {...states.get(payload.duplicateOf),mode:'demonstrate',revision:0,submitted:false} : createInstance(toolId, mode, payload.teachingTool.template);
          states.set(id, payload.teachingTool);
        }
        if (type === 'board_tool_action') {
          payload.state = payload.action==='restoreTool' ? {...(payload.restoreEventId===null?events.find(e=>e.id===payload.targetId).payload.teachingTool:events.find(e=>e.id===payload.restoreEventId).payload.state),revision:states.get(payload.targetId).revision+1} : applyToolAction(states.get(payload.targetId), payload, { host: role === 'tutor' });
          states.set(payload.targetId, payload.state);
        }
        const artifact = { id, type, payload, actor, role: role === 'tutor' ? 'provider' : 'client' };
        events.push(artifact);
        data = { artifact };
      } else
        data = {
          actor,
          artifacts: events.filter((e) => e.id > Number(url.searchParams.get('afterId') || 0)),
          nextCursor: events.length,
          hasMore: false,
        };
    }
    await r.fulfill({ json: data });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(new URL(session + '?view=' + role, base).href);
  return page;
}
async function insert(page,title){
 await page.getByRole('button',{name:'Teaching tools',exact:true}).click();
 await page.getByRole('button',{name:'All tools',exact:true}).click();
 await page.getByRole('button',{name:'Insert '+title,exact:true}).click();
 await page.waitForTimeout(150);
}
async function drag(page,locator,dx,dy) {
 const box=await locator.boundingBox();assert.ok(box);
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
 await page.mouse.move(box.x+box.width/2+dx,box.y+box.height/2+dy,{steps:10});await page.mouse.up();
 await page.waitForTimeout(200);
}
try {
 const tutor=await open('tutor',{viewport:{width:1672,height:1020}});
 const learner=await open('learner',{viewport:{width:1280,height:900},hasTouch:true});
 await tutor.getByRole('button',{name:'Whiteboard',exact:true}).first().click();
 await insert(tutor,'Number line');
 const lineId=events.find(e=>e.payload.teachingTool?.toolId===ids.line).id;
 assert.equal(states.get(lineId).mode,'demonstrate');
 await tutor.getByRole('button',{name:'Teaching tools',exact:true}).click();
 await capture(tutor,'01-tutor-tool-library');
 await tutor.getByRole('button',{name:'Insert Geoboard',exact:true}).click();
 await tutor.getByRole('button',{name:'Add band',exact:true}).click();
 const pegId=events.find(e=>e.payload.teachingTool?.toolId===ids.pegs).id;
 const before=[...states.get(pegId).bands[0].pegs];
 await drag(tutor,tutor.locator('svg[aria-label="Geoboard pegs and bands"] > g > g > circle').first(),40,35);
 assert.notDeepEqual(states.get(pegId).bands[0].pegs,before);
 await capture(tutor,'02-geoboard-properties');
 await tutor.getByRole('button',{name:'Undo',exact:true}).click();await tutor.waitForTimeout(150);
 assert.deepEqual(states.get(pegId).bands[0].pegs,before);
 await tutor.getByRole('button',{name:'Redo',exact:true}).click();await tutor.waitForTimeout(150);
 assert.notDeepEqual(states.get(pegId).bands[0].pegs,before);
 const stretched=structuredClone(states.get(pegId).bands);
 await tutor.getByRole('button',{name:'Reset selected tool',exact:true}).click();await tutor.waitForTimeout(150);
 assert.equal(states.get(pegId).bands.length,0);
 await tutor.getByRole('button',{name:'Undo',exact:true}).click();await tutor.waitForTimeout(150);
 assert.deepEqual(states.get(pegId).bands,stretched);
 await insert(tutor,'Fraction tiles');
 await tutor.getByRole('button',{name:'1/1',exact:true}).click();
 await tutor.getByRole('button',{name:'1/2',exact:true}).click();
 await tutor.getByRole('button',{name:'1/4',exact:true}).click();
 await capture(tutor,'03-fractions-tray');
 const fractionId=events.find(e=>e.payload.teachingTool?.toolId===ids.fractions).id;
 const pieceBefore=states.get(fractionId).pieces[0].x;
 await drag(tutor,tutor.locator('.board-fractions [data-piece="1"]'),-60,90);
 assert.notEqual(states.get(fractionId).pieces[0].x,pieceBefore);
 await tutor.getByRole('button',{name:'Close tools and properties',exact:true}).click();
 await capture(tutor,'04-multiobject-canvas');
 // Ink uses the same coordinates as objects on both differently sized screens.
 await tutor.getByRole('button',{name:'Pen',exact:true}).click();
 await tutor.waitForTimeout(200);
 const marker=await tutor.locator('svg[aria-label="Number line with marker and jumps"] circle').boundingBox();
 await tutor.mouse.move(marker.x+marker.width/2,marker.y+marker.height/2);await tutor.mouse.down();
 await tutor.mouse.move(marker.x+marker.width/2+45,marker.y+marker.height/2-20,{steps:5});await tutor.mouse.up();
 await learner.waitForFunction(()=>document.querySelector('.ink-layer polyline'));
 const delta=await learner.evaluate(()=>{
   const circle=document.querySelector('svg[aria-label="Number line with marker and jumps"] circle').getBoundingClientRect();
   const stroke=document.querySelector('.ink-layer polyline'),point=stroke.points.getItem(0),screen=new DOMPoint(point.x,point.y).matrixTransform(stroke.getScreenCTM());
   return Math.hypot(screen.x-circle.x-circle.width/2,screen.y-circle.y-circle.height/2);
 });
 if(delta>=3){for(const [name,page] of [['tutor',tutor],['learner',learner]])console.log(name,await page.evaluate(()=>{const c=document.querySelector('svg[aria-label=\"Number line with marker and jumps\"] circle'),s=document.querySelector('.ink-layer polyline');return {circle:c.getBoundingClientRect().toJSON(),matrix:s?.getScreenCTM()?.toString(),points:s?.getAttribute('points'),surface:document.querySelector('.sheet').getBoundingClientRect().toJSON()};}));}
 assert.ok(delta<3, 'Ink and object geometry diverged by '+delta+'px');
 await tutor.getByRole('button',{name:'Select',exact:true}).click();
 await tutor.getByLabel('Board zoom',{exact:true}).selectOption('3');
 await tutor.getByRole('button',{name:'Hand',exact:true}).click();
 const viewport=tutor.locator('.sheet-viewport');
 await drag(tutor,viewport,-70,-50);
 assert.ok(await viewport.evaluate(el=>el.scrollLeft>0||el.scrollTop>0),'Hand tool did not pan');
 await tutor.getByLabel('Board zoom',{exact:true}).selectOption('1');
 await tutor.getByRole('button',{name:'Select',exact:true}).click();
 // Base ten: ten click-created units are in Ones and can be traded without selecting each.
 await insert(tutor,'Base ten blocks');
 for(let i=0;i<10;i++)await tutor.getByRole('button',{name:'Unit',exact:true}).click();
 await tutor.getByRole('button',{name:'Trade ten',exact:true}).click();
 const blockId=events.find(e=>e.payload.teachingTool?.toolId===ids.blocks).id;
 assert.deepEqual(states.get(blockId).blocks.map(b=>b.value),[10]);
 // New page lets the learner work without exposing the tutor-only properties.
 await tutor.getByRole('button',{name:'＋ New page',exact:true}).click();
 await insert(tutor,'Sound boxes');
 await tutor.getByLabel('Instruction mode',{exact:true}).selectOption('collaborate');
 await tutor.getByTitle('Unlock student editing',{exact:true}).click();
 await learner.getByRole('article',{name:'Sound boxes',exact:true}).click();
 await learner.getByRole('button',{name:'sh',exact:true}).click();
 await learner.getByRole('button',{name:'Sound box 1',exact:true}).click();
 await learner.waitForTimeout(150);
 const soundId=events.find(e=>e.payload.teachingTool?.toolId===ids.sounds).id;
 assert.equal(states.get(soundId).slots[0],0);
 assert.equal(await learner.getByRole('button',{name:'Clear page',exact:true}).count(),0);
 assert.equal(await learner.getByLabel('Instruction mode',{exact:true}).count(),0);
 assert.equal(await learner.locator('.canvas-inspector').count(),0);
 assert.equal(await learner.locator('.object-actions').count(),0);
 assert.equal(await learner.locator('.summary-dialog').count(),0);
 await capture(learner,'05-learner-phonemes');
 // Keyboard drawing and object controls must work without leaking host settings.
 await tutor.locator('.teaching-board').focus(); await tutor.keyboard.press('p');
 assert.equal(await tutor.getByRole('button',{name:'Pen',exact:true}).getAttribute('aria-pressed'),'true');
 await tutor.keyboard.press('v');
 await insert(tutor,'Sand timer');
 await tutor.getByRole('button',{name:'Start',exact:true}).click();
 await tutor.waitForTimeout(1100);
 await tutor.getByRole('button',{name:'Pause',exact:true}).click();
 const timerId=events.find(e=>e.payload.teachingTool?.toolId===ids.timer).id;
 assert.equal(states.get(timerId).startedAt,null);
 await drag(tutor,tutor.getByRole('button',{name:'Resize selected object',exact:true}),-500,-500);
 assert.ok(events.at(-1).payload.width>=16);
 await tutor.getByRole('button',{name:'Restore size',exact:true}).click();
 assert.equal(events.at(-1).payload.width,24);
 await capture(tutor,'08-timer-canvas');
 await insert(tutor,'Drag-and-drop labels');
 await tutor.getByRole('button',{name:'Side',exact:true}).click();
 await tutor.getByRole('button',{name:'A',exact:true}).click();
 await tutor.waitForTimeout(200);
 const labelId=events.find(e=>e.payload.teachingTool?.toolId===ids.labels).id;
 assert.ok(states.get(labelId).labels.some(l=>l.text==='Side'&&l.targetId===1));
 await capture(tutor,'09-labels-canvas');
 await tutor.getByRole('button',{name:'Session notes',exact:true}).click();
 assert.equal(await tutor.getByRole('dialog').count(),1);
 await tutor.getByPlaceholder('Capture observations from the performed lesson').fill('Synthetic: learner explained equal parts.');
 await capture(tutor,'06-summary-review');
 await tutor.getByRole('button',{name:'Close session summary',exact:true}).click();
 await tutor.getByRole('button',{name:'Session notes',exact:true}).click();
 assert.equal(await tutor.getByPlaceholder('Capture observations from the performed lesson').inputValue(),'Synthetic: learner explained equal parts.');
 await tutor.getByRole('button',{name:'Close session summary',exact:true}).click();
 // Layer and group changes persist as ordinary board events, and survive reload.
 await tutor.getByRole('button',{name:'＋ New page',exact:true}).click();
 await insert(tutor,'Number line');
 await insert(tutor,'Geoboard');
 const lastLineId=events.filter(e=>e.payload.teachingTool?.toolId===ids.line).at(-1).id;
 const lastPegId=events.filter(e=>e.payload.teachingTool?.toolId===ids.pegs).at(-1).id;
 await tutor.getByRole('article',{name:'Number line',exact:true}).click();
 await tutor.getByTitle('Bring to front',{exact:true}).click();
 assert.equal(events.at(-1).payload.targetId,lastLineId);
 const layer=events.at(-1).payload.layer;assert.ok(layer>lastPegId);
 await tutor.getByRole('article',{name:'Geoboard',exact:true}).click({modifiers:['Shift']});
 await tutor.getByRole('button',{name:'Group selection',exact:true}).click();await tutor.waitForTimeout(150);
 const groups=events.filter(e=>e.type==='board_move'&&e.payload.groupId).slice(-2);
 assert.equal(groups.length,2);assert.equal(groups[0].payload.groupId,groups[1].payload.groupId);
 const groupId=groups[0].payload.groupId;
 await tutor.reload();
 await tutor.getByRole('article',{name:'Number line',exact:true}).click();
 assert.equal(await tutor.locator('.canvas-object.selected').count(),2);
 assert.equal(events.filter(e=>e.type==='board_move'&&e.payload.targetId===lastLineId).at(-1).payload.groupId,groupId);
 await tutor.getByRole('button',{name:'Ungroup',exact:true}).click();await tutor.waitForTimeout(150);
 assert.equal(events.filter(e=>e.type==='board_move'&&e.payload.targetId===lastLineId).at(-1).payload.groupId,null);
 // Narrow-screen access stays local and uses the same actual components.
 await learner.setViewportSize({width:390,height:844});
 await capture(learner,'07-mobile-learner');
 assert.equal(errors.length,0,errors.join('\n'));
 console.log(JSON.stringify({result:'PASS',events:events.length,checks:['side library','geoboard drag','tool reset and undo','object undo/redo','fraction drag','base-ten trade','learner phonemes','student controls','summary dialog and retained draft','cross-screen ink alignment','pan and zoom','mobile render','keyboard tools','timer pause and restore size','label placement','layer ordering','group selection and reload'],evidence:process.env.HUB_EVIDENCE_DIR}));
} finally {await browser.close();}
