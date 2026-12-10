import 'dotenv/config';
import app from './app.js';
import { applyDueMoves } from './modules/redeploy/service.js';
import { ensureExamplePlan } from './modules/cqi/examplePlan.js';
import { sendDueReminders } from './modules/reminders/service.js';
import { loadRoleCatalog } from './modules/shared/roleCatalog.js';
import { pool } from './config/db.js';
if(!process.env.JWT_SECRET||process.env.JWT_SECRET.length<32)throw new Error('JWT_SECRET must be at least 32 characters');
// Role names and added roles (System setup › Roles) are read before the first request.
await loadRoleCatalog(pool).catch(e=>console.error('Could not read the roles (run npm run migrate):',e.message));
const port=Number(process.env.PORT||4000);app.listen(port,()=>console.log(`ECEWS Bridge CQI API listening on ${port}`));

// Approved moves take effect on their date. Check at start, then every hour.
const runDueMoves=()=>applyDueMoves()
  .then(n=>{if(n)console.log(`Applied ${n} redeployment(s) that reached their date`);})
  .catch(e=>console.error('Redeployment check failed:',e.message));
runDueMoves();
setInterval(runDueMoves,60*60*1000).unref();

// Deadline reminders: activities due soon or late, and reviews past their
// allowed days. Check at start, then every hour; each is sent once.
const runReminders=()=>sendDueReminders()
  .then(n=>{if(n.activities||n.reviews)console.log(`Reminders sent: ${n.activities} activities, ${n.reviews} reviews`);})
  .catch(e=>console.error('Reminder check failed:',e.message));
runReminders();
setInterval(runReminders,60*60*1000).unref();

// The read-only training example plan, created once when the first Super
// Administrator and LGA exist (requirements section 10.2).
ensureExamplePlan()
  .then(ref=>{if(!ref)console.log('Example plan not created yet: it needs a Super Administrator and at least one LGA.');})
  .catch(e=>console.error('Example plan setup failed:',e.message));
