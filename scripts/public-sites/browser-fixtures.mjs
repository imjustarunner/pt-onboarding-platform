import assert from 'node:assert/strict';
import {
  createRequire
} from 'node:module';
import {
  checkBrowser
} from './monitor.mjs';
const {
  chromium
} = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({
  headless: true,
  ...(process.env.PUBLIC_MONITOR_CHROME_PATH ? {
    executablePath: process.env.PUBLIC_MONITOR_CHROME_PATH
  } : {})
});
const cases = [];
try {
  for (const fail of [false, true]) {
    let rejectedWrite = false;
    const fixtureBrowser = {
      newContext: async options => {
        const c = await browser.newContext(options),
          original = c.route.bind(c);
        c.route = async (pattern, policy) => original(pattern, async route => {
          const req = route.request();
          const wrapped = {
            request: () => req,
            abort: () => {
              if (req.method() === 'POST') rejectedWrite = true;
              return route.abort();
            },
            continue: () => {
              if (req.url().endsWith('/missing.js')) return route.fulfill({
                status: 404,
                contentType: 'application/javascript',
                body: 'not found'
              });
              return route.fulfill({
                contentType: 'text/html',
                body: `<html><body><h1>Careers</h1><main>Open roles and opportunities</main><script type="module">fetch('/submit',{method:'POST'}).catch(()=>{});${fail?"import('/missing.js');":''}</script></body></html>`
              });
            }
          };
          await policy(wrapped);
        });
        return c;
      }
    };
    const result = await checkBrowser({
      url: 'https://www.itsco.health/careers',
      kind: 'tenant-careers'
    }, fixtureBrowser);
    assert.equal(result.status, fail ? 'FAIL' : 'PASS');
    assert.equal(rejectedWrite, true);
    cases.push({
      case: fail ? 'HTTP 200 page with failed lazy module' : 'Rendered public page',
      status: 'PASS',
      nonGetBlocked: true
    });
  }
  console.log(JSON.stringify({
    synthetic: true,
    noExternalRequests: true,
    cases
  }, null, 2));
} finally {
  await browser.close();
}

