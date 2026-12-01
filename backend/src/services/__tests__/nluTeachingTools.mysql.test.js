import { beforeAll, afterAll, it, expect, vi } from 'vitest';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { isolatedWorkflowMysql, recoveryMysqlEnabled } from './fixtures/isolatedWorkflowMysql.js';
import { splitSqlStatements, stripSqlLineComments } from '../../../../database/migrationSqlUtils.js';
const state = vi.hoisted(() => ({ db: null }));
vi.mock('../../config/database.js', () => ({
  onTableWrite: () => {},
  default: {
    query: (...args) => state.db.query(...args),
    execute: (...args) => state.db.execute(...args),
    getConnection: () => state.db.getConnection(),
  },
}));
import { manageBoardDevice, useBoardDevice } from '../tutoringBoardDevice.service.js';
import { bookedTutoringLearningContext, bookedTutoringWorkspace, linkBookedTutoringPlan } from '../bookedTutoringRoom.service.js';
import * as learningOs from '../tutoringLearningOs.service.js';
import { TutoringSessionNote, TutoringSessionBrief } from '../../models/TutoringSessionLearning.model.js';
import { providerLearningSubjectIds } from '../tutoringBookingContext.service.js';
import { appendWorkspace } from '../therapyWorkspace.service.js';
import StudentLearningPlan from '../../models/StudentLearningPlan.model.js';
import { ids } from '../../../../frontend/src/config/teachingTools/catalog.js';
let fixture, ctx, scope;
const test = it.skipIf(!recoveryMysqlEnabled);
async function migrate(name) {
  const sql = await fs.readFile(new URL('../../../../database/migrations/' + name, import.meta.url), 'utf8');
  for (const statement of splitSqlStatements(stripSqlLineComments(sql))) await state.db.query(statement);
}
beforeAll(async () => {
  if (!recoveryMysqlEnabled) return;
  fixture = await isolatedWorkflowMysql('nlu_teaching_tools');
  state.db = fixture.db;
  vi.stubEnv('CLIENT_CHAT_ENCRYPTION_KEY_BASE64', Buffer.alloc(32, 5).toString('base64'));
  await migrate('1456_security_evidence.sql');
  await migrate('1891_nlu_board_devices.sql');
  for (const sql of [
    'CREATE TABLE appointments (id INT PRIMARY KEY,agency_id INT,provider_user_id INT,start_at DATETIME,end_at DATETIME,modality VARCHAR(25),status VARCHAR(30),service_code VARCHAR(30),business_type VARCHAR(30),video_room_mode VARCHAR(20))',
    'CREATE TABLE tutoring_session_clients(session_id BIGINT NOT NULL,client_id INT NOT NULL, PRIMARY KEY(session_id,client_id))',
    'CREATE TABLE appointment_participants(appointment_id INT,client_id INT)',
    'CREATE TABLE learning_program_classes(id INT PRIMARY KEY,organization_id INT)',
    'CREATE TABLE learning_class_sessions(id INT PRIMARY KEY,learning_class_id INT,provider_user_id INT,status VARCHAR(20),actual_started_at DATETIME,actual_ended_at DATETIME)',
    'CREATE TABLE therapy_session_artifacts(id BIGINT AUTO_INCREMENT PRIMARY KEY,session_kind VARCHAR(20),session_id BIGINT,generation INT,agency_id INT,actor VARCHAR(100),actor_role VARCHAR(16),artifact_type VARCHAR(32),payload_envelope MEDIUMTEXT,created_at DATETIME DEFAULT CURRENT_TIMESTAMP)',
    'CREATE TABLE student_learning_plans(id INT PRIMARY KEY,student_subject_id INT,status VARCHAR(20))',
    'CREATE TABLE student_learning_plan_goals(id INT PRIMARY KEY,learning_plan_id INT,student_subject_id INT,metadata_json JSON)',
  ])
    await state.db.query(sql);
  for (const file of ['1684_tutoring_appointment_sessions.sql', '1855_shared_teaching_board.sql'])
    await migrate(file);
  await state.db.query(
    "INSERT INTO appointments VALUES(1,453,30,UTC_TIMESTAMP(),UTC_TIMESTAMP()+INTERVAL 1 HOUR,'IN_PERSON','in_progress','TUTORING','learning','none')",
  );
  await state.db.query('INSERT INTO appointment_participants VALUES(1,40)');
  await state.db.query('INSERT INTO learning_program_classes VALUES(7,453)');
  await state.db.query("INSERT INTO learning_class_sessions VALUES(2,7,30,'live',UTC_TIMESTAMP(),NULL)");
  await state.db.query('INSERT INTO tutoring_appointment_sessions(appointment_id,session_id) VALUES(1,2)');
  await state.db.query('INSERT INTO tutoring_session_clients(session_id,client_id) VALUES(2,40)');
  const [[a]] = await state.db.execute('SELECT start_at,end_at FROM appointments WHERE id=1');
  ctx = {
    host: true,
    nluVideoChoice: true,
    clientId: 40,
    actor: 'user-30',
    appointment: {
      id: 1,
      agencyId: 453,
      providerUserId: 30,
      status: 'in_progress',
      modality: 'IN_PERSON',
      serviceCode: 'TUTORING',
      startAt: a.start_at,
      endAt: a.end_at,
    },
  };
  scope = {
    kind: 'tutoring',
    learningWorkspace: true,
    teachingTools: true,
    sessionId: 2,
    agencyId: 453,
    role: 'provider',
    actor: 'user-30',
    appointmentId: 1,
    providerId: 30,
    clientId: 40,
  };
}, 30000);
afterAll(async () => {
  if (fixture) await fixture.close();
  vi.unstubAllEnvs();
});
const host = (type, payload) => appendWorkspace(scope, { type, payload, requestId: randomUUID() });
const req = (proof, body = {}, query = {}) => ({ body, query, headers: {}, get: () => proof });
test('two devices synchronize one page, enforce mode/stroke ownership, deduplicate writes and disconnect without attendance', async () => {
  const { artifact: page } = await host('share', { mode: 'whiteboard' });
  const shareId = page.id;
  const { artifact: card } = await host('board_prompt', {
    shareId,
    format: 'example',
    prompt: 'Fractions',
    x: 0,
    y: 0,
    width: 60,
    teachingTool: { toolId: ids.fractions },
  });
  const hostInk = (
    await host('drawing', {
      shareId,
      color: '#123456',
      points: [
        [3, 5],
        [6, 8],
      ],
    })
  ).artifact.id;
  await host('chat', { text: 'private from board-only screen' });
  await host('board_review', { targetId: card.id, rating: 'not_observed' });
  await expect(manageBoardDevice({ ...ctx, host: false }, shareId)).rejects.toHaveProperty('status', 403);
  const { token } = await manageBoardDevice(ctx, shareId);
  const { proof } = await useBoardDevice(req(null, { invite: token }), 'exchange');
  await expect(useBoardDevice(req(null, { invite: token }), 'exchange')).rejects.toHaveProperty(
    'status',
    403,
  );
  const write = (type, payload, requestId = randomUUID()) =>
    useBoardDevice(req(proof, { type, payload, requestId }), 'append');
  await expect(write('board_clear', { shareId })).rejects.toHaveProperty('status', 403);
  await expect(
    write('drawing', {
      shareId,
      color: '#345678',
      points: [
        [0, 0],
        [1, 1],
      ],
    }),
  ).rejects.toHaveProperty('status', 403);
  await host('board_lock', { shareId, locked: false });
  await expect(
    write('board_visibility', { shareId, targetId: hostInk, visible: false }),
  ).rejects.toHaveProperty('status', 403);
  const stroke = await write('drawing', {
    shareId,
    color: '#345678',
    points: [
      [0, 0],
      [1, 1],
    ],
  });
  await write('board_visibility', { shareId, targetId: stroke.artifact.id, visible: false });
  const change = (action, revision, fields = {}) => ({
    shareId,
    targetId: card.id,
    action,
    revision,
    ...fields,
  });
  await host('board_tool_action', change('addPiece', 0, { d: 4, x: 5, y: 5, shape: 'bar' }));
  const move = change('movePiece', 1, { piece: 1, x: 25, y: 10, rotation: 0 });
  await expect(write('board_tool_action', move)).rejects.toHaveProperty('status', 403);
  await host('board_tool_action', change('mode', 1, { mode: 'practice' }));
  const key = randomUUID();
  const first = await write('board_tool_action', { ...move, revision: 2 }, key);
  expect((await write('board_tool_action', { ...move, revision: 2 }, key)).artifact.id).toBe(
    first.artifact.id,
  );
  await expect(write('board_tool_action', { ...move, revision: 2 })).rejects.toHaveProperty('status', 409);
  await write('board_tool_action', change('submit', 3));
  const read = await useBoardDevice(req(proof), 'read');
  expect(read.artifacts.some((e) => ['chat', 'board_review'].includes(e.type))).toBe(false);
  expect(read.artifacts.at(-1).payload.state).toMatchObject({
    submitted: true,
    pieces: [{ d: 4, x: 25, y: 10 }],
  });
  const second = await manageBoardDevice(ctx, shareId);
  await expect(useBoardDevice(req(proof), 'read')).rejects.toHaveProperty('status', 403);
  const device = await useBoardDevice(req(null, { invite: second.token }), 'exchange');
  await host('share', { mode: 'whiteboard' });
  await expect(useBoardDevice(req(device.proof), 'read')).rejects.toHaveProperty('status', 403);
  await host('share', { mode: 'whiteboard', boardId: shareId });
  await state.db.query(
    'UPDATE tutoring_board_devices SET expires_at=UTC_TIMESTAMP()-INTERVAL 1 MINUTE WHERE revoked_at IS NULL',
  );
  await expect(useBoardDevice(req(device.proof), 'read')).rejects.toHaveProperty('status', 403);
  const final = await manageBoardDevice(ctx, shareId);
  const active = await useBoardDevice(req(null, { invite: final.token }), 'exchange');
  await state.db.query("UPDATE appointments SET status='completed' WHERE id=1");
  await expect(useBoardDevice(req(active.proof), 'read')).rejects.toHaveProperty('status', 403);
});
test('goal activity edits preserve family feedback, reject stale revisions, wrong subject and closed plans', async () => {
  await state.db.query("INSERT INTO student_learning_plans VALUES(12,4,'active')");
  await state.db.query(
    "INSERT INTO student_learning_plan_goals VALUES(7,12,4,JSON_OBJECT('guardianRatingQuestion','Progress?'))",
  );
  const payload = {
    goalId: 7,
    planId: 12,
    subjectId: 4,
    activities: [{ toolId: ids.line, mode: 'practice', day: '2026-11-30' }],
    version: 0,
    actor: 30,
  };
  expect(await StudentLearningPlan.saveGoalTools(payload)).toBe(true);
  expect(await StudentLearningPlan.saveGoalTools(payload)).toBe(false);
  expect(await StudentLearningPlan.saveGoalTools({ ...payload, version: 1, subjectId: 99 })).toBe(false);
  const [[row]] = await state.db.query('SELECT metadata_json FROM student_learning_plan_goals WHERE id=7');
  expect(row.metadata_json).toMatchObject({
    guardianRatingQuestion: 'Progress?',
    teachingActivities: payload.activities,
    teachingRevision: 1,
  });
  await state.db.query("UPDATE student_learning_plans SET status='closed' WHERE id=12");
  expect(await StudentLearningPlan.saveGoalTools({ ...payload, version: 1 })).toBe(false);
});


