import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const repository = path.resolve(process.argv[2] || '.');
const dist = path.join(repository, 'frontend/dist');
const { chromium } = createRequire(path.join(repository, 'package.json'))('playwright');
const build = JSON.parse(await readFile(path.join(dist, 'version.json'), 'utf8'));
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : {}) });
const origin = 'http://localhost:4173';
const agencies = [
  { id: 450, slug: 'auricwell-qa-demo', name: 'Synthetic organization A', color_palette: { primary: '#195731' } },
  { id: 453, slug: 'nlu-qa-demo', name: 'Synthetic organization B', color_palette: { primary: '#39579a' } },
  { id: 463, slug: 'juniper', name: 'Synthetic Juniper', feature_flags: {plotlineOnly:true}, color_palette: {primary:'#372e45'} },
  { id: 464, slug: 'maple', name: 'Synthetic Maple', feature_flags: {plotlineOnly:true}, color_palette: {primary:'#334455'} }
].map(org => ({ ...org, is_active: true, organization_type: 'agency' }));
const messageStart = '/auricwell-qa-demo/messages?view=workspace&tab=dms&agencyId=450';
const dashboard = '/auricwell-qa-demo/dashboard';
const mime = { '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.html': 'text/html', '.png': 'image/png' };
const cases = [];
async function snapshot(page) {
  return page.evaluate(() => ({
    path: location.pathname,
    selected: document.querySelector('#agency-selector-org')?.value ?? null,
    agency: JSON.parse(localStorage.getItem('currentAgency') || 'null')?.id,
    chosen: JSON.parse(localStorage.getItem('pt_chosen_organization') || 'null')?.organizationId,
    palette: document.documentElement.style.getPropertyValue('--primary')
  }));
}
try {
  for (const role of ['admin', 'support']) {
    const account = { id: role === 'support' ? 70001 : 70002, role, status: 'active', firstName: 'Navigation', lastName: 'Fixture', agencies };
    const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1440, height: 1050 } });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const requests = [];
    let signedIn = true, readerState = 'queued';
    let timelineReads = 0;
    const person = {personKey:'user:11@450',agencyId:450,userId:11,displayName:'Synthetic Reader',kinds:['staff'],preferredMethod:'internal',methods:[{id:'internal',available:true}]};
    const summary = {...person,id:'chat-thread-511',kind:'chat',channel:'internal',threadId:511,preview:'Synthetic reader test',sortAt:new Date().toISOString()};
    const peers = [11,22].map(id => ({ id, first_name: 'Synthetic', last_name: 'Peer ' + id, shared_agency_ids: [450] }));
    const errors = [];
    page.on('pageerror', err => errors.push(err.message.slice(0, 150)));
    // No request is forwarded. The compiled app bootstraps a synthetic support
    // session from an in-memory API fixture. Static assets come from dist.
    await context.route('**/*', async route => {
      const u = new URL(route.request().url());
      if (u.origin !== origin) return route.abort();
      if (u.pathname.startsWith('/api/')) {
        const header = Number(route.request().headers()['x-agency-id']) || null;
        const batch = JSON.parse(u.searchParams.get('agencyScopes') || '[]').map(scope=>Number(scope.agencyId));
        requests.push({ path: u.pathname, batch, agencyId: Number(u.searchParams.get('agencyId')) || null, header, method: route.request().method() });
        let data = [];
        if (u.pathname === '/api/users/me') {
          if (!signedIn) return route.fulfill({status:401,json:{}});
          data = account;
        } else if (u.pathname === '/api/auth/identify') data={matched:true,login:{method:'password'}};
        else if (u.pathname === '/api/auth/login') {
          assert.equal(route.request().postDataJSON().organizationSlug, 'auricwell-qa-demo');
          signedIn=true; data={token:'unusable-local-fixture',user:account, agencies, sessionId:'local-synthetic-visit'};
        } else if (u.pathname === '/api/auth/logout') signedIn = false;
        else if (u.pathname === '/api/presence/agency/450') data = peers;
        else if (u.pathname === '/api/chat/threads') data = peers.map(p => ({ thread_type:'direct', thread_id:p.id, agency_id:450, other_participant:p, unread_count:1, last_message_at:new Date().toISOString() }));
        else if (/^\/api\/chat\/threads\/(11|22)\/messages$/.test(u.pathname)) data = [];
        else if (u.pathname === '/api/chat/threads/direct') data = {threadId:route.request().postDataJSON().otherUserId,agencyId:450};
        else if (u.pathname === '/api/messages/hub/inbox') data={pages:[{agencyId:450,items:[summary]},{agencyId:453,items:[]}]};
        else if (u.pathname.startsWith('/api/messages/hub/people/') && u.pathname.endsWith('/timeline')) {
          timelineReads++;
          if(readerState==='offline') return route.abort('internetdisconnected');
          const queued = readerState==='queued';
          data={person,items:[{id:queued?'hubq-888':'chat-889',channel:'internal',direction:'outbound',bodyPreview:'Synthetic reader test',createdAt:new Date().toISOString(),meta:queued?{queueId:888,sendStatus:'scheduled'}:{threadId:511,messageId:889}}]};
        }
        else if (u.pathname === '/api/plotline/companies/464') data={agencyId:464,slug:'maple',name:'Synthetic Maple',brand:{},timezone:'America/Denver',trial:{trialEndsAt:'2027-01-01'}};
        else if (u.pathname === '/api/plotline/companies/463') data = { agencyId:463, slug:'juniper', name:'Synthetic Juniper', brand:{}, timezone:'America/Denver', trial:{trialEndsAt:'2027-01-01'}, isOwner:false };
        else if (['/api/users/me/agencies', '/api/users/' + account.id + '/agencies', '/api/agencies'].includes(u.pathname)) data = agencies;
        else if (u.pathname === '/api/auth/session-lock-config') {
          const now = Date.now();
          data = { session: { serverNow: now, lastActivityAt: now, lockAt: now + 600000, expiresAt: now + 1200000, phase: 'active' } };
        } else if (u.pathname === '/api/app-version') data = { buildId: build.requiredBackendBuildId };
        else for (const org of agencies) {
          if (u.pathname === '/api/agencies/slug/' + org.slug || u.pathname === '/api/agencies/' + org.id) data = org;
          if (u.pathname === '/api/agencies/portal/' + org.slug + '/theme') data = { slug: org.slug, agencyName: org.name, colorPalette: org.color_palette };
        }
        return route.fulfill({ json: data });
      }
      let file = path.resolve(dist, '.' + decodeURIComponent(u.pathname));
      if (!file.startsWith(dist + '/') && file !== dist) return route.abort();
      if (!(await stat(file).catch(() => null))?.isFile()) {
        if (!route.request().isNavigationRequest()) return route.fulfill({ status: 404, body: '' });
        file = path.join(dist, 'index.html');
      }
      return route.fulfill({ path: file, contentType: mime[path.extname(file)] || 'application/octet-stream' });
    });
    try {
      const screenshot = async label => {
        if (role === 'support' && process.env.P08_EVIDENCE) await page.screenshot({path:path.join(process.env.P08_EVIDENCE,label+'.png')});
      };
      const pick = page.locator('#agency-selector-org:visible').first();
      const scoped = id => page.waitForFunction(expected => Number(JSON.parse(localStorage.getItem('currentAgency') || 'null')?.id) === expected, id);
      await page.goto(origin + dashboard);
      await pick.waitFor();
      await pick.selectOption('463');
      await scoped(463);
      await page.waitForURL(u => u.pathname.includes('juniper') || u.pathname.includes('company/463'));
      const direct = '/auricwell-qa-demo/admin/communications?mode=messages';
      await page.goto(origin + direct);
      await pick.waitFor();
      await scoped(450);
      await page.reload();
      await pick.waitFor();
      await scoped(450);
      assert.equal(await pick.inputValue(), '450');
      const directState = await snapshot(page);
      await screenshot('direct-reload');
      const start = requests.length;
      await page.goto(origin + '/juniper/messages');
      await page.getByText('Conversa is not enabled for this company.', {exact:true}).waitFor();
      await scoped(463);
      await page.waitForTimeout(500);
      const offRequests = requests.slice(start).filter(r => /\/api\/(?:messages\/hub|communications|chat\/threads|provider-year-update|meeting-invitations|how-to-videos|availability\/admin)/.test(r.path));
      assert.deepEqual(offRequests, [], 'disabled products must not start on a named standalone deep link');
      await screenshot('disabled-company');
      const beforeCompany = requests.length;
      await page.goto(origin+'/maple/dashboard');
      await page.getByRole('heading',{name:'Welcome to Synthetic Maple.'}).waitFor();
      const beforeJuniper = requests.length;
      await page.goto(origin+'/juniper/dashboard');
      await page.getByRole('heading',{name:'Welcome to Synthetic Juniper.'}).waitFor();
      const standaloneTraffic = requests.slice(beforeJuniper);
      assert.ok(standaloneTraffic.some(r=>r.path==='/api/plotline/companies/463' && r.header===463));
      assert.ok(!standaloneTraffic.some(r=>r.header===464 && /\/(billing|agencies|plotline\/companies)\/\d+/.test(r.path)), 'no previous Maple company reads on Juniper');
      assert.ok(!requests.slice(beforeCompany).some(r=>/\/api\/billing\/\d+\/addons/.test(r.path)), 'no billing addon lookups on either standalone dashboard');
      const beginHub = requests.length;
      await page.goto(origin + direct);
      await pick.waitFor();
      await scoped(450);
      await page.waitForFunction(() => document.querySelector('.msg-hub-shell, .msg-hub, .messages-hub-shell'), null, {timeout:10000});
      await page.waitForTimeout(750);
      const hubReads = requests.slice(beginHub).filter(r => /\/api\/(?:communications|messages\/hub)/.test(r.path));
      const positive = [...new Set(hubReads.flatMap(r=>[r.agencyId,...r.batch]).filter(Boolean))].sort();
      assert.ok(positive.includes(450), 'active company included');
      assert.ok(positive.includes(453), 'second enabled membership included');
      assert.ok(hubReads.every(r=>![r.header,r.agencyId,...r.batch].some(id=>id===463 || id===464)), 'no disabled company on Hub reads');
      if (role === 'support') {
        const reader = page.locator('.msg-hub [role=button]').filter({hasText: 'Synthetic Reader'}).first();
        readerState = 'offline';
        await reader.click();
        await page.getByText('Could not load timeline',{exact:true}).waitFor();
        readerState = 'queued';
        await page.evaluate(()=>window.dispatchEvent(new Event('online')));
        const badge = text => page.locator('.msg-hub-sent-tag:visible').filter({hasText:text}).first();
        await badge('Queued').waitFor({timeout:45000});
        assert.equal(await page.getByText('Could not load timeline',{exact:true}).count(),0);
        readerState = 'sent';
        await badge('Sent').waitFor({timeout:15000});
        assert.equal(requests.some(r=>r.path==='/api/messages/hub/send'),false);
        await screenshot('reader-recovered');
      }
      if (role === 'admin') {
        await page.goto(origin + '/auricwell-qa-demo/admin/settings?agencyId=464');
        await page.waitForURL(u=>u.pathname.endsWith('/admin/settings') && u.searchParams.get('agencyId')==='450');
      }
      await page.goto(origin + messageStart);
      const target = id => page.locator('.messages-workspace button.person:visible').filter({hasText:'Synthetic Peer ' + id}).first();
      const composer = page.locator('.messages-workspace textarea:visible').first();
      await target(11).click();
      await composer.fill('Synthetic private draft A');
      await target(22).click();
      await page.waitForFunction(()=>document.querySelector('.messages-workspace textarea')?.value==='');
      await composer.fill('Synthetic private draft B');
      await target(11).click();
      await page.waitForFunction(()=>document.querySelector('.messages-workspace textarea')?.value==='Synthetic private draft A');
      await screenshot('authorized-draft');
      assert.equal(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]).includes('Synthetic private draft')),false);
      await page.getByRole('button',{name:'Logout',exact:true}).filter({visible:true}).first().click();
      await page.waitForURL(url => url.pathname.endsWith('/login'), {waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>!JSON.parse(localStorage.getItem('user')||'null')?.id);
      assert.equal(requests.filter(r=>r.path==='/api/auth/logout').length,1);
      assert.equal(requests.filter(r=>r.path==='/api/presence/offline').length,0);
      if (role === 'support') {
        await page.goto(origin+'/auricwell-qa-demo/login');
        await page.evaluate(({company,userId})=>{
          localStorage.setItem('currentAgency',JSON.stringify(company));
          localStorage.setItem('pt_chosen_organization',JSON.stringify({userId,organizationId:company.id}));
        },{company:agencies[3],userId:account.id});
        await page.reload();
        const form = page.locator('form').filter({has:page.locator('input[autocomplete=username]')}).first();
        await form.locator('input[autocomplete=username]').fill('fixture-staff@example.invalid');
        await form.locator('button[type=submit]:visible').click();
        await form.locator('input[type=password]').fill('local-fixture-only');
        const signInStart = requests.length;
        await form.locator('input[type=password]').press('Enter');
        await page.waitForURL(u=>!u.pathname.includes('/login'),{timeout:25000});
        await scoped(450);
        const after = requests.slice(signInStart);
        assert.ok(after.some(r=>r.path==='/api/auth/login' && r.header===null));
        assert.ok(!after.some(r=>r.path==='/api/agencies/464' || r.path.startsWith('/api/billing/464/')));
      }
      assert.deepEqual(errors, []);
      cases.push({role, directState, disabledProductRequests:offRequests.length, globalHubScopes:positive, hubRequests:hubReads.length, nativeCompanyDashboards:2, timelineReads, recoveredReader:role==='support', loginWithStaleMaple:role==='support', draftReturned:true, logoutRequests:1, redundantOffline:0, pageErrors:errors});
    } catch (error) {
      console.error(JSON.stringify({ role, location:page.url(), state:await snapshot(page).catch(()=>null), errors, recent:requests.slice(-16), visibleText:(await page.locator('body').innerText().catch(()=> '')).slice(-1300) }));
      throw error;
    } finally { await context.close(); }
  }
  console.log(JSON.stringify({ passed:true, browser:browser.version(), build, transport:'compiled application with isolated synthetic API. No requests forwarded.', cases },null,2));
} finally { await browser.close(); }
