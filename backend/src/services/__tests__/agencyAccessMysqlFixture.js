import assert from 'node:assert/strict';

export const agencyAccessMysqlEnabled = Boolean(process.env.AGENCY_ACCESS_TEST_SOCKET || process.env.AGENCY_ACCESS_TEST_MYSQL_PORT);

export function agencyAccessMysqlOptions() {
  const socket = process.env.AGENCY_ACCESS_TEST_SOCKET;
  if (socket) {
    assert.match(socket, /^\/private\/tmp\/agency-access-[\w-]+\.sock$/);
    return { socketPath: socket, user: 'root' };
  }
  assert.equal(process.env.CI, 'true');
  assert.equal(Number(process.env.AGENCY_ACCESS_TEST_MYSQL_PORT), 33326);
  return { host: '127.0.0.1', port: 33326, user: 'root' };
}
