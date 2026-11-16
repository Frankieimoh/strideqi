import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { canViewPlan, rolesFor, asyncRoute } from '../shared/scope.js';
import { planChecklist, compareVersions } from '../cqi/checklist.js';
import { notify } from '../shared/admin.js';

const router = Router();
router.use(requireAuth);
const uuid = z.string().uuid();
const decisionSchema = z.object({
  action: z.enum(['approve', 'request_revision', 'reject']),
  comments: z.string().trim().max(5000).optional().default(''),
  // A return comment can point at one of the plan's root causes.
  root_cause_id: z.string().uuid().nullable().optional()
});
const ROLE_ORDER = ['lga_supervisor', 'state_coordinator', 'gon_administrator'];

async function accessPlan(client, planId, userId) {
  const q = await client.query(`SELECT p.*, f.lga_id, l.state_id FROM cqi_plans p
    JOIN facilities f ON f.id=p.facility_id JOIN lgas l ON l.id=f.lga_id
    WHERE p.id=$1 FOR UPDATE OF p`, [planId]);
  if (!q.rowCount) return { error: 404, message: 'Plan not found' };
  const plan=q.rows[0];
  // Plan viewers see their scope; GON sees only plans waiting at the GON step in their state.
  if (!(await canViewPlan(userId,plan))) return {error:403,message:'No access to this plan'};
  return {plan};
}
function matchesRole(assignment, role, plan) {
  if (assignment.code!==role) return false;
  if (role==='gon_administrator') return assignment.scope_type==='state' && assignment.state_id===plan.state_id;
  if (role==='state_coordinator') return assignment.scope_type==='state' && assignment.state_id===plan.state_id;
  if (role==='lga_supervisor') return assignment.scope_type==='lga' && assignment.lga_id===plan.lga_id;
  return false;
}
async function latestInstance(client, planId) {
  const q=await client.query(`SELECT i.*, v.plan_id, v.version_no FROM plan_approval_instances i
    JOIN cqi_plan_versions v ON v.id=i.plan_version_id
    WHERE v.plan_id=$1 ORDER BY i.started_at DESC,i.id DESC LIMIT 1 FOR UPDATE OF i`,[planId]);
  return q.rows[0] || null;
}
// Same objective order as GET /cqi/plans/:id/objectives, so "Objective 2" matches the screen.
async function planContent(client, planId) {
  const objectives=await client.query(`SELECT id,statement,baseline,target,unit,to_char(target_date,'YYYY-MM-DD') AS target_date,
      feasibility_evidence,relevance_rationale,
      EXISTS(SELECT 1 FROM objective_results r WHERE r.objective_id=cqi_objectives.id AND r.kind='baseline') AS has_baseline
    FROM cqi_objectives WHERE plan_id=$1 ORDER BY target_date ASC NULLS LAST,id`,[planId]);
  const actions=await client.query(`SELECT a.id,a.objective_id,a.title,a.description,a.assigned_to,
      to_char(a.due_date,'YYYY-MM-DD') AS due_date,a.status,a.expected_output,a.frequency,
      coalesce((SELECT array_agg(arc.root_cause_id ORDER BY arc.root_cause_id) FROM action_root_causes arc
        WHERE arc.action_plan_id=a.id),'{}') AS root_cause_ids
    FROM action_plans a WHERE a.plan_id=$1 ORDER BY a.created_at,a.id`,[planId]);
  // Same order as GET /cqi/plans/:id/root-causes, so "RC3" matches the screen.
  const causes=await client.query(`SELECT id,category,statement,gap_note,is_priority
    FROM cqi_root_causes WHERE plan_id=$1 ORDER BY position,created_at,id`,[planId]);
  return {objectives:objectives.rows,actions:actions.rows,root_causes:causes.rows};
}
// People who review a plan at a stage: the LGA CQI Supervisor of the plan's
// LGA, or the State CQI Coordinator or GON Administrator of its state.
async function reviewersFor(client, roleCode, plan) {
  const r = await client.query(
    `SELECT DISTINCT a.user_id FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
       JOIN users u ON u.id = a.user_id AND u.is_active = true
      WHERE r.code = $1 AND ((a.scope_type = 'lga' AND a.lga_id = $2) OR (a.scope_type = 'state' AND a.state_id = $3))`,
    [roleCode, plan.lga_id, plan.state_id]);
  return r.rows.map((x) => x.user_id);
}
// The plan's Focal Persons, plus whoever submitted the latest version.
async function facilityPeople(client, plan) {
  const r = await client.query(
    `SELECT a.user_id FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
       JOIN users u ON u.id = a.user_id AND u.is_active = true
      WHERE r.code = 'facility_focal' AND a.facility_id = $1
     UNION
     SELECT v.submitted_by FROM cqi_plan_versions v WHERE v.plan_id = $2 AND v.submitted_by IS NOT NULL
       AND v.version_no = (SELECT max(version_no) FROM cqi_plan_versions WHERE plan_id = $2)`,
    [plan.facility_id, plan.id]);
  return r.rows.map((x) => x.user_id);
}
const STAGE_WORDS = { lga_supervisor: 'LGA review', state_coordinator: 'State CQI Coordinator review', gon_administrator: 'GON final approval' };
const planLink = (plan, tab) => `/plans/${encodeURIComponent(plan.reference_no)}/${tab}`;
async function tellAll(client, ids, actorId, ...args) {
  for (const id of new Set(ids)) if (String(id) !== String(actorId)) await notify(client, id, ...args);
}
async function recordEvent(client, actor, event, planId, metadata={}) {
  await client.query(`INSERT INTO audit_logs(actor_id,event_code,entity_type,entity_id,metadata)
    VALUES($1,$2,'cqi_plan',$3,$4::jsonb)`,[actor,event,planId,JSON.stringify(metadata)]);
}

