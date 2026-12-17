// MyEnjaz cloud sync: revision-checked personal snapshots; local data remains authoritative offline.
const keys=['productivityDashData','productivityDashPomoStats','productivityDashDailyPlan','productivityDashPomoConfig','productivityDashPomoBackground','productivityDashLearningLog','productivityDashFocusSessions','enjaz.dailyReviews.v1','enjaz-agenda-sources'];
const ownerKey='enjaz.cloud.owner.v1',baseKey='enjaz.cloud.base.v1',backupKey='enjaz.cloud.backup.v1';
const el=id=>document.getElementById(id), dialog=el('cloud-account-dialog');
const snapshot=()=>JSON.stringify(Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)])));
const readBase=()=>{try{return JSON.parse(localStorage.getItem(baseKey)||'null')}catch{return null}};
const writeBase=(uid,rev,payload)=>localStorage.setItem(baseKey,JSON.stringify({uid,rev,payload}));
const valid=p=>{try{const o=JSON.parse(p);return !!o&&keys.every(k=>Object.hasOwn(o,k)&&(o[k]===null||typeof o[k]==='string'))}catch{return false}};
let auth,db,F,A,user=null,busy=false,conflict=false,remoteUnsubscribe=null, queued=false, conflictCopy=null, lastAttempt=0, reconnecting=false, retryTimer=null, retryDelay=1500, localTimer=null, externalChange=false;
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

const counts=p=>{try{const o=JSON.parse(p),d=JSON.parse(o.productivityDashData||'{}');return [d.todos,d.habits,d.courses].map(a=>Array.isArray(a)?a.length:0).join(' tasks · ').replace(/ tasks · (\d+) tasks · /,' tasks · $1 habits · ')+' courses'}catch{return 'Records unavailable'}};
const describe=(payload,date)=>counts(payload)+'\n'+(date?'Updated '+new Date(date).toLocaleString():'Last edit time unknown');
function showConflict(remote,local){conflictCopy={rev:remote?.revision,payload:remote?.payload,local};el('cloud-local-summary').textContent=describe(local,null);el('cloud-remote-summary').textContent=describe(remote?.payload,remote?.updatedAt?.toMillis?.());}
// Read-only recovery inspection. No cloud or local records are replaced.
const recovery=document.createElement('div');recovery.className='workspace-form';
const recoveryButton=document.createElement('button');recoveryButton.type='button';recoveryButton.className='workspace-button';recoveryButton.textContent='Data Recovery';
const recoveryList=document.createElement('div');recoveryList.hidden=true;recoveryList.className='workspace-form';
recovery.append(recoveryButton,recoveryList);el('cloud-signed-in').after(recovery);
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

