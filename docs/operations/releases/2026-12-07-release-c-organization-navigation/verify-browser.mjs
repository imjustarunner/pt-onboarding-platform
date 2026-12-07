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
  { id: 453, slug: 'nlu-qa-demo', name: 'Synthetic organization B', color_palette: { primary: '#39579a' } }
].map(org => ({ ...org, is_active: true, organization_type: 'agency' }));
const messageStart = '/auricwell-qa-demo/messages?view=workspace&tab=dms&agencyId=450';
const dashboard = '/auricwell-qa-demo/dashboard';
const mime = { '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.html': 'text/html', '.png': 'image/png' };
const cases = [];
function latch() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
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
  for (const [stage, start, role] of [
    ['organization', messageStart, 'support'],
    ['theme', dashboard, 'support'],
    ['organization', dashboard, 'admin']
  ]) {
    const account = { id: role === 'support' ? 1434 : 70002, role, status: 'active', firstName: 'Navigation', lastName: 'Fixture', agencies };
    const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1440, height: 1050 } });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const hold = latch(), intercepted = latch();
    let armed = false;
    const heldPath = stage === 'organization' ? '/api/agencies/slug/nlu-qa-demo' : '/api/agencies/portal/nlu-qa-demo/theme';
    const errors = [];
    page.on('pageerror', err => errors.push(err.message.slice(0, 150)));
    // No request is forwarded. The compiled app bootstraps a synthetic support
    // session from an in-memory API fixture. Static assets come from dist.
    await context.route('**/*', async route => {
      const u = new URL(route.request().url());
      if (u.origin !== origin) return route.abort();
      if (u.pathname.startsWith('/api/')) {
        if (armed && u.pathname === heldPath) { intercepted.resolve(true); await hold.promise; }
        let data = [];
        if (u.pathname === '/api/users/me') data = account;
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
      await page.goto(origin + start, { waitUntil: 'domcontentloaded' });
      const picker = page.locator('#agency-selector-org:visible').first();
      await picker.waitFor();
      await page.waitForFunction(() => document.querySelector('#agency-selector-org')?.value === '450');
      armed = true;
      await picker.selectOption('453');
      const captured = await Promise.race([intercepted.promise, page.waitForTimeout(7000).then(() => false)]);
      assert.equal(captured, true, 'old request reached the controlled boundary');
      await picker.selectOption('450');
      await page.waitForURL(url => url.pathname === dashboard);
      const finished = page.waitForResponse(r => new URL(r.url()).pathname === heldPath);
      hold.resolve();
      await finished;
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      const management = page.locator('button[title=Management]:visible').first();
      await management.hover();
      const link = page.getByRole('link', { name: 'Settings', exact: true }).first();
      await link.waitFor();
      const final = { ...await snapshot(page), settings: await link.getAttribute('href') };
      assert.equal(final.path, '/auricwell-qa-demo/dashboard');
      assert.equal(final.selected, '450'); assert.equal(final.agency, 450); assert.equal(final.chosen, 450);
      assert.equal(final.palette, agencies[0].color_palette.primary);
      assert.ok(final.settings, 'rendered Settings link');
      const settings = new URL(final.settings, origin);
      assert.equal(settings.pathname, '/auricwell-qa-demo/admin/settings');
      assert.equal(settings.searchParams.get('agencyId'), '450');
      await link.click();
      if (role === 'admin') {
        await page.waitForURL(u => u.pathname === settings.pathname && u.searchParams.get('agencyId') === '450');
      } else {
        // Support gets a scoped link. The existing Settings role guard sends this fixture to its tenant admin landing.
        await page.waitForURL(u => u.pathname === '/auricwell-qa-demo/admin');
      }
      await page.waitForFunction(() => document.querySelector('#agency-selector-org')?.value === '450');
      cases.push({ stage, start, role, final, settingsAfterNavigation: await snapshot(page), pageErrors: errors });
      assert.deepEqual(errors, []);
    } catch (error) {
      console.error(JSON.stringify({ stage, start, role, snapshot: await snapshot(page), pageErrors: errors }));
      throw error;
    } finally { hold.resolve(); await context.close(); }
  }
  console.log(JSON.stringify({ passed: true, browser: browser.version(), build, transport: 'intercepted synthetic responses, no external requests forwarded', cases }, null, 2));
} finally { await browser.close(); }
