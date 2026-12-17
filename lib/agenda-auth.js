const crypto=require('node:crypto');
module.exports=async function authorize(req){
 const supplied=String(req.headers.authorization||'');
 const key=process.env.ENJAZ_ACCESS_KEY;
 const hash=s=>crypto.createHash('sha256').update(s).digest();
 if(key&&key.length>=24&&crypto.timingSafeEqual(hash(supplied),hash('Bearer '+key)))return true;
 const token=supplied.startsWith('Firebase ')?supplied.slice(9):'';
 const email=process.env.ENJAZ_OWNER_EMAIL;
 if(!token||!email)return false;
 try{
 const r=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=AIzaSyBjeP3qHAsVy79LsnVDt6NsIeDG5XIPRic',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:token}),signal:AbortSignal.timeout(8000)});
 if(!r.ok)return false;const data=await r.json();const u=data.users?.[0];
 return !!u&&!u.disabled&&u.emailVerified===true&&u.email?.toLowerCase()===email.toLowerCase();
 }catch{return false}
};
