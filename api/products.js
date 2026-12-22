const {Pool}=require('pg');
const crypto=require('crypto');
const {ensureCatalog,categories,assets}=require('../lib/catalog-schema');
let pool;
const fail=(status,message)=>Object.assign(Error(message),{status});
const adminEmail=()=>process.env.ADMIN_EMAIL?.trim().toLowerCase();
function text(value,max,label,allowEmpty=false){
  if(typeof value!=='string'||value.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f<>]/.test(value)||(!allowEmpty&&(!value.trim()||/[\t\r\n]/.test(value))))throw fail(400,'Confira '+label+'.');
  return value.trim();
}
function positiveId(value){const n=Number(value); return Number.isSafeInteger(n)&&n>0?n:null;}
function safeJpeg(data){
  if(data.length<16||data[0]!==255||data[1]!==216||data[data.length-2]!==255||data[data.length-1]!==217)return false;
  let offset=2,dimensions=false;
  while(offset+4<=data.length){
    if(data[offset++]!==255)return false;
    while(data[offset]===255)offset++;
    const marker=data[offset++];
    if(marker===0xda)return dimensions&&offset+2<data.length;
    if(marker===0xd9||marker===0xd8||marker===0x01||marker>=0xd0&&marker<=0xd7||offset+2>data.length)return false;
    const len=data.readUInt16BE(offset);
    if(len<2||offset+len>data.length)return false;
    // Reject EXIF/XMP, IPTC and comment metadata. The panel re-encodes uploads.
    if(marker===0xe1||marker===0xed||marker===0xfe)return false;
    if([0xc0,0xc1,0xc2].includes(marker)){
      if(len<8)return false;
      const height=data.readUInt16BE(offset+3),width=data.readUInt16BE(offset+5);
      if(!width||!height||width>1200||height>1200)return false;
      dimensions=true;
    }
    offset+=len;
  }
  return false;
}
function photo(value){
  if(!value||typeof value!=='object'||Array.isArray(value))throw fail(400,'Selecione uma foto válida.');
  if(value.asset){const asset=String(value.asset).replace(/^\//,'');if(!assets.has(asset))throw fail(400,'Imagem não permitida.');return {asset,type:null,data:null};}
  const type=value.type,b64=value.data;
  if(type!=='image/jpeg'||typeof b64!=='string'||b64.length>1398112||!(/^[A-Za-z0-9+/]*={0,2}$/.test(b64))||b64.length%4!==0)throw fail(400,'Envie uma foto pelo painel (JPEG reduzido até 1 MB).');
  const data=Buffer.from(b64,'base64');
  const jpeg=safeJpeg(data);
  
  
  if(!data.length||data.length>1048576||!jpeg)throw fail(400,'Arquivo de imagem inválido.');
  return {asset:null,type,data};
}
function details(b){
  const name=text(b.name,120,'o nome'),category=text(b.category,30,'a categoria'),description=text(b.description??'',1000,'a descrição',true);
  if(!categories.includes(category))throw fail(400,'Categoria inválida.');
  return {name,category,description};
}
function newVariants(values){
  if(!Array.isArray(values)||values.length>60)throw fail(400,'Informe no máximo 60 variantes por vez.');
  const used=new Set();
  return values.map(v=>{
    if(!v||typeof v!=='object')throw fail(400,'Variante inválida.');
    const color=text(v.color,40,'a cor'),size=text(v.size,20,'a numeração');
    if(/["'\\&]/.test(color+size)||!/^\d{1,2}(?:\/\d{1,2})?$|^Único$/i.test(size))throw fail(400,'Use uma numeração como 37/38 ou Único.');
    if(!Number.isInteger(v.price)||v.price<1||v.price>10000000||!Number.isInteger(v.stock)||v.stock<0||v.stock>100000)throw fail(400,'Informe o preço e a quantidade real de cada variante.');
    const key=color.toLocaleLowerCase('pt-BR')+'\u0000'+size.toLocaleLowerCase('pt-BR');if(used.has(key))throw fail(400,'Esta cor e numeração estão repetidas.');used.add(key);
    return {color,size,price:v.price,stock:v.stock,key};
  });
}
async function session(db,req){
  const token=(req.headers.cookie||'').match(/(?:^|;\s*)dupe_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  if(!token||!adminEmail())return null;
  try{const u=(await db.query('SELECT u.email,s.is_admin FROM dupe_sessions s JOIN dupe_users u ON u.id=s.user_id WHERE s.token=$1 AND s.expires>now()',[crypto.createHash('sha256').update(token).digest('hex')])).rows[0];return u?.is_admin&&u.email===adminEmail()?u:null;}catch(e){if(e.code==='42P01'||e.code==='42703')return null;throw e;}
}
async function list(db,admin){
  const rows=(await db.query("SELECT id,kind,status,name,category,description,image_asset,image_type,photo_price,version FROM dupe_products"+(admin?"":" WHERE status='published'")+" ORDER BY id")).rows;
  const variants=(await db.query("SELECT v.sku,v.product_id,v.color,v.size"+(admin?",i.stock,i.price,i.promo_price":"")+" FROM dupe_product_variants v"+(admin?" LEFT JOIN dupe_inventory i USING(sku)":" JOIN dupe_products p ON p.id=v.product_id WHERE p.status='published'")+" ORDER BY v.color,v.size,v.sku")).rows;
  const byId=new Map();for(const v of variants){const id=Number(v.product_id);if(!byId.has(id))byId.set(id,Object.create(null));const byColor=byId.get(id);(byColor[v.color]??=[]).push(admin?{size:v.size,sku:v.sku,stock:v.stock,price:v.price,promo_price:v.promo_price}:{size:v.size,sku:v.sku});}
  const hiddenIds=rows.filter(r=>r.status!=='published').map(r=>Number(r.id));
  const products=rows.filter(r=>admin||r.status==='published').map(r=>({id:Number(r.id),name:r.name,category:r.category,description:r.description,image:r.image_type?'/api/products?image='+r.id:'/'+r.image_asset,variants:byId.get(Number(r.id))||{},...(r.photo_price!=null?{photoPrice:r.photo_price}:{}),...(admin?{status:r.status,kind:r.kind,version:r.version}:{})}));
  return admin?{products,hiddenIds}:{products};
}
async function addVariants(c,id,product,values){
  const existing=(await c.query('SELECT color,size FROM dupe_product_variants WHERE product_id=$1',[id])).rows;
  if(existing.length+values.length>200)throw fail(400,'Limite de 200 variantes por produto.');
  const seen=new Set(existing.map(v=>v.color.toLocaleLowerCase('pt-BR')+'\u0000'+v.size.toLocaleLowerCase('pt-BR')));
  for(const v of values){if(seen.has(v.key))throw fail(409,'Variante já cadastrada: '+v.color+' '+v.size);seen.add(v.key);const sku='CDP-'+crypto.randomUUID();await c.query('INSERT INTO dupe_product_variants(sku,product_id,color,size) VALUES($1,$2,$3,$4)',[sku,id,v.color,v.size]);await c.query('INSERT INTO dupe_inventory(sku,name,price,stock) VALUES($1,$2,$3,$4)',[sku,(product.name+' / '+v.color+' / '+v.size).slice(0,200),v.price,v.stock]);}
  if(values.length)await c.query('UPDATE dupe_products SET photo_price=NULL WHERE id=$1',[id]);
}
module.exports=async function(req,res){
  res.setHeader('Cache-Control','no-store, private');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Robots-Tag','noindex');
  if(!process.env.DATABASE_URL)return res.status(503).json({error:'Banco não configurado.'});
  if(!['GET','POST'].includes(req.method))return res.status(405).json({error:'Método não permitido.'});
  if(req.method==='POST'&&req.headers.origin!=='https://'+req.headers.host)return res.status(403).json({error:'Origem inválida.'});
  const db=pool||(pool=new Pool({connectionString:process.env.DATABASE_URL}));let c;
  try{
    const isAdminRequest=req.method==='POST'||req.query?.admin==='1';
    let u=isAdminRequest?await session(db,req):null;
    if(isAdminRequest&&!u)return res.status(403).json({error:'Entre como administrador.'});
    await ensureCatalog(db);
    if(req.method==='GET'){
      if(req.query?.image!==undefined){
        const id=positiveId(req.query.image);if(!id)return res.status(404).end();
        const row=(await db.query('SELECT status,image_type,image_data FROM dupe_products WHERE id=$1',[id])).rows[0];
        if(!row?.image_data)return res.status(404).end();
        if(row.status!=='published'&&!u&&!await session(db,req))return res.status(404).end();
        if(!['image/jpeg','image/png','image/webp'].includes(row.image_type))return res.status(404).end();
        res.setHeader('Content-Type',row.image_type);return res.status(200).send(row.image_data);
      }
      return res.json(await list(db,!!u));
    }
    const b=req.body;
    if(!b||typeof b!=='object'||Array.isArray(b)||!['create','update','photo','publish','unpublish','archive','restore'].includes(b.action))throw fail(400,'Operação inválida.');
    c=await db.connect();await c.query('BEGIN');let id;
    if(b.action==='create'){
      const p=details(b),img=photo(b.image),vars=newVariants(b.variants??[]);
      if(!vars.length)throw fail(400,'Cadastre pelo menos uma variante.');
      id=(await c.query("INSERT INTO dupe_products(kind,status,name,category,description,image_asset,image_type,image_data) VALUES('custom','draft',$1,$2,$3,$4,$5,$6) RETURNING id",[p.name,p.category,p.description,img.asset,img.type,img.data])).rows[0].id;
      await addVariants(c,id,p,vars);
    }else{
      id=positiveId(b.id);if(!id||!Number.isInteger(b.version)||b.version<1)throw fail(400,'Atualize a página e tente novamente.');
      const p=(await c.query('SELECT id,version,status,kind,name,image_asset,image_type FROM dupe_products WHERE id=$1 FOR UPDATE',[id])).rows[0];
      if(!p)throw fail(404,'Produto não encontrado.');if(p.version!==b.version)throw fail(409,'Este produto mudou. Atualize antes de salvar.');
      if(b.action==='photo'){
        if(p.status==='archived')throw fail(409,'Restaure o produto antes de editar.');
        const img=photo(b.image);
        await c.query('UPDATE dupe_products SET image_asset=$2,image_type=$3,image_data=$4,version=version+1,updated_at=now() WHERE id=$1',[id,img.asset,img.type,img.data]);
      }else if(b.action==='update'){
        if(p.status==='archived')throw fail(409,'Restaure o produto antes de editar.');
        const d=details(b),vars=newVariants(b.variants??[]);
        if(b.image!=null){const img=photo(b.image);await c.query('UPDATE dupe_products SET name=$2,category=$3,description=$4,image_asset=$5,image_type=$6,image_data=$7,version=version+1,updated_at=now() WHERE id=$1',[id,d.name,d.category,d.description,img.asset,img.type,img.data]);}
        else await c.query('UPDATE dupe_products SET name=$2,category=$3,description=$4,version=version+1,updated_at=now() WHERE id=$1',[id,d.name,d.category,d.description]);
        await c.query("UPDATE dupe_inventory i SET name=left($2||' / '||v.color||' / '||v.size,200) FROM dupe_product_variants v WHERE v.product_id=$1 AND v.sku=i.sku",[id,d.name]);
        await addVariants(c,id,d,vars);
      }else{
        let status;
        if(b.action==='archive'&&p.status!=='archived')status='archived';
        else if(b.action==='restore'&&p.status==='archived')status='draft';
        else if(b.action==='unpublish'&&p.status==='published')status='draft';
        else if(b.action==='publish'&&p.status==='draft'){
          if(!p.image_asset&&!p.image_type)throw fail(400,'Adicione uma foto antes de publicar.');
          if(p.kind==='custom'&&!(await c.query('SELECT 1 FROM dupe_product_variants WHERE product_id=$1 LIMIT 1',[id])).rowCount)throw fail(400,'Cadastre uma variante antes de publicar.');
          status='published';
        }
        if(!status)throw fail(409,'Situação do produto mudou. Atualize antes de tentar novamente.');
        await c.query('UPDATE dupe_products SET status=$2,version=version+1,updated_at=now() WHERE id=$1',[id,status]);
      }
    }
    const names={create:'Produto criado (rascunho)',update:'Produto editado',photo:'Foto do produto atualizada',publish:'Produto publicado',unpublish:'Produto retirado',archive:'Produto arquivado',restore:'Produto restaurado (rascunho)'};
    await c.query('INSERT INTO dupe_audit(actor,action,target) VALUES($1,$2,$3)',[u.email,names[b.action],String(id)]);await c.query('COMMIT');return res.json({ok:true,id:Number(id)});
  }catch(e){if(c)await c.query('ROLLBACK').catch(()=>{});if(e.status)return res.status(e.status).json({error:e.message});console.error('Catalog operation failed',e.code||'internal');return res.status(e.code==='23505'?409:500).json({error:e.code==='23505'?'Variante já cadastrada.':'Não foi possível concluir a operação.'});}finally{c?.release();}
};
