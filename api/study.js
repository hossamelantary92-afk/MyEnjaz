// Private read-only bridge. Never expose the Notion token to browser code.
const authorize=require('../lib/agenda-auth');
module.exports = async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store');
  if(req.method !== 'GET') return res.status(405).json({error:'Method not allowed'});
  const token=process.env.NOTION_TOKEN, key=process.env.ENJAZ_ACCESS_KEY;
  if(!token) return res.status(503).json({error:'Study connection not configured'});
  if(!await authorize(req)) return res.status(401).json({error:'Access denied'});
  try {
    const tasks=[]; let cursor; let pages=0;
    const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Riyadh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    // Resolve active course IDs directly rather than relying on relation formulas.
    const activeIds=new Set(), activeNames=new Set();let statsCursor,statsPages=0;
    do{
      const response=await fetch('https://api.notion.com/v1/data_sources/408cbfe8-7809-809e-9cc8-000b8901f9b4/query',{method:'POST',headers:{Authorization:'Bearer '+token,'Notion-Version':'2025-09-03','Content-Type':'application/json'},body:JSON.stringify({page_size:100,filter:{property:'Active Course',checkbox:{equals:true}},...(statsCursor?{start_cursor:statsCursor}:{})})});
      if(!response.ok){const code='STATS_HTTP_'+response.status;console.warn('Agenda study',code);return res.status(502).json({error:'Academy Stats access failed',code});}
      const data=await response.json();
      for(const row of data.results||[]){if(row.properties?.['Active Course']?.checkbox!==true)continue;activeIds.add(row.id.replace(/-/g,''));const name=(row.properties?.Course?.title||[]).map(x=>x.plain_text||'').join('').trim();if(name&&name!=='Overall Progress')activeNames.add(name);}
      statsCursor=data.has_more?data.next_cursor:null;if(++statsPages>=20&&statsCursor)throw Error('Stats pagination limit');
    }while(statsCursor);
    let useFilter=true;
    do {
      const response=await fetch('https://api.notion.com/v1/data_sources/408cbfe8-7809-806c-b697-000b5524ce14/query',{method:'POST',headers:{Authorization:'Bearer '+token,'Notion-Version':'2025-09-03','Content-Type':'application/json'},body:JSON.stringify({page_size:100,...(useFilter?{filter:{or:[{and:[{property:'Completed',checkbox:{equals:false}},{property:'Start Date',date:{on_or_before:today}}]},{property:'Revision Status',formula:{string:{equals:'Due Today'}}},{property:'Revision Status',formula:{string:{equals:'Overdue'}}}]}}:{}),...(cursor?{start_cursor:cursor}:{})})});
      if(response.status===400&&useFilter&&!cursor){useFilter=false;continue;}if(!response.ok){const code='LECTURES_HTTP_'+response.status;console.warn('Agenda study',code);return res.status(502).json({error:'Lecture Tracker access failed',code});}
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
        const active=(p['Academy Stats']?.relation||[]).some(x=>activeIds.has(x.id.replace(/-/g,'')))||(p.Course?.multi_select||[]).some(c=>activeNames.has(c.name));
        if(active && !p.Completed?.checkbox && start && start<=today) tasks.push({...base,kind:'study',overdue:!!due&&due<today});
        if(['Due Today','Overdue'].includes(review) && str('Review Queue')==='Selected' && !(p.Course?.multi_select||[]).some(c=>['Makeup','Medical Supplies','Soft Skills'].includes(c.name))) tasks.push({...base,kind:'review',overdue:review==='Overdue',nextReview:p['Next Review']?.formula?.date?.start||null});
      }
      cursor=data.has_more?data.next_cursor:null;
      if(++pages>=20 && cursor) throw Error('Pagination limit');
    }while(cursor||(!useFilter&&pages===0));
    tasks.sort((a,b)=>a.kind.localeCompare(b.kind)||(a.kind==='review'?String(a.nextReview||'').localeCompare(String(b.nextReview||'')):a.course.localeCompare(b.course)||a.lecture.localeCompare(b.lecture,undefined,{numeric:true})));
    return res.status(200).json({date:today,tasks});
  }catch(e){console.warn('Agenda study STUDY_READ_FAILED');return res.status(502).json({error:'Unable to load study tasks',code:'STUDY_READ_FAILED'});}
};
