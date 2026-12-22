const {Pool}=require('pg');
const crypto=require('crypto');
let pool;
module.exports=async(req,res)=>{
  res.setHeader('Cache-Control','no-store, private');
  if(!process.env.DATABASE_URL||!process.env.ADMIN_EMAIL)return res.status(503).json({error:'O banco ou o acesso administrativo ainda não está configurado.'});
  if(!['GET','POST'].includes(req.method))return res.status(405).json({error:'Método não permitido.'});
  if(req.method==='POST'&&req.headers.origin!=='https://'+req.headers.host)return res.status(403).json({error:'Origem inválida.'});
  const token=(req.headers.cookie||'').match(/(?:^|;\s*)dupe_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  if(!token)return res.status(401).json({error:'Entre com sua conta de administrador.'});
  const db=pool||(pool=new Pool({connectionString:process.env.DATABASE_URL}));
  let client;
  try{
    const session=(await db.query('SELECT u.email,s.is_admin FROM dupe_sessions s JOIN dupe_users u ON u.id=s.user_id WHERE s.token=$1 AND s.expires>now()',[crypto.createHash('sha256').update(token).digest('hex')])).rows[0];
    if(!session?.is_admin||session.email!==process.env.ADMIN_EMAIL.trim().toLowerCase())return res.status(403).json({error:'Somente o administrador pode acessar o estoque.'});
    if(req.method==='GET'){
      const result=await db.query('SELECT sku,name,stock FROM dupe_inventory ORDER BY name,sku');
      return res.json({inventory:result.rows});
    }
    const {sku,stock,expected}=req.body||{};
    if(typeof sku!=='string'||!sku||sku.length>100||!Number.isInteger(stock)||!Number.isInteger(expected)||stock<0||stock>100000||expected<0||expected>100000)return res.status(400).json({error:'Informe uma quantidade inteira válida.'});
    client=await db.connect();
    await client.query('BEGIN');
    const changed=await client.query('UPDATE dupe_inventory SET stock=$1 WHERE sku=$2 AND stock=$3 RETURNING sku,name,stock',[stock,sku,expected]);
    if(!changed.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'O estoque mudou ou não foi cadastrado. Atualize e confira antes de salvar.'});}
    await client.query('INSERT INTO dupe_audit(actor,action,target) VALUES($1,$2,$3)',[session.email,'Estoque: '+expected+' → '+stock,sku]);
    await client.query('COMMIT');
    return res.json({item:changed.rows[0]});
  }catch(e){
    if(client)await client.query('ROLLBACK').catch(()=>{});
    if(e.code==='42P01'||e.code==='42703')return res.status(503).json({error:'O banco da loja ainda precisa ser inicializado no painel administrativo.'});
    return res.status(500).json({error:'Não foi possível acessar o estoque da loja.'});
  }finally{client?.release();}
};