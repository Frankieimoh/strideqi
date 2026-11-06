BEGIN;
INSERT INTO roles(code,name) VALUES ('gon_administrator','GON Administrator') ON CONFLICT (code) DO NOTHING;
INSERT INTO approval_workflows(name,state_id,program_id,is_active)
SELECT 'ECEWS Bridge CQI - Four-Level Approval',NULL,NULL,true
WHERE NOT EXISTS(SELECT 1 FROM approval_workflows WHERE name='ECEWS Bridge CQI - Four-Level Approval');
INSERT INTO approval_workflow_steps(workflow_id,step_order,reviewer_role_id,due_days)
SELECT w.id,v.step_order,r.id,5
FROM approval_workflows w
CROSS JOIN (VALUES(1,'lga_supervisor'),(2,'state_coordinator'),(3,'gon_administrator')) AS v(step_order,role_code)
JOIN roles r ON r.code=v.role_code
WHERE w.name='ECEWS Bridge CQI - Four-Level Approval'
ON CONFLICT(workflow_id,step_order) DO NOTHING;
COMMIT;