router.get('/plans/:id/approval',asyncRoute(async(req,res)=>{
  if(!uuid.safeParse(req.params.id).success) return res.status(400).json({error:'Invalid plan ID'});
  const c=await pool.connect();
  try {
    await c.query('BEGIN');
    const {plan,error,message}=await accessPlan(c,req.params.id,req.user.id);
    if(error){await c.query('ROLLBACK');return res.status(error).json({error:message});}
    const instance=await latestInstance(c,plan.id);
    const steps=instance?.workflow_snapshot?.steps || [];
    const myRoles=await rolesFor(req.user.id);
    const current=steps.find(s=>s.step_order===instance?.current_step);
    const canReview=Boolean(instance?.status==='pending' && current && myRoles.some(r=>matchesRole(r,current.role_code,plan)));

    // Every submission and every decision, across all versions, oldest first.
    const versions=(await c.query(`SELECT v.id,v.version_no,v.snapshot,v.submitted_at,u.full_name AS submitted_by_name
      FROM cqi_plan_versions v LEFT JOIN users u ON u.id=v.submitted_by
      WHERE v.plan_id=$1 ORDER BY v.version_no`,[plan.id])).rows;
    const actions=(await c.query(`SELECT a.step_order,a.action,a.comments,a.created_at,u.full_name AS actor_name,
        v.version_no,i.workflow_snapshot,a.root_cause_id,rc.statement AS root_cause_statement
      FROM plan_approval_actions a JOIN users u ON u.id=a.actor_id
      LEFT JOIN cqi_root_causes rc ON rc.id=a.root_cause_id
      JOIN plan_approval_instances i ON i.id=a.instance_id JOIN cqi_plan_versions v ON v.id=i.plan_version_id
      WHERE v.plan_id=$1 ORDER BY a.created_at,a.id`,[plan.id])).rows;
    const timeline=[
      ...versions.map(v=>({type:'submitted',version_no:v.version_no,actor_name:v.submitted_by_name,created_at:v.submitted_at})),
      ...actions.map(({workflow_snapshot,...a})=>({type:a.action,...a,
        role_code:(workflow_snapshot?.steps||[]).find(s=>s.step_order===a.step_order)?.role_code||null}))
    ].sort((x,y)=>new Date(x.created_at)-new Date(y.created_at));
    const history=instance?timeline.filter(e=>e.version_no===instance.version_no&&e.type!=='submitted'):[];

    let stage=null;
    if(instance?.status==='pending'&&current){
      const since=history.filter(e=>e.step_order<instance.current_step).at(-1)?.created_at||instance.started_at;
      const due=new Date(new Date(since).getTime()+Number(current.due_days||5)*86400000);
      stage={...current,since,due_at:due.toISOString()};
    }
    const latest=versions.at(-1);
    const changes=versions.length>1?compareVersions(versions.at(-2).snapshot,latest.snapshot):[];
    const content=await planContent(c,plan.id);
    const checklist=planChecklist(plan,content.objectives,content.actions,content.root_causes);
    await c.query('COMMIT');
    res.json({approval_status:plan.approval_status,instance,steps,stage,history,timeline,
      version_no:latest?.version_no||null,changes,checklist,can_review:canReview});
  } catch(e){await c.query('ROLLBACK');throw e;} finally{c.release();}
}));

