import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { scanSessionMaterial, SCAN_IDLE_TIMEOUT_MS } from '../sessionMaterialScan.service.js';
import { CLIENT_DOCUMENT_MAX_BYTES } from '../../utils/clientDocumentUpload.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const clamdConf = readFileSync(path.resolve(here, '../../../clamd.conf'), 'utf8');
const sizeOf = (key) => {
  const match = clamdConf.match(new RegExp(`^${key}\\s+(\\d+)M\\s*$`, 'm'));
  if (!match) throw new Error(`clamd.conf is missing ${key}`);
  return Number(match[1]) * 1024 * 1024;
};

describe('private packet scanner limits', () => {
  it('lets clamd stream every file the client upload path accepts', () => {
    expect(sizeOf('StreamMaxLength')).toBeGreaterThanOrEqual(CLIENT_DOCUMENT_MAX_BYTES);
    expect(sizeOf('MaxFileSize')).toBeGreaterThanOrEqual(CLIENT_DOCUMENT_MAX_BYTES);
    expect(sizeOf('MaxScanSize')).toBeGreaterThanOrEqual(sizeOf('MaxFileSize'));
  });

  it('allows a slow single-threaded scan of a near-limit upload before timing out', async () => {
    expect(SCAN_IDLE_TIMEOUT_MS).toBeGreaterThanOrEqual(60000);
    const socket = Object.assign(new EventEmitter(), { write: vi.fn(), destroy: vi.fn(), setTimeout: vi.fn() });
    const promise = scanSessionMaterial(Buffer.from('phi'), { socketPath: '/run/clamav/clamd.sock', connect: () => socket });
    expect(socket.setTimeout).toHaveBeenCalledWith(SCAN_IDLE_TIMEOUT_MS, expect.any(Function));
    socket.emit('connect'); socket.emit('data', Buffer.from('stream: OK\0'));
    expect(await promise).toMatchObject({ status: 'clean' });
  });
});