test('canvas geometry and state undo append history and reject stale or cross-object restoration', async () => {
  // The preceding device-lifecycle test completes this disposable fixture.
  await state.db.query("UPDATE appointments SET status='in_progress' WHERE id=1");
  const {artifact:page}=await host('share',{mode:'whiteboard'});
  const shareId=page.id;
  const {artifact:tool}=await host('board_prompt',{shareId,format:'example',prompt:'Base ten',x:3,y:5,width:40,height:35,teachingTool:{toolId:ids.blocks}});
  const targetId=tool.id;
  const {artifact:move}=await host('board_move',{shareId,targetId,x:10,y:12,width:40,height:35,layer:12,locked:true,groupId:randomUUID()});
  expect(move.payload).toMatchObject({x:10,height:35,layer:12,locked:true});
  const {artifact:unit}=await host('board_tool_action',{shareId,targetId,revision:0,action:'placeBlock',value:1,x:80,y:20});
  expect(unit.payload.state.blocks).toHaveLength(1);
  const {artifact:restore}=await host('board_tool_action',{shareId,targetId,action:'restoreTool',revision:1,expectedEventId:unit.id,restoreEventId:null});
  expect(restore.payload.state).toMatchObject({revision:2,blocks:[]});
  const {artifact:redo}=await host('board_tool_action',{shareId,targetId,action:'restoreTool',revision:2,expectedEventId:restore.id,restoreEventId:unit.id});
  expect(redo.payload.state.blocks).toHaveLength(1);
  await expect(host('board_tool_action',{shareId,targetId,action:'restoreTool',revision:3,expectedEventId:unit.id,restoreEventId:null})).rejects.toHaveProperty('status',409);
  await expect(host('board_visibility',{shareId,targetId,visible:false,expectedObjectEventId:move.id})).rejects.toHaveProperty('status',409);
  const {artifact:other}=await host('board_prompt',{shareId,format:'example',prompt:'Other base ten',x:55,y:5,width:40,height:35,teachingTool:{toolId:ids.blocks}});
  await expect(host('board_tool_action',{shareId,targetId:other.id,action:'restoreTool',revision:0,expectedEventId:other.id,restoreEventId:unit.id})).rejects.toHaveProperty('status',404);
  const [[original]]=await state.db.execute('SELECT id FROM therapy_session_artifacts WHERE id=?',[unit.id]);
  expect(Number(original.id)).toBe(unit.id);
});

