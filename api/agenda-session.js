const {authorized,setSession,clearSession}=require('../lib/agenda-auth');
module.exports=(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');
 const key=process.env.ENJAZ_ACCESS_KEY;
 if(req.method==='DELETE'){clearSession(res);return res.status(200).json({connected:false})}
 if(!['GET','POST'].includes(req.method))return res.status(405).end();
 if(!authorized(req,key))return res.status(401).json({connected:false});
 if(req.method==='POST')setSession(res,key);
 return res.status(200).json({connected:true});
};