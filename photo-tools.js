/* Camera/gallery photo normalization. No camera stream or image leaves this site. */
window.dupeCompressPhoto=function(file){
  return new Promise((resolve,reject)=>{
    if(!file||!/^(image\/jpeg|image\/png|image\/webp|image\/heic|image\/heif|image\/heic-sequence|image\/heif-sequence)$/i.test(file.type||({'jpg':'image/jpeg','jpeg':'image/jpeg','png':'image/png','webp':'image/webp','heic':'image/heic','heif':'image/heif'}[String(file.name||'').split('.').pop().toLowerCase()]||''))||file.size>20*1024*1024)return reject(Error('Escolha uma foto JPG, PNG, WebP ou HEIC de até 20 MB.'));
    const src=URL.createObjectURL(file),img=new Image();
    img.onload=()=>{
      try{
        if(!img.naturalWidth||!img.naturalHeight)throw Error('Foto inválida.');
        const ratio=Math.min(1,1200/Math.max(img.naturalWidth,img.naturalHeight)),canvas=document.createElement('canvas');
        canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio));canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));
        const ctx=canvas.getContext('2d');if(!ctx)throw Error('Não foi possível processar a imagem.');
        ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
        let uri=canvas.toDataURL('image/jpeg',.85);
        for(let quality=.75;uri.length>1350000&&quality>=.4;quality-=.1)uri=canvas.toDataURL('image/jpeg',quality);
        if(!uri.startsWith('data:image/jpeg;base64,')||uri.length>1350000)throw Error('Foto muito grande. Escolha uma menor.');
        resolve({uri,image:{type:'image/jpeg',data:uri.split(',')[1]}});
      }catch(err){reject(err)}finally{URL.revokeObjectURL(src)}
    };
    img.onerror=()=>{URL.revokeObjectURL(src);reject(Error('Não foi possível abrir esta foto. No iPhone, tente tirar outra foto ou selecionar JPG.'))};
    img.src=src;
  });
};