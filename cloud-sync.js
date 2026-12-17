// MyEnjaz cloud sync: revision-checked personal snapshots; local data remains authoritative offline.
const keys=['productivityDashData','productivityDashPomoStats','productivityDashDailyPlan','productivityDashPomoConfig','productivityDashPomoBackground','productivityDashLearningLog','productivityDashFocusSessions','enjaz.dailyReviews.v1','enjaz-agenda-sources'];
const ownerKey='enjaz.cloud.owner.v1',baseKey='enjaz.cloud.base.v1',backupKey='enjaz.cloud.backup.v1';
const el=id=>document.getElementById(id), dialog=el('cloud-account-dialog');
const snapshot=()=>JSON.stringify(Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)])));
const readBase=()=>{try{return JSON.parse(localStorage.getItem(baseKey)||'null')}catch{return null}};
const writeBase=(uid,rev,payload)=>localStorage.setItem(baseKey,JSON.stringify({uid,rev,payload}));
const valid=p=>{try{const o=JSON.parse(p);return !!o&&keys.every(k=>Object.hasOwn(o,k)&&(o[k]===null||typeof o[k]==='string'))}catch{return false}};
let auth,db,F,A,user=null,busy=false,conflict=false,remoteUnsubscribe=null, queued=false, conflictCopy=null, lastAttempt=0, reconnecting=false, retryTimer=null, retryDelay=1500, localTimer=null, externalChange=false;
let accountDataReady=false;
function setAccountDataReady(value){accountDataReady=!!value;document.documentElement.dataset.accountDataReady=String(accountDataReady);window.dispatchEvent(new Event('enjaz:account-data-ready'))}
window.enjazCanEdit=()=>!!user&&accountDataReady&&!conflict;
setAccountDataReady(false);
const pendingKey='enjaz.cloud.pending.v1';
function readPending(){try{return JSON.parse(localStorage.getItem(pendingKey)||'null')}catch{return null}}
function markPending(){try{localStorage.setItem(pendingKey,JSON.stringify({uid:user?.uid||localStorage.getItem(ownerKey),payload:snapshot()}))}catch{}}
function clearPending(uid,payload){const p=readPending();if(p?.uid===uid&&p.payload===payload)localStorage.removeItem(pendingKey)}
function scheduleLocalSync(){markPending();clearTimeout(localTimer);localTimer=null;requestSync()}
function resumePage(){if(user&&!conflict)retryDelay=1500;if(externalChange&&!document.hidden){location.reload();return}requestSync()}
window.addEventListener('enjaz:local-save',scheduleLocalSync);
window.addEventListener('pagehide',()=>{if(user&&!conflict&&snapshot()!==readBase()?.payload)requestSync()});
window.addEventListener('storage',e=>{if(e.storageArea===localStorage&&(keys.includes(e.key)||e.key===null)){externalChange=true;if(!document.hidden){clearTimeout(localTimer);localTimer=setTimeout(()=>location.reload(),250)}}});
function retrySync(){clearTimeout(retryTimer);if(!user||!navigator.onLine||conflict)return;retryTimer=setTimeout(()=>{retryTimer=null;requestSync()},retryDelay);retryDelay=Math.min(retryDelay*2,15000)}
function reconnect(){if(!user||!navigator.onLine)return;status('Reconnecting…');retryDelay=1500;requestSync();retrySync();F.enableNetwork(db).then(requestSync).catch(()=>retrySync())}

