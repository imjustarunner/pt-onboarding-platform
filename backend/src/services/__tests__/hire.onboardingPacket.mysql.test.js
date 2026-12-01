/** Disposable MySQL8 packet assignment. No real hires, storage, signing or mail. */
import { beforeAll, beforeEach, afterAll, describe, it, expect, vi } from 'vitest';
import mysql from 'mysql2/promise';
const fixture = vi.hoisted(() => ({ pool: null }));
vi.mock('../../config/database.js', () => ({
  default: { execute: (...args) => fixture.pool.execute(...args), getConnection: () => fixture.pool.getConnection() },
  onTableWrite: vi.fn()
}));
import { onboardingStandardDocuments } from '../onboardingStandardDocuments.service.js';
import { assignPackageToUser } from '../packageAssignment.service.js';

describe.skipIf(!process.env.SCHEDULING_TEST_MYSQL_PORT)('standard onboarding packet on disposable MySQL8', () => {
  let admin, pool;
  const schema = `codex_onboarding_packet_${process.pid}_${Date.now()}`;
  beforeAll(async () => {
    const options = { host: '127.0.0.1', port: Number(process.env.SCHEDULING_TEST_MYSQL_PORT), user: 'root', password: '', timezone: '+00:00' };
    admin = await mysql.createConnection(options);
    expect((await admin.query('SELECT VERSION() v'))[0][0].v).toMatch(/^8\./);
    await admin.query(`CREATE DATABASE ${schema}`);
    pool = mysql.createPool({ ...options, database: schema, connectionLimit: 8 });
    fixture.pool = pool;
    for (const sql of [
      'CREATE TABLE agencies(id INT PRIMARY KEY,prehire_settings JSON)',
      'CREATE TABLE users(id INT PRIMARY KEY)',
      'CREATE TABLE user_agencies(user_id INT,agency_id INT)',
      'CREATE TABLE hire_journeys(user_id INT,onboarding_completed_at DATETIME)',
      'CREATE TABLE onboarding_packages(id INT PRIMARY KEY,agency_id INT,is_active TINYINT,name VARCHAR(100),package_type VARCHAR(40))',
      'CREATE TABLE document_templates(id INT PRIMARY KEY,agency_id INT,organization_id INT,is_active TINYINT,is_archived TINYINT,name VARCHAR(100),description TEXT,lifecycle_item_key VARCHAR(100),document_type VARCHAR(40),document_action_type VARCHAR(40),document_stage VARCHAR(40),version INT,updated_at DATETIME,template_type VARCHAR(20),file_path TEXT,field_definitions JSON,html_content TEXT,is_user_specific INT DEFAULT 0,user_id INT)',
      'CREATE TABLE onboarding_package_documents(package_id INT,document_template_id INT,order_index INT,action_type VARCHAR(40))',
      'CREATE TABLE onboarding_package_training_focuses(package_id INT,track_id INT,order_index INT)',
      'CREATE TABLE training_tracks(id INT,name VARCHAR(100),description TEXT)',
      'CREATE TABLE onboarding_package_modules(package_id INT,module_id INT,order_index INT)',
      'CREATE TABLE modules(id INT,title VARCHAR(100),description TEXT)',
      'CREATE TABLE onboarding_package_checklist_items(package_id INT,checklist_item_id INT,order_index INT)',
      'CREATE TABLE custom_checklist_items(id INT,item_label VARCHAR(100),description TEXT,training_focus_id INT,module_id INT)',
      'CREATE TABLE onboarding_package_intake_links(id INT,package_id INT,intake_link_id INT,order_index INT)',
      'CREATE TABLE intake_links(id INT,title VARCHAR(100),description TEXT,public_key VARCHAR(100),form_type VARCHAR(40),is_active TINYINT)',
      'CREATE TABLE tasks(id INT AUTO_INCREMENT PRIMARY KEY,task_type VARCHAR(40),document_action_type VARCHAR(40),title VARCHAR(100),description TEXT,assigned_to_user_id INT,assigned_to_agency_id INT,assigned_by_user_id INT,reference_id INT,metadata JSON,status VARCHAR(40),is_required TINYINT,due_date DATETIME)',
      'CREATE TABLE user_specific_documents(id INT AUTO_INCREMENT PRIMARY KEY,user_id INT,task_id INT,name VARCHAR(100),description TEXT,template_type VARCHAR(20),html_content TEXT,file_path TEXT,document_action_type VARCHAR(40),field_definitions JSON,created_by_user_id INT,signature_x DOUBLE,signature_y DOUBLE,signature_width DOUBLE,signature_height DOUBLE,signature_page INT)'
    ]) await pool.query(sql);
  });
  beforeEach(async () => {
    for (const table of ['agencies','users','user_agencies','hire_journeys','onboarding_packages','document_templates','onboarding_package_documents','tasks','user_specific_documents']) await pool.query(`DELETE FROM ${table}`);
    await pool.query("INSERT INTO agencies VALUES(2,JSON_OBJECT('standard_onboarding_document_ids',JSON_ARRAY(11,12)))");
    await pool.query('INSERT INTO users VALUES(31)');
    await pool.query('INSERT INTO user_agencies VALUES(31,2)');
    await pool.query('INSERT INTO hire_journeys VALUES(31,NULL)');
    await pool.query("INSERT INTO onboarding_packages VALUES(7,2,1,'Synthetic role','onboarding')");
    for (const [id,name,action] of [[11,'Standards','review'],[12,'Synthetic insurance election','signature'],[13,'Role guide','review']]) {
      await pool.execute(`INSERT INTO document_templates(id,agency_id,organization_id,is_active,is_archived,name,description,lifecycle_item_key,document_type,document_action_type,document_stage,version,updated_at,template_type,file_path,field_definitions,html_content)
        VALUES(?,2,NULL,1,0,?,'Synthetic only',NULL,'document',?,'onboarding',1,UTC_TIMESTAMP(),'html',NULL,?,?)`,
      [id,name,action,JSON.stringify([{id:'election',type:'text',required:true}]),`<p>Reviewed source ${id}</p>`]);
    }
    await pool.query("INSERT INTO onboarding_package_documents VALUES(7,12,0,'review'),(7,13,1,'review')");
  });
  afterAll(async () => { await pool?.end(); if (admin) { await admin.query(`DROP DATABASE IF EXISTS ${schema}`); await admin.end(); } });
  const assign = options => assignPackageToUser({ packageId:7,userId:31,agencyId:2,assignedByUserId:null,...options });
  const rows = async table => (await pool.query(`SELECT * FROM ${table} ORDER BY id`))[0];

  it('keeps selected order, collapses duplicate selections and returns current versions', async () => {
    expect(await onboardingStandardDocuments(2,[12,11,12],pool)).toMatchObject([{id:12,action:'signature',version:1},{id:11,action:'review',version:1}]);
  });
  it.each([
    ['person-specific source','is_user_specific=1'],['employee source','user_id=99'],['foreign agency','agency_id=4'],['suborganization','organization_id=4'],['inactive','is_active=0'],
    ['archived','is_archived=1'],['prehire',"document_stage='pre_hire'"],
    ['unsupported action',"document_action_type='upload'"],['missing source','html_content=NULL'],
    ['portal-provided form',"name='Employment agreement'"]
  ])('rejects %s before creating assignment records', async (_,change) => {
    await pool.query(`UPDATE document_templates SET ${change} WHERE id=11`);
    await expect(assign()).rejects.toMatchObject({status:400});
    expect(await rows('tasks')).toHaveLength(0);
    expect(await rows('user_specific_documents')).toHaveLength(0);
  });
  it('assigns standards once, adds role documents, and keeps signature versus acknowledgment', async () => {
    await assign(); await assign();
    const tasks = await rows('tasks');
    expect(tasks.map(t => [t.reference_id,t.document_action_type])).toEqual([[11,'review'],[12,'signature'],[13,'review']]);
    expect(tasks.every(t => t.assigned_to_agency_id===2 && t.assigned_by_user_id===null)).toBe(true);
    expect(await rows('user_specific_documents')).toHaveLength(3);
  });
  it('keeps the assigned source and fields after a template changes and the package is retried', async () => {
    await assign(); const before = await rows('user_specific_documents');
    await pool.query("UPDATE document_templates SET html_content='<p>New source</p>',field_definitions=JSON_ARRAY(),version=2 WHERE id=12");
    await assign(); expect(await rows('user_specific_documents')).toEqual(before);
  });
  it('does not partially assign without agency membership or after onboarding closes', async () => {
    await pool.query('DELETE FROM user_agencies');
    await expect(assign()).rejects.toMatchObject({status:403});
    await pool.query('INSERT INTO user_agencies VALUES(31,2)');
    await pool.query('UPDATE hire_journeys SET onboarding_completed_at=UTC_TIMESTAMP()');
    await expect(assign()).rejects.toMatchObject({status:409});
    expect(await rows('tasks')).toHaveLength(0); expect(await rows('user_specific_documents')).toHaveLength(0);
  });
  it('rolls all tasks and retained copies back with the enclosing promotion transaction', async () => {
    const conn = await pool.getConnection();
    try { await conn.beginTransaction(); await assign({connection:conn}); await conn.rollback(); }
    finally { conn.release(); }
    expect(await rows('tasks')).toHaveLength(0); expect(await rows('user_specific_documents')).toHaveLength(0);
  });
});
