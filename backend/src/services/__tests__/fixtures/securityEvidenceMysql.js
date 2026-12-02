import {assertIsolatedMysqlPort} from './isolatedMysqlPort.mjs';
// Test-only connection options. Never consult application DB_* credentials.
export function securityEvidenceMysql() {
  const socket = process.env.EVIDENCE_TEST_SOCKET;
  if (socket) {
    if (!/^\/private\/tmp\/pt-security-evidence-db\.[^/]+\/mysql\.sock$/.test(socket)) {
      throw new Error('Use an isolated temporary test database socket');
    }
    return { socketPath: socket, user: 'root' };
  }
  const host = process.env.RECOVERY_TEST_MYSQL_HOST;
  if (!host) return null;
  const port = Number(process.env.RECOVERY_TEST_MYSQL_PORT);
  assertIsolatedMysqlPort({host,port,legacyPorts:[33326]});
  return { host, port, user: 'root', password: '' };
}
