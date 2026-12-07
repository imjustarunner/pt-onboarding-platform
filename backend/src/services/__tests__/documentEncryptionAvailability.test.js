import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';

const run = promisify(execFile);
const moduleUrl = new URL('../documentEncryption.service.js', import.meta.url).href;

it('returns retriable failures for both cloud-key operations and keeps the process alive', async () => {
  const script = `
    import assert from 'node:assert/strict';
    const { default: service } = await import(process.argv[1]);
    const key = process.env.REFERRAL_KMS_KEY;
    const unavailable = { status: 503, code: 'DOCUMENT_ENCRYPTION_UNAVAILABLE' };
    await Promise.all([
      assert.rejects(service.encryptBuffer(Buffer.from('synthetic')), unavailable),
      assert.rejects(service.decryptBuffer({ encryptionKeyId: key }), unavailable)
    ]);
    await assert.rejects(service.encryptBuffer(Buffer.from('synthetic retry')), unavailable);
    await new Promise(resolve => setImmediate(resolve));
    console.log('process remained available');
  `;
  const { stdout } = await run(process.execPath, ['--unhandled-rejections=strict', '--input-type=module', '-e', script, moduleUrl], {
    env: { ...process.env, GOOGLE_APPLICATION_CREDENTIALS: '/dev/null/absent-synthetic-credential.json',
      REFERRAL_KMS_KEY: 'projects/synthetic/locations/us/keyRings/qa/cryptoKeys/test' },
    timeout: 20000
  });
  expect(stdout).toContain('process remained available');
}, 25000);
