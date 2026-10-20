import 'dotenv/config';
import bcrypt from 'bcryptjs';
import {pool} from '../config/db.js';
const {ADMIN_NAME,ADMIN_EMAIL,ADMIN_PASSWORD}=process.env;
if(!ADMIN_NAME||!ADMIN_EMAIL||!ADMIN_PASSWORD||ADMIN_PASSWORD.length<12)throw new Error('Set ADMIN_NAME, ADMIN_EMAIL and a 12+ character ADMIN_PASSWORD');
const client=await pool.connect();
try{await client.query('BEGIN');const exists=await client.query('SELECT id FROM users WHERE lower(email)=lower($1)',[ADMIN_EMAIL]);if(exists.rowCount)throw new Error('Admin email already exists');const hash=await bcrypt.hash(ADMIN_PASSWORD,12);const user=await client.query('INSERT INTO users(full_name,email,password_hash) VALUES($1,$2,$3) RETURNING id',[ADMIN_NAME,ADMIN_EMAIL,hash]);const role=await client.query("SELECT id FROM roles WHERE code='national_admin'");await client.query("INSERT INTO user_role_assignments(user_id,role_id,scope_type) VALUES($1,$2,'national')",[user.rows[0].id,role.rows[0].id]);await client.query('COMMIT');console.log('National admin created');}catch(err){await client.query('ROLLBACK');console.error(err.message);process.exitCode=1;}finally{client.release();await pool.end();}