test('finds the existing Math track across My students and its appointment, even with a duplicate unassigned track', async () => {
  await state.db.query('ALTER TABLE appointments ADD learning_context_json JSON');
  await state.db.query('ALTER TABLE learning_class_sessions ADD student_subject_id INT');
  await state.db.query(`CREATE TABLE client_service_enrollments (
    id INT PRIMARY KEY, agency_id INT, client_id INT, provider_user_id INT, label VARCHAR(80), service_kind VARCHAR(40), is_active BOOLEAN
  )`);
  await state.db.query(`CREATE TABLE student_subjects (
    id INT PRIMARY KEY, agency_id INT, client_id INT, subject_label VARCHAR(80), primary_tutor_user_id INT NULL, status VARCHAR(40)
  )`);
  await state.db.query(`INSERT INTO client_service_enrollments VALUES
    (1,453,40,30,'Tutoring Mathematics','tutoring',1), (2,453,40,30,'Tutoring Reading','tutoring',1)`);
  await state.db.query(`INSERT INTO student_subjects VALUES
    (41,453,40,'Math',NULL,'active_tutoring'), (42,453,40,'Mathematics',NULL,'baseline_needed'),
    (43,453,40,'Writing',31,'active_tutoring'), (44,453,40,'Science',30,'active_tutoring'),
    (45,453,40,'Reading',NULL,'active_tutoring'), (46,453,40,'Writing',NULL,'active_tutoring'),
    (47,454,40,'Math',NULL,'active_tutoring'), (48,453,49,'Math',NULL,'active_tutoring')`);
  await state.db.query('UPDATE learning_class_sessions SET student_subject_id=41 WHERE id=2');
  const [subjects] = await state.db.query('SELECT * FROM student_subjects WHERE agency_id=453 AND client_id=40');
  const assignment = {agencyId:453, clientId:40, providerId:30};
  expect(await providerLearningSubjectIds(assignment, subjects)).toEqual([44, 41, 45]);
  expect(await providerLearningSubjectIds({...assignment, providerId:31}, subjects)).toEqual([43]);

  await state.db.query("UPDATE appointments SET learning_context_json=JSON_OBJECT('studentSubjectId',46) WHERE id=1");
  expect(await providerLearningSubjectIds(assignment, subjects)).toEqual([44, 41, 45]);
  await state.db.query('INSERT INTO tutoring_session_clients(session_id,client_id) VALUES(2,49)');
  expect(await providerLearningSubjectIds(assignment, subjects)).toEqual([44, 45]);
});

