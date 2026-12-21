// Private read-only bridge. Never expose the Notion token to browser code.
const authorize=require('../lib/agenda-auth');
const overallProgressId='408cbfe8780980feae76f0da8c77cfdb';
const reviewExclusions=new Set(['Makeup','Medical Supplies','Soft Skills']);
const riyadhDay=new Intl.DateTimeFormat('en-CA',{
  timeZone:'Asia/Riyadh',year:'numeric',month:'2-digit',day:'2-digit'
});

function reviewDay(value) {
  if(!value) return null;
  return value.length===10?value:riyadhDay.format(new Date(value));
}

function nextReviewDay(completed, endDate, lastReviewed, stage) {
  if(!completed || (lastReviewed && stage>=3)) return null;
  const base=lastReviewed||endDate;
  if(!base) return null;
  const date=new Date(base+'T00:00:00Z');
  const interval=lastReviewed?({1:7,2:30}[stage]||1):1;
  date.setUTCDate(date.getUTCDate()+interval);
  return date.toISOString().slice(0,10);
}
module.exports = async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store');
  if(req.method !== 'GET') return res.status(405).json({error:'Method not allowed'});
  const token=process.env.NOTION_TOKEN;
  if(!token) return res.status(503).json({error:'Study connection not configured'});
  if(!await authorize(req)) return res.status(401).json({error:'Access denied'});
  try {
    const tasks=[], reviews=[], reviewedCourses=[], dueCourses=[];
    const today=riyadhDay.format(new Date());
    let cursor;
    let pages=0;
    // Resolve active course IDs directly rather than relying on relation formulas.
    const activeIds=new Set(), activeNames=new Set();let statsCursor,statsPages=0;
    do{
      const response=await fetch('https://api.notion.com/v1/data_sources/408cbfe8-7809-809e-9cc8-000b8901f9b4/query',{method:'POST',headers:{Authorization:'Bearer '+token,'Notion-Version':'2025-09-03','Content-Type':'application/json'},body:JSON.stringify({page_size:100,filter:{property:'Active Course',checkbox:{equals:true}},...(statsCursor?{start_cursor:statsCursor}:{})})});
      if(!response.ok){const code='STATS_HTTP_'+response.status;console.warn('Agenda study',code);return res.status(502).json({error:'Academy Stats access failed',code});}
      const data=await response.json();
      for(const row of data.results||[]){if(row.properties?.['Active Course']?.checkbox!==true)continue;activeIds.add(row.id.replace(/-/g,''));const name=(row.properties?.Course?.title||[]).map(x=>x.plain_text||'').join('').trim();if(name&&name!=='Overall Progress')activeNames.add(name);}
      statsCursor=data.has_more?data.next_cursor:null;if(++statsPages>=20&&statsCursor)throw Error('Stats pagination limit');
    }while(statsCursor);
    // Read the tracker dates to match the agenda's Riyadh day even when Notion's
    // time-dependent formulas have yet to update. Include completed review cycles
    // so a course already reviewed today continues to own today's review slot.
    const filter={or:[
      {property:'Completed',checkbox:{equals:true}},
      {property:'Last Reviewed',date:{is_not_empty:true}},
      {and:[
        {property:'Completed',checkbox:{equals:false}},
        {property:'Start Date',date:{on_or_before:today}}
      ]}
    ]};
    do {
      const response=await fetch('https://api.notion.com/v1/data_sources/408cbfe8-7809-806c-b697-000b5524ce14/query',{
        method:'POST',
        headers:{Authorization:'Bearer '+token,'Notion-Version':'2025-09-03','Content-Type':'application/json'},
        body:JSON.stringify({page_size:100,filter,...(cursor?{start_cursor:cursor}:{})})
      });
      if(!response.ok){const code='LECTURES_HTTP_'+response.status;console.warn('Agenda study',code);return res.status(502).json({error:'Lecture Tracker access failed',code});}
      const data=await response.json();
      for(const row of data.results||[]){
        const p=row.properties||{};
        const rich=(n,type)=>(p[n]?.[type]||[]).map(x=>x.plain_text||'').join('');
        const courseNames=(p.Course?.multi_select||[]).map(c=>c.name);
        const course=courseNames.join(', ');
        const [primaryCourse]=courseNames;
        const statsIds=(p['Academy Stats']?.relation||[]).map(x=>x.id.replace(/-/g,''));
        const completed=p.Completed?.checkbox===true;
        const lecture=rich('Lecture','title');
        const topic=rich('Topic','rich_text').replace(/<br\s*\/?>|\s+/gi,' ').trim();
        const title=topic||('Lecture '+lecture).trim();
        const base={id:row.id,title,lecture,course,url:row.url};
        const start=p['Start Date']?.date?.start?.slice(0,10);
        const due=p['Due Date']?.date?.start?.slice(0,10);
        const active=statsIds.some(id=>activeIds.has(id))||courseNames.some(name=>activeNames.has(name));
        if(active && !completed && start && start<=today) tasks.push({...base,kind:'study',overdue:!!due&&due<today});

        if(!primaryCourse || courseNames.some(name=>reviewExclusions.has(name))) continue;
        const lastReviewed=reviewDay(p['Last Reviewed']?.date?.start);
        const endDate=reviewDay(p['End Date']?.date?.start);
        const nextReview=nextReviewDay(completed,endDate,lastReviewed,p['Revision Stage']?.number);
        const isDue=nextReview && nextReview<=today;
        if(statsIds.includes(overallProgressId)) {
          if(lastReviewed===today) reviewedCourses.push(primaryCourse);
          if(isDue) dueCourses.push(nextReview+'|'+primaryCourse);
        }
        if(isDue) reviews.push({courseNames,task:{...base,kind:'review',overdue:nextReview<today,nextReview}});
      }
      cursor=data.has_more?data.next_cursor:null;
      if(++pages>=20 && cursor) throw Error('Pagination limit');
    }while(cursor);

    // Match Notion's Review Queue: today's reviewed course takes precedence;
    // otherwise reserve the slot for the earliest due course.
    const selectedCourse=reviewedCourses.sort()[0]||dueCourses.sort()[0]?.split('|').pop();
    for(const {courseNames,task} of reviews){
      if(courseNames.includes(selectedCourse)) tasks.push(task);
    }
    tasks.sort((a,b)=>a.kind.localeCompare(b.kind)||(a.kind==='review'?String(a.nextReview||'').localeCompare(String(b.nextReview||'')):a.course.localeCompare(b.course)||a.lecture.localeCompare(b.lecture,undefined,{numeric:true})));
    return res.status(200).json({date:today,tasks});
  }catch(e){console.warn('Agenda study STUDY_READ_FAILED');return res.status(502).json({error:'Unable to load study tasks',code:'STUDY_READ_FAILED'});}
};
