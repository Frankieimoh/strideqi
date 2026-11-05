import {Router} from 'express';
import {z} from 'zod';
import {pool} from '../../config/db.js';
import {requireAuth} from '../../middleware/auth.js';

const router=Router();
router.use(requireAuth);
const uuid=z.string().uuid();
const roleScope={national_admin:'national',state_admin:'state',state_coordinator:'state',lga_supervisor:'lga',facility_focal:'facility',facility_team_member:'facility',me_officer:null,gon_administrator:'national'};
const decisionSchema=z.object({roleCode:z.enum(['state_admin','state_coordinator','lga_supervisor','facility_focal','facility_team_member','me_officer','gon_administrator']),scopeType:z.enum(['national','state','lga','facility']),stateId:uuid.nullish(),lgaId:uuid.nullish(),facilityId:uuid.nullish(),notes:z.string().trim().max(2000).optional()}).strict();
const rejectionSchema=z.object({reason:z.string().trim().min(5).max(2000)}).strict();

async function adminScope(client,userId){
 const r=await client.query(`SELECT a.scope_type,a.state_id,r.code FROM user_role_assignments a JOIN roles r ON r.id=a.role_id WHERE a.user_id=$1 AND ((r.code='national_admin' AND a.scope_type='national') OR (r.code='state_admin' AND a.scope_type='state'))`,[userId]);
 return {national:r.rows.some(x=>x.code==='national_admin'),states:new Set(r.rows.filter(x=>x.code==='state_admin').map(x=>x.state_id))};
}
const allowed=(scope,stateId)=>scope.national||scope.states.has(stateId);
async function loadRequest(client,id,lock=false){
 const r=await client.query(`SELECT rr.*,u.full_name,u.email,u.account_status,u.is_active,s.name AS state_name,l.name AS lga_name,f.name AS facility_name FROM user_registration_requests rr JOIN users u ON u.id=rr.user_id JOIN states s ON s.id=rr.requested_state_id LEFT JOIN lgas l ON l.id=rr.requested_lga_id LEFT JOIN facilities f ON f.id=rr.requested_facility_id WHERE rr.id=$1 ${lock?'FOR UPDATE OF rr,u':''}`,[id]);return r.rows[0];
}
function sendError(res,status,message){return res.status(status).json({error:message});}

router.get('/registrations',async(req,res,next)=>{try{
 const scope=await adminScope(pool,req.user.id);
 if(!scope.national&&!scope.states.size)return sendError(res,403,'Administrator permission required');
 const status=z.enum(['pending','approved','rejected','suspended','all']).safeParse(req.query.status||'pending');
 if(!status.success)return sendError(res,400,'Invalid status');
 const page=z.coerce.number().int().min(1).safeParse(req.query.page||1);
 const pageSize=z.coerce.number().int().refine(v=>[20,50,100,500].includes(v)).safeParse(req.query.pageSize||20);
 if(!page.success||!pageSize.success)return sendError(res,400,'Invalid page or pageSize (20, 50, 100, 500)');
 const search=z.string().trim().max(180).safeParse(req.query.search||'');if(!search.success)return sendError(res,400,'Invalid search');
 const stateId=req.query.stateId?uuid.safeParse(req.query.stateId):null;if(stateId&&!stateId.success)return sendError(res,400,'Invalid stateId');
 const params=[scope.national,[...scope.states],status.data,`%${search.data}%`,stateId?.data||null];
 const where=`WHERE ($1::boolean OR rr.requested_state_id=ANY($2::uuid[])) AND ($3='all' OR u.account_status=$3) AND ($4='%%' OR u.full_name ILIKE $4 OR u.email ILIKE $4) AND ($5::uuid IS NULL OR rr.requested_state_id=$5)`;
 const from=`FROM user_registration_requests rr JOIN users u ON u.id=rr.user_id JOIN states s ON s.id=rr.requested_state_id LEFT JOIN lgas l ON l.id=rr.requested_lga_id LEFT JOIN facilities f ON f.id=rr.requested_facility_id`;
 const count=await pool.query(`SELECT count(*)::int AS total ${from} ${where}`,params);
 const rows=await pool.query(`SELECT rr.id,rr.user_id,rr.created_at,rr.reviewed_at,rr.review_notes,u.full_name,u.email,u.account_status,rr.requested_state_id,rr.requested_lga_id,rr.requested_facility_id,s.name AS state_name,l.name AS lga_name,f.name AS facility_name ${from} ${where} ORDER BY rr.created_at DESC,rr.id DESC LIMIT $6 OFFSET $7`,[...params,pageSize.data,(page.data-1)*pageSize.data]);
 res.json({registrations:rows.rows,total:count.rows[0].total,page:page.data,pageSize:pageSize.data});
}catch(e){next(e)}});

