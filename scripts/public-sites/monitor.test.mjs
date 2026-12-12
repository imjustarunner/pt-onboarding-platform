import test from 'node:test';
import assert from 'node:assert/strict';
import {
  checkHttp,
  checkVersions,
  discoverPublicRecords,
  aggregate,
  htmlAssets,
  publicRecordLink,
  safeDisplayUrl
} from './monitor.mjs';
import {
  catalog,
  permittedUrl
} from './catalog.mjs';
const page = '<html><h1>Careers</h1><script src="/assets/main-11111111.js"></script></html>';
const html = (body = page, status = 200) => new Response(body, {
  status,
  headers: {
    'Content-Type': 'text/html'
  }
});
test('inventory covers hosted employer/provider pages as critical, without private/token URLs', () => {
  const c = catalog();
  for (const u of ['https://plotlinepo.com/itsco', 'https://plotlinepo.com/nlu',
      'https://auricwell.com/itsco/providers', 'https://auricwell.com/nlu/providers'
    ]) assert.ok(c.find(r => r.url === u)?.critical);
  assert.equal(new Set(c.map(r => r.url)).size, c.length);
  assert.ok(c.every(r => permittedUrl(r.url)));
});
test('HTTP 200 does not pass when its required app file returns 404', async () => {
  const r = await checkHttp({
    url: 'https://www.itsco.health/careers'
  }, {
    fetcher: async u => u.endsWith('.js') ? html('Not found', 404) : html()
  });
  assert.equal(r.status, 'FAIL');
  assert.equal(r.failures[0].httpStatus, 404);
});
test('HTTP 200 HTML masquerading as a JS module is rejected', async () => {
  const r = await checkHttp({
    url: 'https://www.itsco.health/careers'
  }, {
    fetcher: async u => u.endsWith('.js') ? html('fallback') : html()
  });
  assert.equal(r.status, 'FAIL');
});
test('accepts a real page with loadable code without logging response bodies', async () => {
  const r = await checkHttp({
    url: 'https://www.itsco.health/careers'
  }, {
    fetcher: async u => u.endsWith('.js') ? new Response('code', {
      headers: {
        'Content-Type': 'application/javascript'
      }
    }) : html()
  });
  assert.equal(r.status, 'PASS');
  assert.equal(JSON.stringify(r).includes('<html>'), false);
});
test('a redirect outside registered hosts is stopped before fetching it', async () => {
  let calls = 0;
  const r = await checkHttp({
    url: 'https://www.itsco.health/careers'
  }, {
    fetcher: async () => {
      calls++;
      return new Response(null, {
        status: 302,
        headers: {
          location: 'https://attacker.example/private'
        }
      });
    }
  });
  assert.equal(calls, 1);
  assert.equal(r.status, 'FAIL');
});
test('failure screens returned as successful HTML fail', async () => {
  const r = await checkHttp({
    url: 'https://www.itsco.health/careers'
  }, {
    fetcher: async () => html('<h1>Page not found</h1>')
  });
  assert.equal(r.status, 'FAIL');
});
test('queries/credentials/private routes cannot enter coverage or discovery', () => {
  for (const u of ['http://www.itsco.health/', 'https://user:secret@www.itsco.health/',
      'https://www.itsco.health/?token=secret', 'https://auricwell.com/itsco/guardian',
      'https://auricwell.com/admin'
    ]) assert.equal(permittedUrl(u), false);
  assert.equal(publicRecordLink('https://plotlinepo.com/itsco/jobs/17'), true);
  assert.equal(publicRecordLink('https://auricwell.com/itsco/provider/23'), true);
  assert.equal(publicRecordLink('https://plotlinepo.com/itsco/jobs/17/apply'), false);
  assert.equal(safeDisplayUrl('https://www.itsco.health/x?token=secret'),
    'https://www.itsco.health/x');
});
test('aggregates fail closed for empty or mixed reports', () => {
  assert.equal(aggregate([]).ok, false);
  assert.equal(aggregate([{
    status: 'PASS'
  }, {
    status: 'FAIL',
    url: 'https://www.itsco.health/',
    failures: []
  }]).ok, false);
});
test('extracts only same-origin code/styles from HTML', () => assert.deepEqual(htmlAssets(
  '<script src="/assets/a.js"></script><a href="https://other.example/a.js"></a>',
  'https://www.itsco.health/careers'), ['https://www.itsco.health/assets/a.js']));

test('paired readiness fails even for 200 responses when the build IDs disagree', async () => {
  const r = await checkVersions('https://auricwell.com', {
    fetcher: async url => Response.json(url.endsWith('/version.json') ? {
      buildId: 'new',
      requiredBackendBuildId: 'new'
    } : {
      buildId: 'old',
      ready: true
    })
  });
  assert.equal(r.status, 'FAIL');
});
test('paired readiness requires ready:true, not a truthy string', async () => {
  const r = await checkVersions('https://auricwell.com', {
    fetcher: async url => Response.json(url.endsWith('/version.json') ? {
      buildId: 'new'
    } : {
      buildId: 'new',
      ready: 'true'
    })
  });
  assert.equal(r.status, 'FAIL');
});

test('discovers job/provider URLs from public directories even when cards use buttons', async () => {
  const result = await discoverPublicRecords([{
    slug: 'itsco',
    careers: true,
    providers: true
  }], {
    fetcher: async url => Response.json(url.includes('/careers/') ? {
      jobs: [{
        jobId: 15
      }]
    } : {
      providers: [{
        provider_id: 23
      }]
    })
  });
  assert.deepEqual(result.pages.map(r => r.url), ['https://plotlinepo.com/itsco/jobs/15',
    'https://auricwell.com/itsco/provider/23'
  ]);
  assert.ok(result.checks.every(c => c.status === 'PASS'));
});
test('does not silently pass failed public discovery or invent record IDs', async () => {
  const result = await discoverPublicRecords([{
    slug: 'itsco',
    careers: true
  }], {
    fetcher: async () => Response.json({
      jobs: [{
        jobId: '../../private'
      }]
    })
  });
  assert.equal(result.checks[0].status, 'FAIL');
  assert.equal(result.pages.length, 0);
});
test(
  'provider discovery rejects missing lists and invalid records instead of reporting an empty directory',
  async () => {
    for (const data of [{
        error: 'Unavailable'
      }, {
        providers: [{
          name: 'Missing identifier'
        }]
      }]) {
      const result = await discoverPublicRecords([{
        slug: 'itsco',
        providers: true
      }], {
        fetcher: async () => Response.json(data)
      });
      assert.equal(result.checks[0].status, 'FAIL');
      assert.equal(result.pages.length, 0);
    }
  });

