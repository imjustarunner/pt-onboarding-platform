import assert from 'node:assert/strict';
assert.equal(process.env.PERF_ISOLATION_MODE,'1');
assert.equal(process.env.DB_HOST,'127.0.0.1');
assert.equal(process.env.DB_NAME,'perf_09a_main');
const {app}=await import('../../../../backend/src/server.js');
app.listen(41098,'127.0.0.1',()=>console.log('09A loopback backend ready'));