router.get('/registrations/:id',async(req,res,next)=>{try{
 if(!uuid.safeParse(req.params.id).success)return sendError(res,400,'Invalid registration ID');
 const record=await loadRequest(pool,req.params.id);if(!record)return sendError(res,404,'Registration not found');
 const scope=await adminScope(pool,req.user.id);if(!allowed(scope,record.requested_state_id))return sendError(res,403,'Outside your assigned state');
 res.json({registration:record});
}catch(e){next(e)}});

router.post('/registrations/:id/approve',async(req,res,next)=>{
 if(!uuid.safeParse(req.params.id).success)return sendError(res,400,'Invalid registration ID');
 const parsed=decisionSchema.safeParse(req.body);if(!parsed.success)return res.status(400).json({error:'Invalid approval details',details:parsed.error.flatten()});
 const d=parsed.data;const client=await pool.connect();
 try{await client.query('BEGIN');
  const record=await loadRequest(client,req.params.id,true);if(!record){await client.query('ROLLBACK');return sendError(res,404,'Registration not found');}
  const scope=await adminScope(client,req.user.id);
  if(!allowed(scope,record.requested_state_id)){await client.query('ROLLBACK');return sendError(res,403,'Outside your assigned state');}
  if(record.account_status!=='pending'||record.reviewed_at){await client.query('ROLLBACK');return sendError(res,409,'Registration already reviewed');}
  if(['state_admin','gon_administrator'].includes(d.roleCode)&&!scope.national){await client.query('ROLLBACK');return sendError(res,403,'Only the national administrator may appoint this role');}
  if(roleScope[d.roleCode]&&roleScope[d.roleCode]!==d.scopeType){await client.query('ROLLBACK');return sendError(res,400,'Role requires a different scope');}
  const ids=[d.stateId,d.lgaId,d.facilityId].filter(Boolean);
  if(ids.length!==(d.scopeType==='national'?0:1)|| (d.scopeType==='state'&&!d.stateId)||(d.scopeType==='lga'&&!d.lgaId)||(d.scopeType==='facility'&&!d.facilityId)|| (d.scopeType!=='state'&&d.stateId)||(d.scopeType!=='lga'&&d.lgaId)||(d.scopeType!=='facility'&&d.facilityId)){
   await client.query('ROLLBACK');return sendError(res,400,'Provide exactly the geographic ID required by scopeType');
  }
  if(d.scopeType==='national'&&!scope.national){await client.query('ROLLBACK');return sendError(res,403,'National scope requires national administrator');}
  const geo=await client.query(`SELECT CASE WHEN $1='state' THEN (SELECT id FROM states WHERE id=$2 AND is_active=true)
 WHEN $1='lga' THEN (SELECT state_id FROM lgas WHERE id=$3)
 WHEN $1='facility' THEN (SELECT l.state_id FROM facilities f JOIN lgas l ON l.id=f.lga_id WHERE f.id=$4 AND f.is_active=true)
 ELSE NULL END AS state_id`,[d.scopeType,d.stateId||null,d.lgaId||null,d.facilityId||null]);
  const targetState=geo.rows[0].state_id;
  if(d.scopeType!=='national'&&(!targetState||targetState!==record.requested_state_id||!allowed(scope,targetState))){await client.query('ROLLBACK');return sendError(res,400,'Assigned geography must belong to applicant state and administrator scope');}
  const role=await client.query('SELECT id FROM roles WHERE code=$1',[d.roleCode]);
  if(!role.rowCount){await client.query('ROLLBACK');return sendError(res,409,'Role is missing in roles table; configure it first');}
  await client.query(`INSERT INTO user_role_assignments(user_id,role_id,scope_type,state_id,lga_id,facility_id) VALUES($1,$2,$3,$4,$5,$6)`,[record.user_id,role.rows[0].id,d.scopeType,d.stateId||null,d.lgaId||null,d.facilityId||null]);
  await client.query(`UPDATE users SET account_status='approved',is_active=true,updated_at=now() WHERE id=$1`,[record.user_id]);
  await client.query(`UPDATE user_registration_requests SET reviewed_at=now(),reviewed_by=$2,review_notes=$3 WHERE id=$1`,[record.id,req.user.id,d.notes||null]);
  await client.query(`INSERT INTO notifications(user_id,event_code,title,body,link_path) VALUES($1,'registration_approved','Registration approved','Your account has been approved. You can now sign in.','/login')`,[record.user_id]);
  await client.query(`INSERT INTO audit_logs(actor_id,event_code,entity_type,entity_id,metadata) VALUES($1,'registration_approved','user_registration_request',$2,$3::jsonb)`,[req.user.id,record.id,JSON.stringify({userId:record.user_id,roleCode:d.roleCode,scopeType:d.scopeType,stateId:d.stateId||null,lgaId:d.lgaId||null,facilityId:d.facilityId||null})]);
  await client.query('COMMIT');res.json({message:'Registration approved and role assigned',userId:record.user_id});
 }catch(e){await client.query('ROLLBACK');next(e)}finally{client.release()}
});

