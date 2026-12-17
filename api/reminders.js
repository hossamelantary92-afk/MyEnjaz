const authorize=require('../lib/agenda-auth');
module.exports=async function(req,res){
 res.setHeader('Cache-Control','private, no-store');
 if(req.method!=='GET')return res.status(405).json({error:'Method not allowed'});
 const key=process.env.ENJAZ_ACCESS_KEY,secret=process.env.ENJAZ_MI3AD_SECRET;
 if(!secret||secret.length<24)return res.status(503).json({error:'Reminders connection not configured'});
 if(!await authorize(req))return res.status(401).json({error:'Access denied'});
 try{
 const r=await fetch('https://mi3ad.vercel.app/api/enjaz',{headers:{Authorization:'Bearer '+secret},redirect:'error'});
 if(!r.ok)return res.status(r.status===503?503:502).json({error:'Reminder source unavailable'});
 const data=await r.json();if(!Array.isArray(data.tasks))throw Error('Invalid response');
 return res.status(200).json({tasks:data.tasks});
 }catch{return res.status(502).json({error:'Unable to load reminders'})}
};
