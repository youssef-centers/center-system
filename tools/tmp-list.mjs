import pg from 'pg';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL,ssl:{rejectUnauthorized:false}});
const {rows}=await pool.query('SELECT id, code, name, data FROM centers ORDER BY created_at');
for(const r of rows){const d=typeof r.data==='string'?JSON.parse(r.data):r.data;const n=(k)=>(d[k]||[]).length;console.log([r.code,r.name,'users='+n('users'),'students='+n('students'),'invoices='+n('invoices'),'payments='+n('payments')].join(' ~ '));}
await pool.end();
