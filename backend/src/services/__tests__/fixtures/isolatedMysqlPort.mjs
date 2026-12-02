import {execFileSync} from 'node:child_process';

// Legacy fixtures retain their explicit port allowlists. A dynamically assigned
// port is accepted only when the Actions service container actually publishes it.
export function assertIsolatedMysqlPort({host,port,legacyPorts,env=process.env,
 readPublishedPort=id=>execFileSync('docker',['port',id,'3306/tcp'],{encoding:'utf8',timeout:5000,stdio:['ignore','pipe','pipe']})}){
 if(host!=='127.0.0.1'||!Number.isInteger(port)||port<1024||port>65535||[3306,3307].includes(port))throw Error('Explicit isolated loopback MySQL required.');
 if(legacyPorts.includes(port))return;
 const id=env.WORKFLOW_MYSQL_SERVICE_ID;
 if(env.GITHUB_ACTIONS!=='true'||env.WORKFLOW_MYSQL_ASSIGNED_PORT!==String(port)||!/^[a-f0-9]{64}$/.test(id||''))throw Error('Assigned MySQL service identity required.');
 const bindings=readPublishedPort(id).trim().split(/\r?\n/);
 if(!bindings.length||!bindings.every(value=>['0.0.0.0:'+port,'127.0.0.1:'+port,'[::]:'+port,':::'+port].includes(value)))throw Error('Assigned MySQL port does not match the isolated service container.');
}