const status=(s)=>{el('cloud-message').textContent=s;el('cloud-message').dataset.state=s==='Synced'?'ok':s.startsWith('Offline')?'offline':s.startsWith('Different')||s.startsWith('Cloud has')?'conflict':'neutral';el('cloud-account-btn').title=s;el('cloud-account-btn').setAttribute('aria-label','Account: '+s)};
function view(){el('cloud-login-form').hidden=!!user;el('cloud-signed-in').hidden=!user;el('cloud-email-display').textContent=user?.email||'';el('cloud-conflict').hidden=!conflict}
el('cloud-account-btn').addEventListener('click',()=>dialog.showModal());
el('cloud-close').addEventListener('click',()=>dialog.close());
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
 if(mode==='cloud'){if(!remote)throw Error('No cloud copy');return {action:'pull',rev,payload:remote.payload}}
 if(remote?.payload===local)return {action:'same',rev,payload:local};
 if(mode==='auto'&&remote&&base?.uid===uid&&local===base.payload)return {action:'pull',rev,payload:remote.payload};
 if(mode!=='device'&&remote){
 if(!base||base.uid!==uid){const p=readPending();if(p?.uid===uid&&p.payload===local)return {action:'conflict',remote};return {action:'pull',rev,payload:remote.payload}}
 if(rev!==base.rev){const p=readPending();if(p?.uid===uid&&p.payload===local&&local!==base.payload)return {action:'conflict',remote};if(local===base.payload)return {action:'remote',remote};const d=JSON.parse(JSON.parse(local).productivityDashData||'{}');if(['todos','habits','courses'].every(k=>!Array.isArray(d[k])||d[k].length===0))return {action:'pull',rev,payload:remote.payload};return {action:'conflict',remote}}
 }
 if(mode==='device'&&remote){tx.set(F.doc(db,'users',uid,'sync','previous'),remote)}
 if(mode==='auto'&&remote&&valid(remote.payload)){const getCounts=p=>{try{const d=JSON.parse(JSON.parse(p).productivityDashData||'{}');return ['todos','habits','courses'].map(k=>Array.isArray(d[k])?d[k].length:0)}catch{return [0,0,0]}};const lc=getCounts(local),rc=getCounts(remote.payload);if(lc.every(n=>n===0)&&rc.some(n=>n>0))return {action:'pull',rev,payload:remote.payload};if(lc.some((n,i)=>n===0&&rc[i]>0))return {action:'conflict',remote};}
 if(!remote||mode==='device'||local!==base?.payload){if(new TextEncoder().encode(local).length>800000)throw Error('Snapshot too large');tx.set(ref,{payload:local,revision:rev+1,updatedAt:F.serverTimestamp()});return {action:'same',rev:rev+1,payload:local}}
 return {action:'same',rev,payload:local};
 });
 if(auth.currentUser?.uid!==uid)return;
 if(result.action==='remote'&&snapshot()===local&&local===base?.payload){const latest=await F.getDocFromServer(ref);if(auth.currentUser?.uid!==uid)return;if(latest.exists()&&snapshot()===local){const data=latest.data();if(valid(data.payload)&&Number.isSafeInteger(data.revision)){applyRemote(data.payload,data.revision,uid);return}}}
 if(result.action==='conflict'||result.action==='remote'){conflict=true;showConflict(result.remote,snapshot());status(result.action==='remote'?'Cloud has newer data. Choose Use cloud copy.':'Different data found. Choose which copy to keep.');view();return}
 if(result.action==='pull'){if(snapshot()!==local)throw Error('Local data changed; try again');applyRemote(result.payload,result.rev,uid);return}
 writeBase(uid,result.rev,result.payload);clearPending(uid,result.payload);clearTimeout(retryTimer);retryTimer=null;retryDelay=1500;conflict=false;conflictCopy=null;status(snapshot()===result.payload?'Synced':'Local changes pending');view();
 }catch(e){status('Not synced: '+(e.code||e.message||'Connection error'));retrySync()}
 finally{busy=false;if(queued){queued=false;queueMicrotask(requestSync)}}
}
el('cloud-sync-now').addEventListener('click',()=>requestSync());
el('cloud-use-device').addEventListener('click',()=>{if(confirm('Replace the cloud copy with this device? Previous cloud copy will be backed up.'))sync('device')});
el('cloud-use-remote').addEventListener('click',()=>{if(confirm('Load cloud data? This device copy will be backed up and the page will reload.'))sync('cloud')});
el('cloud-sign-out').addEventListener('click',async()=>{try{await A.signOut(auth)}catch(e){status(e.code||e.message)}});
el('cloud-login-form').addEventListener('submit',async e=>{e.preventDefault();if(!auth){status('Cloud service is not ready');return}try{status('Signing in…');await A.signInWithEmailAndPassword(auth,el('cloud-email').value.trim(),el('cloud-password').value);el('cloud-password').value=''}catch(e){status(e.code||e.message)}});
async function init(){
 try{
 const url='https://www.gstatic.com/firebasejs/13.5.1/';
 const [app,Amod,Fmod]=await Promise.all([import(url+'firebase-app.js'),import(url+'firebase-auth.js'),import(url+'firebase-firestore.js')]);A=Amod;F=Fmod;
 const instance=app.initializeApp({apiKey:"AIzaSyBjeP3qHAsVy79LsnVDt6NsIeDG5XIPRic",authDomain:"myenjaz-2cd21.firebaseapp.com",projectId:"myenjaz-2cd21",storageBucket:"myenjaz-2cd21.firebasestorage.app",messagingSenderId:"196070565792",appId:"1:196070565792:web:8323130040142d1c94a6c5"});
 auth=A.getAuth(instance);db=F.getFirestore(instance);
 A.onAuthStateChanged(auth,async u=>{if(remoteUnsubscribe){remoteUnsubscribe();remoteUnsubscribe=null}user=null;conflict=false;if(u){const owner=localStorage.getItem(ownerKey);if(owner&&owner!==u.uid){await A.signOut(auth);status('This device belongs to a different account.');return}localStorage.setItem(ownerKey,u.uid);user=u;status('Checking cloud…');view();await sync();if(auth.currentUser?.uid===u.uid){remoteUnsubscribe=F.onSnapshot(F.doc(db,'users',u.uid,'sync','state'),{includeMetadataChanges:true},doc=>{if(doc.metadata.hasPendingWrites||doc.metadata.fromCache||!doc.exists()||conflict)return;if(doc.data().revision!==readBase()?.rev)requestSync()},e=>status('Cloud listener: '+(e.code||e.message)))}}else{status('Local mode');view()}});
 setInterval(()=>{if(user&&!busy&&!conflict&&navigator.onLine&&(snapshot()!==readBase()?.payload||Date.now()-lastAttempt>30000))requestSync()},5000);
 window.addEventListener('offline',()=>{clearTimeout(retryTimer);retryTimer=null;if(user)status('Offline — changes saved on this device')});window.addEventListener('online',()=>{if(user)reconnect()});window.addEventListener('focus',resumePage);window.addEventListener('pageshow',resumePage);document.addEventListener('visibilitychange',()=>{if(!document.hidden)resumePage()});
 }catch(e){status('Cloud unavailable: '+(e.code||e.message))}
}
view();init();
