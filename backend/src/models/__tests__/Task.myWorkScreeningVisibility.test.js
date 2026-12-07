import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {DatabaseSync} from 'node:sqlite';
const m=vi.hoisted(()=>({execute:vi.fn()}));
vi.mock('../../config/database.js',()=>({default:{execute:m.execute}}));
import Task from '../Task.model.js';
let db;
beforeEach(()=>{
  db=new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE tasks(id INTEGER,title TEXT,task_type TEXT,source_ref_type TEXT,status TEXT,assigned_to_user_id INTEGER,assigned_to_role TEXT,assigned_to_agency_id INTEGER,assigned_by_user_id INTEGER,is_private INTEGER,task_list_id INTEGER,project_id INTEGER,department_id INTEGER,outreach_school_id INTEGER,urgency TEXT,due_date TEXT,created_at TEXT,metadata TEXT);
    INSERT INTO tasks(id,title,task_type,source_ref_type,status,assigned_to_user_id,assigned_to_agency_id,assigned_by_user_id,is_private) VALUES
      (1,'Normal task','custom',NULL,'pending',8,2,8,0),
      (2,'Medicaid screening source','custom','school_intake_review','pending',8,2,8,0),
      (3,'Unconfirmed coverage source','custom','school_intake_review','pending',8,2,8,0),
      (4,'Completed screening history','custom','school_intake_review','completed',8,2,8,0),
      (5,'Other provider task','custom',NULL,'pending',9,2,9,0);
    CREATE TABLE users(id INTEGER,role TEXT,first_name TEXT,last_name TEXT,profile_photo_path TEXT); INSERT INTO users(id,role) VALUES(8,'provider'),(9,'provider');
    CREATE TABLE user_agencies(user_id INTEGER,agency_id INTEGER); INSERT INTO user_agencies VALUES(8,2),(9,2);
    CREATE TABLE task_lists(id INTEGER,name TEXT,agency_id INTEGER);
    CREATE TABLE task_projects(id INTEGER,name TEXT,agency_id INTEGER);
    CREATE TABLE task_list_members(task_list_id INTEGER,user_id INTEGER);
    CREATE TABLE task_collaborators(task_id INTEGER,user_id INTEGER);
    CREATE TABLE agency_departments(id INTEGER,name TEXT);
    CREATE TABLE outreach_schools(id INTEGER,name TEXT);`);
  m.execute.mockImplementation(async(sql,params=[])=>[db.prepare(sql.replace(/NOW\(\)/g,'CURRENT_TIMESTAMP')).all(...params)]);
});
afterEach(()=>db.close());
it('keeps screening sources out of personal tasks and their count without deleting history',async()=>{
  expect((await Task.findByUser(8)).map(task=>task.id)).toEqual([1]);
  expect(await Task.findByUser(8,{countOpen:true})).toBe(1);
  expect(db.prepare('SELECT COUNT(*) AS count FROM tasks').get().count).toBe(5);
});
it('keeps team lists and team counts consistent with My Work ownership of screenings',async()=>{
  expect((await Task.findForHub(8,{view:'all',agencyId:2})).map(task=>task.id).sort()).toEqual([1,5]);
  expect(await Task.countTeamTasks(8,{agencyId:2})).toMatchObject({open:2,total:2});
});
it('excludes screening sources from legacy agency and backoffice task lists',async()=>{
  expect((await Task.findByAgency(2)).map(task=>task.id).sort()).toEqual([1,5]);
  expect((await Task.getAll({assignedToUserId:8})).map(task=>task.id)).toEqual([1]);
});