// Normalize only JSON representation; never discard unknown fields or personal settings.
function canonical(v){if(Array.isArray(v))return v.map(canonical);if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));return v}
function normalizedData(raw){const d=JSON.parse(raw||'{}');if(d.habitSchema===3&&Array.isArray(d.habitConfig)){d.habits=d.habitConfig.map(h=>({...h,...(d.habitProgress?.[h.id]||{values:{},completedDates:[]})}));}delete d.habitSchema;delete d.habitConfig;delete d.habitProgress;return d}
function equivalent(a,b){try{const l=JSON.parse(a),r=JSON.parse(b);return keys.every(k=>{if(l[k]===r[k])return true;if(l[k]===null||r[k]===null)return false;try{return JSON.stringify(canonical(k==='productivityDashData'?normalizedData(l[k]):JSON.parse(l[k])))===JSON.stringify(canonical(k==='productivityDashData'?normalizedData(r[k]):JSON.parse(r[k])))}catch{return false}})}catch{return false}}
function pristine(payload){try{if(!valid(payload))return false;const o=JSON.parse(payload);const empty=(v)=>Array.isArray(v)&&v.length===0;const only=(v,names)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>names.includes(k));for(const k of keys){const raw=o[k];if(raw===null)continue;if(k==='productivityDashPomoBackground'){if(raw!=='')return false;continue}const v=JSON.parse(raw);switch(k){case 'productivityDashData':if(!only(v,['todos','habits','courses'])||!Object.values(v).every(empty))return false;break;case 'productivityDashPomoStats':if(!only(v,['totalFocusMinutes','sessions','daily'])||Number(v.totalFocusMinutes||0)!==0||Number(v.sessions||0)!==0||(v.daily!=null&&(!only(v.daily,[])||Object.keys(v.daily).length)))return false;break;case 'productivityDashDailyPlan':if(!only(v,['date','items'])||!empty(v.items||[]))return false;break;case 'productivityDashPomoConfig':if(!only(v,['work','short','long','maxCycles'])||Object.entries(v).some(([k,x])=>x!==({work:25,short:5,long:15,maxCycles:4})[k]))return false;break;case 'productivityDashLearningLog':case 'productivityDashFocusSessions':if(!empty(v))return false;break;case 'enjaz.dailyReviews.v1':if(!only(v,[]))return false;break;case 'enjaz-agenda-sources':if(!only(v,['study','reminders','hideEmpty'])||Object.values(v).some(x=>x!==true))return false;break;default:return false;}}return true}catch{return false}}
const counts=p=>{try{const o=JSON.parse(p),d=JSON.parse(o.productivityDashData||'{}');return [d.todos,d.habits,d.courses].map(a=>Array.isArray(a)?a.length:0).join(' tasks · ').replace(/ tasks · (\d+) tasks · /,' tasks · $1 habits · ')+' courses'}catch{return 'Records unavailable'}};
const describe=(payload,date)=>counts(payload)+'\n'+(date?'Updated '+new Date(date).toLocaleString():'Last edit time unknown');
function mergeCopies(local,remote,base=null){try{const l=JSON.parse(local),r=JSON.parse(remote),b=base?JSON.parse(base):null,out={};for(const k of keys){if(l[k]===r[k]){out[k]=l[k];continue}if(b&&l[k]===b[k]){out[k]=r[k];continue}if(b&&r[k]===b[k]){out[k]=l[k];continue}if(k==='productivityDashData'){const a=JSON.parse(l[k]||'{}'),c=JSON.parse(r[k]||'{}'),old=b?JSON.parse(b[k]||'{}'):null;const combined={};for(const name of ['todos','habits','courses']){const x=a[name]||[],y=c[name]||[],z=old?.[name]||[];if(![x,y,z].every(v=>Array.isArray(v)&&v.every(t=>t&&t.id!=null)&&new Set(v.map(t=>String(t.id))).size===v.length))return null;const xm=new Map(x.map(t=>[String(t.id),t])),ym=new Map(y.map(t=>[String(t.id),t])),zm=new Map(z.map(t=>[String(t.id),t]));const eq=(p,q)=>JSON.stringify(p)===JSON.stringify(q);combined[name]=[];for(const id of new Set([...xm.keys(),...ym.keys(),...zm.keys()])){const p=xm.get(id),q=ym.get(id),v=zm.get(id);let keep;if(eq(p,q))keep=p;else if(old&&eq(p,v))keep=q;else if(old&&eq(q,v))keep=p;else if(!old&&(!p||!q))keep=p||q;else return null;if(keep)combined[name].push(keep)}}if([...Object.keys(a),...Object.keys(c)].some(n=>!['todos','habits','courses'].includes(n)))return null;out[k]=JSON.stringify(combined);continue}if(!b&&(l[k]===null||r[k]===null)){out[k]=l[k]??r[k];continue}return null}return JSON.stringify(out)}catch{return null}}
function showConflict(remote,local){const base=readBase();conflictCopy={rev:remote?.revision,payload:remote?.payload,local};el('cloud-merge').hidden=!mergeCopies(local,remote?.payload,base?.uid===user?.uid?base.payload:null);el('cloud-local-summary').textContent=describe(local,null);el('cloud-remote-summary').textContent=describe(remote?.payload,remote?.updatedAt?.toMillis?.());}
// Read-only recovery inspection. No cloud or local records are replaced.
const recovery=document.createElement('div');recovery.className='workspace-form';
const recoveryButton=document.createElement('button');recoveryButton.type='button';recoveryButton.className='workspace-button';recoveryButton.textContent='Data Recovery';
const recoveryList=document.createElement('div');recoveryList.hidden=true;recoveryList.className='workspace-form';
recovery.append(recoveryButton,recoveryList);el('cloud-signed-in').append(recovery);recovery.classList.add('cloud-recovery');
function recoveryRow(label,payload){
 const row=document.createElement('div');const title=document.createElement('strong');title.textContent=label;row.append(title);
 const p=document.createElement('p');p.textContent=payload&&valid(payload)?counts(payload):'No readable copy';row.append(p);
 if(payload&&valid(payload)){const b=document.createElement('button');b.type='button';b.className='workspace-button';b.textContent='Export backup';b.onclick=()=>{const url=URL.createObjectURL(new Blob([payload],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='enjaz-backup-'+label.toLowerCase().replace(/[^a-z]+/g,'-')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};row.append(b)}
 recoveryList.append(row);
}
recoveryButton.onclick=async()=>{recoveryList.hidden=false;recoveryList.replaceChildren();recoveryRow('Current device',snapshot());recoveryRow('Local backup',localStorage.getItem(backupKey));recoveryRow('Last synced copy',readBase()?.payload);
 if(!user){const p=document.createElement('p');p.textContent='Sign in to inspect cloud copies.';recoveryList.append(p);return}
 const uid=user.uid;for(const [id,label] of [['state','Current cloud'],['previous','Previous cloud']]){try{const d=await F.getDocFromServer(F.doc(db,'users',uid,'sync',id));if(user?.uid!==uid)return;recoveryRow(label,d.exists()?d.data().payload:null)}catch(e){const p=document.createElement('p');p.textContent=label+': '+(e.code||'Unavailable');recoveryList.append(p)}}
};
function requestSync(){if(busy){queued=true;return}sync()}


let closeAfterLogin=false, closeTimer=null;
const status=(s)=>{clearTimeout(closeTimer);if(s==='Synced'&&closeAfterLogin&&dialog.open&&user?.emailVerified){closeTimer=setTimeout(()=>{if(closeAfterLogin&&dialog.open&&!conflict&&el('cloud-message').textContent==='Synced'){closeAfterLogin=false;dialog.close()}},650)}el('cloud-message').textContent=s;el('cloud-message').dataset.quiet=String(s==='Local mode');el('cloud-message').dataset.state=s==='Synced'?'ok':s.startsWith('Offline')?'offline':s.startsWith('Different')||s.startsWith('Cloud has')?'conflict':'neutral';el('cloud-account-btn').title=s;el('cloud-account-btn').setAttribute('aria-label','Account: '+s);el('cloud-account-btn').dataset.syncState=el('cloud-message').dataset.state};
function verificationView(){const verified=!!user?.emailVerified;el('cloud-verify-state').textContent=verified?'Email verified':'Verify email to connect Daily Agenda';el('cloud-verify-state').dataset.verified=String(verified);el('cloud-verify-actions').hidden=verified;}
let checkingEmail=false,lastEmailCheck=0;
async function checkEmail(force=false){const u=auth?.currentUser;if(!u||checkingEmail||!navigator.onLine||(!force&&(u.emailVerified||Date.now()-lastEmailCheck<5000)))return;checkingEmail=true;lastEmailCheck=Date.now();try{const was=u.emailVerified;await A.reload(u);if(auth.currentUser?.uid!==u.uid)return;user=auth.currentUser;verificationView();if(u.emailVerified){if(force||!was){await u.getIdToken(true);window.dispatchEvent(new Event('enjaz:agenda-auth'))}el('cloud-verify-note').textContent='Email verified. Daily Agenda is reconnecting.'}else if(force)el('cloud-verify-note').textContent='Not verified yet. Open the link in your email.'}catch{if(force)el('cloud-verify-note').textContent='Could not check verification. Try again.'}finally{checkingEmail=false}}
function view(){dialog.dataset.auth=user?'signed-in':'login';el('cloud-title').textContent=user?'Cloud Sync':'Sign in';if(!user){recoveryList.hidden=true;recoveryList.replaceChildren();}if(!user||conflict)setAccountDataReady(false);el('cloud-login-form').hidden=!!user;el('cloud-signed-in').hidden=!user;el('cloud-email-display').textContent=user?.email||'';el('cloud-conflict').hidden=!conflict;verificationView()}
el('cloud-account-btn').addEventListener('click',()=>{closeAfterLogin=!user;dialog.showModal();checkEmail()});
dialog.addEventListener('close',()=>{closeAfterLogin=false;clearTimeout(closeTimer)});
el('cloud-close').addEventListener('click',()=>dialog.close());
dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close()}});
function applyRemote(payload,rev,uid){if(!valid(payload))throw Error('Invalid cloud snapshot');const previous=snapshot();if(previous!==payload)localStorage.setItem(backupKey,previous);const o=JSON.parse(payload);try{for(const k of keys){if(o[k]===null)localStorage.removeItem(k);else localStorage.setItem(k,o[k])}writeBase(uid,rev,payload);localStorage.removeItem(pendingKey)}catch(e){const old=JSON.parse(previous);for(const k of keys){if(old[k]===null)localStorage.removeItem(k);else localStorage.setItem(k,old[k])}throw e}location.reload()}
async function sync(mode='auto'){
 if(!user||!navigator.onLine||externalChange)return;if(busy){if(mode==='auto')queued=true;return;}
 if(conflict&&mode==='auto')return;
 busy=true;lastAttempt=Date.now();const uid=user.uid,ref=F.doc(db,'users',uid,'sync','state');
 try{
 const local=snapshot(),base=readBase();
 const result=await F.runTransaction(db,async tx=>{
 const doc=await tx.get(ref),remote=doc.exists()?doc.data():null;
 if(auth.currentUser?.uid!==uid)throw Error('Account changed');if(snapshot()!==local)throw Error('Local data changed; retrying');
 if(remote&&(!valid(remote.payload)||!Number.isSafeInteger(remote.revision)))throw Error('Invalid cloud snapshot');
 const rev=remote?.revision||0;
 if(mode!=='auto'&&(!conflictCopy||conflictCopy.rev!==remote?.revision||conflictCopy.payload!==remote?.payload||conflictCopy.local!==local))return {action:'conflict',remote};
 if(mode==='merge'){const merged=mergeCopies(local,remote?.payload,base?.uid===uid?base.payload:null);if(!merged)return {action:'conflict',remote};if(new TextEncoder().encode(merged).length>800000)throw Error('Snapshot too large');localStorage.setItem(backupKey,local);tx.set(F.doc(db,'users',uid,'sync','previous'),remote);tx.set(ref,{payload:merged,revision:rev+1,updatedAt:F.serverTimestamp()});return {action:'pull',rev:rev+1,payload:merged}}
 if(mode==='cloud'){if(!remote)throw Error('No cloud copy');return {action:'pull',rev,payload:remote.payload}}
 if(remote?.payload===local)return {action:'same',rev,payload:local};
 if(mode==='auto'&&remote&&equivalent(local,remote.payload))return {action:'pull',rev,payload:remote.payload};
 if(mode==='auto'&&remote&&base?.uid===uid&&equivalent(local,base.payload))return {action:'pull',rev,payload:remote.payload};
 if(mode!=='device'&&remote){
 if(!base||base.uid!==uid){if(mode==='auto'&&pristine(local)&&readPending()?.payload!==local)return {action:'pull',rev,payload:remote.payload};return {action:'conflict',remote}}
 if(rev!==base.rev){if(local===base.payload)return {action:'remote',remote};return {action:'conflict',remote}}
 }
 if(mode==='device'&&remote){tx.set(F.doc(db,'users',uid,'sync','previous'),remote)}
 if(!remote||mode==='device'||local!==base?.payload){if(new TextEncoder().encode(local).length>800000)throw Error('Snapshot too large');tx.set(ref,{payload:local,revision:rev+1,updatedAt:F.serverTimestamp()});return {action:'same',rev:rev+1,payload:local}}
 return {action:'same',rev,payload:local};
 });
 if(auth.currentUser?.uid!==uid)return;
 if(result.action==='remote'&&snapshot()===local&&local===base?.payload){const latest=await F.getDocFromServer(ref);if(auth.currentUser?.uid!==uid)return;if(latest.exists()&&snapshot()===local){const data=latest.data();if(valid(data.payload)&&Number.isSafeInteger(data.revision)){applyRemote(data.payload,data.revision,uid);return}}}
 if(result.action==='conflict'||result.action==='remote'){conflict=true;showConflict(result.remote,snapshot());status(result.action==='remote'?'Cloud has newer data. Choose Use cloud copy.':'Different data found. Choose which copy to keep.');view();return}
 if(result.action==='pull'){if(snapshot()!==local)throw Error('Local data changed; try again');applyRemote(result.payload,result.rev,uid);return}
 writeBase(uid,result.rev,result.payload);clearPending(uid,result.payload);clearTimeout(retryTimer);retryTimer=null;retryDelay=1500;conflict=false;conflictCopy=null;setAccountDataReady(true);status(snapshot()===result.payload?'Synced':'Local changes pending');view();
 }catch(e){status('Not synced: '+(e.code||e.message||'Connection error'));retrySync()}
 finally{busy=false;if(queued){queued=false;queueMicrotask(requestSync)}}
}
el('cloud-verify-send').addEventListener('click',async()=>{const u=auth?.currentUser;if(!u||u.emailVerified)return;const b=el('cloud-verify-send');b.disabled=true;try{await A.sendEmailVerification(u);el('cloud-verify-note').textContent='Verification email sent. Open the link, then tap I verified.'}catch(e){el('cloud-verify-note').textContent=e.code==='auth/too-many-requests'?'Too many requests. Try later.':'Could not send verification email. Try again.'}finally{b.disabled=false}});
el('cloud-verify-check').addEventListener('click',()=>checkEmail(true));
el('cloud-sync-now').addEventListener('click',()=>requestSync());
el('cloud-merge').addEventListener('click',()=>{if(confirm('Merge non-conflicting records from both copies? Both originals will be backed up.'))sync('merge')});
el('cloud-use-device').addEventListener('click',()=>{if(confirm('Replace the cloud copy with this device? Previous cloud copy will be backed up.'))sync('device')});
el('cloud-use-remote').addEventListener('click',()=>{if(confirm('Load cloud data? This device copy will be backed up and the page will reload.'))sync('cloud')});
el('cloud-sign-out').addEventListener('click',async()=>{try{await A.signOut(auth)}catch(e){status(e.code||e.message)}});
el('cloud-login-form').addEventListener('submit',async e=>{e.preventDefault();if(!auth){status('Cloud service is not ready');return}try{closeAfterLogin=true;status('Signing in…');await A.signInWithEmailAndPassword(auth,el('cloud-email').value.trim(),el('cloud-password').value);el('cloud-password').value=''}catch(e){closeAfterLogin=false;status(e.code||e.message)}});
async function init(){
 try{
 const url='https://www.gstatic.com/firebasejs/13.5.1/';
 const firestorePromise=import(url+'firebase-firestore.js');firestorePromise.catch(()=>{});const [app,Amod]=await Promise.all([import(url+'firebase-app.js'),import(url+'firebase-auth.js')]);A=Amod;
 const instance=app.initializeApp({apiKey:"AIzaSyBjeP3qHAsVy79LsnVDt6NsIeDG5XIPRic",authDomain:"myenjaz-2cd21.firebaseapp.com",projectId:"myenjaz-2cd21",storageBucket:"myenjaz-2cd21.firebasestorage.app",messagingSenderId:"196070565792",appId:"1:196070565792:web:8323130040142d1c94a6c5"});
 auth=A.getAuth(instance);
 window.enjazAgendaScope=()=>auth.currentUser?.emailVerified?auth.currentUser.uid:null;
 window.enjazAgendaAuthReady=false;
 window.enjazAgendaAuthState=()=>!window.enjazAgendaAuthReady?'loading':!auth.currentUser?'signed-out':!auth.currentUser.emailVerified?'unverified':'verified';
 window.enjazAgendaToken=async()=>auth.currentUser?.emailVerified?await auth.currentUser.getIdToken():null;
 A.onIdTokenChanged(auth,()=>{window.enjazAgendaAuthReady=true;window.dispatchEvent(new Event('enjaz:agenda-auth'));});
 F=await firestorePromise;db=F.getFirestore(instance);
 A.onAuthStateChanged(auth,async u=>{if(remoteUnsubscribe){remoteUnsubscribe();remoteUnsubscribe=null}user=null;conflict=false;setAccountDataReady(false);if(u){const owner=localStorage.getItem(ownerKey);if(owner&&owner!==u.uid){await A.signOut(auth);status('This device belongs to a different account.');return}localStorage.setItem(ownerKey,u.uid);user=u;const cachedBase=readBase();if(!navigator.onLine&&cachedBase?.uid===u.uid)setAccountDataReady(true);status('Checking cloud…');view();await sync();if(auth.currentUser?.uid===u.uid){remoteUnsubscribe=F.onSnapshot(F.doc(db,'users',u.uid,'sync','state'),{includeMetadataChanges:true},doc=>{if(doc.metadata.hasPendingWrites||doc.metadata.fromCache||!doc.exists()||conflict)return;if(doc.data().revision!==readBase()?.rev)requestSync()},e=>status('Cloud listener: '+(e.code||e.message)))}}else{status('Local mode');view()}});
 setInterval(()=>{if(user&&!busy&&!conflict&&navigator.onLine&&(snapshot()!==readBase()?.payload||Date.now()-lastAttempt>30000))requestSync()},5000);
 window.addEventListener('offline',()=>{clearTimeout(retryTimer);retryTimer=null;if(user)status('Offline — changes saved on this device')});window.addEventListener('online',()=>{if(user){reconnect();checkEmail()}});window.addEventListener('focus',()=>{resumePage();checkEmail()});window.addEventListener('pageshow',resumePage);document.addEventListener('visibilitychange',()=>{if(!document.hidden){resumePage();checkEmail()}});
 }catch(e){status('Cloud unavailable: '+(e.code||e.message))}
}
view();init();
