const {authorized}=require('../lib/agenda-auth');
// Private read-only bridge. Never expose the Notion token to browser code.
const crypto = require('node:crypto');
module.exports = async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store');
  if(req.method !== 'GET') return res.status(405).json({error:'Method not allowed'});
  const token=process.env.NOTION_TOKEN, key=process.env.ENJAZ_ACCESS_KEY;
  if(!token || !key || key.length<24) return res.status(503).json({error:'Study connection not configured'});
  const supplied=String(req.headers.authorization||'');
  const digest=s=>crypto.createHash('sha256').update(s).digest();
  if(!authorized(req,key)) return res.status(401).json({error:'Access denied'});
  try {
    const tasks=[]; let cursor; let pages=0;
    const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Riyadh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    do {
      const response=await fetch('https://api.notion.com/v1/data_sources/408cbfe8-7809-806c-b697-000b5524ce14/query',{method:'POST',headers:{Authorization:'Bearer '+token,'Notion-Version':'2025-09-03','Content-Type':'application/json'},body:JSON.stringify({page_size:100,...(cursor?{start_cursor:cursor}:{})})});
      if(!response.ok) throw Error('Notion request failed');
      const data=await response.json();
      for(const row of data.results||[]){
        const p=row.properties||{};
        const str=n=>p[n]?.formula?.string||'';
        const rich=(n,type)=>(p[n]?.[type]||[]).map(x=>x.plain_text||'').join('');
        const review=str('Revision Status');
        const course=(p.Course?.multi_select||[]).map(c=>c.name).join(', ');
        const lecture=rich('Lecture','title');
        const topic=rich('Topic','rich_text').replace(/<br\s*\/?>/gi,' ').trim();
        const title=topic||('Lecture '+lecture).trim();
        const base={id:row.id,title,lecture,course,url:row.url};
        const start=p['Start Date']?.date?.start?.slice(0,10);
        const due=p['Due Date']?.date?.start?.slice(0,10);
        if(str('Active Course')==='Active' && !p.Completed?.checkbox && start && start<=today) tasks.push({...base,kind:'study',overdue:!!due&&due<today});
        if(['Due Today','Overdue'].includes(review) && str('Review Queue')==='Selected' && !(p.Course?.multi_select||[]).some(c=>['Makeup','Medical Supplies','Soft Skills'].includes(c.name))) tasks.push({...base,kind:'review',overdue:review==='Overdue',nextReview:p['Next Review']?.formula?.date?.start||null});
      }
      cursor=data.has_more?data.next_cursor:null;
      if(++pages>=20 && cursor) throw Error('Pagination limit');
    }while(cursor);
    tasks.sort((a,b)=>a.kind.localeCompare(b.kind)||(a.kind==='review'?String(a.nextReview||'').localeCompare(String(b.nextReview||'')):a.course.localeCompare(b.course)||a.lecture.localeCompare(b.lecture,undefined,{numeric:true})));
    return res.status(200).json({date:today,tasks});
  }catch(e){return res.status(502).json({error:'Unable to load study tasks'});}
};