router.post('/registrations/:id/reject',async(req,res,next)=>{
 if(!uuid.safeParse(req.params.id).success)return sendError(res,400,'Invalid registration ID');
 const parsed=rejectionSchema.safeParse(req.body);if(!parsed.success)return sendError(res,400,'A reason of at least 5 characters is required');
 const client=await pool.connect();try{await client.query('BEGIN');
  const record=await loadRequest(client,req.params.id,true);if(!record){await client.query('ROLLBACK');return sendError(res,404,'Registration not found');}
  const scope=await adminScope(client,req.user.id);if(!allowed(scope,record.requested_state_id)){await client.query('ROLLBACK');return sendError(res,403,'Outside your assigned state');}
  if(record.account_status!=='pending'||record.reviewed_at){await client.query('ROLLBACK');return sendError(res,409,'Registration already reviewed');}
  await client.query(`UPDATE users SET account_status='rejected',is_active=false,updated_at=now() WHERE id=$1`,[record.user_id]);
  await client.query(`UPDATE user_registration_requests SET reviewed_at=now(),reviewed_by=$2,review_notes=$3 WHERE id=$1`,[record.id,req.user.id,parsed.data.reason]);
  await client.query(`INSERT INTO notifications(user_id,event_code,title,body,link_path) VALUES($1,'registration_rejected','Registration not approved',$2,'/login')`,[record.user_id,`Your registration was not approved. Reason: ${parsed.data.reason}`]);
  await client.query(`INSERT INTO audit_logs(actor_id,event_code,entity_type,entity_id,metadata) VALUES($1,'registration_rejected','user_registration_request',$2,$3::jsonb)`,[req.user.id,record.id,JSON.stringify({userId:record.user_id,reason:parsed.data.reason})]);
  await client.query('COMMIT');res.json({message:'Registration rejected'});
 }catch(e){await client.query('ROLLBACK');next(e)}finally{client.release()}
});


/*
 * ECEWS Bridge CQI
 * Approved-user role management
 *
 * Add this block ABOVE: export default router;
 */

const editableRoleSchema = z.object({
  roleCode: z.enum([
    'state_admin',
    'state_coordinator',
    'lga_supervisor',
    'facility_focal','facility_team_member',
    'me_officer',
    'gon_administrator'
  ]),
  scopeType: z.enum(['national', 'state', 'lga', 'facility']),
  stateId: uuid.nullish(),
  lgaId: uuid.nullish(),
  facilityId: uuid.nullish(),
  reason: z.string().trim().min(5).max(2000)
}).strict();

