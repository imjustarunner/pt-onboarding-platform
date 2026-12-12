import fs from 'node:fs';
import path from 'node:path';
import {
  fileURLToPath
} from 'node:url';
import {
  createRequire
} from 'node:module';
import {
  normalizePublicProviders
} from '../../frontend/src/utils/publicAgencyServices.js';
import {
  catalog,
  permittedUrl,
  tenantSurfaces
} from './catalog.mjs';
export const failedScreen =
  /this screen could not load its app files|failed to fetch dynamically imported module|unable to load careers at this time|failed to load providers|provider information is temporarily unavailable|agency not found|page not found|cannot get \/|application error/i;
export function safeDisplayUrl(value) {
  try {
    const u = new URL(value);
    return u.origin + u.pathname;
  } catch {
    return 'invalid-url';
  }
}
export function htmlAssets(html, url) {
  return [...new Set([...html.matchAll(/\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)].map(m => {
    try {
      return new URL(m[1], url);
    } catch {
      return null;
    }
  }).filter(u => u && u.origin === new URL(url).origin && /\.(?:m?js|css)$/.test(u.pathname)).map(
    u => u.href))];
}
export function publicRecordLink(value) {
  return permittedUrl(value) && (/\/(?:provider|jobs)\/[1-9]\d*\/?$/.test(new URL(value).pathname) ||
    /\/providers\/[a-z0-9-]+-[1-9]\d*\/?$/.test(new URL(value).pathname));
}
async function read(url, fetcher = fetch) {
  const response = await fetcher(url, {
    redirect: 'manual',
    signal: AbortSignal.timeout(20000),
    headers: {
      'Cache-Control': 'no-cache',
      'User-Agent': 'PlotTwistCo-PublicAvailability/1.0'
    }
  });
  return response;
}
export async function checkHttp(row, {
  fetcher = fetch,
  cache = new Map()
} = {}) {
  const result = {
    url: row.url,
    kind: row.kind,
    status: 'PASS',
    failures: []
  };
  let url = row.url;
  try {
    let response;
    for (let hops = 0; hops <= 6; hops++) {
      response = await read(url, fetcher);
      if (![301, 302, 303, 307, 308].includes(response.status)) break;
      const next = new URL(response.headers.get('location'), url).href;
      if (!permittedUrl(next)) throw Error('Redirect left the registered public-page scope.');
      url = next;
      if (hops === 6) throw Error('Too many redirects.');
    }
    result.finalUrl = safeDisplayUrl(url);
    result.httpStatus = response.status;
    if (!response.ok) throw Error('Page returned HTTP ' + response.status);
    if (!String(response.headers.get('content-type') || '').includes('text/html')) throw Error(
      'Expected an HTML page.');
    const body = await response.text();
    if (body.length > 2000000) throw Error('Unexpectedly large HTML page.');
    if (failedScreen.test(body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ''))) throw Error(
      'Failure screen returned with HTTP 200.');
    for (const asset of htmlAssets(body, url)) {
      if (!cache.has(asset)) cache.set(asset, (async () => {
        const r = await read(asset, fetcher);
        await r.arrayBuffer();
        return {
          status: r.status,
          type: r.headers.get('content-type') || ''
        };
      })());
      const r = await cache.get(asset);
      if (r.status < 200 || r.status >= 400 || !/(?:javascript|css)/i.test(r.type)) result.failures
        .push({
          type: 'required-asset',
          url: safeDisplayUrl(asset),
          httpStatus: r.status
        });
    }
  } catch (error) {
    result.failures.push({
      type: 'page',
      message: String(error.message).slice(0, 200)
    });
  }
  if (result.failures.length) result.status = 'FAIL';
  return result;
}
export async function discoverPublicRecords(tenants, {
  fetcher = fetch
} = {}) {
  const pages = [],
    checks = [];
  for (const tenant of tenants)
    for (const type of ['careers', 'providers'].filter(t => tenant[t])) {
      const origin = type === 'careers' ? 'https://plotlinepo.com' : 'https://auricwell.com';
      const endpoint = type === 'careers' ? `/api/public-intake/careers/${tenant.slug}` :
        `/api/public/agency-services/${tenant.slug}/counselors?view=directory`;
      const check = {
        url: origin + (type === 'careers' ? '/' + tenant.slug : `/${tenant.slug}/providers`),
        kind: 'public-record-discovery',
        status: 'PASS',
        failures: []
      };
      try {
        const response = await read(origin + endpoint, fetcher);
        if (!response.ok) throw Error('Public record directory is unavailable.');
        const data = await response.json();
        const raw = type === 'careers' ? data.jobs : data.providers;
        if (!Array.isArray(raw)) throw Error('Public record directory returned an unexpected shape.');
        const records = type === 'careers' ? raw : normalizePublicProviders(raw);
        if (records.length !== raw.length) throw Error('Invalid public record reference.');
        for (const row of records) {
          const id = Number(type === 'careers' ? row.jobId : row.id);
          if (!Number.isSafeInteger(id) || id <= 0) throw Error('Invalid public record reference.');
          const url = origin + (type === 'careers' ? `/${tenant.slug}/jobs/${id}` :
            `/${tenant.slug}/provider/${id}`);
          pages.push({
            url,
            kind: 'published-record',
            critical: true
          });
        }
      } catch (error) {
        check.status = 'FAIL';
        check.failures.push({
          type: 'discovery',
          message: error.message
        });
      }
      checks.push(check);
    }
  return {
    pages,
    checks
  };
}
export async function checkVersions(origin, {
  fetcher = fetch
} = {}) {
  const result = {
    url: origin,
    kind: 'paired-readiness',
    status: 'PASS',
    failures: []
  };
  try {
    const front = await read(origin + '/version.json', fetcher),
      back = await read(origin + '/api/app-version', fetcher);
    if (!front.ok || !back.ok) throw Error('Version/readiness endpoint unavailable.');
    const f = await front.json(),
      b = await back.json();
    result.frontendBuildId = f.buildId;
    result.backendBuildId = b.buildId;
    result.requiredBackendBuildId = f.requiredBackendBuildId;
    if (!f.buildId || b.ready !== true || b.buildId !== (f.requiredBackendBuildId || f.buildId))
    throw Error('Frontend/backend release IDs or backend readiness disagree.');
  } catch (error) {
    result.status = 'FAIL';
    result.failures.push({
      type: 'readiness',
      message: String(error.message).slice(0, 200)
    });
  }
  return result;
}
export async function checkBrowser(row, browser, {
  discover = false
} = {}) {
  const result = {
    url: row.url,
    kind: row.kind,
    status: 'PASS',
    failures: [],
    discovered: []
  };
  const context = await browser.newContext({
    serviceWorkers: 'block',
    userAgent: 'PlotTwistCo-PublicAvailability/1.0 (browser)',
    viewport: {
      width: 1440,
      height: 1000
    }
  });
  const page = await context.newPage();
  const broken = [];
  await context.route('**/*', route => {
    const request = route.request();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method())) return route.abort();
    if (request.isNavigationRequest() && request.frame() === page.mainFrame() && !permittedUrl(
        request.url())) return route.abort();
    return route.continue();
  });
  if (context.routeWebSocket) await context.routeWebSocket('**/*', socket => socket.close());
  page.on('response', response => {
    const u = response.url();
    if (response.status() >= 400 && (/\.(?:m?js|css)(?:\?|$)/.test(u) || (
        /\/api\/public(?:-intake|\/)/.test(u) && response.status() >= 500))) broken.push({
      type: 'required-resource',
      url: safeDisplayUrl(u),
      httpStatus: response.status()
    });
  });
  page.on('pageerror', () => broken.push({
    type: 'runtime-error',
    message: 'Uncaught page script error.'
  }));
  try {
    const response = await page.goto(row.url, {
      waitUntil: 'domcontentloaded',
      timeout: 25000
    });
    if (!response || response.status() >= 400) throw Error('Page navigation failed.');
    await page.waitForLoadState('networkidle', {
      timeout: 15000
    });
    await page.waitForFunction(() => {
      const e = document.querySelector('h1');
      return !!e && !!e.textContent.trim() && e.getBoundingClientRect().height > 0;
    }, {}, {
      timeout: 20000
    });
    // Wait for real content/state; a navigation/header alone is not a completed screen.
    await page.waitForFunction(() => !document.querySelector('#app-chunk-recovery-notice') && ![...
      document.querySelectorAll('[role="status"],.cr-loading,.cr-state')
    ].some(e => /^loading(?:[.\u2026\s]|$)/i.test(e.textContent.trim()) && e
    .getBoundingClientRect().height > 0), {}, {
      timeout: 15000
    });
    const body = await page.locator('body').innerText();
    if (failedScreen.test(body)) throw Error('Visible page failure screen.');
    if (!permittedUrl(page.url())) throw Error('Page left registered public scope.');
    if (row.kind === 'tenant-careers' && !
      /open roles|open positions|no (?:current |open )?(?:roles|positions|jobs)|careers|opportunities/i
      .test(body)) throw Error('Careers content did not render.');
    result.finalUrl = safeDisplayUrl(page.url());
    if (discover) result.discovered = [...new Set(await page.locator('a[href]').evaluateAll(nodes =>
      nodes.map(n => n.href)))].filter(publicRecordLink);
  } catch (error) {
    result.failures.push({
      type: 'render',
      message: String(error.message).split('\n')[0].slice(0, 200)
    });
  } finally {
    result.failures.push(...broken.slice(0, 25));
    await context.close();
  }
  if (result.failures.length) result.status = 'FAIL';
  return result;
}
export function aggregate(rows) {
  return {
    ok: rows.length > 0 && rows.every(r => r.status === 'PASS'),
    checked: rows.length,
    failed: rows.filter(r => r.status !== 'PASS').length,
    failures: rows.filter(r => r.status !== 'PASS').map(r => ({
      url: r.url,
      checks: r.failures
    }))
  };
}
async function main() {
  const args = process.argv.slice(2),
    value = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
  const scope = value('--scope', 'critical');
  if (!['critical', 'all'].includes(scope)) throw Error('Use --scope critical or all.');
  const chosen = value('--url', null);
  let rows = chosen ? catalog().filter(r => r.url === chosen) : catalog().filter(r => scope ===
    'all' || r.critical);
  if (!rows.length) throw Error('No registered public URLs selected.');
  const out = path.resolve(value('--out', 'artifacts/public-site-check'));
  fs.mkdirSync(out, {
    recursive: true
  });
  const results = [],
    cache = new Map();
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({
    ok: false,
    phase: 'started',
    checkedAt: new Date().toISOString(),
    readOnly: true
  }) + '\n');
  let browser;
  try {
    if (args.includes('--browser')) {
      const {
        chromium
      } = createRequire(import.meta.url)('playwright');
      browser = await chromium.launch({
        headless: true,
        ...(process.env.PUBLIC_MONITOR_CHROME_PATH ? {
          executablePath: process.env.PUBLIC_MONITOR_CHROME_PATH
        } : {})
      });
    }
    for (const origin of [...new Set(rows.map(r => new URL(r.url).origin))].filter(o => [
        'https://www.itsco.health', 'https://plotlinepo.com', 'https://auricwell.com'
      ].includes(o))) results.push(await checkVersions(origin));
    const deadline = Date.now() + 35 * 60 * 1000;
    const seen = new Set(rows.map(r => r.url));
    if (args.includes('--discover')) {
      const tenants = tenantSurfaces.filter(t => rows.some(r => r.url ===
        `https://plotlinepo.com/${t.slug}` || r.url === `https://auricwell.com/${t.slug}/providers`
        ));
      const discovered = await discoverPublicRecords(tenants);
      results.push(...discovered.checks);
      for (const row of discovered.pages)
        if (!seen.has(row.url)) {
          seen.add(row.url);
          rows.push(row);
        }
    }
    for (let index = 0; index < rows.length; index++) {
      if (Date.now() > deadline) {
        for (const remaining of rows.slice(index)) results.push({
          url: remaining.url,
          kind: remaining.kind,
          status: 'NOT_RUN',
          failures: [{
            type: 'coverage',
            message: 'Monitor time budget reached; this page was not checked.'
          }]
        });
        break;
      }
      const row = rows[index],
        http = await checkHttp(row, {
          cache
        });
      results.push(http);
      if (browser) {
        const rendered = await checkBrowser(row, browser, {
          discover: args.includes('--discover')
        });
        results.push(rendered);
        if (args.includes('--discover'))
          for (const url of rendered.discovered)
            if (!seen.has(url)) {
              seen.add(url);
              rows.push({
                url,
                kind: 'published-record',
                critical: row.critical
              });
            }
      }
      if (rows.length > 2500) throw Error(
        'Discovery exceeded the safety bound; narrow the registry rather than silently truncating coverage.'
        );
      console.log(`${http.status} ${row.url}`);
    }
  } finally {
    await browser?.close();
  }
  const report = {
    checkedAt: new Date().toISOString(),
    scope,
    readOnly: true,
    alertRecipient: 'admin@plottwistco.com',
    ...aggregate(results),
    results
  };
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  fs.writeFileSync(path.join(out, 'DISCOVERED-URLS.txt'), rows.map(r => r.url).sort().join('\n') +
    '\n');
  console.log(JSON.stringify({
    checked: report.checked,
    failed: report.failed,
    ok: report.ok
  }));
  if (!report.ok) process.exitCode = 1;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main().catch(
  error => {
    console.error(error.message);
    process.exitCode = 1;
  });

