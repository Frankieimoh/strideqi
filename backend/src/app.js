import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import authRoutes from './modules/auth/routes.js';
import userRoutes from './modules/users/routes.js';
import geographyRoutes from './modules/geography/routes.js';
import assignmentRoutes from './modules/assignments/routes.js';
import cqiRoutes from './modules/cqi/routes.js';
import templateRoutes from './modules/cqi/templateRoutes.js';
import directoryRoutes from './modules/admin/directory.js';
import redeployRoutes from './modules/redeploy/routes.js';
import meRoutes from './modules/users/me.js';
import locationRoutes from './modules/locations/routes.js';
import orgUnitRoutes from './modules/orgunits/routes.js';
import approvalChainRoutes from './modules/approvals/chainRoutes.js';
import roleRoutes from './modules/roles/routes.js';
import approvalRoutes from './modules/approvals/routes.js';
import dashboardRoutes from './modules/dashboard/routes.js';
import adminRegistrationRoutes from './modules/admin/routes.js';
import pdsaRoutes from './modules/cqi/pdsaRoutes.js';
import recommendationRoutes from './modules/recommendations/routes.js';
import resultsRoutes from './modules/cqi/resultsRoutes.js';
import completionRoutes from './modules/cqi/completionRoutes.js';
import reportRoutes from './modules/reports/routes.js';
import verificationRoutes from './modules/verification/routes.js';
import notificationRoutes from './modules/notifications/routes.js';
import meetingRoutes from './modules/meetings/routes.js';
import evidenceRoutes from './modules/evidence/routes.js';
const app=express();app.disable('x-powered-by');app.use(helmet());// FRONTEND_ORIGIN may list several page addresses, separated by commas, for
// example the laptop and a tablet on the same Wi-Fi.
const allowedOrigins=(process.env.FRONTEND_ORIGIN||'http://localhost:5173').split(',').map(o=>o.trim().replace(/\/$/,'')).filter(Boolean);
// While developing (NODE_ENV is not "production"), a page served from any
// private network address is also allowed: localhost, 127.x, 10.x, 172.16-31.x
// and 192.168.x. A laptop and a tablet on whatever Wi-Fi you are on then work
// without editing .env when the laptop's address changes. In production only
// the FRONTEND_ORIGIN list is allowed. ALLOW_LAN_ORIGINS=false turns this off.
const lanAllowed=process.env.NODE_ENV!=='production'&&process.env.ALLOW_LAN_ORIGINS!=='false';
const PRIVATE_HOST=/^(localhost|127(\.\d{1,3}){3}|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2})$/;
function isLanOrigin(origin){try{const u=new URL(origin);return u.protocol==='http:'&&PRIVATE_HOST.test(u.hostname);}catch{return false;}}
app.use(cors({origin:(origin,cb)=>cb(null,!origin||allowedOrigins.includes(origin)||(lanAllowed&&isLanOrigin(origin))),credentials:true}));// Photos and attendance sheets arrive as data URLs: their routes take up to 6 MB and come before the 1 MB limit.
app.use('/api/evidence',express.json({limit:'6mb'}),evidenceRoutes);app.use(express.json({limit:'1mb'}));
app.get('/api/health',(_req,res)=>res.json({status:'ok',service:'ECEWS Bridge CQI API'}));
app.use('/api/admin',directoryRoutes);app.use('/api/admin',adminRegistrationRoutes);app.use('/api/redeployments',redeployRoutes);app.use('/api/me',meRoutes);app.use('/api/locations',locationRoutes);app.use('/api/org-units',orgUnitRoutes);app.use('/api/approval-chains',approvalChainRoutes);app.use('/api/roles',roleRoutes);app.use('/api/auth',authRoutes);app.use('/api/users',userRoutes);
app.use('/api/geography',geographyRoutes);app.use('/api/assignments',assignmentRoutes);app.use('/api/cqi',templateRoutes);app.use('/api/cqi',cqiRoutes);app.use('/api/cqi',approvalRoutes);app.use('/api/cqi',pdsaRoutes);app.use('/api/cqi',resultsRoutes);app.use('/api/cqi',completionRoutes);app.use('/api/verification',verificationRoutes);app.use('/api/reports',reportRoutes);app.use('/api/recommendations',recommendationRoutes);app.use('/api/dashboard',dashboardRoutes);app.use('/api/notifications',notificationRoutes);app.use('/api/meetings',meetingRoutes);
app.use((_req,res)=>res.status(404).json({error:'Not found'}));
app.use((err,_req,res,_next)=>{console.error(err);res.status(500).json({error:'Internal server error'});});
export default app;