const privilegedRoles = new Set([
  'national_admin',
  'gon_administrator',
  'state_admin',
  'state_coordinator'
]);

function assignmentState(row) {
  return row.resolved_state_id || null;
}

function mayManageAssignment(scope, row) {
  if (scope.national) return true;

  return (
    !privilegedRoles.has(row.role_code) &&
    row.scope_type !== 'national' &&
    !!assignmentState(row) &&
    scope.states.has(assignmentState(row))
  );
}

async function findAssignment(client, userId, assignmentId, lock = false) {
  const result = await client.query(
    `SELECT
       a.id,
       a.user_id,
       a.role_id,
       r.code AS role_code,
       a.scope_type,
       a.state_id,
       a.lga_id,
       a.facility_id,
       a.created_at,
       CASE
         WHEN a.scope_type = 'state' THEN a.state_id
         WHEN a.scope_type = 'lga' THEN l.state_id
         WHEN a.scope_type = 'facility' THEN fl.state_id
         ELSE NULL
       END AS resolved_state_id
     FROM user_role_assignments a
     JOIN roles r ON r.id = a.role_id
     LEFT JOIN lgas l ON l.id = a.lga_id
     LEFT JOIN facilities f ON f.id = a.facility_id
     LEFT JOIN lgas fl ON fl.id = f.lga_id
     WHERE a.user_id = $1 AND a.id = $2
     ${lock ? 'FOR UPDATE OF a' : ''}`,
    [userId, assignmentId]
  );

  return result.rows[0] || null;
}

async function resolveNewAssignmentState(client, d) {
  if (d.scopeType === 'national') return null;

  let result;

  if (d.scopeType === 'state') {
    result = await client.query(
      `SELECT id AS state_id
       FROM states
       WHERE id = $1 AND is_active = true`,
      [d.stateId]
    );
  } else if (d.scopeType === 'lga') {
    result = await client.query(
      `SELECT l.state_id
       FROM lgas l
       JOIN states s ON s.id = l.state_id
       WHERE l.id = $1 AND s.is_active = true`,
      [d.lgaId]
    );
  } else {
    result = await client.query(
      `SELECT l.state_id
       FROM facilities f
       JOIN lgas l ON l.id = f.lga_id
       JOIN states s ON s.id = l.state_id
       WHERE f.id = $1
         AND f.is_active = true
         AND s.is_active = true`,
      [d.facilityId]
    );
  }

  return result.rows[0]?.state_id || null;
}

/*
 * GET /api/admin/users/:userId/assignments
 * Return assignments the administrator is authorized to see.
 */
router.get('/users/:userId/assignments', async (req, res, next) => {
  try {
    if (!uuid.safeParse(req.params.userId).success) {
      return sendError(res, 400, 'Invalid user ID');
    }

    const scope = await adminScope(pool, req.user.id);

    if (!scope.national && !scope.states.size) {
      return sendError(res, 403, 'Administrator permission required');
    }

    const user = await pool.query(
      `SELECT id, full_name, email, account_status
       FROM users WHERE id = $1`,
      [req.params.userId]
    );

    if (!user.rowCount) {
      return sendError(res, 404, 'User not found');
    }

    if (user.rows[0].account_status !== 'approved') {
      return sendError(res, 409, 'User is not approved');
    }

    const rows = await pool.query(
      `SELECT
         a.id,
         a.user_id,
         r.code AS role_code,
         a.scope_type,
         a.state_id,
         a.lga_id,
         a.facility_id,
         a.created_at,
         CASE
           WHEN a.scope_type = 'state' THEN a.state_id
           WHEN a.scope_type = 'lga' THEN l.state_id
           WHEN a.scope_type = 'facility' THEN fl.state_id
           ELSE NULL
         END AS resolved_state_id,
         s.name AS state_name,
         COALESCE(l.name, fl.name) AS lga_name,
         f.name AS facility_name
       FROM user_role_assignments a
       JOIN roles r ON r.id = a.role_id
       LEFT JOIN lgas l ON l.id = a.lga_id
       LEFT JOIN facilities f ON f.id = a.facility_id
       LEFT JOIN lgas fl ON fl.id = f.lga_id
       LEFT JOIN states s ON s.id = CASE
         WHEN a.scope_type = 'state' THEN a.state_id
         WHEN a.scope_type = 'lga' THEN l.state_id
         WHEN a.scope_type = 'facility' THEN fl.state_id
         ELSE NULL
       END
       WHERE a.user_id = $1
       ORDER BY a.created_at, a.id`,
      [req.params.userId]
    );

    const assignments = rows.rows
      .filter(row => mayManageAssignment(scope, row))
      .map(row => ({
        ...row,
        canEdit: (
          req.user.id !== req.params.userId &&
          row.role_code !== 'national_admin'
        )
      }));

    if (!scope.national && !assignments.length) {
      return sendError(res, 403, 'No permitted assignments');
    }

    return res.json({
      user: user.rows[0],
      assignments
    });
  } catch (error) {
    next(error);
  }
});

