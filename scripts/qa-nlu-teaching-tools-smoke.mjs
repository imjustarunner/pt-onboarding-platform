// Run against the local Vite preview. All appointment traffic is intercepted in process.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createInstance, applyToolAction } from '../frontend/src/config/teachingTools/instances.js';
const port = Number(process.env.PREVIEW_PORT || 5197);
const base = new URL('http://127.0.0.1:' + port);
const session = '/previews/session-hub/';
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
  headless: true,
});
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
          payload.teachingTool = createInstance(toolId, mode);
          states.set(id, payload.teachingTool);
        }
        if (type === 'board_tool_action') {
          payload.state = applyToolAction(states.get(payload.targetId), payload, { host: role === 'tutor' });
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
try {
  const tutor = await open('tutor', { viewport: { width: 1440, height: 960 } });
  const learner = await open('learner', { viewport: { width: 820, height: 1024 }, hasTouch: true });
  await tutor.getByRole('button', { name: 'Whiteboard', exact: true }).first().click();
  await tutor.getByRole('button', { name: 'Teaching tools', exact: true }).click();
  await tutor.getByRole('button', { name: 'Share Two-sided counters', exact: true }).click();
  const counter = learner.getByRole('button', { name: 'Counter 1', exact: true });
  await counter.waitFor();
  assert(await counter.isDisabled());
  await tutor.getByLabel('Instruction mode', { exact: true }).selectOption('practice');
  await tutor.getByRole('button', { name: 'Unlock student editing', exact: true }).click();
  await counter.tap();
  const remote = tutor.getByRole('button', { name: 'Counter 1', exact: true });
  await tutor.waitForFunction(
    () => document.querySelector('button[aria-label="Counter 1"]')?.getAttribute('aria-pressed') === 'true',
  );
  assert.equal(await remote.getAttribute('aria-pressed'), 'true');
  await learner.reload();
  await counter.waitFor();
  assert.equal(await counter.getAttribute('aria-pressed'), 'true');
  await tutor.getByRole('button', { name: 'Lock student editing', exact: true }).click();
  await learner.waitForFunction(() => document.querySelector('button[aria-label="Counter 1"]')?.disabled);
  assert.equal(await learner.getByRole('button', { name: /clear (the )?(board|page)|wipe/i }).count(), 0);
  await tutor.getByRole('button', { name: 'Unlock student editing', exact: true }).click();
  await learner.getByRole('button', { name: 'Submit my work' }).tap();
  await learner.getByRole('button', { name: 'Submitted', exact: true }).waitFor();
  assert(await counter.isDisabled());
  async function nextTool(name) {
    await tutor.getByRole('button', { name: 'New page', exact: true }).click();
    await tutor.locator('.sheet .empty').waitFor();
    await tutor.getByRole('button', { name: 'Teaching tools', exact: true }).click();
    await tutor.getByRole('button', { name: 'Share ' + name, exact: true }).click();
    await learner
      .locator('.activity')
      .filter({ has: learner.locator('strong', { hasText: 'Demonstrate' }) })
      .waitFor();
    await learner.locator('.question > strong').filter({ hasText: name }).waitFor();
    await tutor.getByLabel('Instruction mode', { exact: true }).selectOption('collaborate');
    await tutor.getByRole('button', { name: 'Unlock student editing', exact: true }).click();
  }
  await nextTool('Data table');
  await learner.getByLabel('Value 1', { exact: true }).fill('8');
  await learner.getByLabel('Value 1', { exact: true }).press('Tab');
  await tutor.waitForFunction(() => document.querySelector('input[aria-label="Value 1"]')?.value === '8');
  await nextTool('Drag-and-drop labels');
  await learner.getByRole('button', { name: 'Label 1', exact: true }).tap();
  await learner.locator('[data-target="1"]').tap();
  await tutor.locator('[data-target="1"] span').filter({ hasText: 'Label 1' }).waitFor();
  await nextTool('Fraction tiles');
  await tutor.getByRole('button', { name: '1/4', exact: true }).click();
  await learner.getByRole('button', { name: 'Move piece right', exact: true }).waitFor();
  await learner.getByRole('button', { name: 'Move piece right', exact: true }).tap();
  await nextTool('Geoboard');
  await tutor.getByRole('button', { name: 'Add band', exact: true }).click();
  await tutor.getByRole('button', { name: 'Share band', exact: true }).click();
  await learner.getByRole('button', { name: 'Add vertex', exact: true }).waitFor();
  await nextTool('Number line');
  await learner.getByRole('combobox', { name: /Mark at/ }).selectOption('4');
  await learner.getByRole('button', { name: 'Jump here', exact: true }).tap();
  await nextTool('Sand timer');
  await tutor.getByRole('button', { name: 'Start', exact: true }).click();
  await learner.getByText('Running', { exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'PASS: separate desktop and touch contexts shared all seven activities, respected locks, reloaded saved work and submitted an attempt.',
  );
} finally {
  await browser.close();
}
