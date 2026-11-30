import {beforeEach,expect,it,vi} from 'vitest';
vi.mock('../../config/database.js',()=>({default:{}}));
import {removeClientProgram} from '../clientProgramRemoval.service.js';
let connection,db,services;
beforeEach(()=>{
 services=[{id:20,service_kind:'counseling',provider_user_id:7}];
 connection={beginTransaction:vi.fn(),commit:vi.fn(),rollback:vi.fn(),release:vi.fn(),execute:vi.fn(async sql=>{
  if(sql.startsWith('SELECT id,agency_id'))return [[{id:5,agency_id:2,organization_id:30,provider_id:7}]];
  if(sql.startsWith('SELECT a.id'))return [[{id:30}]];
  if(sql.startsWith('SELECT is_active'))return [[{is_active:1,is_primary:1}]];
  if(sql.startsWith('SELECT id,service_kind'))return [services];
  return [[]];
 })};
 db={getConnection:vi.fn(async()=>connection)};
});
const run=()=>removeClientProgram({clientId:5,agencyId:2,organizationId:30,actorUserId:9},db);
it('removes a primary program, keeps the provider and active service, and retains history',async()=>{
 expect(await run()).toEqual({ok:true,servicesRetained:1});
 expect(connection.commit).toHaveBeenCalled();
 const calls=connection.execute.mock.calls;
 expect(calls.find(([sql])=>sql.startsWith('UPDATE client_service_enrollments'))[1]).toEqual([0,9,20]);
 const update=calls.find(([sql])=>sql.startsWith('UPDATE clients'));
 expect(update[0]).not.toContain('provider_id=');expect(update[1]).toEqual([2,'agency',9,5,2]);
 expect(calls.some(([sql])=>sql.includes('INSERT INTO client_status_history'))).toBe(true);
 expect(calls.some(([sql])=>sql.includes('DELETE FROM'))).toBe(false);
});
it('retains service IDs when an agency-level service already exists for this provider',async()=>{
 connection.execute.mockImplementation(async sql=>{
  if(sql.startsWith('SELECT id,agency_id'))return [[{id:5,agency_id:2,organization_id:30,provider_id:7}]];
  if(sql.startsWith('SELECT a.id'))return [[{id:30}]];
  if(sql.startsWith('SELECT is_active'))return [[{is_active:1}]];
  if(sql.startsWith('SELECT id,service_kind'))return [services];
  if(sql.includes('organization_id IN (0,?)'))return [[{organization_id:0}]];
  return [[]];
 });
 await run();
 expect(connection.execute.mock.calls.find(([sql])=>sql.startsWith('UPDATE client_service_enrollments'))[1]).toEqual([2,9,20]);
});
it('rejects a client outside the agency and rolls back without an update',async()=>{
 connection.execute.mockResolvedValue([[]]);
 await expect(run()).rejects.toMatchObject({status:404});
 expect(connection.rollback).toHaveBeenCalled();
 expect(connection.commit).not.toHaveBeenCalled();
});
it('makes retries safe after the affiliation has already been removed',async()=>{
 connection.execute.mockImplementation(async sql=>{
  if(sql.startsWith('SELECT id,agency_id'))return [[{id:5,agency_id:2,organization_id:2,provider_id:7}]];
  if(sql.startsWith('SELECT a.id'))return [[{id:30}]];
  return [[]];
 });
 expect(await run()).toEqual({ok:true,alreadyRemoved:true});
 expect(connection.execute.mock.calls.some(([sql])=>sql.startsWith('UPDATE'))).toBe(false);
});

it('reconciles services still tied to an already detached program instead of returning a no-op',async()=>{
 connection.execute.mockImplementation(async sql=>{
  if(sql.startsWith('SELECT id,agency_id'))return [[{id:5,agency_id:2,organization_id:2,provider_id:7}]];
  if(sql.startsWith('SELECT a.id'))return [[{id:30}]];
  if(sql.startsWith('SELECT id,service_kind'))return [services];
  return [[]];
 });
 expect(await run()).toEqual({ok:true,servicesRetained:1});
 expect(connection.execute.mock.calls.some(([sql])=>sql.startsWith('UPDATE client_service_enrollments'))).toBe(true);
 expect(connection.commit).toHaveBeenCalled();
});
