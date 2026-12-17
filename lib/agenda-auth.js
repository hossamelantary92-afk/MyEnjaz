const crypto=require('node:crypto');
const digest=s=>crypto.createHash('sha256').update(s).digest();
const equal=(a,b)=>crypto.timingSafeEqual(digest(a),digest(b));
const cookieName='enjaz_agenda';
const signature=(key,expiry)=>crypto.createHmac('sha256',key).update('agenda:'+expiry).digest('hex');
function authorized(req,key){
 if(!key||key.length<24)return false;
 if(equal(String(req.headers.authorization||''),'Bearer '+key))return true;
 const raw=String(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1)||'';
 const [expiry,sig]=raw.split('.');
 return /^\d+$/.test(expiry||'')&&Number(expiry)>Date.now()&&equal(sig||'',signature(key,expiry));
}
function setSession(res,key){const expiry=Date.now()+30*86400000;res.setHeader('Set-Cookie',cookieName+'='+expiry+'.'+signature(key,expiry)+'; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=2592000');}
function clearSession(res){res.setHeader('Set-Cookie',cookieName+'=; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=0');}
module.exports={authorized,setSession,clearSession};