test('corrects a room-linked plan, preserving board work and protecting recorded progress', async () => {
  await state.db.query('ALTER TABLE appointment_participants ADD id INT PRIMARY KEY AUTO_INCREMENT, ADD sort_order INT NOT NULL DEFAULT 0');
  await state.db.query('ALTER TABLE student_subjects ADD created_at DATETIME DEFAULT CURRENT_TIMESTAMP');
  await state.db.query('ALTER TABLE student_learning_plans ADD (agency_id INT, client_id INT, title VARCHAR(100), approved_at DATETIME, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)');
  await state.db.query('ALTER TABLE student_learning_plan_goals ADD (title VARCHAR(100), sort_order INT DEFAULT 0)');
  await state.db.query('CREATE TABLE student_learning_plan_objectives (id INT PRIMARY KEY, learning_plan_id INT, sort_order INT)');
  await state.db.query('CREATE TABLE academic_skill_evidence (id INT PRIMARY KEY, session_id INT, client_id INT, agency_id INT)');
  await state.db.query("UPDATE appointments SET learning_context_json=JSON_OBJECT('generalSupport',TRUE) WHERE id=1");
  await state.db.query('UPDATE learning_class_sessions SET student_subject_id=NULL WHERE id=2');
  await state.db.query('DELETE FROM tutoring_session_clients WHERE client_id=49');
  await state.db.query('UPDATE student_subjects SET primary_tutor_user_id=30 WHERE id IN (41,45)');
  await state.db.query(`INSERT INTO student_learning_plans(id,student_subject_id,status,agency_id,client_id,title,approved_at)
   VALUES(510,41,'active',453,40,'Mathematics Learning Plan',UTC_TIMESTAMP()),
         (511,43,'active',453,40,'Another tutor writing',UTC_TIMESTAMP()),
         (512,44,'draft',453,40,'Science draft',NULL),
         (514,45,'active',453,40,'Reading Learning Plan',UTC_TIMESTAMP())`);
  const activities = [{day:'2026-11-30',toolId:ids.line,mode:'demonstrate',instructionalGrade:2}];
  await state.db.execute("INSERT INTO student_learning_plan_goals(id,learning_plan_id,student_subject_id,title,metadata_json) VALUES(513,510,41,'Practice fractions',?)",[JSON.stringify({teachingActivities:activities})]);
  await state.db.query("INSERT INTO student_learning_plan_goals(id,learning_plan_id,student_subject_id,title) VALUES(515,514,45,'Practice decoding')");
  const note = vi.spyOn(TutoringSessionNote,'findBySession').mockResolvedValue(null);
  const brief = vi.spyOn(TutoringSessionBrief,'findBySession').mockResolvedValue(null);
  const overview = vi.spyOn(learningOs,'getLearningOverview').mockResolvedValue({subjects:[]});
  const room = {
    ...ctx, hubV2:true, clientId:40, req:{user:{id:30}},
    appointment:{...ctx.appointment, businessType:'learning', learningContext:{generalSupport:true}}
  };
  try {
    const first = await bookedTutoringLearningContext(room);
    expect(first.planLink).toMatchObject({subjectId:null,editable:true});
    expect(first.planChoices.map(option => option.subjectId).sort()).toEqual([41,45]);
    await expect(linkBookedTutoringPlan({...room,host:false},{studentSubjectId:45})).rejects.toHaveProperty('status',403);
    for (const studentSubjectId of [43,44,47,48]) {
      await expect(linkBookedTutoringPlan(room,{studentSubjectId})).rejects.toHaveProperty('status',404);
    }
    await linkBookedTutoringPlan(room,{studentSubjectId:45,expectedSubjectId:null});
    const {artifact:page} = await host('share',{mode:'whiteboard'});
    await host('board_lock',{shareId:page.id,locked:false,collaborateTools:true});
    const insert = (goalId, skill) => bookedTutoringWorkspace(room,'append',{
      type:'board_prompt',requestId:randomUUID(),payload:{shareId:page.id,format:'example',prompt:'Number line',x:5,y:8,width:60,
        goalId,skill,grade:'2',teachingTool:{toolId:ids.line,mode:'demonstrate',modeExplicit:true}}
    });
    const reading = await insert(515,'Practice decoding');
    const linked = await linkBookedTutoringPlan(room,{studentSubjectId:41,expectedSubjectId:45});
    expect(linked.tracks[0].bundle.goals[0].metadata_json.teachingActivities).toEqual(activities);
    expect((await bookedTutoringLearningContext(room)).planLink).toMatchObject({subjectId:41,editable:true});
    await expect(linkBookedTutoringPlan(room,{studentSubjectId:null,expectedSubjectId:45})).rejects.toHaveProperty('status',409);
    await expect(linkBookedTutoringPlan(room,{studentSubjectId:41,expectedSubjectId:45})).resolves.toMatchObject({planLink:{subjectId:41}});
    await expect(insert(515,'Practice decoding')).rejects.toHaveProperty('status',409);
    const math = await insert(513,'Practice fractions');
    expect(math.artifact.payload).toMatchObject({goalId:513,grade:'2',teachingTool:{mode:'demonstrate',modeExplicit:true}});

    const unlinked = await linkBookedTutoringPlan(room,{studentSubjectId:null,expectedSubjectId:41});
    expect(unlinked).toMatchObject({planLink:{subjectId:null,editable:true},tracks:[]});
    const history = await bookedTutoringWorkspace(room,'read',{afterId:page.id});
    expect(history.artifacts.find(item => item.id === reading.artifact.id)).toMatchObject({type:'board_prompt',payload:reading.artifact.payload});
    expect(history.artifacts.find(item => item.id === math.artifact.id)).toMatchObject({type:'board_prompt',payload:math.artifact.payload});
    expect(history.artifacts.some(item => item.type === 'board_review')).toBe(false);

    await linkBookedTutoringPlan(room,{studentSubjectId:41,expectedSubjectId:null});
    note.mockResolvedValueOnce({client_id:40,agency_id:453,student_subject_id:41,status:'saved'});
    await expect(linkBookedTutoringPlan(room,{studentSubjectId:null,expectedSubjectId:41})).rejects.toThrow('saved session note');
    await state.db.query('INSERT INTO academic_skill_evidence VALUES(502,2,40,453)');
    await expect(linkBookedTutoringPlan(room,{studentSubjectId:45,expectedSubjectId:41})).rejects.toThrow('recorded progress');
    expect((await bookedTutoringLearningContext(room)).planLink).toMatchObject({subjectId:41,editable:false});
    const [[saved]] = await state.db.query('SELECT student_subject_id FROM learning_class_sessions WHERE id=2');
    expect(saved.student_subject_id).toBe(41);
    const [[booking]] = await state.db.query('SELECT learning_context_json FROM appointments WHERE id=1');
    expect(booking.learning_context_json).toEqual({generalSupport:true});
  } finally {
    note.mockRestore(); brief.mockRestore(); overview.mockRestore();
  }
});
