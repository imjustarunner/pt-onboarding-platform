// Local CI and the socket-only desktop fixture each use a fresh, randomly named schema.
export function disposableSigningConnection() {
  const socketPath = process.env.PROVIDER_REFERRAL_TEST_SOCKET;
  if (socketPath) return {socketPath, user:'root', timezone:'Z'};
  if (!process.env.AURICWELL_SIGNING_TEST_MYSQL_URL) return null;
  const url = new URL(process.env.AURICWELL_SIGNING_TEST_MYSQL_URL);
  if (url.protocol !== 'mysql:' || url.hostname !== '127.0.0.1' || !url.port || !['','/'].includes(url.pathname))
    throw new Error('A dedicated local MySQL fixture is required');
  return {host:url.hostname, port:Number(url.port), user:decodeURIComponent(url.username),
    password:decodeURIComponent(url.password), timezone:'Z'};
}
