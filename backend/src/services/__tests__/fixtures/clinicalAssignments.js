// Fictional records only; shared by SQLite and optional native MySQL acceptance.
export const schema = `
CREATE TABLE clients(id INTEGER PRIMARY KEY,agency_id INTEGER,provider_id INTEGER,organization_id INTEGER,full_name VARCHAR(100),initials VARCHAR(20),identifier_code VARCHAR(20),date_of_birth DATE,client_type VARCHAR(20),status VARCHAR(20));
CREATE TABLE agencies(id INTEGER PRIMARY KEY,name VARCHAR(100),is_active INTEGER,is_archived INTEGER);
CREATE TABLE user_agencies(user_id INTEGER,agency_id INTEGER,is_active INTEGER);
CREATE TABLE client_agency_assignments(client_id INTEGER,agency_id INTEGER,is_active INTEGER);
CREATE TABLE client_provider_assignments(id INTEGER PRIMARY KEY,client_id INTEGER,provider_user_id INTEGER,is_active INTEGER,is_primary INTEGER);
CREATE TABLE client_service_enrollments(id INTEGER PRIMARY KEY,client_id INTEGER,agency_id INTEGER,provider_user_id INTEGER,service_kind VARCHAR(30),is_active INTEGER,service_status VARCHAR(30));
CREATE TABLE clinical_note_signoffs(id INTEGER,supervisor_user_id INTEGER,agency_id INTEGER,status VARCHAR(30));
CREATE TABLE organization_affiliations(organization_id INTEGER,agency_id INTEGER,is_active INTEGER);
INSERT INTO agencies VALUES(2,'Synthetic Practice A',1,0),(20,'Synthetic Practice B',1,0);
INSERT INTO user_agencies VALUES(7,2,1),(7,20,1),(8,2,1),(9,2,1),(10,2,0);
INSERT INTO clients VALUES
(1,2,NULL,NULL,'Synthetic Service','SS','QA1','2000-01-01','clinical','ACTIVE'),
(2,2,NULL,NULL,'Synthetic Tutoring','ST','QA2','2000-01-01','clinical','ACTIVE'),
(3,2,NULL,NULL,'Synthetic Ended','SE','QA3','2000-01-01','clinical','ACTIVE'),
(4,2,NULL,NULL,'Synthetic Completed','SC','QA4','2000-01-01','clinical','ACTIVE'),
(5,20,NULL,NULL,'Synthetic Linked','SL','QA5','2000-01-01','school','ACTIVE'),
(6,2,7,NULL,'Synthetic Legacy','SL','QA6','2000-01-01','clinical','ACTIVE'),
(7,2,NULL,NULL,'Synthetic Scoped','SS','QA7','2000-01-01','school','ACTIVE'),
(8,2,NULL,NULL,'Synthetic Inactive','SI','QA8','2000-01-01','clinical','ACTIVE'),
(9,2,NULL,NULL,'Synthetic Unrelated','SU','QA9','2000-01-01','clinical','ACTIVE'),
(10,2,NULL,NULL,'Synthetic Learning','SL','QA10','2000-01-01','learning','ACTIVE');
INSERT INTO client_agency_assignments VALUES(5,2,1),(1,20,1);
INSERT INTO client_provider_assignments VALUES(1,7,7,1,1),(2,3,7,0,0);
INSERT INTO client_service_enrollments VALUES
(1,1,2,7,'counseling',1,'active'),(2,1,2,8,'counseling',1,'active'),
(3,2,2,7,'tutoring',1,'active'),(4,3,2,7,'counseling',0,'active'),
(5,4,2,7,'counseling',1,'completed'),(6,5,2,7,'counseling',1,'active'),
(7,8,2,10,'counseling',1,'active'),(8,9,20,7,'counseling',1,'active'),
(9,10,2,7,'counseling',1,'active');
`;
