import 'dotenv/config';
import app from './app.js';
if(!process.env.JWT_SECRET||process.env.JWT_SECRET.length<32)throw new Error('JWT_SECRET must be at least 32 characters');
const port=Number(process.env.PORT||4000);app.listen(port,()=>console.log(`ECEWS Bridge CQI API listening on ${port}`));