/*
 * PUT /api/admin/users/:userId/assignments/:assignmentId
 * Update one existing assignment and audit the change.
 */
router.put(
  '/users/:userId/assignments/:assignmentId',
  async (req, res, next) => {
    if (
      !uuid.safeParse(req.params.userId).success ||
      !uuid.safeParse(req.params.assignmentId).success
    ) {
      return sendError(res, 400, 'Invalid user or assignment ID');
    }

    const parsed = editableRoleSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid role change details',
        details: parsed.error.flatten()
      });
    }

    if (req.params.userId === req.user.id) {
      return sendError(res, 403, 'You cannot edit your own role');
    }

    const d = parsed.data;

    const expectedScopes = {
      state_admin: 'state',
      state_coordinator: 'state',
      lga_supervisor: 'lga',
      facility_focal: 'facility',
      facility_team_member: 'facility',
      gon_administrator: 'national'
    };

    if (
      expectedScopes[d.roleCode] &&
      expectedScopes[d.roleCode] !== d.scopeType
    ) {
      return sendError(res, 400, 'Role requires a different scope');
    }

    const ids = [d.stateId, d.lgaId, d.facilityId].filter(Boolean);

    const expectedId = {
      national: null,
      state: d.stateId,
      lga: d.lgaId,
      facility: d.facilityId
    }[d.scopeType];

    if (
      (d.scopeType === 'national' && ids.length !== 0) ||
      (d.scopeType !== 'national' &&
        (ids.length !== 1 || !expectedId))
    ) {
      return sendError(
        res,
        400,
        'Provide exactly the geographic ID required by scopeType'
      );
    }

    const client = await pool.connect();
    let committed = false;

    try {
      await client.query('BEGIN');

      // Serialize concurrent changes to this user's assignments.
      const user = await client.query(
        `SELECT id, account_status, is_active
         FROM users
         WHERE id = $1
         FOR UPDATE`,
        [req.params.userId]
      );

      if (!user.rowCount) {
        await client.query('ROLLBACK');
        return sendError(res, 404, 'User not found');
      }

      if (
        user.rows[0].account_status !== 'approved' ||
        !user.rows[0].is_active
      ) {
        await client.query('ROLLBACK');
        return sendError(res, 409, 'User is not active and approved');
      }

      const scope = await adminScope(client, req.user.id);

      if (!scope.national && !scope.states.size) {
        await client.query('ROLLBACK');
        return sendError(res, 403, 'Administrator permission required');
      }

      const oldAssignment = await findAssignment(
        client,
        req.params.userId,
        req.params.assignmentId,
        true
      );

      if (!oldAssignment) {
        await client.query('ROLLBACK');
        return sendError(res, 404, 'Role assignment not found');
      }

      // National Administrator assignment changes require
      // a separate privileged administrative process.
      if (oldAssignment.role_code === 'national_admin') {
        await client.query('ROLLBACK');
        return sendError(
          res,
          403,
          'National Administrator assignments cannot be edited here'
        );
      }

      if (!mayManageAssignment(scope, oldAssignment)) {
        await client.query('ROLLBACK');
        return sendError(
          res,
          403,
          'You cannot edit this role assignment'
        );
      }

      if (!scope.national && privilegedRoles.has(d.roleCode)) {
        await client.query('ROLLBACK');
        return sendError(
          res,
          403,
          'Only a National Administrator can assign this role'
        );
      }

      if (d.scopeType === 'national' && !scope.national) {
        await client.query('ROLLBACK');
        return sendError(
          res,
          403,
          'National scope requires National Administrator access'
        );
      }

      const targetState = await resolveNewAssignmentState(client, d);

      if (d.scopeType !== 'national' && !targetState) {
        await client.query('ROLLBACK');
        return sendError(res, 400, 'Invalid geographic assignment');
      }

      if (
        !scope.national &&
        (!targetState || !scope.states.has(targetState))
      ) {
        await client.query('ROLLBACK');
        return sendError(
          res,
          403,
          'New geographic assignment is outside your state'
        );
      }

      const role = await client.query(
        'SELECT id FROM roles WHERE code = $1',
        [d.roleCode]
      );

      if (!role.rowCount) {
        await client.query('ROLLBACK');
        return sendError(res, 409, 'Role not configured');
      }

      // Avoid creating an identical assignment.
      const duplicate = await client.query(
        `SELECT id
         FROM user_role_assignments
         WHERE user_id = $1
           AND id <> $2
           AND role_id = $3
           AND scope_type = $4
           AND state_id IS NOT DISTINCT FROM $5::uuid
           AND lga_id IS NOT DISTINCT FROM $6::uuid
           AND facility_id IS NOT DISTINCT FROM $7::uuid
         LIMIT 1`,
        [
          req.params.userId,
          req.params.assignmentId,
          role.rows[0].id,
          d.scopeType,
          d.stateId || null,
          d.lgaId || null,
          d.facilityId || null
        ]
      );

      if (duplicate.rowCount) {
        await client.query('ROLLBACK');
        return sendError(
          res,
          409,
          'User already has this role and geographic assignment'
        );
      }

      const updated = await client.query(
        `UPDATE user_role_assignments
         SET role_id = $1,
             scope_type = $2,
             state_id = $3,
             lga_id = $4,
             facility_id = $5
         WHERE id = $6 AND user_id = $7
         RETURNING *`,
        [
          role.rows[0].id,
          d.scopeType,
          d.stateId || null,
          d.lgaId || null,
          d.facilityId || null,
          req.params.assignmentId,
          req.params.userId
        ]
      );

      await client.query(
        `INSERT INTO audit_logs
          (actor_id, event_code, entity_type, entity_id, metadata)
         VALUES
          ($1, 'user_role_updated', 'user_role_assignment',
           $2, $3::jsonb)`,
        [
          req.user.id,
          req.params.assignmentId,
          JSON.stringify({
            userId: req.params.userId,
            reason: d.reason,
            previous: {
              roleCode: oldAssignment.role_code,
              scopeType: oldAssignment.scope_type,
              stateId: oldAssignment.state_id,
              lgaId: oldAssignment.lga_id,
              facilityId: oldAssignment.facility_id
            },
            updated: {
              roleCode: d.roleCode,
              scopeType: d.scopeType,
              stateId: d.stateId || null,
              lgaId: d.lgaId || null,
              facilityId: d.facilityId || null
            }
          })
        ]
      );

      await client.query(
        `INSERT INTO notifications
          (user_id, event_code, title, body, link_path)
         VALUES
          ($1, 'user_role_updated', 'Your CQI role was updated',
           'An administrator updated your CQI role or geographic assignment.',
           '/')`,
        [req.params.userId]
      );

      await client.query('COMMIT');
      committed = true;

      return res.json({
        message: 'User role updated successfully',
        assignment: updated.rows[0]
      });
    } catch (error) {
      if (!committed) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // Preserve the original database error.
        }
      }
      next(error);
    } finally {
      client.release();
    }
  }
);

export default router;
