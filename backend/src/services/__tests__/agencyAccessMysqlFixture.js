import assert from 'node:assert/strict';

export const agencyAccessMysqlEnabled = Boolean(process.env.AGENCY_ACCESS_TEST_SOCKET || process.env.AGENCY_ACCESS_TEST_MYSQL_PORT);

export function agencyAccessMysqlOptions() {
  const socket = process.env.AGENCY_ACCESS_TEST_SOCKET;
  if (socket) {
    assert.match(socket, /^\/private\/tmp\/agency-access-[\w-]+\.sock$/);
    return { socketPath: socket, user: 'root' };
  }
  assert.equal(process.env.CI, 'true');
  // The fax suites share their disposable database on the existing fax fixture port.
  const port = process.env.FAX_APPOINTMENT_RELEASE_MYSQL_TEST === '1' ? 33316 : 33326;
  assert.equal(Number(process.env.AGENCY_ACCESS_TEST_MYSQL_PORT), port);
  return { host: '127.0.0.1', port, user: 'root' };
}