router.post('/plans/:id/submit',asyncRoute(async(req,res)=>{
  if(!uuid.safeParse(req.params.id).success)return res.status(400).json({error:'Invalid plan ID'});
  const c=await pool.connect();
  try {
    await c.query('BEGIN');
    const {plan,error,message}=await accessPlan(c,req.params.id,req.user.id);
    if(error){await c.query('ROLLBACK');return res.status(error).json({error:message});}
    if(!['draft','revision_required'].includes(plan.approval_status)){
      await c.query('ROLLBACK');return res.status(409).json({error:'Only draft or returned plans can be submitted'});
    }
    const roles=await rolesFor(req.user.id);
    const submitter=roles.some(r=>r.code==='facility_focal' && r.scope_type==='facility' && r.facility_id===plan.facility_id);
    if(!submitter){await c.query('ROLLBACK');return res.status(403).json({error:'A facility focal person assigned to this facility must submit the plan'});}
    const w=await c.query(`SELECT w.id FROM approval_workflows w
      WHERE w.is_active=true AND (w.state_id=$1 OR w.state_id IS NULL)
      AND (w.program_id=$2 OR w.program_id IS NULL)
      ORDER BY (w.state_id IS NOT NULL) DESC,(w.program_id IS NOT NULL) DESC,w.created_at DESC LIMIT 1`,[plan.state_id,plan.program_id]);
    if(!w.rowCount){await c.query('ROLLBACK');return res.status(409).json({error:'No active approval workflow configured'});}
    const st=await c.query(`SELECT s.step_order,r.code AS role_code,r.name AS role_name,s.due_days
      FROM approval_workflow_steps s JOIN roles r ON r.id=s.reviewer_role_id
      WHERE s.workflow_id=$1 ORDER BY s.step_order`,[w.rows[0].id]);
    if(st.rows.length!==3 || st.rows.some((s,i)=>s.role_code!==ROLE_ORDER[i]||s.step_order!==i+1)){
      await c.query('ROLLBACK');return res.status(409).json({error:'Approval workflow steps are not configured correctly'});
    }
    const {objectives,actions,root_causes}=await planContent(c,plan.id);
    const checklist=planChecklist(plan,objectives,actions,root_causes);
    if(!checklist.ready){
      await c.query('ROLLBACK');
      return res.status(400).json({error:'This plan is not ready to submit. Fix the items on the checklist first.',checklist});
    }
    const version=await c.query(`SELECT COALESCE(MAX(version_no),0)+1 AS n FROM cqi_plan_versions WHERE plan_id=$1`,[plan.id]);
    const snapshot={plan:{id:plan.id,facility_id:plan.facility_id,title:plan.title,description:plan.description,program_id:plan.program_id,
      gap_source:plan.gap_source,gap_source_note:plan.gap_source_note},objectives,actions,root_causes};
    const v=await c.query(`INSERT INTO cqi_plan_versions(plan_id,version_no,snapshot,submitted_by)
      VALUES($1,$2,$3::jsonb,$4) RETURNING id,version_no`,[plan.id,version.rows[0].n,JSON.stringify(snapshot),req.user.id]);
    await c.query(`INSERT INTO plan_approval_instances(plan_version_id,workflow_id,workflow_snapshot,current_step)
      VALUES($1,$2,$3::jsonb,1)`,[v.rows[0].id,w.rows[0].id,JSON.stringify({steps:st.rows})]);
    await c.query(`UPDATE cqi_plans SET approval_status='submitted',updated_at=now() WHERE id=$1`,[plan.id]);
    await recordEvent(c,req.user.id,'cqi.plan.submitted',plan.id,{version:v.rows[0].version_no});
    const resub=v.rows[0].version_no>1;
    await tellAll(c,await reviewersFor(c,'lga_supervisor',plan),req.user.id,'cqi.approval.waiting',
      `${resub?'Plan resubmitted':'Plan to review'}: ${plan.reference_no}`,
      `${plan.title} is waiting for your LGA review (5 days).`,planLink(plan,'review'));
    await c.query('COMMIT');res.status(201).json({message:v.rows[0].version_no>1?'Plan resubmitted for LGA review':'Plan submitted for LGA review',version:v.rows[0].version_no});
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}));

router.post('/plans/:id/decision',asyncRoute(async(req,res)=>{
  if(!uuid.safeParse(req.params.id).success)return res.status(400).json({error:'Invalid plan ID'});
  const parsed=decisionSchema.safeParse(req.body);
  if(!parsed.success)return res.status(400).json({error:'Invalid decision',details:parsed.error.flatten()});
  const {action,comments}=parsed.data;
  const rootCauseId=parsed.data.root_cause_id||null;
  if(action!=='approve'&&!comments)return res.status(400).json({error:'Comments are required when returning or rejecting a plan'});
  const c=await pool.connect();
  try{
    await c.query('BEGIN');
    const {plan,error,message}=await accessPlan(c,req.params.id,req.user.id);
    if(error){await c.query('ROLLBACK');return res.status(error).json({error:message});}
    const instance=await latestInstance(c,plan.id);
    if(!instance||instance.status!=='pending'){
      await c.query('ROLLBACK');return res.status(409).json({error:'There is no pending approval for this plan'});
    }
    const steps=instance.workflow_snapshot?.steps||[];
    const current=steps.find(s=>s.step_order===instance.current_step);
    const roles=await rolesFor(req.user.id);
    if(!current||!roles.some(r=>matchesRole(r,current.role_code,plan))){
      await c.query('ROLLBACK');return res.status(403).json({error:'This approval step is not assigned to your role and geographic scope'});
    }
    if(rootCauseId){
      const rc=await c.query('SELECT 1 FROM cqi_root_causes WHERE id=$1 AND plan_id=$2',[rootCauseId,plan.id]);
      if(!rc.rowCount){await c.query('ROLLBACK');return res.status(400).json({error:'That root cause is not part of this plan'});}
    }
    await c.query(`INSERT INTO plan_approval_actions(instance_id,step_order,actor_id,action,comments,root_cause_id)
      VALUES($1,$2,$3,$4,$5,$6)`,[instance.id,instance.current_step,req.user.id,action,comments||null,rootCauseId]);
    let newStatus='under_review',newStep=instance.current_step,instanceStatus='pending';
    if(action==='request_revision'){newStatus='revision_required';instanceStatus='revision_required';}
    else if(action==='reject'){newStatus='rejected';instanceStatus='rejected';}
    else if(instance.current_step===steps.length){newStatus='approved';instanceStatus='approved';}
    else{newStep++;}
    await c.query(`UPDATE plan_approval_instances SET current_step=$2,status=$3::text,
      closed_at=CASE WHEN $3::text='pending' THEN NULL ELSE now() END WHERE id=$1`,[instance.id,newStep,instanceStatus]);
    await c.query(`UPDATE cqi_plans SET approval_status=$2,updated_at=now() WHERE id=$1`,[plan.id,newStatus]);
    await recordEvent(c,req.user.id,'cqi.approval.'+action,plan.id,{step:instance.current_step,role:current.role_code,comments});
    const stage=STAGE_WORDS[current.role_code]||'review';
    const team=await facilityPeople(c,plan);
    if(newStatus==='under_review'){
      const next=steps.find(s=>s.step_order===newStep);
      await tellAll(c,await reviewersFor(c,next.role_code,plan),req.user.id,'cqi.approval.waiting',
        `Plan to review: ${plan.reference_no}`,
        `${plan.title} passed ${stage} and is waiting for your ${STAGE_WORDS[next.role_code]||'review'} (5 days).`,planLink(plan,'review'));
      await tellAll(c,team,req.user.id,'cqi.approval.progressed',`Plan moved on: ${plan.reference_no}`,
        `${plan.title} passed ${stage}. It is now at ${STAGE_WORDS[next.role_code]||'the next stage'}.`,planLink(plan,'review'));
    }else if(newStatus==='approved'){
      await tellAll(c,team,req.user.id,'cqi.approval.approved',`Plan approved: ${plan.reference_no}`,
        `${plan.title} has final approval. The team can now report progress and results.`,planLink(plan,'overview'));
      // Now the work can start: tell each other person responsible for activities.
      const owners=(await c.query(`SELECT a.assigned_to AS user_id,count(*)::int AS n,min(a.title) AS title
        FROM action_plans a JOIN users u ON u.id=a.assigned_to AND u.is_active
        WHERE a.plan_id=$1 GROUP BY a.assigned_to`,[plan.id])).rows
        .filter(o=>!team.some(t=>String(t)===String(o.user_id))&&String(o.user_id)!==String(req.user.id));
      for(const o of owners){
        await notify(c,o.user_id,'cqi.action.assigned',`Plan approved: ${plan.reference_no}`,
          o.n===1?`${plan.title} is approved. You can now report progress on "${o.title}".`
            :`${plan.title} is approved. You can now report progress on your ${o.n} activities.`,planLink(plan,'progress'));
      }
    }else{
      const returned=newStatus==='revision_required';
      await tellAll(c,team,req.user.id,returned?'cqi.approval.returned':'cqi.approval.rejected',
        `${returned?'Plan returned':'Plan not approved'}: ${plan.reference_no}`,
        `${stage}: ${comments}`,planLink(plan,returned?'overview':'review'));
    }
    await c.query('COMMIT');res.json({message:'Decision recorded',approval_status:newStatus,current_step:newStep});
  }catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}));

export default router;
