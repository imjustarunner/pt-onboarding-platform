// Browser fixture for the shipped Vue screens. Requests and uploads stay on loopback.
import {
  createServer
} from 'vite';
import vue from '@vitejs/plugin-vue';
import {
  PDFDocument
} from 'pdf-lib';
import {
  chromium
} from 'playwright';
import {
  fileURLToPath
} from 'node:url';
import assert from 'node:assert/strict';
import {
  mkdtemp,
  rm
} from 'node:fs/promises';
import {
  tmpdir
} from 'node:os';
import {
  join
} from 'node:path';
const root = fileURLToPath(new URL('../../', import.meta.url));
const folder = fileURLToPath(new URL('./', import.meta.url));
const cacheDir = await mkdtemp(join(tmpdir(), 'insurance-ui-'));
const baseline = process.argv.includes('--baseline');
const portals = process.argv.includes('--portals');
const server = await createServer({
  root,
  configFile: false,
  envFile: false,
  cacheDir,
  plugins: [{
    name: 'isolated-screen-fixtures',
    enforce: 'pre',
    resolveId(id) {
      if (/(?:^|\/)services\/api(?:\.js)?$/.test(id)) return folder + 'transport.js';
      if (!portals && /(?:^|\/)store\/auth(?:\.js)?$/.test(id)) return folder + 'auth.js';
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (/^\/(fictional\/(login|guardian)|fixture\/portal-preview|admin\/medical-billing)(?:\?|$)/.test(req.url)) {
          res.setHeader('Content-Type', 'text/html');
          res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><main id="app"></main><script type="module" src="/tests/insurance-card-workflow/routes.js"></script>');
        } else next();
      });
    }
  }, vue({
    template: {
      transformAssetUrls: {
        includeAbsolute: false
      }
    }
  })],
  resolve: {
    alias: {
      '@': root + 'src'
    }
  },
  server: {
    host: '127.0.0.1',
    port: 0,
    hmr: false
  },
  optimizeDeps: {
    noDiscovery: false,
    entries: ['tests/insurance-card-workflow/routes.js', 'tests/insurance-card-workflow/screens.js'],
    include: ['vue', 'pinia', 'vue-router', 'axios']
  },
  logLevel: 'error'
});
let browser, page;
try {
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true
  });
  page = await browser.newPage();
  page.on('console', m => {
    if (m.type() === 'error' || m.text().includes('uncaught error')) console.error(m.text().slice(0, 280));
  });
  const downloads = [],
    errors = [];
  page.on('download', d => downloads.push(d.suggestedFilename()));
  page.setDefaultTimeout(25000);
  page.on('pageerror', e => {
    errors.push(e.message);
    console.error(e.stack?.split("\n").slice(0, 4).join("\n"));
  });
  await page.route('**/*', route => (new URL(route.request().url()).origin === origin || route.request().url().startsWith('blob:' + origin + '/')) ? route.continue() : route.abort());
  const open = async (screen) => {
    await page.goto(origin + '/tests/insurance-card-workflow/index.html?screen=' + screen);
  };
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lS0AAAAASUVORK5CYII=', 'base64');
  const doc = await PDFDocument.create();
  doc.addPage().drawText('Fictional card back');
  const pdf = Buffer.from(await doc.save());
  const signIn = async (user, destination) => {
    await page.goto(origin + '/fictional/login?redirect=' + encodeURIComponent(destination));
    await page.locator('#username').fill(user + '@example.invalid');
    await page.locator('#username').press('Enter');
    await page.locator('#password').fill('fictional-pass');
    await page.locator('#password').press('Enter');
    await page.waitForURL(url => !url.pathname.endsWith('/login'));
  };
  if (portals) await signIn('guardian', '/fictional/guardian?clientId=61&panel=payment_methods');
  else await open('guardian');
  for (const [index, name, mimeType, buffer] of [
      [0, 'front.png', 'image/png', png],
      [1, 'back.pdf', 'application/pdf', pdf]
    ]) {
    await page.locator('.side input[type=file]').nth(index).setInputFiles({
      name,
      mimeType,
      buffer
    });
    await page.locator('.side').nth(index).getByText('Received', {
      exact: true
    }).waitFor();
  }
  await page.reload();
  await page.getByText('Received', {
    exact: true
  }).first().waitFor();
  assert.equal(await page.getByText('Received', {
    exact: true
  }).count(), 2);
  if (portals) {
    await signIn('guardian', '/fictional/guardian?clientId=61&panel=documents');
    await page.getByRole('button', {
      name: /Insurance cards · view receipt/
    }).click();
    await page.getByText('Received', {
      exact: true
    }).first().waitFor();
    await signIn('reviewer', '/admin/medical-billing?agencyId=47');
  } else await open('queue');
  if (baseline) {
    await page.getByText(/limited to the designated review team/).waitFor();
    await open('editor');
    await page.getByRole('button', {
      name: 'View primary front card'
    }).click();
    await page.waitForEvent('download', {
      timeout: 500
    }).catch(() => {});
    assert.equal(downloads.length, 1);
    console.log('BASE: both guardian sides persisted; reminder-disabled reviewer blocked; editor View downloaded a file.');
  } else {
    await page.locator('.policy > summary').waitFor();
    await page.locator('.policy > summary').first().click();
    await page.getByRole('button', {
      name: /Review coverage for Rowan/
    }).click();
    await page.getByRole('button', {
      name: 'View primary front card'
    }).click();
    await page.locator('.evidence-preview img').waitFor();
    await page.getByRole('button', {
      name: 'View primary back card'
    }).click();
    await page.locator('.evidence-preview canvas').waitFor();
    assert.equal(downloads.length, 0);
    await page.getByRole('button', {
      name: 'Read this saved card'
    }).click();
    await page.getByText(/Saved card reader · primary coverage/).waitFor();
    await page.getByRole('button', {
      name: 'Use submitted insurance details'
    }).click();
    await page.getByRole('button', {
      name: 'Close card preview'
    }).click();
    const source = page.getByLabel('Use submitted coverage as primary');
    await source.selectOption('');
    await source.selectOption('72:primary');
    await page.getByRole('button', {
      name: 'Use submitted insurance details'
    }).click();
    assert.equal(await page.getByLabel('Mailing address', {
      exact: true
    }).first().inputValue(), '12 Fiction Lane');
    assert.equal(await page.getByLabel('Provider accepts assignment of insurance payment').inputValue(), 'Select');
    const editor = page.locator('.client-insurance-editor');
    const primary = editor.locator('[data-policy="primary"]');
    assert.equal(await primary.locator('[data-field="payerId"]').inputValue(), '17');
    await page.evaluate(() => sessionStorage.setItem('failSave', '1'));
    const save = editor.getByRole('button', {
      name: 'Save insurance information'
    });
    await save.click();
    await editor.getByText('Fictional save interrupted').waitFor();
    assert.equal(await primary.locator('[data-field="memberId"]').inputValue(), 'TEST-ONLY');
    await save.click();
    await editor.getByText(/Insurance saved.*Example Health/).waitFor();
    await editor.getByRole('button', {
      name: 'Complete subscriber birth date'
    }).click();
    const dob = primary.locator('[data-field="subscriberDob"]');
    assert.equal(await dob.evaluate(el => el === document.activeElement), true);
    await dob.fill('1980-02-02');
    await save.click();
    for (const result of ['active_reported', 'inactive_reported', 'unavailable']) {
      await page.evaluate(value => sessionStorage.setItem('nextResult', JSON.stringify(value)), result);
      await editor.getByRole('button', {
        name: 'Check primary eligibility'
      }).click();
      await editor.getByText(result === 'unavailable' ? /Fictional payer unavailable/ : new RegExp('Check #.*' + result)).first().waitFor();
    }
    if (portals) {
      await signIn('restricted', '/admin/medical-billing?agencyId=47');
      await page.getByText(/Route this item to the review team/).waitFor();
      assert.equal(await page.locator('.card-tasks .side').count(), 0);
      await signIn('reviewer', '/admin/medical-billing?agencyId=47');
      await page.locator('.policy > summary').click();
    }
    if (portals) {
      await page.getByLabel('Review note').fill('Fictional back side has glare');
      await page.locator('.side').nth(1).getByRole('checkbox').check();
      await page.getByRole('button', {
        name: 'Request replacement',
        exact: true
      }).click();
      await page.locator('.policy > summary').waitFor({
        state: 'hidden'
      });
      await signIn('guardian', '/fictional/guardian?clientId=61&panel=payment_methods');
      await page.getByText(/Replacement requested · Fictional back side has glare/).waitFor();
      await page.locator('.side').nth(1).getByText('Please replace this image').waitFor();
      await page.locator('.side input[type=file]').nth(1).setInputFiles({
        name: 'new-back.pdf',
        mimeType: 'application/pdf',
        buffer: pdf
      });
      await page.getByText('Waiting for the office', {
        exact: true
      }).waitFor();
      await signIn('reviewer', '/admin/medical-billing?agencyId=47');
      await page.locator('.policy > summary').click();
    }
    await page.getByLabel('Review note').fill('Fictional images readable');
    await page.getByRole('button', {
      name: 'Approve cards and finish review'
    }).click();
    await page.locator('.policy > summary').waitFor({
      state: 'hidden'
    });
    await page.getByRole('combobox', {
      name: 'Show',
      exact: true
    }).selectOption('all');
    await page.locator('.policy > summary').click();
    await page.getByRole('button', {
      name: /Review coverage for Rowan/
    }).click();
    assert.equal(await editor.locator('[data-field="subscriberDob"]').first().inputValue(), '1980-02-02');
    if (portals) {
      await page.goto(origin + '/fixture/portal-preview');
      await page.getByRole('button', {
        name: 'Billing & insurance',
        exact: true
      }).first().click();
      await page.getByText('Card review completed', {
        exact: true
      }).waitFor();
      assert.equal(await page.getByText('Received', {
        exact: true
      }).count(), 2);
      assert.equal(await page.locator('.card-tasks input[type=file]').count(), 0);
      await page.setViewportSize({
        width: 390,
        height: 844
      });
      await signIn('guardian', '/fictional/guardian?clientId=61&panel=payment_methods');
      await page.getByText('Received', {
        exact: true
      }).first().waitFor();
      assert.equal(await page.getByText('Received', {
        exact: true
      }).count(), 2);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await page.evaluate(() => {
        const original = JSON.parse(sessionStorage.getItem('policy'));
        original.primary = {
          ...original.primary,
          insurerName: 'Fictional Silver',
          payerId: '',
          payerCatalogId: '',
          eligibilityPayerId: ''
        };
        sessionStorage.setItem('ambiguous', 'true');
        sessionStorage.setItem('policy', JSON.stringify(original));
      });
      await signIn('reviewer', '/admin/medical-billing?agencyId=47');
      await page.getByRole('combobox', {
        name: 'Show',
        exact: true
      }).selectOption('all');
      await page.locator('.policy > summary').click();
      await page.getByRole('button', {
        name: /Review coverage for Rowan/
      }).click();
      const select = primary.getByLabel('Insurance carrier', {
        exact: true
      });
      assert.equal(await select.inputValue(), '');
      await primary.getByLabel('Match payer').fill('Alternative');
      await select.selectOption('18');
      await save.click();
      await editor.getByText(/Insurance saved.*Alternative Health/).waitFor();
      await page.reload();
      await page.getByRole('combobox', {
        name: 'Show',
        exact: true
      }).selectOption('all');
      await page.locator('.policy > summary').click();
      await page.getByRole('button', {
        name: /Review coverage for Rowan/
      }).click();
      assert.equal(await select.inputValue(), '18');
      assert.equal(await primary.locator('[data-field="groupNumber"]').inputValue(), 'FICTIONAL-GROUP');
    }
    console.log('Candidate passed receipt, inline image and PDF, payer match, failed save and retry, field focus, persisted coverage, simulated results and completed review.');
  }
  assert.deepEqual(errors, []);
} catch (e) {
  if (page) console.error(page.url(), (await page.locator('[role=alert],[role=status]').allTextContents()).join(' | ').slice(-950));
  throw e;
} finally {
  await browser?.close();
  await server.close();
  await rm(cacheDir, {
    recursive: true,
    force: true
  });
}