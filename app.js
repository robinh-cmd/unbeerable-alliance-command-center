const LIBS={xlsx:{src:'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js',sri:'sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT',global:'XLSX',label:'Excel reader'},ocr:{src:'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js',sri:'sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F',global:'Tesseract',label:'picture reader'}},libPromises={};
function loadLib(name){const l=LIBS[name];if(window[l.global])return Promise.resolve(window[l.global]);return libPromises[name]||(libPromises[name]=new Promise((ok,fail)=>{const sc=document.createElement('script');sc.src=l.src;sc.integrity=l.sri;sc.crossOrigin='anonymous';sc.onload=()=>window[l.global]?ok(window[l.global]):fail(Error('The '+l.label+' did not start.'));sc.onerror=()=>{delete libPromises[name];sc.remove();fail(Error('Could not load the '+l.label+'. Check your connection and try again.'))};document.head.appendChild(sc)}))}
const navItems=document.querySelectorAll('.nav-item'),pages=document.querySelectorAll('.page'),title=document.getElementById('pageTitle'),sidebar=document.getElementById('sidebar');

const VERSUS_KEY='unbeerable_versus_duel_v1';
const VERSUS_WEEKS=4;
function defaultVersus(){const names=["HECT","edeN","FML","IMI","WYZ","MKT","AdHD","8EER","pc6","UPt","xBoM","DxL","7IB","B52","tMp","KTI"];return{teams:names.map(name=>({name,power:'',nationality:''})),results:{}}}
function loadVersus(){try{const x=JSON.parse(localStorage.getItem(VERSUS_KEY)||'null');if(x&&x.teams?.length===16)return x}catch{}return defaultVersus()}
let versusData=loadVersus();
(function migrateVersusPlaceholders(){
  const names=['HECT','edeN','FML','IMI','WYZ','MKT','AdHD','8EER','pc6','UPt','xBoM','DxL','7IB','B52','tMp','KTI'];
  const untouched=versusData.teams?.length===16&&versusData.teams.every((t,i)=>t.name==='Alliance '+(i+1))&&Object.keys(versusData.results||{}).length===0;
  if(untouched){
    versusData.teams=names.map((name,i)=>({name,power:versusData.teams[i]?.power||'',nationality:versusData.teams[i]?.nationality||''}));
    localStorage.setItem(VERSUS_KEY,JSON.stringify(versusData));
  }
})();
// The tournament is one shared row. Nothing is saved before it has been loaded, and a save only goes
// through when nobody else saved since (versusSeen = the version this page knows).
let versusSaveTimer=null,versusCloudLoaded=false,versusSeen=null,versusSaving=Promise.resolve();
const VERSUS_ROW='/rest/v1/versus_active_tournament?slot=eq.current';
function versusStatus(text){const e=document.getElementById('versusSaveStatus');if(e)e.textContent=text}
function saveVersus(){if(cloudReady&&!versusCloudLoaded){versusStatus('Not saved: the tournament is not loaded yet');loadActiveVersus();return}localStorage.setItem(VERSUS_KEY,JSON.stringify(versusData));if(!cloudReady){versusStatus('Not connected: not saved');return}versusStatus('Saving…');clearTimeout(versusSaveTimer);versusSaveTimer=setTimeout(saveVersusCloud,350)}
function saveVersusCloud(showStatus=false){clearTimeout(versusSaveTimer);return versusSaving=versusSaving.then(()=>versusSaveNow(showStatus))}
async function versusSaveNow(showStatus){
 if(!cloudReady){versusStatus('Cloud not connected');return false}
 if(!versusCloudLoaded){versusStatus('Not saved: the tournament is not loaded yet');return false}
 versusStatus('Saving…');
 try{
  const rows=await api(VERSUS_ROW+'&updated_at='+(versusSeen?'eq.'+encodeURIComponent(versusSeen):'is.null')+'&select=updated_at',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({tournament_data:versusData,updated_at:new Date().toISOString()})});
  if(rows?.length){versusSeen=rows[0].updated_at;versusStatus('Saved to cloud');return true}
  clearTimeout(versusSaveTimer);versusCloudLoaded=false;
  if(await loadActiveVersus()){versusStatus('Not saved: someone else changed it');alert('Someone else changed the tournament at the same time. Their version is shown now. Please make your last change again.')}
  return false;
 }catch(e){console.warn('Versus autosave failed',e);versusStatus('Save failed');if(showStatus)alert('Could not save Versus data: '+e.message);return false}
}
async function loadActiveVersus(){
 if(!cloudReady)return false;
 try{
  let rows=await api(VERSUS_ROW+'&select=tournament_data,updated_at');
  if(!rows?.length){if(!isEditor)return false;rows=await api('/rest/v1/versus_active_tournament?select=tournament_data,updated_at',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({slot:'current',tournament_data:versusData,updated_at:new Date().toISOString()})})}
  if(rows?.[0]?.tournament_data?.teams?.length!==16)throw Error('the saved tournament does not have 16 teams');
  versusData=rows[0].tournament_data;versusSeen=rows[0].updated_at;versusCloudLoaded=true;localStorage.setItem(VERSUS_KEY,JSON.stringify(versusData));renderVersus();versusStatus('Autosave on');return true;
 }catch(e){console.warn('Versus active load failed',e);versusCloudLoaded=false;versusStatus('Could not load the tournament');return false}
}
function resultFor(teamIndex,week){for(const [key,r] of Object.entries(versusData.results)){const [w,m]=key.split('-').map(Number);if(w!==week)continue;const p=versusPairings(week)[m];if(!p)continue;if(p.a===teamIndex)return r;if(p.b===teamIndex)return r==='W'?'L':r==='L'?'W':''}return''}
function pathBefore(teamIndex,week){let p='';for(let w=1;w<week;w++)p+=resultFor(teamIndex,w);return p}
function fullPath(teamIndex){let p='';for(let w=1;w<=VERSUS_WEEKS;w++){const r=resultFor(teamIndex,w);if(!r)break;p+=r}return p}
function pathStrength(path){let n=0;for(const c of path)n=n*2+(c==='W'?1:0);return n}
// Each week builds on the weeks before it, so remember the answer until a result changes.
let versusKnown={key:'',weeks:{}};
function versusPairings(week){const key=versusData.teams.length+JSON.stringify(versusData.results);if(versusKnown.key!==key)versusKnown={key,weeks:{}};return versusKnown.weeks[week]||(versusKnown.weeks[week]=buildVersusPairings(week))}
function buildVersusPairings(week){
 if(week===1)return Array.from({length:8},(_,i)=>({a:i*2,b:i*2+1,path:''}));
 const groups={};for(let i=0;i<16;i++){const p=pathBefore(i,week);if(p.length!==week-1)continue;(groups[p]??=[]).push(i)}
 return Object.keys(groups).sort((a,b)=>pathStrength(b)-pathStrength(a)||a.localeCompare(b)).flatMap(path=>{
   const g=groups[path],out=[];for(let i=0;i+1<g.length;i+=2)out.push({a:g[i],b:g[i+1],path});return out
 })
}
function versusRecord(i){const p=fullPath(i);return{w:[...p].filter(x=>x==='W').length,l:[...p].filter(x=>x==='L').length,path:p}}
// "This week: Save" or "Today: Push, max 10M". Not on Sunday (no VS) and not before the choices are loaded (the automatic answer could be the opposite), and visitors see it only when it is known.
function vsPlanHtml(){const d=allianceNow();if(!choicesLoaded||!d.getDay()||(!isEditor&&!vsDay(d)&&!vsStrategy(d)))return '';const [when,what]=vsShort(d).replace('VS today','Today').replace('VS this week','This week').split(': ');return '<p class="vs-plan">'+esc(when)+': <strong>'+esc(what)+'</strong></p>'}
// Dashboard, for everyone: who we play this week, and push or save as in the daily schedule.
function renderDashboardVersus(){
 const box=document.getElementById('dashboardVersus'),el=document.getElementById('dashboardVersusMatch');if(!box||!el)return;
 const i=versusData.teams.findIndex(t=>(t.name||'').trim().toUpperCase()==='8EER'),week=versusNow(),p=versusCloudLoaded&&i>=0&&versusPairings(week).find(p=>p.a===i||p.b===i);
 box.hidden=!p;if(!p)return;
 const oi=p.a===i?p.b:p.a,us=versusData.teams[i],them=versusData.teams[oi],a=parseVersusPower(us.power),b=parseVersusPower(them.power),done=resultFor(i,week);
 const side=(t,n,info)=>{const r=versusRecord(n);return '<div class="vs-side"><strong>'+esc(t.name||'?')+'</strong><b>'+(parseVersusPower(t.power)?compactVersusPower(parseVersusPower(t.power)):'Power not known')+'</b><small>'+(r.w+r.l?r.w+' won, '+r.l+' lost':'No results yet')+(info?' · '+esc(info):'')+'</small></div>'};
 document.getElementById('dashboardVersusWeek').textContent='Week '+week+' of '+VERSUS_WEEKS;
 el.innerHTML=side(us,i,'')+'<div class="vs-mid">'+(done==='W'?'Won':done==='L'?'Lost':'VS')+'</div>'+side(them,oi,them.nationality)+(a&&b?'<div class="vs-bar" role="img" aria-label="Alliance power: 8EER '+compactVersusPower(a)+', '+esc(them.name)+' '+compactVersusPower(b)+'"><i style="width:'+(a/(a+b)*100).toFixed(1)+'%"></i></div>':'')+vsPlanHtml();
}
function parseVersusPower(v){
 const raw=String(v||'').trim().toUpperCase().replace(/\s/g,'');if(!raw)return 0;
 const m=raw.match(/^([+-]?[0-9]+(?:[.,][0-9]+)?)([KMBT])?$/);
 if(m){let n=Number(m[1].replace(',','.'));if(!Number.isFinite(n))return 0;const mult={K:1e3,M:1e6,B:1e9,T:1e12};return n*(mult[m[2]]||1)}
 const n=Number(raw.replace(/,/g,'').replace(/[^0-9.+-]/g,''));return Number.isFinite(n)?n:0
}
function compactVersusPower(n){return n>=1e12?(n/1e12).toFixed(2)+'T':n>=1e9?(n/1e9).toFixed(2)+'B':n>=1e6?(n/1e6).toFixed(2)+'M':n>=1e3?(n/1e3).toFixed(1)+'K':String(Math.round(n))}
// the week we are in: the first one without a result for 8EER (week 1 if 8EER is not in the list)
function versusNow(){const i=versusData.teams.findIndex(t=>(t.name||'').trim().toUpperCase()==='8EER');if(i<0)return 1;for(let w=1;w<=VERSUS_WEEKS;w++)if(!resultFor(i,w))return w;return VERSUS_WEEKS}
function renderVersusPrediction(){
 const root=document.getElementById('versusPrediction'),badge=document.getElementById('versusPredictionWeek');if(!root||!badge)return;
 const idx=versusData.teams.findIndex(t=>(t.name||'').trim().toUpperCase()==='8EER');if(idx<0){badge.textContent='Week —';root.innerHTML='<div class="train-empty">8EER is not in the active tournament.</div>';return}
 let week=1;for(let w=1;w<=VERSUS_WEEKS;w++){if(!resultFor(idx,w)){week=w;break}week=Math.min(w+1,VERSUS_WEEKS)}
 const pair=versusPairings(week).find(p=>p.a===idx||p.b===idx);badge.textContent='Week '+week;if(!pair){root.innerHTML='<div class="train-empty">Complete the previous week to generate 8EER’s next opponent.</div>';return}
 const oi=pair.a===idx?pair.b:pair.a,me=versusData.teams[idx],opp=versusData.teams[oi],mp=parseVersusPower(me.power),op=parseVersusPower(opp.power);
 if(!mp||!op){root.innerHTML='<div class="train-empty">Enter Power for both 8EER and '+esc(opp.name)+' to calculate the prediction.</div>';return}
 const favorite=mp===op?'Even matchup':mp>op?'8EER':opp.name,diff=Math.abs(mp-op),pct=Math.max(mp,op)?diff/Math.max(mp,op)*100:0,total=mp+op,ms=mp/total*100,os=op/total*100;
 root.innerHTML='<div class="versus-prediction-head"><div><small>8EER</small><strong>'+compactVersusPower(mp)+'</strong></div><div class="versus-prediction-call"><span>POWER-BASED FAVORITE</span><strong>'+esc(favorite)+'</strong><small>'+(favorite==='Even matchup'?'Equal entered power':compactVersusPower(diff)+' advantage · '+pct.toFixed(1)+'% stronger by entered power')+'</small></div><div><small>'+esc(opp.name)+'</small><strong>'+compactVersusPower(op)+'</strong></div></div><div class="versus-power-bar"><span style="width:'+ms.toFixed(2)+'%"></span><i style="width:'+os.toFixed(2)+'%"></i></div><div class="versus-power-shares"><span>8EER '+ms.toFixed(1)+'%</span><span>'+esc(opp.name)+' '+os.toFixed(1)+'%</span></div><p class="muted small">Prediction uses entered total alliance power only. Participation, saved resources, activity, and strategy can change the actual result.</p>'
}
function renderVersus(){
 const list=document.getElementById('versusTeamList'),weeks=document.getElementById('versusWeeks'),stand=document.getElementById('versusStandingsBody');if(!list||!weeks||!stand)return;
 list.innerHTML=versusData.teams.map((t,i)=>'<div class="versus-team-row"><span class="versus-seed">#'+(i+1)+'</span><input data-vteam="'+i+'" data-field="name" value="'+esc(t.name)+'" placeholder="Alliance name"><input data-vteam="'+i+'" data-field="power" value="'+esc(t.power)+'" placeholder="Power"><select data-vteam="'+i+'" data-field="nationality"><option value="">Nationality</option>'+['Europe','America','Asia','Middle East','Oceania'].map(n=>'<option value="'+n+'" '+(t.nationality===n?'selected':'')+'>'+n+'</option>').join('')+'</select></div>').join('');
 list.querySelectorAll('input,select').forEach(inp=>inp.onchange=()=>{const i=Number(inp.dataset.vteam),field=inp.dataset.field;versusData.teams[i][field]=inp.value.trim();saveVersus();renderVersus()});
 weeks.innerHTML=Array.from({length:4},(_,wi)=>{const week=wi+1,pairs=versusPairings(week);return '<article class="panel versus-week'+(week===versusNow()?' current open-panel':'')+'"><div class="panel-head"><div><span class="eyebrow">WEEK '+week+'</span><h3>Week '+week+'</h3></div><span class="pill">'+(pairs.length?pairs.filter((p,m)=>versusData.results[week+'-'+m]).length+' of '+pairs.length+' results':'Waiting for week '+(week-1))+'</span></div><div class="versus-matches">'+(pairs.length?pairs.map((p,mi)=>versusMatchHtml(week,mi,p)).join(''):'<p class="muted">Complete Week '+(week-1)+' results to generate these pairings.</p>')+'</div></article>'}).join('');
 document.querySelectorAll('.versus-result').forEach(sel=>sel.onchange=()=>{const key=sel.dataset.key;if(sel.value)versusData.results[key]=sel.value;else delete versusData.results[key];for(const k of Object.keys(versusData.results)){const w=Number(k.split('-')[0]);if(w>Number(key.split('-')[0]))delete versusData.results[k]}saveVersus();renderVersus()});
 const rows=versusData.teams.map((t,i)=>({i,t,...versusRecord(i)})).sort((a,b)=>b.w-a.w||a.i-b.i);
 renderDashboardVersus();
 renderVersusPrediction();
 renderReminders();
 stand.innerHTML=rows.map((r,rank)=>'<tr><td>'+(rank+1)+'</td><td><strong>'+esc(r.t.name)+'</strong></td><td>'+esc(r.t.power||'—')+'</td><td>'+r.w+'</td><td>'+r.l+'</td><td>'+r.w+'-'+r.l+'</td><td><span class="path-badge">'+esc(r.path||'—')+'</span></td></tr>').join('')
}
function versusMatchHtml(week,mi,p){const a=versusData.teams[p.a],b=versusData.teams[p.b],key=week+'-'+mi,r=versusData.results[key]||'',br=r==='W'?'L':r==='L'?'W':'',winner=r?(r==='W'?a.name:b.name):'—',loser=r?(r==='W'?b.name:a.name):'—';return '<div class="versus-match"><div class="versus-match-head"><strong>Match '+(mi+1)+'</strong><span class="path-badge">'+(p.path||'START')+'</span></div><div class="versus-side"><span>A</span><strong>'+esc(a.name)+'</strong><small>'+esc(a.power||'Power —')+'</small><select class="versus-result" data-key="'+key+'"><option value="">Result</option><option value="W" '+(r==='W'?'selected':'')+'>W</option><option value="L" '+(r==='L'?'selected':'')+'>L</option></select></div><div class="versus-side"><span>B</span><strong>'+esc(b.name)+'</strong><small>'+esc(b.power||'Power —')+'</small><b class="auto-result">'+(br||'—')+'</b></div><div class="versus-outcome"><span>Winner: <strong>'+esc(winner)+'</strong></span><span>Loser: <strong>'+esc(loser)+'</strong></span></div></div>'}

function parseVersusOcr(text){const lines=text.split(/\r?\n/).map(x=>x.trim()).filter(Boolean),rows=[];for(const line of lines){if(rows.length>=16)break;let clean=line.replace(/^\s*#?\d{1,2}[.)\-:]?\s+/,'').trim();if(!clean)continue;const m=clean.match(/^(.*?)(?:\s{2,}|\s+)([\d,.]+\s*[KMBT]?)$/i);if(m)rows.push({name:m[1].trim(),power:m[2].trim()});else rows.push({name:clean,power:''})}return rows}
async function scanVersusPicture(file){const review=document.getElementById('versusPictureReview'),preview=document.getElementById('versusPicturePreview'),status=document.getElementById('versusOcrStatus'),box=document.getElementById('versusOcrText');if(!file||!review||!box)return;review.hidden=false;const reader=new FileReader();reader.onload=()=>preview.src=reader.result;reader.readAsDataURL(file);status.textContent='Loading picture reader…';try{await loadLib('ocr')}catch(e){status.textContent=e.message;return}status.textContent='Reading picture… 0%';box.value='';try{const result=await Tesseract.recognize(file,'eng',{logger:m=>{if(m.status==='recognizing text')status.textContent='Reading picture… '+Math.round((m.progress||0)*100)+'%'}});box.value=result.data.text.trim();status.textContent='Scan complete. Review the text, then select Apply detected teams.'}catch(e){status.textContent='Could not read this picture: '+e.message}}
function applyVersusOcr(){const box=document.getElementById('versusOcrText'),status=document.getElementById('versusOcrStatus'),rows=parseVersusOcr(box?.value||'');if(!rows.length){if(status)status.textContent='No alliance rows detected. Edit the text and try again.';return}rows.slice(0,16).forEach((r,i)=>{versusData.teams[i]={name:r.name||versusData.teams[i].name,power:r.power||'',nationality:versusData.teams[i].nationality||''}});saveVersus();renderVersus();document.getElementById('versusPictureReview').hidden=true}
function cancelVersusOcr(){document.getElementById('versusPictureReview').hidden=true;document.getElementById('versusPictureInput').value=''}


let versusHistory=[];
function versusComplete(){return Object.keys(versusData.results).filter(k=>versusData.results[k]==='W'||versusData.results[k]==='L').length===32}
function versusSnapshot(){return{version:1,teams:versusData.teams.map((t,i)=>({...t,original_order:i+1,record:versusRecord(i),weeks:Array.from({length:4},(_,wi)=>{const week=wi+1,pair=versusPairings(week).find(p=>p.a===i||p.b===i),opp=pair?(pair.a===i?pair.b:pair.a):null;return{week,opponent:opp===null?null:versusData.teams[opp].name,result:resultFor(i,week)}})})),results:{...versusData.results}}}
async function loadVersusHistory(){if(!cloudReady)return;try{versusHistory=await api('/rest/v1/versus_tournament_history?select=id,completed_at,tournament_data&order=completed_at.desc');renderVersusHistory()}catch(e){console.warn('Versus history load failed',e)}}
function renderVersusHistory(){const root=document.getElementById('versusHistory'),count=document.getElementById('versusHistoryCount');if(!root)return;if(count)count.textContent=versusHistory.length+' archived';root.innerHTML=versusHistory.length?versusHistory.map((h,hi)=>{const teams=h.tournament_data?.teams||[],date=new Date(h.completed_at).toLocaleDateString();return '<details class="versus-history-item"><summary><strong>Tournament '+(versusHistory.length-hi)+'</strong><span>'+esc(date)+' · '+teams.length+' alliances</span></summary><div class="monthly-rotation"><table class="rotation-table"><thead><tr><th>#</th><th>Alliance</th><th>Power</th><th>Nationality</th><th>Record</th><th>Path</th></tr></thead><tbody>'+teams.slice().sort((a,b)=>(b.record?.w||0)-(a.record?.w||0)||(a.original_order||0)-(b.original_order||0)).map(t=>'<tr><td>'+esc(t.original_order)+'</td><td><strong>'+esc(t.name)+'</strong></td><td>'+esc(t.power||'—')+'</td><td>'+esc(t.nationality||'—')+'</td><td>'+esc((t.record?.w||0)+'-'+(t.record?.l||0))+'</td><td><span class="path-badge">'+esc(t.record?.path||'—')+'</span></td></tr>').join('')+'</tbody></table></div></details>'}).join(''):'<p class="muted">No completed tournaments archived yet.</p>'}
async function archiveVersus(){if(!versusComplete())return alert('Complete all 32 matches across Weeks 1–4 before archiving this tournament.');if(!cloudReady)return alert('Connect to the shared cloud before archiving.');if(!confirm('Are you sure you want to archive this tournament? The full 4-week results will be saved to Tournament History.'))return;try{await api('/rest/v1/versus_tournament_history',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify({tournament_data:versusSnapshot()})});await loadVersusHistory();alert('Tournament archived. You can now reset the tournament to start the next one.')}catch(e){alert('Could not archive tournament: '+e.message)}}

async function undoLatestVersusArchive(){if(!cloudReady)return alert('Connect to the shared cloud first.');if(!versusHistory.length)return alert('There is no archived tournament to undo.');const latest=versusHistory[0];if(!confirm('Are you sure you want to undo the latest archive? This will permanently remove that tournament from Tournament History.'))return;try{await api('/rest/v1/versus_tournament_history?id=eq.'+encodeURIComponent(latest.id),{method:'DELETE',headers:{Prefer:'return=minimal'}});await loadVersusHistory();alert('Latest tournament archive removed.')}catch(e){alert('Could not undo latest archive: '+e.message)}}
function resetVersus(){if(!confirm('Reset all Versus Duel teams, power values, and results?'))return;versusData=defaultVersus();saveVersus();renderVersus()}

// --- message templates --------------------------------------------------------
// Edited on the Settings page, saved in public.message_templates. No saved row = the original
// text below. {fields} are filled in by the website. The Discord versions are filled in by
// Supabase (schema discord_notify); keep their originals equal to supabase-message-templates.sql.
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
const TEMPLATE_ORIGINALS={
 train:"# Train rotation for next week\n\nDear all,\n\nThank you for your participation this week 🏆\n\nNext week’s train drivers and vips are assigned according to the list (which can be found on discord). 🚂✨\n\n📅 Train rotation:\n{train_list}\n\nGeneral instructions:\n{times}\n🚂 Drivers have 4h to turn the train golden & choose the VIP.\n⭐ VIPs have 1h to accept after nomination.\n🎁 Please include at least one deco chest / deco components in the train.\n✉️ If your day/time doesn’t work or if you have questions, contact me.\n⚠️ Drivers & VIPs are responsible for being available on their assigned day and time, so please check your schedule carefully.\n\n🔥 The train drivers and vips will be assigned according to the list (which can be found on discord).\n\nHave a great week! 🌟🍻",
 train_discord:"Dear all,\n\nThank you for your participation this week 🏆\n\nNext week’s train drivers and vips are assigned according to the list (which can be found on discord). 🚂✨\n\n📅 Train rotation:\n{train_list}\n\nGeneral instructions:\n{times}\n🚂 Drivers have 4h to turn the train golden & choose the VIP.\n⭐ VIPs have 1h to accept after nomination.\n🎁 Please include at least one deco chest / deco components in the train.\n✉️ If your day/time doesn’t work or if you have questions, contact me.\n⚠️ Drivers & VIPs are responsible for being available on their assigned day and time, so please check your schedule carefully.\n\n🔥 The train drivers and vips will be assigned according to the list (which can be found on discord).\n\nHave a great week! 🌟🍻",
 daily:"Hey 8EER,\n\nOn todays schedule we will have:\n\n{events}\n\nThe timing for targets may change throughout the day, and some events might be decided spontaneously - please watch out for announcement\n\nREMINDER :\n{reminders}\n\nShiny secret tasks today :\n{shiny_servers}\n\nIf you have any questions regarding the planning, please message me directly",
 daily_discord:"Hey 8EER,\n\nOn todays schedule we will have:\n\n{events}\n\nThe timing for targets may change throughout the day, and some events might be decided spontaneously - please watch out for announcement\n\nREMINDER :\n{reminders}\n\nShiny secret tasks today :\n{shiny_servers}\n\nIf you have any questions regarding the planning, please message me directly",
 ds_mail:"⚔️ DESERT STORM – {team}\n\n🔥 WEEKLY BATTLE PLAN\n\n🔴 SQUAD 1 – SUPPORT & NUCLEAR SILO\n\n{squad_1}\n\n* Support teammates against stronger opponents.\n* Capture the Nuclear Silo when it opens.\n* Reinforce contested buildings.\n* Prioritize urgent backup requests.\n\n🏥 SQUAD 2 – HOSPITALS\n\nHospital 1: {hospital_1}\n\nHospital 2: {hospital_2}\n\n* Secure and defend assigned hospitals.\n* Capture Hospitals 3 and 4 when available.\n* Request reinforcements immediately if attacked.\n\n🔬 SQUAD 3.1 – SCIENCE HUB\n\n{squad_3}\n\n* Secure the Science Hub early.\n* Maintain control throughout the battle.\n* Call for support when attacked.\n* Never leave the building undefended.\n\n🛢️ SQUAD 3.2 – REFINERIES\n\n{squad_4}\n\n* Capture Refineries 1 and 2.\n* Always maintain control of at least ONE refinery.\n* Coordinate defense and reinforcements.\n\n🏭 SQUAD 3.3 – BUFFS & SUPPORT\n\n{squad_5}\n\n* START: Capture Info Center.\n* NEXT: Support teammates at contested buildings.\n* LATER: Secure Arsenal and Mercenary Factory buffs.\n* Prevent enemies from holding valuable buffs.\n\n⸻\n\n🟡 SUBSTITUTES ({substitute_count})\n\n{substitutes}\n\nSubstitute instructions:\n\n1. Check alliance chat before teleporting.\n2. Replace unavailable starters when requested.\n3. Reinforce squads needing backup.\n4. Help defend or capture contested buildings.\n5. Capture empty buildings when support is not needed.\n\n⸻\n\n📢 IMPORTANT BATTLE RULES\n\nCOMMUNICATE – Request backup early.\n\nFOCUS ON POINTS – Buildings win battles, not unnecessary fights.\n\nSTAY FLEXIBLE – Help other squads when needed.\n\nFINAL 5 MINUTES – If many points are stacked, EVERYONE teleport in and fight for control!\n\n🔥 {team} – LET’S WIN THIS DS! ⚔️"
};
let savedTemplates={};
function templateBody(key){return savedTemplates[key]?.body||TEMPLATE_ORIGINALS[key]}
// a field that is null (a squad without players) takes its whole line away
function fillTemplate(text,fields){return text.replace(/^[^\n]*\{([a-z0-9_]+)\}[^\n]*(\n\n?|$)/gm,(line,k)=>fields[k]===null?'':line).replace(/\{([a-z0-9_]+)\}/g,(all,k)=>Object.hasOwn(fields,k)?fields[k]:all)}
async function loadTemplates(){if(!cloudReady||!isEditor)return;try{const rows=await api('/rest/v1/message_templates?select=key,body,updated_at')||[];savedTemplates=Object.fromEntries(rows.map(r=>[r.key,r]));renderTrainEmail();document.dispatchEvent(new Event('templates-loaded'))}catch(e){console.warn('Templates failed to load',e)}}
const PUBLIC_PAGES=['dashboard','crystals','ranking','competition'];const titles={dashboard:'Dashboard',crystals:'Crystal Calculator',competition:'Competition',members:'Members',ranking:'Ranking','todays-schedule':'Today’s Schedule',vs:'Versus Duel','desert-storm':'Desert Storm','canyon-storm':'Canyon Storm',transfer:'Transfer Planning',train:'Train',settings:'Settings'};
let routing=false;function showPage(id){if(id==='discord-posts')id='settings';if(!PUBLIC_PAGES.includes(id)&&typeof isEditor!=='undefined'&&!isEditor){openLogin();return}pages.forEach(p=>p.classList.toggle('active',p.id===id));navItems.forEach(n=>n.classList.toggle('active',n.dataset.page===id));title.textContent=titles[id]||id;document.title=(titles[id]||id)+' · 8EER';sidebar.classList.remove('open');const hash=id==='dashboard'?'':'#'+id;if(!routing&&location.hash!==hash){history.pushState(null,'',hash||location.pathname+location.search);window.scrollTo(0,0)}}
// Back/forward buttons and direct links such as /#crystals. Editor pages open once the login is known (see applyRole).
function openFromLink(){let id=location.hash.slice(1)||'dashboard';if(id==='discord-posts')id='settings';if(!titles[id]||(!PUBLIC_PAGES.includes(id)&&!isEditor))return;routing=true;try{showPage(id)}finally{routing=false}}window.addEventListener('popstate',openFromLink);
navItems.forEach(n=>n.onclick=()=>showPage(n.dataset.page));document.getElementById('menuBtn').onclick=()=>sidebar.classList.toggle('open');
const STORAGE_KEY='unbeerable_members_v14';let members=loadMembers(),editingKey=null,importRows=[],workbook=null;
// "missilie", "missle", "Missiles"... are all saved and shown as missile
function fixType(v){const t=String(v??'').trim();return /^mis+[il]{1,3}[a-z]*$/i.test(t)?'missile':t}
function memberObj(x){if(typeof x==='string')x={name:x};const m={name:String(x?.name||''),power:String(x?.power||''),t1:String(x?.t1||''),type:fixType(x?.type||''),kills:x?.kills==null?'':String(x.kills)};if(x?.id)m.id=x.id;for(const k of ['created_at','active','game_name','game_rank','game_power','hq_level','last_online','last_seen_at','inactive_since'])if(x&&x[k]!==undefined)m[k]=x[k];return m}
// names in the game can use letters from other alphabets (Mαɳυ). plainName gives the letters they look like, for searching, sorting and matching
const LOOKS_LIKE={'α':'a','β':'b','γ':'y','δ':'d','ε':'e','ɛ':'e','ζ':'z','η':'n','ι':'i','κ':'k','λ':'l','μ':'m','ν':'v','ο':'o','π':'n','ρ':'p','σ':'o','ς':'c','τ':'t','υ':'u','φ':'o','χ':'x','ω':'w','ð':'d','ŋ':'n','ø':'o','æ':'ae','œ':'oe','ß':'ss','ł':'l','đ':'d','а':'a','в':'b','е':'e','к':'k','м':'m','н':'h','о':'o','р':'p','с':'c','т':'t','у':'y','х':'x','ш':'w','і':'i','ı':'i','ɓ':'b','ɖ':'d','ɠ':'g','ɦ':'h','ƙ':'k','ɳ':'n','ɲ':'n','ʜ':'h','ɩ':'l','ꞩ':'s','ᴀ':'a','ᴇ':'e','ɪ':'i','ɴ':'n','ʀ':'r','ᴛ':'t','ᴜ':'u','ᗪ':'d','ᑎ':'n','ᗩ':'a','ᗴ':'e','ᔕ':'s','ᖇ':'r','ᗷ':'b','ᑕ':'c','ᒪ':'l','ᗰ':'m','ᑭ':'p','ᑌ':'u','ᐯ':'v','ᗯ':'w','ꮗ':'w','ᗢ':'','ʚ':'','ɞ':''};
function plainName(s){return String(s||'').replace(/ʚ[^ʚɞ]*ɞ/g,'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/./gu,c=>LOOKS_LIKE[c]??c).replace(/[^\p{L}\p{N}]/gu,'')}
const byName=(a,b)=>plainName(a.name).localeCompare(plainName(b.name))||a.name.localeCompare(b.name);
// for lists to choose from: the readable form behind names you can't type
function nameLabel(n){const odd=[...String(n).normalize('NFKD').toLowerCase().replace(/ʚ[^ʚɞ]*ɞ/g,'')].filter(c=>LOOKS_LIKE[c]).length,p=plainName(n);return odd>1&&p?n+' ('+p[0].toUpperCase()+p.slice(1)+')':n}
function memberKey(m){return m.id?'id:'+m.id:'name:'+String(m.name||'').trim().toLowerCase()}
function findMember(key){return members.find(m=>memberKey(m)===key)||null}
function loadMembers(){try{const x=JSON.parse(localStorage.getItem(STORAGE_KEY)||localStorage.getItem('unbeerable_members_v13')||'[]');return Array.isArray(x)?x.filter(Boolean).map(memberObj):[]}catch(e){return[]}}
function saveLocal(){localStorage.setItem(STORAGE_KEY,JSON.stringify(members))}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
function parseTHP(v){const raw=String(v??'').trim();if(!raw)return 0;const s=raw.replace(/[\s,]/g,'').replace(/[^0-9.+-]/g,''),n=Number(s);if(!Number.isFinite(n))return 0;return n<1000000?n*1000000:n}
function compactTHP(n){if(n>=1e9)return (n/1e9).toFixed(n<1e10?3:2).replace(/0+$/,'').replace(/\.$/,'')+'B';if(n>=1e6)return (n/1e6).toFixed(n>=1e8?1:2).replace(/\.0+$|(?<=\.[0-9])0$/,'')+'M';if(n>=1e3)return (n/1e3).toFixed(1).replace(/\.0$/,'')+'K';return Math.round(n).toLocaleString()}
function activeMembers(){return members.filter(m=>m.active!==false)}
function memberStatusTag(m){const bits=[];if(m.game_rank)bits.push(m.game_rank);if(m.active===false)bits.push('Inactive'+(m.inactive_since?' since '+new Date(m.inactive_since).toLocaleDateString(undefined,{month:'short',day:'numeric'}):''));else if(m.last_online)bits.push(m.last_online==='Online'?'Online':'Seen '+m.last_online);return bits.length?'<small class="member-status '+(m.active===false?'off':'on')+'">'+esc(bits.join(' \u00b7 '))+'</small>':''}
function updateTroopTypeCounts(){
 const counts={tank:0,air:0,missile:0,unspecified:0};
 activeMembers().forEach(m=>{const t=String(m.type||'').trim().toLowerCase();if(t.includes('tank'))counts.tank++;else if(t.includes('air'))counts.air++;else if(t.includes('missile'))counts.missile++;else counts.unspecified++});
 const ids={dashboardTankCount:counts.tank,dashboardAirCount:counts.air,dashboardMissileCount:counts.missile,dashboardUnspecifiedCount:counts.unspecified};
 Object.entries(ids).forEach(([id,v])=>{const e=document.getElementById(id);if(e)e.textContent=v});
 const known=document.getElementById('troopTypeKnown');if(known)known.textContent=(counts.tank+counts.air+counts.missile)+' of '+activeMembers().length+' members have a type';window.renderRings?.(counts);
}
function updateCount(){updateTroopTypeCounts();const act=activeMembers(),n=act.length,total=act.reduce((sum,m)=>sum+parseTHP(m.power),0),totalKills=act.reduce((sum,m)=>sum+(Number(m.kills)||0),0);document.getElementById('dashboardMemberCount').textContent=n+'/100';document.getElementById('dashboardMemberSlots').textContent=Math.max(0,100-n)+' open position'+(100-n===1?'':'s');const p=document.getElementById('dashboardTotalPower'),s=document.getElementById('dashboardTotalPowerSource');if(p)p.textContent=compactTHP(total);if(s)s.textContent=total?'Combined member THP':'No THP data';const k=document.getElementById('dashboardTotalKills');if(k)k.textContent=totalKills.toLocaleString();const ks=document.getElementById('dashboardTotalKillsSource');if(ks)ks.textContent=totalKills?'Combined member kills':'No kill data'}
function renderMembers(){members=members.map(memberObj).filter(m=>m.name);const q=(document.getElementById('memberSearch').value||'').trim().toLowerCase();const sort=document.getElementById('memberSort')?.value||'thp',parseT1=v=>{const s=String(v||'').trim().toLowerCase().replace(',','.').replace(/\s/g,'');const n=parseFloat(s.replace(/[^0-9.+-]/g,''));if(!Number.isFinite(n))return 0;return s.includes('b')?n*1e9:s.includes('m')?n*1e6:s.includes('k')?n*1e3:n},typeRank=v=>{const t=String(v||'').toLowerCase();return t.includes('tank')?0:t.includes('air')?1:t.includes('missile')?2:3};const qName=plainName(q),rows=members.map((member,index)=>({member,index})).filter(x=>(qName&&plainName(x.member.name).includes(qName))||[x.member.name,x.member.power,x.member.t1,x.member.type,x.member.kills].some(v=>String(v).toLowerCase().includes(q))).sort((a,b)=>(a.member.active===false)-(b.member.active===false)||(sort==='kills'?(Number(b.member.kills)||0)-(Number(a.member.kills)||0)||parseTHP(b.member.power)-parseTHP(a.member.power):sort==='t1'?parseT1(b.member.t1)-parseT1(a.member.t1)||parseTHP(b.member.power)-parseTHP(a.member.power):sort==='type'?typeRank(a.member.type)-typeRank(b.member.type)||parseTHP(b.member.power)-parseTHP(a.member.power):parseTHP(b.member.power)-parseTHP(a.member.power)));document.querySelector('#memberTable tbody').innerHTML=rows.map(x=>`<tr class="${x.member.active===false?'member-inactive':''}"><td><button type="button" class="member-link" data-progress="${esc(memberKey(x.member))}" title="Show progress">${esc(x.member.name)}</button>${memberStatusTag(x.member)}</td><td>${esc(x.member.power||'—')}</td><td>${esc(x.member.t1||'—')}</td><td>${esc(x.member.type||'—')}</td><td>${x.member.kills!==''?Number(x.member.kills).toLocaleString():'—'}</td><td class="row-actions">${x.member.active===false&&x.member.id?`<button class="mini-btn rename-member" data-rename="${esc(x.member.id)}">Changed name?</button>`:''}<button class="mini-btn edit-member" data-key="${esc(memberKey(x.member))}">Edit</button></td></tr>`).join('');{const a=activeMembers().length,off=members.length-a;document.getElementById('memberCount').textContent=a+' active member'+(a===1?'':'s')+(off?' \u00b7 '+off+' inactive':'')}document.getElementById('visibleMemberCount').textContent=rows.length+' shown';document.getElementById('memberEmptyState').hidden=rows.length!==0;updateCount();window.renderMemberLook?.(rows.map(x=>x.member));document.querySelectorAll('.edit-member').forEach(b=>b.onclick=()=>openMember(b.dataset.key));}
function openMember(key=null){{const d=document.getElementById('deleteMemberBtn');d.hidden=!key}const found=key?findMember(key):null;if(key&&!found){renderMembers();return alert('That member was changed or removed by someone else. The list has been refreshed.')}editingKey=key;document.getElementById('memberModalTitle').textContent=key?'Edit member':'Add member';const m=found||memberObj({});document.getElementById('memberNameInput').value=m.name;document.getElementById('memberPowerInput').value=m.power;document.getElementById('memberT1Input').value=m.t1;document.getElementById('memberTypeInput').value=m.type;document.getElementById('memberKillsInput').value=m.kills;document.getElementById('memberModal').hidden=false}
function closeMember(){document.getElementById('memberModal').hidden=true;editingKey=null}
document.getElementById('addMemberBtn').onclick=()=>openMember();document.getElementById('closeMemberModal').onclick=closeMember;document.getElementById('cancelMemberBtn').onclick=closeMember;
document.getElementById('deleteMemberBtn').onclick=async()=>{const m=editingKey?findMember(editingKey):null;if(!m)return alert('That member was already changed or removed. The list has been refreshed.'),renderMembers();if(!confirm('Delete '+m.name+' from the roster?'))return;document.getElementById('memberModal').hidden=true;if(!cloudReady){members=members.filter(x=>x!==m);saveLocal();renderMembers();return}if(!m.id)return alert('Refresh the page and try again.');await rosterWrite('Deleted '+m.name+'.',async()=>{const r=await api('/rest/v1/alliance_members?id=eq.'+encodeURIComponent(m.id),{method:'DELETE',headers:{Prefer:'return=representation'}});if(!r?.length)throw Error(m.name+' was already removed by someone else.')})};
document.getElementById('saveMemberBtn').onclick=async()=>{const m={name:document.getElementById('memberNameInput').value.trim(),power:document.getElementById('memberPowerInput').value.trim(),t1:document.getElementById('memberT1Input').value.trim(),type:fixType(document.getElementById('memberTypeInput').value),kills:document.getElementById('memberKillsInput').value.trim()};if(!m.name)return alert('Enter a member name.');const cur=editingKey?findMember(editingKey):null;if(editingKey&&!cur)return alert('This member was changed or removed by someone else while you were editing. Close this window and try again.');if(members.some(n=>n!==cur&&n.name.trim().toLowerCase()===m.name.toLowerCase()))return alert('That member is already in the roster.');if(!cloudReady){if(cur)Object.assign(cur,m);else members.push(memberObj(m));saveLocal();renderMembers();closeMember();return}if(cur&&!cur.id)return alert('Refresh the page and try again.');const btn=document.getElementById('saveMemberBtn');btn.disabled=true;const ok=await rosterWrite((cur?'Saved ':'Added ')+m.name+'.',async()=>{if(cur){const r=await api('/rest/v1/alliance_members?id=eq.'+encodeURIComponent(cur.id),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(memberPayload(m))});if(!r?.length)throw Error(cur.name+' was removed by someone else.')}else await api('/rest/v1/alliance_members',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify(memberPayload(m))})});btn.disabled=false;if(ok)closeMember()};
document.getElementById('memberSearch').oninput=renderMembers;document.getElementById('memberSort').onchange=renderMembers;document.getElementById('clearMemberSearch').onclick=()=>{document.getElementById('memberSearch').value='';document.getElementById('memberSort').value='thp';renderMembers()};
function parseCSV(text){const rows=[];let row=[],cell='',quote=false;for(let i=0;i<text.length;i++){const c=text[i],n=text[i+1];if(c==='"'&&quote&&n==='"'){cell+='"';i++}else if(c==='"')quote=!quote;else if(c===','&&!quote){row.push(cell);cell=''}else if((c==='\n'||c==='\r')&&!quote){if(c==='\r'&&n==='\n')i++;row.push(cell);if(row.some(v=>String(v).trim()))rows.push(row);row=[];cell=''}else cell+=c}row.push(cell);if(row.some(v=>String(v).trim()))rows.push(row);return rows}
const HEADERS=['alliance member','member name','member','player name','player','name','username'];function norm(v){return String(v??'').trim().toLowerCase().replace(/[^a-z0-9]+/g,' ')}
function prepareImport(rows,file){let h=null;for(let r=0;r<Math.min(rows.length,20)&&!h;r++){const z=rows[r].map(norm),i=z.findIndex(c=>HEADERS.includes(c));if(i>=0)h={r,name:i,power:z.findIndex(c=>c==='thp'||c==='power'),t1:z.findIndex(c=>c==='t1'),type:z.findIndex(c=>c==='type')}}if(!h)return alert('Could not find a member-name column.');const map=new Map();for(const r of rows.slice(h.r+1)){const name=String(r[h.name]??'').trim();if(!name)continue;map.set(name.toLowerCase(),{name,power:h.power>=0?String(r[h.power]??'').trim():'',t1:h.t1>=0?String(r[h.t1]??'').trim():'',type:h.type>=0?String(r[h.type]??'').trim():''})}importRows=[...map.values()];if(!importRows.length)return alert('No members found.');document.getElementById('importSummary').textContent=importRows.length+' members found in '+file+'. THP, T1 and Type will be imported when present.';document.getElementById('importPreview').innerHTML=importRows.map((m,i)=>`<div><span>${i+1}</span><strong>${esc(m.name)}</strong><small>${esc(m.power||'—')} · T1 ${esc(m.t1||'—')} · ${esc(m.type||'—')}</small></div>`).join('');document.getElementById('importModal').hidden=false}
const fileInput=document.getElementById('memberFileInput');document.getElementById('importMembersBtn').onclick=()=>fileInput.click();fileInput.onchange=async e=>{const f=e.target.files?.[0];if(!f)return;try{const buf=await f.arrayBuffer(),u=new Uint8Array(buf);if(u[0]===0x50&&u[1]===0x4b||u[0]===0xd0&&u[1]===0xcf){await loadLib('xlsx');workbook=XLSX.read(buf,{type:'array'});let s=workbook.SheetNames[0],sheetRows=null;for(const sn of workbook.SheetNames){const rr=XLSX.utils.sheet_to_json(workbook.Sheets[sn],{header:1,defval:'',raw:false});if(rr.slice(0,20).some(row=>row.map(norm).some(c=>HEADERS.includes(c)))){s=sn;sheetRows=rr;break}}prepareImport(sheetRows||XLSX.utils.sheet_to_json(workbook.Sheets[s],{header:1,defval:'',raw:false}),f.name)}else prepareImport(parseCSV(new TextDecoder().decode(buf)),f.name)}catch(err){alert('Could not read file: '+err.message)}e.target.value=''};
function closeImport(){document.getElementById('importModal').hidden=true;importRows=[]}document.getElementById('closeImportModal').onclick=closeImport;document.getElementById('cancelImportBtn').onclick=closeImport;document.getElementById('replaceRosterBtn').onclick=async()=>{if(!importRows.length)return;const rows=importRows.map(memberObj),byName=new Map(members.map(m=>[m.name.trim().toLowerCase(),m])),kept=new Set(),inserts=[],patches=[];for(const r of rows){const ex=byName.get(r.name.trim().toLowerCase());if(ex){kept.add(ex);const p={};if(r.name!==ex.name)p.name=r.name;for(const k of ['power','t1','type'])if(r[k]&&r[k]!==ex[k])p[k]=r[k];if(Object.keys(p).length)patches.push([ex,p])}else inserts.push(r)}const removes=members.filter(m=>!kept.has(m));if(!confirm('Import '+rows.length+' members?\n\n'+patches.length+' updated, '+inserts.length+' new, '+removes.length+' removed'+(removes.length?':\n'+removes.slice(0,15).map(m=>m.name).join(', ')+(removes.length>15?' …':''):'')+'\n\nKills and game data are kept for existing members.'))return;if(!cloudReady){for(const [ex,p] of patches)Object.assign(ex,p);members=members.filter(m=>kept.has(m)).concat(inserts);saveLocal();renderMembers();closeImport();return}closeImport();await rosterWrite('Imported '+rows.length+' members ('+patches.length+' updated, '+inserts.length+' new, '+removes.length+' removed).',async()=>{if(inserts.length)await api('/rest/v1/alliance_members',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify(inserts.map(memberPayload))});for(const [ex,p] of patches)if(ex.id)await api('/rest/v1/alliance_members?id=eq.'+encodeURIComponent(ex.id),{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify(p)});const ids=removes.filter(m=>m.id).map(m=>m.id);for(let i=0;i<ids.length;i+=50)await api('/rest/v1/alliance_members?id=in.('+ids.slice(i,i+50).map(encodeURIComponent).join(',')+')',{method:'DELETE',headers:{Prefer:'return=minimal'}})})};
const SUPA_URL='https://dznwbouaslgmdzfjglcm.supabase.co',KEY='sb_publishable_VXk1Hspaj07VMf8N5-QIfQ_SBfta9IB';let cloudReady=false,accessToken='',authSession=null,isEditor=false,editorCheckOk=false,refreshPromise=null,refreshTimer=null;const SESSION_KEY='unbeerable_session_v2',ANON_SESSION_KEY='unbeerable_anon_session_v2';localStorage.removeItem('unbeerable_access_token');setupAuthUI();
function cloudUI(ok,msg){document.body.classList.remove('loading');cloudReady=ok;document.getElementById('cloudStatus').classList.toggle('is-ok',!!ok);document.getElementById('cloudStatus').innerHTML='<span></span> '+(ok?'Connected':'Local data');document.getElementById('cloudSettingsStatus').textContent=ok?'Connected':'Not connected';document.getElementById('cloudMessage').textContent=msg;document.getElementById('pullCloudBtn').disabled=!ok}
async function api(path,options={},retried=false){const method=(options.method||'GET').toUpperCase();if(method!=='GET'&&path.startsWith('/rest/v1/')&&!path.startsWith('/rest/v1/rpc/')&&!isEditor)throw Error('Log in as an editor to make changes.');if(authSession&&!path.startsWith('/auth/')&&authSession.expires_at-Date.now()/1000<60)await refreshAuth();const headers={apikey:KEY,'Content-Type':'application/json',...(accessToken?{Authorization:'Bearer '+accessToken}:{}),...(options.headers||{})};const r=await fetch(SUPA_URL+path,{...options,headers});if(r.status===401&&!retried&&authSession&&!path.startsWith('/auth/')){if(await refreshAuth())return api(path,options,true)}if(!r.ok){let m='HTTP '+r.status;try{const j=await r.json();m=j.message||j.msg||j.error_description||j.error||m}catch{}throw Error(m)}if(r.status===204)return null;const t=await r.text();return t?JSON.parse(t):null}
function readSession(key){try{const s=JSON.parse(localStorage.getItem(key)||'null');return s?.access_token&&s?.refresh_token?s:null}catch{return null}}
function sessionFrom(d){if(!d?.access_token)return null;return{access_token:d.access_token,refresh_token:d.refresh_token,expires_at:d.expires_at||Math.floor(Date.now()/1000)+(d.expires_in||3600),user:d.user||null}}
function useSession(s){authSession=s;accessToken=s?.access_token||'';const anon=!!s?.user?.is_anonymous;if(s){localStorage.setItem(SESSION_KEY,JSON.stringify(s));if(anon)localStorage.setItem(ANON_SESSION_KEY,JSON.stringify(s))}else localStorage.removeItem(SESSION_KEY);clearTimeout(refreshTimer);if(s)refreshTimer=setTimeout(()=>refreshAuth(),Math.max(10,s.expires_at-Date.now()/1000-120)*1000)}
async function authPost(path,body){const r=await fetch(SUPA_URL+path,{method:'POST',headers:{apikey:KEY,'Content-Type':'application/json'},body:JSON.stringify(body)});const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.error_description||j.msg||j.message||j.error||('HTTP '+r.status));return j}
async function refreshAuth(){if(!authSession?.refresh_token)return false;if(!refreshPromise)refreshPromise=(async()=>{try{const s=sessionFrom(await authPost('/auth/v1/token?grant_type=refresh_token',{refresh_token:authSession.refresh_token}));if(!s)throw Error('no session');useSession(s);return true}catch(e){console.warn('Session refresh failed',e);return false}finally{refreshPromise=null}})();return refreshPromise}
async function anonymousSession(){const saved=readSession(ANON_SESSION_KEY);if(saved){authSession=saved;if(await refreshAuth())return true}const s=sessionFrom(await authPost('/auth/v1/signup',{data:{},gotrue_meta_security:{}}));if(!s)throw Error('Anonymous sign-in did not return a session. Enable Anonymous Sign-Ins in Supabase.');useSession(s);return true}
async function ensureAuth(){const saved=readSession(SESSION_KEY);if(saved){authSession=saved;accessToken=saved.access_token;if(saved.expires_at-Date.now()/1000>120){useSession(saved)}else if(!(await refreshAuth())){if(!saved.user?.is_anonymous)alert('Your editor login has expired. Please log in again.');useSession(null)}}if(!authSession)await anonymousSession();await checkEditor();return true}
async function checkEditor(){try{const r=await fetch(SUPA_URL+'/rest/v1/rpc/is_editor',{method:'POST',headers:{apikey:KEY,'Content-Type':'application/json',Authorization:'Bearer '+accessToken},body:'{}'});if(r.status===404){isEditor=true;editorCheckOk=false}else{isEditor=r.ok&&(await r.json())===true;editorCheckOk=r.ok}}catch{isEditor=false;editorCheckOk=false}applyRole()}
const EDITOR_ONLY_IDS=['importMembersBtn','addMemberBtn','saveVersusBtn','versusSaveStatus','archiveVersusBtn','undoVersusArchiveBtn','resetVersusBtn','versusPictureBtn','dsPictureBtn','dsSyncMainBtn','dsAddSkipped','dsSaveSkipped','csPictureBtn','csSyncMainBtn','undoTrainWeekBtn','generateTrainWeekBtn','trainStartNumber','resetRosterBtn'];
const EDITOR_INPUTS='.versus-result,[data-vteam],[data-ds-kind],[data-cs-kind],#dsSkipDate,#dsSkipMember,#trainStartNumber';
let roleObserver=null;
let roleKnown=false;function applyRole(){const viewer=!isEditor;document.body.classList.remove('connecting');if(!roleKnown){roleKnown=true;if(isEditor&&location.hash)openFromLink()}document.body.classList.toggle('viewer',viewer);if(viewer&&!PUBLIC_PAGES.some(id=>document.getElementById(id).classList.contains('active')))showPage('ranking');for(const id of EDITOR_ONLY_IDS){const el=document.getElementById(id);if(el)el.classList.add('editor-only')}const lock=()=>document.querySelectorAll(EDITOR_INPUTS).forEach(el=>{if(el.disabled!==viewer)el.disabled=viewer});lock();if(!roleObserver){let t=0;roleObserver=new MutationObserver(()=>{cancelAnimationFrame(t);t=requestAnimationFrame(()=>document.querySelectorAll(EDITOR_INPUTS).forEach(el=>{const v=!isEditor;if(el.disabled!==v)el.disabled=v}))});roleObserver.observe(document.querySelector('.main'),{childList:true,subtree:true})}const u=authSession?.user,btn=document.getElementById('authBtn');if(btn){const named=u&&!u.is_anonymous;if(named){const n=document.createElement('span');n.className='auth-name';n.textContent=(u.user_metadata?.name||u.email||'Editor').split('@')[0]+' · ';btn.replaceChildren(n,'Log out')}else btn.textContent='Editor login';btn.title=named?(isEditor?'Logged in as editor':'Logged in, but this account is not an editor'):'Log in to edit'}const badge=document.getElementById('roleBadge');if(badge){badge.textContent=isEditor?(editorCheckOk?'Editor':'Edit'):'View only';badge.classList.toggle('viewer-badge',!isEditor)}}
function setupAuthUI(){const av=document.querySelector('.top-actions .avatar');if(av){av.id='roleBadge';av.classList.add('role-badge');av.textContent='…'}const ta=document.querySelector('.top-actions');if(ta&&!document.getElementById('authBtn')){const b=document.createElement('button');b.id='authBtn';b.className='secondary auth-btn';b.textContent='Editor login';b.onclick=()=>{const u=authSession?.user;if(u&&!u.is_anonymous)logout();else openLogin()};ta.appendChild(b)}const nav=document.querySelector('.nav');if(nav&&!document.getElementById('viewerNavHint')){const h=document.createElement('button');h.id='viewerNavHint';h.className='viewer-nav-hint';h.type='button';h.innerHTML='🔒 Members, Train, Versus, Desert Storm and more<br><b>Editor login</b>';h.onclick=()=>openLogin();nav.appendChild(h)}if(!document.getElementById('loginModal')){const m=document.createElement('div');m.className='modal-backdrop';m.id='loginModal';m.hidden=true;m.innerHTML='<form class="modal" id="loginForm"><div class="modal-head"><h3>Editor login</h3><button type="button" class="modal-close" id="closeLoginModal">×</button></div><p class="muted small">R4/R5 only. Without a login you can see the Ranking, the Dashboard, the Competition, the Crystal Calculator and the Library; the other pages and all changes need an editor login.</p><label>Email<input id="loginEmail" type="email" autocomplete="username" required></label><label style="margin-top:12px">Password<input id="loginPassword" type="password" autocomplete="current-password" required></label><p class="roster-sync-error" id="loginError" hidden></p><div class="modal-actions"><button type="button" class="secondary" id="cancelLoginBtn">Cancel</button><button type="submit" class="primary" id="loginSubmitBtn">Log in</button></div></form>';document.body.appendChild(m);const close=()=>{m.hidden=true};document.getElementById('closeLoginModal').onclick=close;document.getElementById('cancelLoginBtn').onclick=close;document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!document.getElementById('loginModal').hidden)close()});document.getElementById('loginForm').onsubmit=async e=>{e.preventDefault();await login(document.getElementById('loginEmail').value.trim(),document.getElementById('loginPassword').value)}}}
function openLogin(){const m=document.getElementById('loginModal');document.getElementById('loginError').hidden=true;document.getElementById('loginPassword').value='';m.hidden=false;setTimeout(()=>document.getElementById('loginEmail').focus(),50)}
async function login(email,password){const err=document.getElementById('loginError'),btn=document.getElementById('loginSubmitBtn');btn.disabled=true;err.hidden=true;try{const s=sessionFrom(await authPost('/auth/v1/token?grant_type=password',{email,password}));if(!s)throw Error('Login failed.');useSession(s);await checkEditor();document.getElementById('loginModal').hidden=true;document.getElementById('loginPassword').value='';if(!isEditor)alert('You are logged in, but this account is not set up as an editor yet. Ask Robin to add it.');reloadCloudData()}catch(e){err.textContent=/invalid/i.test(e.message)?'Wrong email or password.':e.message;err.hidden=false}finally{btn.disabled=false}}
async function logout(){const tok=accessToken;try{await fetch(SUPA_URL+'/auth/v1/logout',{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+tok}})}catch{}useSession(null);authSession=null;accessToken='';try{await anonymousSession()}catch(e){cloudUI(false,'Cloud connection failed: '+e.message)}await checkEditor();reloadCloudData()}
function reloadCloudData(){if(!cloudReady)return;pullCloudRoster();loadRosterSyncStatus();loadRosterGrowth();loadSchedule();loadDailyChoices();loadSavedEvents();loadDesertStorm();loadCanyonStorm();loadTransfer();loadTrainData();loadVersusHistory();loadActiveVersus()}
async function readCloud(){return await api('/rest/v1/alliance_members?select=*&order=created_at.asc')}
function signedCompact(n){const x=Number(n)||0;return (x>0?'+':x<0?'−':'')+compactTHP(Math.abs(x))}
function growthClass(n){return Number(n)>0?'up':Number(n)<0?'down':'flat'}
// What the dashboard compares with: the last count of the day 7 days before the newest one. No count from around then:
// the first day after it, and the text says since when. The last count of a day, because a day can start with half a sync.
function growthBase(data){
 const day=x=>new Date(x.recorded_at).toLocaleDateString('sv-SE',{timeZone:'Europe/Stockholm'}),back=(d,n)=>new Date(Date.parse(d)-n*864e5).toISOString().slice(0,10);
 const days=new Map();for(const x of data)days.set(day(x),x);
 const now=day(data[data.length-1]),want=back(now,7),all=[...days.keys()].filter(d=>d<now),from=all.filter(d=>d<=want&&d>=back(want,2)).pop()||all.find(d=>d>want);
 return from?{row:days.get(from),text:from<=want?'in the last 7 days':'since '+new Date(from+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric',month:'short'})}:null;
}
async function loadRosterGrowth(){
 const powerEl=document.getElementById('dashboardPowerChange'),memberEl=document.getElementById('dashboardMemberChange'),trend=document.getElementById('dashboardGrowthTrend');
 if(!trend)return;
 try{
  const data=await api('/rest/v1/roster_growth_history?select=recorded_at,source_modified_at,member_count,total_thp,total_kills&order=recorded_at.desc&limit=90');data?.reverse();
  if(!data?.length)return;
  const first=data[0],last=data[data.length-1],base=growthBase(data),prev=base?.row;
  const powerDelta=prev?Number(last.total_thp)-Number(prev.total_thp):0,memberDelta=prev?last.member_count-prev.member_count:0,killDelta=prev?Number(last.total_kills||0)-Number(prev.total_kills||0):0;
  const totalPowerDelta=Number(last.total_thp)-Number(first.total_thp),totalMemberDelta=last.member_count-first.member_count,totalKillDelta=Number(last.total_kills||0)-Number(first.total_kills||0);
  if(powerEl){powerEl.className='metric-change '+growthClass(powerDelta);powerEl.textContent=prev?signedCompact(powerDelta)+' '+base.text:'First sync'}
  if(memberEl){memberEl.className='metric-change '+growthClass(memberDelta);memberEl.textContent=prev?(memberDelta>0?'+':'')+memberDelta+' '+base.text:'First sync'}const killEl=document.getElementById('dashboardKillsChange');if(killEl){killEl.className='metric-change '+growthClass(killDelta);killEl.textContent=prev?(killDelta>0?'+':'')+killDelta.toLocaleString()+' '+base.text:'First sync'}
  const gp=document.getElementById('growthPowerDelta'),gm=document.getElementById('growthMemberDelta'),gk=document.getElementById('growthKillsDelta'),gc=document.getElementById('growthSnapshotCount'),period=document.getElementById('growthPeriod');
  if(gp){gp.className=growthClass(totalPowerDelta);gp.textContent=data.length>1?signedCompact(totalPowerDelta):'—'}
  if(gm){gm.className=growthClass(totalMemberDelta);gm.textContent=data.length>1?(totalMemberDelta>0?'+':'')+totalMemberDelta:'—'}if(gk){gk.className=growthClass(totalKillDelta);gk.textContent=data.length>1?(totalKillDelta>0?'+':'')+totalKillDelta.toLocaleString():'—'}
  if(gc)gc.textContent=data.length;
  if(period)period.textContent=data.length>1?new Date(first.recorded_at).toLocaleDateString(undefined,{month:'short',day:'numeric'})+' → '+new Date(last.recorded_at).toLocaleDateString(undefined,{month:'short',day:'numeric'}):'Since '+new Date(last.recorded_at).toLocaleDateString(undefined,{month:'short',day:'numeric'});
  if(data.length<2){trend.innerHTML='<div class="train-empty">First sync: '+compactTHP(Number(last.total_thp))+' THP and '+last.member_count+' members. Growth shows here after the next sync.</div>';return}
  const vals=data.map(x=>Number(x.total_thp)),min=Math.min(...vals),max=Math.max(...vals),span=max-min||1,w=800,h=150,pad=14;
  const pts=data.map((x,i)=>{const px=pad+(i/(data.length-1))*(w-pad*2),py=h-pad-((Number(x.total_thp)-min)/span)*(h-pad*2);return px.toFixed(1)+','+py.toFixed(1)}).join(' ');
  trend.innerHTML='<svg viewBox="0 0 '+w+' '+h+'" role="img" aria-label="Total Power growth trend"><polyline points="'+pts+'" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg><div class="growth-axis"><span>'+new Date(first.recorded_at).toLocaleDateString()+' · '+compactTHP(Number(first.total_thp))+'</span><span>'+new Date(last.recorded_at).toLocaleDateString()+' · '+compactTHP(Number(last.total_thp))+'</span></div>';
 }catch(e){console.warn('Roster growth load failed',e);trend.innerHTML='<div class="train-empty">Growth history is temporarily unavailable.</div>'}
}
async function loadRosterSyncStatus(){
 const root=document.getElementById('rosterSyncStatus'),pill=document.getElementById('rosterSyncPill'),state=document.getElementById('rosterSyncState'),rows=document.getElementById('rosterSyncRows'),time=document.getElementById('rosterSyncTime'),source=document.getElementById('rosterSyncSource'),error=document.getElementById('rosterSyncError');
 if(!root)return;
 try{
   const data=await api('/rest/v1/roster_sync_status?source_key=eq.lw_sync&select=source_name,last_synced_at,row_count,status,error_message&limit=1');
   const x=data?.[0];
   if(!x){pill.textContent='No sync yet';state.textContent='Waiting';rows.textContent='—';time.textContent='—';root.classList.remove('sync-ok','sync-error');return}
   const ok=x.status==='ok';
   root.classList.toggle('sync-ok',ok);root.classList.toggle('sync-error',!ok);
   pill.textContent=ok?'Synced':'Sync error';state.textContent=ok?'OK':'Error';rows.textContent=Number.isFinite(Number(x.row_count))?Number(x.row_count).toLocaleString():'—';
   time.textContent=x.last_synced_at?new Date(x.last_synced_at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}):'—';
   const up=document.getElementById('strengthUpdated');if(up&&x.last_synced_at)up.textContent='Updated '+new Date(x.last_synced_at).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
   source.textContent=(x.source_name||'Game member list (lw_sync)')+' \u00b7 Google Drive file kept as backup';
   if(error){error.hidden=!x.error_message;error.textContent=x.error_message||''}
 }catch(e){
   root.classList.remove('sync-ok');root.classList.add('sync-error');pill.textContent='Unavailable';state.textContent='Could not read status';if(error){error.hidden=false;error.textContent=e.message}
 }
}
async function pullCloudRoster(){try{const data=await readCloud();members=(data||[]).filter(x=>x.name).map(memberObj);saveLocal();renderMembers();cloudUI(true,'Synced '+members.length+' shared member'+(members.length===1?'':'s')+'.');renderTrain()}catch(e){cloudUI(false,'Cloud read failed: '+e.message)}}
function memberPayload(m){return{name:m.name,power:m.power||null,t1:m.t1||null,type:m.type||null,kills:m.kills===''||m.kills==null?null:Math.max(0,Math.floor(Number(m.kills)||0))}}
let rosterBusy=false;
function rosterEditing(){return rosterBusy||!(document.getElementById('renameModal')?.hidden??true)||!document.getElementById('memberModal').hidden||!document.getElementById('importModal').hidden}
async function rosterWrite(okMsg,fn){rosterBusy=true;let ok=false,err='';try{await fn();ok=true}catch(e){err=/duplicate|unique/i.test(e.message)?'That name is already in the roster.':e.message}finally{rosterBusy=false}await pullCloudRoster();if(cloudReady)document.getElementById('cloudMessage').textContent=ok?okMsg:'Cloud write failed: '+err;if(!ok)alert('Could not save: '+err);return ok}
async function initCloud(){try{await ensureAuth();const data=await readCloud();members=(data||[]).filter(x=>x.name).map(memberObj);saveLocal();renderMembers();cloudUI(true,members.length?'Connected to shared roster.':'The shared roster is empty. Use Import member list to load members.');loadRosterSyncStatus();loadRosterGrowth();loadSchedule();loadDailyChoices();loadSavedEvents();loadDesertStorm();loadCanyonStorm();loadTransfer();loadTrainData();loadVersusHistory();loadActiveVersus();setInterval(()=>{if(cloudReady){if(isEditor&&!versusCloudLoaded)loadActiveVersus();if(!rosterEditing())pullCloudRoster();loadRosterSyncStatus();loadRosterGrowth();loadSchedule();loadDailyChoices();loadSavedEvents();desertShared.tick();canyonShared.tick();transferShared.tick()}},15000)}catch(e){cloudUI(false,'Cloud connection failed: '+e.message)}}

// Train lists live in the database (public.train_list) and are edited on the Train page.
// trainState[role].next_member_id = whose turn is next.
let trainList={conductor:[],vip:[]},trainListReady=false;
let trainTab='conductor',trainState={conductor:{next_member_id:null,cycle:1},vip:{next_member_id:null,cycle:1}},trainHistory=[];
const DAYS=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
function allianceNow(){const n=new Date();return new Date(n.getUTCFullYear(),n.getUTCMonth(),n.getUTCDate(),12)}
function mondayOf(offset=0){const d=allianceNow(),day=d.getDay()||7;d.setDate(d.getDate()-day+1+offset*7);return d}
function isoDate(d){return d.toISOString().slice(0,10)}
function currentWeekStart(){return isoDate(mondayOf(0))}
function comingWeekStart(){return isoDate(mondayOf(1))}
// Two trains per day since the game update of December 2026; from 20 Dec 2026 every day at 13:00 + 17:00 CET
function trainsPerDay(){return 2}
// Train times (CET), set by R4s under Settings > Message templates. Each row counts from its week on; no row = 13:00 and 17:00.
const TRAIN_TIMES_START={from_week:'',weekday:['13:00','17:00'],weekend:['13:00','17:00'],updated_at:null};
let trainTimes=[],trainTimesOk=false,trainTimesDraft=null;
function trainTimesFor(week){return [trainTimesDraft,...trainTimes].find(r=>r&&r.from_week<=week)||TRAIN_TIMES_START}
function trainTime(dayIndex,trainNo,week=currentWeekStart()){const r=trainTimesFor(week);return (dayIndex>4?r.weekend:r.weekday)[(trainNo||1)-1]||''}
function trainTimesLine(week){const {weekday:a,weekend:b}=trainTimesFor(week),two=x=>cetSt(x[0])+' and '+cetSt(x[1]);return a.join()===b.join()?'⏰ Two trains every day at '+two(a)+'.':'⏰ Two trains every day: Monday to Friday at '+two(a)+', Saturday and Sunday at '+two(b)+'.'}
async function loadTrainTimes(){try{trainTimes=await api('/rest/v1/train_times?select=from_week,weekday,weekend,updated_at&order=from_week.desc')||[];trainTimesOk=true}catch(e){console.warn('Train times failed to load',e);trainTimesOk=false}document.dispatchEvent(new Event('train-times-loaded'))}
function cetSt(t){const [h,m]=t.split(':').map(Number);return t+' CET / '+String((h+21)%24).padStart(2,'0')+':'+String(m).padStart(2,'0')+' ST'}
function trainNoOf(x){return Number(x?.train_no)||1}
function trainsInWeek(rows){return Math.max(1,...rows.map(trainNoOf))}
function trainRow(rows,role,day,trainNo){return rows.find(x=>x.role===role&&x.day_index===day&&trainNoOf(x)===trainNo)}
function currentTrainRows(){const week=currentWeekStart();return trainHistory.filter(x=>x.week_start===week)}
// every person in a list, in order, with the name and status from the roster
function trainPeople(role){const byId=new Map(members.filter(m=>m.id).map(m=>[m.id,m]));return trainList[role].slice().sort((a,b)=>a.position-b.position).map((x,i)=>{const m=byId.get(x.member_id);return{id:x.member_id,name:m?m.name:x.name,num:i+1,paused:!!x.paused,left:!m||m.active===false}})}
function eligibleQueue(role){return trainPeople(role).filter(p=>!p.left&&!p.paused)}
// index in eligibleQueue of the person whose turn it is (skips paused people and people who left)
function trainTurn(role,fromNum=null){const all=trainPeople(role),q=eligibleQueue(role),st=trainState[role]||{cycle:1};let num=fromNum;if(num===null)num=all.find(p=>p.id===st.next_member_id)?.num??1;const i=q.findIndex(p=>p.num>=num);return i<0?{index:0,cycle:(st.cycle||1)+(q.length?1:0)}:{index:i,cycle:st.cycle||1}}
function formatWeek(s){if(!s)return '—';const d=new Date(s+'T12:00:00'),e=new Date(d);e.setDate(e.getDate()+6);return d.toLocaleDateString(undefined,{month:'short',day:'numeric'})+' – '+e.toLocaleDateString(undefined,{month:'short',day:'numeric'})}
async function loadTrainData(){if(!cloudReady)return;loadTemplates();await loadTrainTimes();try{const order='&order=week_start.desc,day_index.asc';const hist=await api('/rest/v1/train_rotation_history?select=week_start,day_index,train_no,role,member_name,cycle'+order).catch(e=>/train_no/.test(e.message)?api('/rest/v1/train_rotation_history?select=week_start,day_index,role,member_name,cycle'+order).then(r=>{trainNoColumnMissing=true;return r}):Promise.reject(e));const [st,li]=await Promise.all([api('/rest/v1/train_rotation_state?select=role,next_member_id,cycle'),api('/rest/v1/train_list?select=role,member_id,name,position,paused&order=position.asc')]);(st||[]).forEach(x=>trainState[x.role]={next_member_id:x.next_member_id,cycle:x.cycle});trainList={conductor:(li||[]).filter(x=>x.role==='conductor'),vip:(li||[]).filter(x=>x.role==='vip')};trainListReady=true;trainHistory=(hist||[]).sort((a,b)=>a.week_start<b.week_start?1:a.week_start>b.week_start?-1:a.day_index-b.day_index||trainNoOf(a)-trainNoOf(b));renderTrain()}catch(e){console.warn('Train load failed',e)}}
var trainNoColumnMissing=false;
function trainFields(week,rows){const trains=trainsInWeek(rows);const lines=DAYS.map((day,i)=>{if(trains===1){const c=trainRow(rows,'conductor',i,1),v=trainRow(rows,'vip',i,1);return day+' — Driver: '+(c?.member_name||'—')+' | VIP: '+(v?.member_name||'—')}return day+'\n'+[1,2].map(t=>{const c=trainRow(rows,'conductor',i,t),v=trainRow(rows,'vip',i,t);return '🚂 '+cetSt(trainTime(i,t,week))+' — Driver: '+(c?.member_name||'—')+' | VIP: '+(v?.member_name||'—')}).join('\n')});const times=trains===1?'⏰ The train starts daily around '+cetSt('17:00')+', except Saturday and Sunday when it starts around '+cetSt('14:00')+'.':trainTimesLine(week);return{train_list:lines.join(trains===1?'\n':'\n\n'),times,week:shortDay(week)+' – '+shortDay(week,6)}}
function shortDay(iso,add=0){const d=new Date(iso+'T12:00:00');d.setDate(d.getDate()+add);return d.getDate()+' '+MONTHS[d.getMonth()].slice(0,3)}
function trainEmailMessage(){const week=comingWeekStart(),rows=trainHistory.filter(x=>x.week_start===week);return rows.length?fillTemplate(templateBody('train'),trainFields(week,rows)):''}
function renderTrainEmail(){const box=document.getElementById('trainEmailText'),btn=document.getElementById('copyTrainEmailBtn');if(!box)return;const msg=trainEmailMessage();box.value=msg;box.placeholder=msg?'':'Generate the coming week to create the message.';if(btn)btn.disabled=!msg}
async function copyTrainEmail(){const text=trainEmailMessage(),status=document.getElementById('trainCopyStatus');if(!text)return;try{await navigator.clipboard.writeText(text);if(status)status.textContent='Copied to clipboard.'}catch{const box=document.getElementById('trainEmailText');box.focus();box.select();document.execCommand('copy');if(status)status.textContent='Copied to clipboard.'}setTimeout(()=>{if(status)status.textContent=''},2500)}
function renderDashboardTrain(){window.renderOverview?.();const el=document.getElementById('dashboardTrainSchedule'),head=document.getElementById('dashboardTrainWeek');if(!el||!head)return;const week=currentWeekStart(),rows=currentTrainRows(),saved=trainHistory.some(x=>x.week_start===week),trains=trainsInWeek(rows);head.textContent='Trains this week · '+formatWeek(week)+(saved?'':' · not generated');el.innerHTML=DAYS.map((day,i)=>'<div class="dashboard-train-day"><span>'+day+'</span>'+Array.from({length:trains},(_,k)=>{const t=k+1,c=trainRow(rows,'conductor',i,t),v=trainRow(rows,'vip',i,t);return (trains>1?'<em class="train-time">'+trainTime(i,t)+' CET</em>':'')+'<div><small>DRIVER</small><strong>'+esc(c?.member_name||'—')+'</strong></div><div><small>VIP</small><strong>'+esc(v?.member_name||'—')+'</strong></div>'}).join('')+'</div>').join('')}
// both roles together, for next week or this week
var trainWeekTab='next';
function renderTrainWeek(){
 const week=trainWeekTab==='now'?currentWeekStart():comingWeekStart(),rows=trainHistory.filter(x=>x.week_start===week),box=document.getElementById('trainSchedule');document.getElementById('trainWeekLabel').textContent=formatWeek(week);
 document.querySelectorAll('[data-train-week]').forEach(b=>{const on=b.dataset.trainWeek===trainWeekTab;b.classList.toggle('active',on);b.setAttribute('aria-pressed',on)});
 document.getElementById('trainImageBtn').disabled=!rows.length;
 if(!rows.length){box.innerHTML='<div class="train-empty">'+(!trainListReady?'Loading the schedule…':trainWeekTab==='now'?'No trains were made for this week.':'Next week isn’t made yet. Press Generate coming week.')+'</div>';return}
 const n=trainsInWeek(rows),today=week===currentWeekStart()?(allianceNow().getDay()||7)-1:-1;
 box.innerHTML=DAYS.map((day,i)=>'<div class="tw-day'+(i===today?' today':'')+'"><h4>'+day+' <span>'+shortDay(week,i)+'</span></h4>'+Array.from({length:n},(_,k)=>{const d=trainRow(rows,'conductor',i,k+1),v=trainRow(rows,'vip',i,k+1);return '<div class="tw-train">'+(n>1?'<b>'+trainTime(i,k+1,week)+'<small>CET</small></b>':'')+'<div><strong>'+esc(d?.member_name||'—')+'</strong><small>Driver</small></div><div><strong>'+esc(v?.member_name||'—')+'</strong><small>VIP</small></div></div>'}).join('')+'</div>').join('');
}
document.querySelectorAll('[data-train-week]').forEach(b=>b.onclick=()=>{trainWeekTab=b.dataset.trainWeek;renderTrainWeek()});
function renderTrain(){renderDashboardTrain();renderTrainEmail();const role=trainTab,q=eligibleQueue(role),week=comingWeekStart();['conductor','vip'].forEach(r=>{const qq=eligibleQueue(r),tt=trainTurn(r);document.getElementById(r+'Progress').textContent=tt.index+'/'+qq.length;document.getElementById(r+'Cycle').textContent=(r==='vip'?' · VIP cycle ':'Driver cycle ')+tt.cycle});document.getElementById('trainQueueTitle').textContent=(role==='vip'?'VIP':'Driver')+' list';document.getElementById('trainEligibleCount').textContent=q.length+' in rotation';renderTrainWeek();renderTrainList();const weeks=[...new Set(trainHistory.map(x=>x.week_start))].sort().reverse();document.getElementById('trainHistory').innerHTML=weeks.length?weeks.map(w=>{const rows=trainHistory.filter(x=>x.week_start===w);return '<div class="train-history-week"><div class="train-history-head">'+formatWeek(w)+'</div><div class="train-history-grid">'+DAYS.map((d,i)=>{const tn=trainsInWeek(rows),names=r=>Array.from({length:tn},(_,k)=>trainRow(rows,r,i,k+1)?.member_name||'—').join(' / ');return '<div class="train-history-cell"><span>'+d+'</span><div>Driver: '+esc(names('conductor'))+'</div><div>VIP: '+esc(names('vip'))+'</div></div>'}).join('')+'</div></div>'}).join(''):'<div class="train-empty">No previous train rotations yet.</div>'}
// --- train list: view + edit ---------------------------------------------------
var trainPicked=null,trainAsk='',trainBusy=false,trainBoth=true,trainMsg={text:'',bad:false};
const trainRoleName=r=>r==='vip'?'VIP':'Driver';
function trainEditing(){const a=document.activeElement;return !!a&&!!a.closest&&!!a.closest('#trainQueue,#trainAdd')&&/^(INPUT|SELECT)$/.test(a.tagName)}
function renderTrainList(force=false){
 const box=document.getElementById('trainQueue'),add=document.getElementById('trainAdd');if(!box||!add)return;
 if(!force&&trainEditing())return;                       // don't redraw while someone is typing (auto-refresh)
 const role=trainTab,other=role==='vip'?'conductor':'vip',all=trainPeople(role),q=eligibleQueue(role),turn=trainTurn(role),next=q[turn.index],inList=new Set(all.map(p=>p.id)),free=activeMembers().filter(m=>m.id&&!inList.has(m.id)).sort(byName);
 const keep=document.getElementById('trainAddMember')?.value||'',where=document.getElementById('trainAddWhere')?.value||'last',opts=l=>l.map(m=>'<option value="'+esc(m.id)+'">'+esc(nameLabel(m.name))+'</option>').join('');
 add.innerHTML='<div class="train-add-row"><label>Add member<select id="trainAddMember"><option value="">'+(free.length?'Choose member…':'Everyone is in this list')+'</option>'+opts(free)+'</select></label><label>Place<select id="trainAddWhere"><option value="last">Last in the list</option><option value="next">Next in turn</option></select></label><button type="button" class="primary" data-train-act="add">Add</button></div><label class="train-both"><input type="checkbox" id="trainBoth" '+(trainBoth?'checked':'')+'> Add, remove, pause and replace in both lists (Driver and VIP)</label><p class="train-msg '+(trainMsg.bad?'bad':'')+'" id="trainMsg" role="status">'+esc(trainMsg.text)+'</p>';
 document.getElementById('trainAddMember').value=free.some(m=>m.id===keep)?keep:'';document.getElementById('trainAddWhere').value=where;
 if(!trainListReady){box.innerHTML='<div class="train-empty">Loading the list…</div>';return}
 if(!all.length){box.innerHTML='<div class="train-empty">The list is empty. Add members above.</div>';return}
 const scope=trainBoth&&trainList[other].some(x=>x.member_id===trainPicked)?'both lists':'the '+trainRoleName(role)+' list';
 box.innerHTML=all.map(p=>{
  const isNext=next&&p.id===next.id,used=next&&p.num<next.num,open=p.id===trainPicked,tag=p.left?'Not in alliance':p.paused?'Paused':isNext?'Next':'';
  let h='<button type="button" class="train-person'+(used?' used':'')+(isNext?' next':'')+(p.left||p.paused?' off':'')+(open?' open':'')+'" data-train-pick="'+esc(p.id)+'" aria-expanded="'+open+'"><span class="num">'+p.num+'</span><strong>'+esc(p.name)+'</strong>'+(tag?'<em>'+tag+'</em>':'')+'</button>';
  if(open){
   const btn=(act,label,cls='secondary')=>'<button type="button" class="'+cls+'" data-train-act="'+act+'">'+label+'</button>';
   if(trainAsk==='remove')h+='<div class="train-actions"><span>Remove <b>'+esc(p.name)+'</b> from '+scope+'?</span>'+btn('remove','Yes, remove','danger-outline')+btn('cancel','Cancel')+'</div>';
   else if(trainAsk==='replace')h+='<div class="train-actions"><label>Who takes the place of '+esc(p.name)+'?<select id="trainNewMember"><option value="">Choose member…</option>'+opts(free)+'</select></label>'+btn('replace','Replace in '+scope,'primary')+btn('cancel','Cancel')+'</div>';
   else h+='<div class="train-actions">'+(p.left||p.paused||isNext?'':btn('next','Make next'))+'<label>Move to #<input id="trainMoveTo" type="number" min="1" max="'+all.length+'" value="'+p.num+'"></label>'+btn('move','Move')+(p.left?'':btn(p.paused?'resume':'pause',p.paused?'Resume':'Pause'))+btn('ask-replace',p.left?'New name / replace':'Replace')+btn('ask-remove','Remove','danger-outline')+'</div>';
  }
  return h}).join('');
}
async function editTrainList(act){
 if(trainBusy)return;
 const role=trainTab,p=trainPeople(role).find(x=>x.id===trainPicked),nameOf=id=>members.find(m=>m.id===id)?.name||'';
 if(act==='cancel'){trainAsk='';return renderTrainList(true)}
 if(act==='ask-remove'||act==='ask-replace'){trainAsk=act.slice(4);trainMsg={text:'',bad:false};return renderTrainList(true)}
 const both=trainBoth&&['add','remove','pause','resume','replace'].includes(act),body={p_roles:both?['conductor','vip']:[role],p_action:act,p_member:p?.id||null,p_to:null,p_new:null};let done='';
 const fail=t=>{trainMsg={text:t,bad:true};const el=document.getElementById('trainMsg');if(el){el.textContent=t;el.classList.add('bad')}};
 if(act==='add'){body.p_member=document.getElementById('trainAddMember').value;if(!body.p_member)return fail('Choose a member to add first.');if(document.getElementById('trainAddWhere').value==='next')body.p_to=0;done=nameOf(body.p_member)+' was added'}
 else if(!p)return;
 else if(act==='move'){const n=Number(document.getElementById('trainMoveTo').value);if(!Number.isInteger(n)||n<1||n>trainList[role].length)return fail('Enter a number between 1 and '+trainList[role].length+'.');if(n===p.num)return fail(p.name+' is already #'+n+'.');body.p_to=n;done=p.name+' was moved to #'+n}
 else if(act==='replace'){body.p_new=document.getElementById('trainNewMember').value;if(!body.p_new)return fail('Choose who takes the place first.');done=nameOf(body.p_new)+' took the place of '+p.name}
 else done=p.name+({remove:' was removed',pause:' is paused and will be skipped until you press Resume',resume:' is back in the rotation',next:' is next in turn'}[act]||' was changed');
 trainBusy=true;document.querySelectorAll('[data-train-act]').forEach(b=>b.disabled=true);
 try{await api('/rest/v1/rpc/train_list_edit',{method:'POST',body:JSON.stringify(body)});trainMsg={text:done+' ('+(both?'both lists':trainRoleName(role)+' list')+').',bad:false};trainAsk='';if(act==='remove'||act==='replace'||act==='add')trainPicked=null;document.activeElement?.blur?.();const sel=document.getElementById('trainAddMember');if(sel&&act==='add')sel.value=''}
 catch(e){trainMsg={text:'Not saved: '+e.message,bad:true};document.activeElement?.blur?.()}
 finally{trainBusy=false;await loadTrainData();renderTrainList(true)}
}
document.getElementById('train').addEventListener('click',e=>{const a=e.target.closest('[data-train-act]');if(a)return void editTrainList(a.dataset.trainAct);const b=e.target.closest('[data-train-pick]');if(b){trainPicked=trainPicked===b.dataset.trainPick?null:b.dataset.trainPick;trainAsk='';renderTrainList(true)}});
document.getElementById('train').addEventListener('change',e=>{if(e.target.id==='trainBoth'){trainBoth=e.target.checked;e.target.blur();renderTrainList(true)}});
async function setTrainTurn(role,id,index,cycle){await api('/rest/v1/train_rotation_state?role=eq.'+role,{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({next_member_id:id,next_index:index,cycle,updated_at:new Date().toISOString()})})}
async function generateRole(role,week,startNumber=null){if(trainNoColumnMissing)throw Error('The database needs the two-trains update first (see supabase-two-trains.sql).');if(trainHistory.some(x=>x.week_start===week&&x.role===role))return;const q=eligibleQueue(role);if(!q.length)throw Error('Nobody in the '+role+' list can be scheduled.');if(startNumber!==null&&(!Number.isInteger(startNumber)||startNumber<1||startNumber>trainList[role].length))throw Error('Start # for '+role+' must be between 1 and '+trainList[role].length+'.');let {index,cycle}=trainTurn(role,startNumber);const rows=[];for(let day=0;day<7;day++)for(let t=1;t<=trainsPerDay();t++){rows.push({week_start:week,day_index:day,train_no:t,role,member_name:q[index].name,cycle});index++;if(index>=q.length){index=0;cycle++}}await api('/rest/v1/train_rotation_history',{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify(rows)});await setTrainTurn(role,q[index].id,index,cycle)}
async function undoTrainWeek(){if(!cloudReady)return alert('Connect to the shared cloud first.');const week=comingWeekStart(),rows=trainHistory.filter(x=>x.week_start===week);if(!rows.length)return alert('There is no coming Train week to undo.');const per=rows.filter(x=>x.role==='conductor').length;if(!confirm('Undo the coming week? This removes all '+per+' Driver and '+per+' VIP assignments from history so you can generate it again.'))return;const lost=[];try{for(const role of ['conductor','vip']){const roleRows=rows.filter(x=>x.role===role).sort((a,b)=>a.day_index-b.day_index||trainNoOf(a)-trainNoOf(b)),first=roleRows[0];if(!first)continue;const p=trainPeople(role).find(x=>x.name.toLocaleLowerCase()===first.member_name.toLocaleLowerCase());if(p)await setTrainTurn(role,p.id,Math.max(0,eligibleQueue(role).findIndex(x=>x.id===p.id)),first.cycle);else lost.push((role==='vip'?'VIP':'Driver')+': '+first.member_name)}await api('/rest/v1/train_rotation_history?week_start=eq.'+week,{method:'DELETE',headers:{Prefer:'return=minimal'}});document.getElementById('trainStartNumber').value='';await loadTrainData();if(lost.length)alert('The week is removed, but the first person is no longer in the list ('+lost.join(', ')+'). Check who is next in the list and press "Make next" on the right person if needed.')}catch(e){alert('Could not undo Train week: '+e.message);await loadTrainData()}}
async function generateTrainWeek(){if(!cloudReady)return alert('Connect to the shared cloud first.');if(!trainListReady)return alert('The train lists have not loaded yet. Press Refresh and try again.');const week=comingWeekStart();if(trainHistory.some(x=>x.week_start===week))return alert('The coming week has already been generated.');const raw=document.getElementById('trainStartNumber').value.trim();const chosen=raw===''?null:Number(raw);try{await generateRole('conductor',week,chosen);await generateRole('vip',week,chosen);await loadTrainData()}catch(e){alert('Could not generate train week: '+e.message);await loadTrainData()}}
document.querySelectorAll('[data-train-tab]').forEach(b=>b.onclick=()=>{trainTab=b.dataset.trainTab;trainPicked=null;trainAsk='';document.querySelectorAll('[data-train-tab]').forEach(x=>x.classList.toggle('active',x===b));renderTrain()});document.getElementById('generateTrainWeekBtn').onclick=generateTrainWeek;document.getElementById('copyTrainEmailBtn').onclick=copyTrainEmail;document.getElementById('undoTrainWeekBtn').onclick=undoTrainWeek;document.getElementById('trainRefreshBtn').onclick=loadTrainData;

document.getElementById('generateDailyEmailBtn').onclick=generateDailyEmail;document.getElementById('undoDailyEmailBtn').onclick=undoDailyEmail;document.getElementById('copyDailyEmailBtn').onclick=copyDailyEmail;
document.getElementById('versusPictureBtn').onclick=()=>document.getElementById('versusPictureInput').click();
document.getElementById('versusPictureInput').onchange=e=>scanVersusPicture(e.target.files[0]);
document.getElementById('versusApplyOcrBtn').onclick=applyVersusOcr;
document.getElementById('versusCancelOcrBtn').onclick=cancelVersusOcr;
document.getElementById('saveVersusBtn').onclick=()=>saveVersusCloud(true);
document.getElementById('archiveVersusBtn').onclick=archiveVersus;
document.getElementById('undoVersusArchiveBtn').onclick=undoLatestVersusArchive;
document.getElementById('resetVersusBtn').onclick=resetVersus;
document.getElementById('nextRotationBtn').onclick=nextRotationBlock;document.getElementById('undoRotationBtn').onclick=undoRotationBlock;
document.getElementById('pullCloudBtn').onclick=pullCloudRoster;document.getElementById('resetRosterBtn').onclick=async()=>{if(prompt('This deletes ALL '+members.length+' members from the shared roster for everyone. Type DELETE to confirm.')!=='DELETE')return;if(!cloudReady){members=[];saveLocal();renderMembers();return}await rosterWrite('Shared roster cleared.',()=>api('/rest/v1/alliance_members?id=not.is.null',{method:'DELETE',headers:{Prefer:'return=minimal'}}))};


const SHINY_SERVERS={"A":["678","683","684","685","690","691","697","698","699","707","708","715","722","723","724","725","726","732","733","738","739","740","741","742","748","749","750","756","765","766","767","768","773","774","775","776","784","785","793","794","801","802","803"],"B":["679","680","686","687","688","692","693","694","700","701","702","709","710","716","717","718","719","727","728","734","735","743","744","751","757","758","759","760","761","769","770","777","778","786","787","795","796","797","804"],"C":["677","681","682","689","695","696","703","704","705","706","711","712","713","714","720","721","729","730","731","736","737","745","746","747","752","753","754","755","762","763","764","771","772","779","780","781","782","783","788","789","790","791","792","798","799","800"]};
function shinyGroupForDate(d){const serial=Math.round((Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())-Date.UTC(2026,6,1))/86400000),cycle=((serial%3)+3)%3;return cycle===0?'A':cycle===1?'B':'C'}
function emailEventLine(e){return '* '+eventTimes(e.time)+' : '+eventTitle(e)}
function dailyFields(){const d=allianceNow(),events=eventsForDate(d),day=d.getDay(),reminders=[];for(const k of ['ds','canyon'])if(reminderOn(k,d))reminders.push('* '+REMINDERS[k].line);const vs=vsLine(d);if(vs)reminders.push('* '+vs);for(const k of ['wanted','rampage'])if(reminderOn(k,d))reminders.push('* '+REMINDERS[k].line);const group=shinyGroupForDate(d),servers=SHINY_SERVERS[group],shiny=servers?servers.map(x=>'#'+x).join(' '):'Group '+group+' secret-task servers';return{events:events.map(emailEventLine).join('\n')||'* Free time',reminders:reminders.length?reminders.join('\n'):'* No active reminders',shiny_servers:shiny,weekday:['Sunday',...DAYS][day],date:d.getDate()+' '+MONTHS[d.getMonth()]}}
function dailyAllianceEmail(){return fillTemplate(templateBody('daily'),dailyFields())}
let previousDailyEmail=null;
function generateDailyEmail(){const box=document.getElementById('dailyEmailText'),btn=document.getElementById('copyDailyEmailBtn'),undo=document.getElementById('undoDailyEmailBtn'),status=document.getElementById('dailyEmailStatus');if(!box)return;previousDailyEmail=box.value;box.value=dailyAllianceEmail();if(btn)btn.disabled=false;if(undo)undo.disabled=false;if(status)status.textContent='Written from today’s schedule. Press Undo to get the old one back.'}
function undoDailyEmail(){const box=document.getElementById('dailyEmailText'),undo=document.getElementById('undoDailyEmailBtn'),copy=document.getElementById('copyDailyEmailBtn'),status=document.getElementById('dailyEmailStatus');if(!box||previousDailyEmail===null)return;box.value=previousDailyEmail;previousDailyEmail=null;if(copy)copy.disabled=!box.value;if(undo)undo.disabled=true;if(status)status.textContent='Undone. The previous message is back.'}
async function copyDailyEmail(){const box=document.getElementById('dailyEmailText'),status=document.getElementById('dailyEmailStatus');if(!box?.value)return;try{await navigator.clipboard.writeText(box.value)}catch{box.focus();box.select();document.execCommand('copy')}if(status)status.textContent='Copied to clipboard.';setTimeout(()=>{if(status)status.textContent=''},2500)}
// always this month and the next five; the 3-day cycle goes on by itself
let shinyDrawn='';
function renderShinyCalendar(){
 const root=document.getElementById('shinyCalendar'),now=allianceNow(),today=dayKey(now);if(!root||shinyDrawn===today)return;shinyDrawn=today;
 const months=Array.from({length:6},(_,i)=>new Date(now.getFullYear(),now.getMonth()+i,1,12)),last=months[5],name=d=>MONTHS[d.getMonth()],sameYear=months[0].getFullYear()===last.getFullYear();
 document.getElementById('shinyPeriod').textContent=name(months[0])+(sameYear?'':' '+months[0].getFullYear())+'–'+name(last)+' '+last.getFullYear();
 root.innerHTML=months.map(first=>{const y=first.getFullYear(),m=first.getMonth(),cells=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d=>'<span class="dow">'+d+'</span>');
  for(let i=0;i<first.getDay();i++)cells.push('<span class="blank"></span>');
  for(let day=1;day<=new Date(y,m+1,0).getDate();day++){const d=new Date(y,m,day,12),group=shinyGroupForDate(d),key=dayKey(d);cells.push('<span class="day shiny-'+group.toLowerCase()+(key===today?' now':'')+'" data-shiny-date="'+key+'" data-shiny-group="'+group+'" title="Group '+group+(key===today?' · today':'')+'">'+day+'</span>')}
  return '<div class="shiny-month"><h4>'+name(first)+' '+y+'</h4><div class="shiny-grid">'+cells.join('')+'</div></div>'}).join('');
}


const ROTATION_ANCHOR=new Date(2026,8,28,12);let rotationBlock=Math.max(0,Math.floor((allianceNow()-ROTATION_ANCHOR)/86400000/28));
// Alliance Exercise moved one day later from 16 Dec 2026, first one on 17 Dec (Zombie Siege follows it, so the 3-day pattern keeps its order)
// Canyon Storm is paused in the game; set to false when it returns
var CANYON_STORM_PAUSED=true;
var ROTATION_SHIFT_DATE=new Date(2026,11,16,12);
// Events of one day. A day edited by an R4 has a saved list (public.schedule_days) and uses exactly
// that; every other day follows the automatic rules. Discord (discord_notify.events_for) does the same.
// Times are "CET" as used on this site: UTC+1 all year, server time is 3 hours earlier.
// Discord reminds of an event only when "remind" is ticked and saved (discord_notify.remind_events),
// once per event and day. "id" keeps that true when an event that can occur twice is edited.
const EVENT_KINDS={zombie:{icon:'🧟',title:'Zombie Siege',time:'20:00'},exercise:{icon:'🪖',title:'Alliance Exercise',time:'21:00'},canyon:{icon:'🏜️',title:'Canyon Storm',time:'15:00'},desert_a:{icon:'🌪️',title:'Desert Storm Team A',time:'12:00'},desert_b:{icon:'🌪️',title:'Desert Storm Team B',time:'21:00'},glacieradon:{icon:'🧊',title:'Glacieradon',time:'',many:true},season_war:{icon:'⚔️',title:'Season War',time:'',many:true},svs_war:{icon:'🛡️',title:'SvS War',time:'',many:true},capitol:{icon:'👑',title:'Capitol Conquest',time:'',many:true},capture:{icon:'🏰',title:'Capture',time:'',many:true},custom:{icon:'📌',title:'',time:'',many:true}};
let scheduleDays={},scheduleReady=false;
function dayKey(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function hourText(t,shift=0){const [h,m]=t.split(':').map(Number);return (h+24+shift)%24+'h'+(m?String(m).padStart(2,'0'):'')}
function eventTimes(t){return hourText(t)+' CET / '+hourText(t,-3)+' ST'}
function eventTitle(e){return e.kind==='custom'?e.title:EVENT_KINDS[e.kind].title}
function sortEvents(list){const k=Object.keys(EVENT_KINDS);return list.map((e,i)=>[e,i]).sort((x,y)=>x[0].time.localeCompare(y[0].time)||k.indexOf(x[0].kind)-k.indexOf(y[0].kind)||x[1]-y[1]).map(x=>x[0])}
function automaticEvents(d){const noon=new Date(d.getFullYear(),d.getMonth(),d.getDate(),12),serial=Math.round((noon-ROTATION_ANCHOR)/86400000)-(noon>=ROTATION_SHIFT_DATE?1:0),day=d.getDay(),allianceExercise=((((serial-1)%3)+3)%3===0),zombieDue=((((serial-2)%3)+3)%3===0),kinds=[];if(zombieDue&&day!==5&&day!==6&&!allianceExercise)kinds.push('zombie');if(allianceExercise)kinds.push('exercise');if(day===4&&!CANYON_STORM_PAUSED)kinds.push('canyon');if(day===5)kinds.push('desert_a','desert_b');return sortEvents(kinds.map(kind=>({kind,time:EVENT_KINDS[kind].time})))}
function eventsForDate(d){const saved=scheduleDays[dayKey(d)];return saved?sortEvents(saved.events):automaticEvents(d)}
// the texts shown in the calendar and on the dashboard (not escaped: use esc)
function rotationEventsForDate(d){const list=eventsForDate(d),b=list.find(e=>e.kind==='desert_b'),both=b&&list.some(e=>e.kind==='desert_a'),out=[];for(const e of list){if(both&&e===b)continue;if(both&&e.kind==='desert_a')out.push('🌪️ Desert Storm · Team A '+eventTimes(e.time)+' · Team B '+eventTimes(b.time));else out.push(EVENT_KINDS[e.kind].icon+' '+eventTitle(e)+' · '+eventTimes(e.time))}return out.length?out:['🆓 Free time']}
async function loadSchedule(){if(!cloudReady)return;try{const rows=await api('/rest/v1/schedule_days?select=day,events,updated_at')||[],next=Object.fromEntries(rows.map(r=>[r.day,r]));if(scheduleReady&&JSON.stringify(next)===JSON.stringify(scheduleDays))return;scheduleDays=next;scheduleReady=true;renderSchedule()}catch(e){console.warn('Schedule failed to load',e)}}
function renderSchedule(){renderRotationCalendar();renderDashboardToday();document.dispatchEvent(new Event('schedule-changed'))}
function blockStart(block=rotationBlock){const d=new Date(ROTATION_ANCHOR);d.setDate(d.getDate()+block*28);return d}
function renderRotationCalendar(){const body=document.getElementById('rotationCalendarBody');if(!body)return;const start=blockStart(),days=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'],counts={marshal:0,zombie:0,canyon:0,desert:0,other:0,free:0},todayKey=dayKey(allianceNow());body.innerHTML=days.map((name,di)=>'<tr><th>'+name+'</th>'+[0,1,2,3].map(w=>{const d=new Date(start);d.setDate(d.getDate()+w*7+di);const ev=rotationEventsForDate(d),kinds=eventsForDate(d).map(e=>e.kind),key=dayKey(d);if(!kinds.length)counts.free++;if(kinds.some(k=>k.startsWith('desert')))counts.desert++;kinds.forEach(k=>{if(k==='exercise')counts.marshal++;else if(k==='zombie')counts.zombie++;else if(k==='canyon')counts.canyon++;else if(!k.startsWith('desert'))counts.other++});return '<td class="'+(key===todayKey?'cal-today':'')+'"><button type="button" class="cal-day" data-day="'+key+'"><span class="cal-date">'+d.getDate()+' '+MONTHS[d.getMonth()].slice(0,3)+(scheduleDays[key]?'<em>Changed</em>':'')+'</span>'+ev.map(esc).join('<br>')+'</button></td>'}).join('')+'</tr>').join('');document.getElementById('rotationTotals').innerHTML='<div><strong>'+counts.marshal+'</strong><span>🪖 Marshal</span></div><div><strong>'+counts.zombie+'</strong><span>🧟 Zombie Siege</span></div><div><strong>'+counts.canyon+'</strong><span>🏜️ Canyon Storm</span></div><div><strong>'+counts.desert+'</strong><span>🌪️ Desert Storm</span></div><div><strong>'+counts.other+'</strong><span>📌 Other events</span></div><div><strong>'+counts.free+'</strong><span>🆓 Free days</span></div>';const finish=new Date(start);finish.setDate(finish.getDate()+27);document.getElementById('rotationBlockLabel').textContent='4 weeks';const undo=document.getElementById('undoRotationBtn');if(undo)undo.disabled=rotationBlock<=0;document.getElementById('rotationRange').textContent=start.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})+' – '+finish.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'})}
function renderDashboardToday(){window.renderOverview?.()}

function nextRotationBlock(){rotationBlock++;renderRotationCalendar()}
function undoRotationBlock(){if(rotationBlock<=0)return;rotationBlock--;renderRotationCalendar()}
function automaticVsStrategy(){
 const idx=versusData.teams.findIndex(t=>(t.name||'').trim().toUpperCase()==='8EER');if(idx<0)return{strategy:'',reason:'8EER is not in the active tournament.'};
 let week=1;for(let w=1;w<=VERSUS_WEEKS;w++){if(!resultFor(idx,w)){week=w;break}week=Math.min(w+1,VERSUS_WEEKS)}
 const pair=versusPairings(week).find(p=>p.a===idx||p.b===idx);if(!pair)return{strategy:'',week,reason:'Complete the previous week to generate the next opponent.'};
 const oi=pair.a===idx?pair.b:pair.a,opp=versusData.teams[oi],mp=parseVersusPower(versusData.teams[idx].power),op=parseVersusPower(opp.power);
 if(!mp||!op)return{strategy:'',week,opponent:opp.name,reason:'Enter Power for both alliances to set the VS strategy.'};
 if(mp===op)return{strategy:'',week,opponent:opp.name,reason:'Entered power is tied, so no automatic Push/Save is selected.'};
 return{strategy:mp>op?'push':'save',week,opponent:opp.name,reason:mp>op?'8EER is the power-based favorite.':'Opponent is the power-based favorite.'}
}
// Reminders and VS strategy. Without a choice by an R4 they follow the automatic rules; a choice is
// saved in public.daily_choices: reminders per day, VS strategy ("vs") on the Monday of its week.
// Discord (discord_notify.daily_text) uses the same rules.
const REMINDERS={ds:{title:'Desert Storm',line:'Register to DS',info:'Automatic Monday – Wednesday',auto:d=>[1,2,3].includes(d.getDay())},canyon:{title:'Canyon Storm',line:'Register to Canyon Storm',info:'Automatic Saturday – Tuesday',pausedInfo:'Paused in the game, so off unless you turn it on',auto:d=>[6,0,1,2].includes(d.getDay())&&!CANYON_STORM_PAUSED},wanted:{title:'Wanted Code',line:'Attack Wanted Code',info:'Off unless you turn it on',auto:()=>false},rampage:{title:'Rampage Bosses',line:'Attack Rampage Bosses',info:'Off unless you turn it on',auto:()=>false}};
let dailyChoices={},choiceBusy=false,choicesLoaded=false;
function weekKey(d){const m=new Date(d);m.setDate(m.getDate()-(m.getDay()||7)+1);return dayKey(m)}
function reminderChoice(k,d){const v=dailyChoices[dayKey(d)]?.[k];return typeof v==='boolean'?v:null}
function reminderOn(k,d){return reminderChoice(k,d)??REMINDERS[k].auto(d)}
function vsChoice(d){const v=dailyChoices[weekKey(d)]?.vs;return v==='push'||v==='save'?v:''}
// one day can differ from its week: {mode:'push'|'save',max:number in millions or null}. There is no VS on Sunday.
function vsDay(d){const v=dailyChoices[dayKey(d)]?.vs_day;return d.getDay()&&v&&(v.mode==='push'||v.mode==='save')?v:null}
function vsLine(d){const v=vsDay(d),w=vsStrategy(d);return v?(v.mode==='push'?'Push day in VS':'Eco / Save day in VS')+(v.max?', max '+v.max+'M':''):w==='save'?'Eco / Save week in VS':w==='push'?'Push week in VS':''}
function vsShort(d){const v=vsDay(d),w=vsStrategy(d);return v?'VS today: '+(v.mode==='push'?'Push':'Save')+(v.max?', max '+v.max+'M':''):'VS this week: '+(w==='push'?'Push':w==='save'?'Save':'not set yet')}
function vsStrategy(d){return vsChoice(d)||automaticVsStrategy().strategy}
// visitors get only push or save, of this week and today (supabase-vs-plan.sql)
async function loadDailyChoices(){if(!cloudReady||choiceBusy)return;const editor=isEditor;try{const rows=(editor?await api('/rest/v1/daily_choices?select=day,choices&day=gte.'+weekKey(allianceNow())):await api('/rest/v1/rpc/vs_plan',{method:'POST',body:'{}'}))||[];if(choiceBusy||editor!==isEditor)return;const next=Object.fromEntries(rows.map(r=>[r.day,r.choices]));if(!choicesLoaded||JSON.stringify(next)!==JSON.stringify(dailyChoices)){choicesLoaded=true;dailyChoices=next;renderReminders()}}catch(e){console.warn('Reminders failed to load',e)}}
async function saveDailyChoice(day,key,value){
 const status=document.getElementById(key==='vs'||key==='vs_day'?'vsMsg':'reminderMsg');if(choiceBusy)return;choiceBusy=true;renderReminders();let text='',ok=false;
 try{await api('/rest/v1/rpc/set_daily_choice',{method:'POST',body:JSON.stringify({p_day:day,p_key:key,p_value:value})});const c={...dailyChoices[day]};if(value===null)delete c[key];else c[key]=value;dailyChoices[day]=c;ok=true;
  text='Saved for everyone.';if(document.getElementById('dailyEmailText')?.value){text+=' Remember to generate today’s message again.';document.getElementById('dailyEmailStatus').textContent='The reminders were changed. Press Generate message again.'}
 }catch(e){text='Not saved: '+e.message}
 choiceBusy=false;renderReminders();if(status)status.innerHTML='<p class="'+(ok?'good':'bad')+'">'+esc(text)+'</p>';
}
function renderReminders(){
 const d=allianceNow(),label=document.getElementById('reminderDay'),list=document.getElementById('reminderList'),vs=document.getElementById('vsChoices');if(!list||!vs)return;
 const focus=list.contains(document.activeElement)||vs.contains(document.activeElement)?document.activeElement.dataset:null;
 if(label)label.textContent=['Sunday',...DAYS][d.getDay()];
 const put=(el,html)=>{if(el.innerHTML!==html){el.innerHTML=html}};
 put(list,Object.entries(REMINDERS).map(([k,r])=>{const on=reminderOn(k,d),own=reminderChoice(k,d)!==null&&reminderChoice(k,d)!==r.auto(d);return '<button type="button" class="reminder-card'+(on?' active':'')+'" data-reminder="'+k+'" aria-pressed="'+on+'"'+(choiceBusy?' aria-disabled="true"':'')+'><div><strong>'+r.title+'</strong><em>'+(on?'On today':'Off today')+'</em></div><p>'+r.line+'</p><span>'+(own?'Changed by an R4 for today':k==='canyon'&&CANYON_STORM_PAUSED?r.pausedInfo:r.info)+'</span></button>'}).join(''));
 const choice=vsChoice(d),auto=automaticVsStrategy(),now=vsStrategy(d),name={push:'Push in VS',save:'Save in VS'};
 put(vs,[['','Automatic'],['push','Push in VS'],['save','Save in VS']].map(([v,t])=>'<button type="button" class="secondary vs-choice'+(choice===v?' active':'')+'" data-vs="'+v+'" aria-pressed="'+(choice===v)+'">'+t+'</button>').join(''));
 document.getElementById('vsStrategyStatus').textContent=choice?'Chosen by an R4 for this week: '+name[now]+'. The prediction says: '+(auto.strategy?name[auto.strategy]:'nothing yet')+'.':auto.strategy?'Automatic: '+name[auto.strategy]+' · '+auto.reason:'No strategy is set yet. Choose Push or Save. '+auto.reason;document.getElementById('vsStrategyStatus').classList.toggle('vs-missing',!now);
 renderVsDays();renderDashboardVersus();window.renderOverview?.();
 if(focus){const x=focus.reminder?list.querySelector('[data-reminder="'+focus.reminder+'"]'):focus.vs!==undefined?vs.querySelector('[data-vs="'+focus.vs+'"]'):null;if(x&&x!==document.activeElement)x.focus()}
}
function renderVsDays(){
 const box=document.getElementById('vsDays');if(!box)return;const mon=mondayOf(0),today=dayKey(allianceNow()),week=vsStrategy(allianceNow()),name={push:'Push',save:'Save'};
 document.getElementById('vsToday').textContent=vsShort(allianceNow()).replace('VS today','Today').replace('VS this week','This week');if(box.contains(document.activeElement)&&!choiceBusy)return;
 const html=Array.from({length:6},(_,i)=>{const d=new Date(mon);d.setDate(d.getDate()+i);const k=dayKey(d);if(k<today)return '';const v=vsDay(d),off=choiceBusy,label=DAYS[i]+' '+d.getDate()+' '+MONTHS[d.getMonth()];return '<div class="vs-day'+(k===today?' today':'')+(v?' own':'')+'"><strong>'+DAYS[i].slice(0,3)+' '+d.getDate()+(k===today?'<em>TODAY</em>':'')+'</strong><select data-vs-day="'+k+'" aria-label="Push or save on '+label+'"'+(off?' disabled':'')+'><option value="">Week'+(week?' ('+name[week]+')':'')+'</option><option value="push"'+(v?.mode==='push'?' selected':'')+'>Push</option><option value="save"'+(v?.mode==='save'?' selected':'')+'>Save</option></select><label>Max<input data-vs-max="'+k+'" inputmode="decimal" maxlength="6" placeholder="none" value="'+(v?.max||'')+'" aria-label="Max in millions on '+label+'"'+(off||!v?' disabled':'')+'>M</label></div>'}).join('')||'<p class="muted">There is no VS on Sunday. You can choose for the new week from Monday.</p>';
 if(box.innerHTML!==html)box.innerHTML=html;
}
document.getElementById('vsDays').addEventListener('change',e=>{
 const x=e.target,k=x.dataset.vsDay||x.dataset.vsMax;if(!k||choiceBusy)return;const box=x.closest('.vs-day'),mode=box.querySelector('select').value,raw=box.querySelector('input').value.trim().replace(',','.').replace(/m$/i,''),max=raw===''?null:Number(raw),msg=document.getElementById('vsMsg');
 if(mode&&max!==null&&!(max>0&&max<=1000)){msg.innerHTML='<p class="bad">Write the max in millions, for example 10 or 7.5.</p>';return}
 x.blur();saveDailyChoice(k,'vs_day',mode?{mode,max:max===null?null:Math.round(max*100)/100}:null);
});
document.getElementById('reminderList').onclick=e=>{const b=e.target.closest('[data-reminder]');if(!b||choiceBusy)return;const k=b.dataset.reminder,d=allianceNow(),next=!reminderOn(k,d);saveDailyChoice(dayKey(d),k,next===REMINDERS[k].auto(d)?null:next)};
document.getElementById('vsChoices').onclick=e=>{const b=e.target.closest('[data-vs]');if(!b||choiceBusy)return;const d=allianceNow();if(b.dataset.vs!==vsChoice(d))saveDailyChoice(weekKey(d),'vs',b.dataset.vs||null)};
renderVersus();renderMembers();renderShinyCalendar();renderReminders();renderRotationCalendar();renderDashboardToday();setInterval(()=>{renderDashboardToday();renderReminders();renderShinyCalendar()},60000);initCloud();if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}));
const DESERT_STORM_KEY='unbeerable_desert_storm_v1';
let desertStormData={a:{starters:Array(20).fill(''),subs:Array(10).fill('')},b:{starters:Array(20).fill(''),subs:Array(10).fill('')}},desertStormTeam='a';
function normalizeDesertStorm(x){const out={a:{starters:Array(20).fill(''),subs:Array(10).fill(''),thp:{}},b:{starters:Array(20).fill(''),subs:Array(10).fill(''),thp:{}}};for(const t of ['a','b']){for(const k of ['starters','subs']){const n=k==='starters'?20:10;(x?.[t]?.[k]||[]).slice(0,n).forEach((v,i)=>out[t][k][i]=String(v||''))}if(x?.[t]?.thp&&typeof x[t].thp==='object')out[t].thp={...x[t].thp}}return out}
function desertSelected(exceptTeam='',exceptKind='',exceptIndex=-1){const set=new Set();for(const t of ['a','b'])for(const k of ['starters','subs'])desertStormData[t][k].forEach((n,i)=>{if(n&&!(t===exceptTeam&&k===exceptKind&&i===exceptIndex))set.add(n.toLocaleLowerCase())});return set}
function desertMember(name){return members.find(m=>m.name.toLocaleLowerCase()===String(name).toLocaleLowerCase())}
function desertSlot(kind,i){
 const current=desertStormData[desertStormTeam][kind][i],used=desertSelected(desertStormTeam,kind,i);
 const opts=activeMembers().sort(byName).filter(m=>!used.has(m.name.toLocaleLowerCase())||m.name===current).map(m=>'<option value="'+esc(m.name)+'" '+(m.name===current?'selected':'')+'>'+esc(nameLabel(m.name))+'</option>').join('');
 const m=desertMember(current),thp=desertStormData[desertStormTeam].thp?.[current]||'—',meta=m?[m.t1&&'T1 '+m.t1,m.type].filter(Boolean).join(' · '):'';
 return '<div class="desert-slot"><span>#'+(i+1)+'</span><div class="desert-slot-member"><select data-ds-kind="'+kind+'" data-ds-index="'+i+'"><option value="">— Empty slot —</option>'+opts+'</select>'+(meta?'<small>'+esc(meta)+'</small>':'')+'</div><div class="desert-slot-thp"><small>THP</small><strong>'+esc(thp)+'</strong></div></div>'
}
function renderDesertStorm(){
 const label=desertStormTeam==='a'?'Team A':'Team B',d=desertStormData[desertStormTeam];
 document.querySelectorAll('[data-ds-team]').forEach(b=>b.classList.toggle('active',b.dataset.dsTeam===desertStormTeam));
 const se=document.getElementById('dsStarters'),su=document.getElementById('dsSubs');if(!se||!su)return;
 se.innerHTML=d.starters.map((_,i)=>desertSlot('starters',i)).join('');su.innerHTML=d.subs.map((_,i)=>desertSlot('subs',i)).join('');
 const sc=d.starters.filter(Boolean).length,uc=d.subs.filter(Boolean).length;
 const picBtn=document.getElementById('dsPictureBtn');if(picBtn)picBtn.textContent='Import '+label+' from pictures';document.getElementById('dsTeamLabel').textContent=label;document.getElementById('dsTeamFilled').textContent=(sc+uc)+'/30';document.getElementById('dsStarterCount').textContent=sc+'/20';document.getElementById('dsSubCount').textContent=uc+'/10';document.getElementById('dsStartersTitle').textContent=label+' · 20 Starters';document.getElementById('dsSubsTitle').textContent=label+' · 10 Subs';
 document.querySelectorAll('[data-ds-kind]').forEach(sel=>sel.onchange=()=>{const k=sel.dataset.dsKind,i=Number(sel.dataset.dsIndex);desertStormData[desertStormTeam][k][i]=sel.value;renderDesertStorm();saveDesertStorm()})
}
// One shared row per page. Nothing is saved before the row has been loaded, and a save only goes through
// when nobody else saved since (seen = the version this page knows). Changes by others come in by themselves.
function sharedRow(o){
 let seen=null,loaded=false,timer=null,changed=0,saved=0,queue=Promise.resolve();
 const row='/rest/v1/'+o.table+'?slot=eq.current',say=t=>{const e=document.getElementById(o.status);if(e)e.textContent=t};
 const allowed=()=>cloudReady&&(!o.editorsOnly||isEditor),using=()=>!!document.activeElement?.closest?.('#'+o.page+' :is(input,select,textarea)');
 async function load(quiet=false){
  if(!allowed())return false;const at=changed;
  try{
   const rows=await api(row+'&select='+o.column+',updated_at&limit=1');if(!rows?.length)throw Error('the shared row is missing');
   if(at!==changed||(quiet&&loaded&&using()))return loaded;
   if(!quiet||!loaded||rows[0].updated_at!==seen){o.set(rows[0][o.column]);seen=rows[0].updated_at;loaded=true;o.render();say('Up to date')}
   return true;
  }catch(e){console.warn(o.page+' failed to load',e);if(!quiet||!loaded){loaded=false;say('Could not load. Trying again…')}return false}
 }
 function save(){
  if(!loaded){say('Not saved: the page is not loaded yet');load();return}
  changed++;say('Saving…');clearTimeout(timer);timer=setTimeout(()=>{queue=queue.then(send)},350);
 }
 async function send(){
  if(!loaded)return;const at=changed;
  try{
   const rows=await api(row+'&updated_at='+(seen?'eq.'+encodeURIComponent(seen):'is.null')+'&select=updated_at',{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({[o.column]:o.get(),updated_at:new Date().toISOString()})});
   if(rows?.length){seen=rows[0].updated_at;saved=Math.max(saved,at);if(saved===changed)say('Saved');return}
   clearTimeout(timer);loaded=false;saved=changed;
   if(await load()){say('Not saved: someone else changed it');alert('Someone else changed '+o.name+' at the same time. Their version is shown now. Please make your last change again.')}
  }catch(e){console.warn(o.page+' failed to save',e);say('Could not save. Trying again…')}
 }
 // every 15 seconds: try a failed save again, otherwise fetch what others changed (never while you are in a field)
 function tick(){if(!allowed())return;if(loaded&&saved!==changed){queue=queue.then(send);return}if(!using())load(true)}
 return{load,save,tick,isLoaded:()=>loaded};
}
const desertShared=sharedRow({table:'desert_storm_roster',column:'roster_data',page:'desert-storm',status:'desertStormSaveStatus',name:'the Desert Storm teams',get:()=>desertStormData,set:x=>{desertStormData=normalizeDesertStorm(x)},render:()=>renderDesertStorm()});
function loadDesertStorm(){return desertShared.load()}
function saveDesertStorm(){desertShared.save()}
document.querySelectorAll('[data-ds-team]').forEach(b=>b.addEventListener('click',()=>{desertStormTeam=b.dataset.dsTeam;renderDesertStorm()}));

let desertPictureMatches=[],desertPictureTarget='a',desertPictureStaged=null;
function normalizeNameMatch(s){return plainName(s).replace(/[^a-z0-9]/g,'')}
function extractDsThp(s){
 const text=String(s||'').toUpperCase(),matches=text.match(/\b\d{1,3}(?:[.,]\d{1,3})?\s*[MBT]\b|\b\d{1,3}(?:,\d{3}){2,}\b|\b\d{7,12}\b/g);
 return matches?.length?matches[matches.length-1].replace(/\s/g,''):''
}
function upcomingFridayIso(){const n=new Date(),add=(5-n.getDay()+7)%7;n.setDate(n.getDate()+add);return n.toISOString().slice(0,10)}
function matchDesertPictureNames(){
 const raw=document.getElementById('dsPictureNames')?.value||'',lines=raw.split(/\r?\n/).map(x=>x.trim()).filter(Boolean),roster=activeMembers().sort((a,b)=>normalizeNameMatch(b.name).length-normalizeNameMatch(a.name).length);
 const found=[],seen=new Set();
 for(let i=0;i<lines.length;i++){
  const line=lines[i],norm=normalizeNameMatch(line);if(PICTURE_LINE.test(line)||!norm)continue;let m=roster.find(x=>{const n=normalizeNameMatch(x.name);return n.length>=3&&norm.includes(n)});
  if(!m){const candidates=roster.filter(x=>{const n=normalizeNameMatch(x.name);return n.length>=4&&(n.includes(norm)||norm.includes(n))});if(candidates.length===1)m=candidates[0]}
  if(!m)continue;const thp=pictureThp.ds[m.name]??(extractDsThp(line)||extractDsThp(lines[i+1]||''));
  if(seen.has(m.name.toLocaleLowerCase())){const old=found.find(x=>x.name===m.name);if(old&&!old.thp)old.thp=thp;continue}seen.add(m.name.toLocaleLowerCase());
  found.push({input:line,name:m.name,thp,quality:norm.includes(normalizeNameMatch(m.name))?'Detected':'Possible'})
 }
 desertPictureMatches=found;
 const box=document.getElementById('dsPictureMatches'),apply=document.getElementById('dsApplyPictureNames'),status=document.getElementById('dsPictureStatus');
 if(box)box.innerHTML=desertPictureMatches.map((x,i)=>'<div class="ds-picture-match '+(x.name?'matched':'unmatched')+'"><span>'+esc(x.input)+'</span><strong>'+esc(x.name)+'</strong><label>THP<input class="ds-picture-thp-input" data-ds-thp-index="'+i+'" value="'+esc(x.thp)+'" placeholder="e.g. 172M"></label><small>'+x.quality+'</small></div>').join('');
 box?.querySelectorAll('[data-ds-thp-index]').forEach(inp=>inp.oninput=()=>{const x=desertPictureMatches[Number(inp.dataset.dsThpIndex)];x.thp=pictureThp.ds[x.name]=inp.value.trim();const good=desertPictureMatches.filter(x=>x.name&&x.thp).length;if(apply)apply.disabled=!good});
 if(apply)apply.disabled=!desertPictureMatches.some(x=>x.name&&x.thp);if(status)status.textContent=pictureSummary(desertPictureMatches)
}
// --- Team pictures: several at once, read one after another in this browser ---------
// The text of every picture stands in the text box under its own "— Picture 2 —" line, so it can be corrected.
const PICTURES_MAX=10,PICTURE_LINE=/^— Picture \d+ —$/,pictureThp={ds:{},cs:{}};
function pictureSummary(list){
 const n=list.length,no=list.filter(x=>!x.thp).map(x=>x.name),extra=list.filter(x=>x.thp).length-30;
 return !n?'No roster names were found. Correct the text and press Re-scan text.':n+' of 30 players found.'+(no.length?' No THP for '+no.slice(0,5).join(', ')+(no.length>5?' and '+(no.length-5)+' more':'')+': fill it in, or they are left out.':'')+(extra>0?' That is '+extra+' too many: only the first 30 are added to the team.':'')+' Check the names and THP, then press Add to team.'
}
function pictureReader(p,{match,prepare}){
 const $=x=>document.getElementById(p+x),box=$('PictureNames'),strip=$('PictureStrip'),status=$('PictureStatus');
 let items=[],shown=0,run=0,more=false,reading=false,failedText='';
 const collect=()=>{const parts=[];let cur=null;for(const l of box.value.split(/\r?\n/)){if(PICTURE_LINE.test(l.trim())){cur=[];parts.push(cur)}else{if(!cur){cur=[];parts.push(cur)}cur.push(l)}}const t=parts.map(x=>x.join('\n').trim());if(!items.length)return;if(t.length===items.length)items.forEach((x,i)=>x.text=t[i]);else items.forEach((x,i)=>x.text=i?'':t.join('\n'))};
 const write=()=>{box.value=items.length>1?items.map((x,i)=>'— Picture '+(i+1)+' —\n'+x.text).join('\n\n'):items[0]?.text||''};
 const word={waiting:'Waiting',reading:'Reading…',done:'Read',failed:'Not readable'};
 function draw(){
  if(shown>=items.length)shown=0;const im=$('PicturePreview');if(items[shown]){if(im.src!==items[shown].url)im.src=items[shown].url;im.alt='Picture '+(shown+1)}im.hidden=!items.length;
  strip.innerHTML=items.map((x,i)=>'<div class="pic-item '+x.state+(i===shown?' shown':'')+'"><button type="button" class="pic-thumb" data-pic-show="'+i+'" aria-label="Show picture '+(i+1)+'"><img src="'+x.url+'" alt=""><b>'+(i+1)+'</b></button><small>'+word[x.state]+'</small><div><button type="button" class="mini-btn" data-pic-up="'+i+'" aria-label="Move picture '+(i+1)+' earlier"'+(i&&!reading?'':' disabled')+'>←</button><button type="button" class="mini-btn" data-pic-down="'+i+'" aria-label="Move picture '+(i+1)+' later"'+(i<items.length-1&&!reading?'':' disabled')+'>→</button><button type="button" class="mini-btn" data-pic-remove="'+i+'" aria-label="Remove picture '+(i+1)+'"'+(reading?' disabled':'')+'>×</button></div></div>').join('');
  $('PictureMore').disabled=reading||items.length>=PICTURES_MAX;
 }
 function finish(){match();const bad=items.map((x,i)=>x.state==='failed'?i+1:0).filter(Boolean);if(failedText||bad.length)status.textContent=(failedText||'Picture '+bad.join(', ')+' could not be read.')+' '+status.textContent}
 async function read(){
  const me=++run;reading=true;failedText='';draw();let worker=null,now=null;const say=x=>{if(me===run)status.textContent=x},apply=$('ApplyPictureNames'),of=()=>'Reading picture '+(items.indexOf(now)+1)+' of '+items.length+'… ';
  try{
   say('Loading picture reader…');await loadLib('ocr');if(me!==run)return;
   worker=await Tesseract.createWorker('eng',1,{errorHandler:e=>console.warn('Picture reader',e),logger:m=>{if(now&&m.status==='recognizing text')say(of()+Math.round((m.progress||0)*100)+'%')}});
   for(const x of items.filter(x=>x.state==='waiting')){if(me!==run)return;now=x;x.state='reading';draw();say(of()+'0%');let text='',ok=false;try{text=((await worker.recognize(x.file)).data.text||'').trim();ok=true}catch(e){console.warn('Picture could not be read',e)}if(me!==run)return;collect();x.text=text;x.state=ok&&text?'done':'failed';write();match();apply.disabled=true;draw()}
  }catch(e){if(me===run){failedText=(e?.message||'The picture reader did not start.')+' You can write or paste the names yourself.';items.forEach(x=>{if(x.state==='waiting'||x.state==='reading')x.state='failed'})}}
  finally{worker?.terminate?.();if(me===run){reading=false;draw();finish()}}
 }
 function add(files){
  const all=[...files].filter(f=>f.type.startsWith('image/')),keep=more&&!$('PictureReview').hidden;more=false;if(!all.length||reading&&keep)return;
  if(!keep){run++;items.forEach(x=>URL.revokeObjectURL(x.url));items=[];shown=0;pictureThp[p]={};box.value='';$('PictureMatches').innerHTML='';const date=$('PictureEventDate');if(date&&!date.value)date.value=upcomingFridayIso()}else collect();
  const room=PICTURES_MAX-items.length,fresh=all.slice(0,room).map(file=>({file,url:URL.createObjectURL(file),state:'waiting',text:''}));if(!keep||fresh.length)prepare();
  $('ApplyPictureNames').disabled=true;$('SyncPictureData').disabled=true;if(items.length===0)shown=0;items.push(...fresh);write();$('PictureReview').hidden=false;draw();
  const cut=all.length-fresh.length;read().then(()=>{if(cut>0)status.textContent='At most '+PICTURES_MAX+' pictures at a time, so '+cut+' '+(cut===1?'was':'were')+' left out. '+status.textContent});
 }
 strip.addEventListener('click',e=>{const d=e.target.closest('button')?.dataset;if(!d)return;
  if(d.picShow!==undefined){shown=+d.picShow;return draw()}if(reading)return;collect();const i=+(d.picUp??d.picDown??d.picRemove),j=d.picUp!==undefined?i-1:i+1;
  if(d.picRemove!==undefined){URL.revokeObjectURL(items[i].url);items.splice(i,1)}else{[items[i],items[j]]=[items[j],items[i]];shown=shown===i?j:shown===j?i:shown}
  write();draw();finish()});
 $('PictureInput').addEventListener('change',e=>{const f=[...e.target.files];e.target.value='';add(f)});
 $('PictureMore').onclick=()=>{more=true;$('PictureInput').click()};
 $('PictureClose').addEventListener('click',()=>{run++;reading=false;items.forEach(x=>{if(x.state==='reading')x.state='waiting'})});
 return{fresh:()=>{more=false}};
}
async function saveDesertThpObservations(rows){
 if(!rows.length)return;await api('/rest/v1/desert_storm_thp_observations?on_conflict=event_date,member_name',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(rows)})
}
async function applyDesertPictureNames(){
 const approved=desertPictureMatches.filter(x=>x.name&&x.thp).slice(0,30),names=[...new Set(approved.map(x=>x.name))],d=desertStormData[desertPictureTarget],status=document.getElementById('dsPictureStatus'),date=document.getElementById('dsPictureEventDate')?.value||upcomingFridayIso(),sync=document.getElementById('dsSyncPictureData');
 if(!approved.length)return;
 d.starters=Array(20).fill('');d.subs=Array(10).fill('');d.thp={};approved.forEach(x=>d.thp[x.name]=x.thp);names.slice(0,20).forEach((n,i)=>d.starters[i]=n);names.slice(20,30).forEach((n,i)=>d.subs[i]=n);
 desertPictureStaged={date,team:desertPictureTarget,rows:approved.map((x,i)=>({event_date:date,team:desertPictureTarget.toUpperCase(),role:i<20?'starter':'substitute',slot_number:i<20?i+1:i-19,member_name:x.name,thp:x.thp,sync_status:'pending'}))};
 desertStormTeam=desertPictureTarget;renderDesertStorm();saveDesertStorm();if(sync)sync.disabled=false;const mainSync=document.getElementById('dsSyncMainBtn');if(mainSync){mainSync.disabled=false;mainSync.textContent='Send THP · '+approved.length}if(status)status.textContent='Added '+approved.length+' THP values to the team. Check them once more above, then press Send THP.'
}
async function syncDesertPictureData(){
 const status=document.getElementById('dsPictureStatus'),sync=document.getElementById('dsSyncPictureData');if(!desertPictureStaged?.rows?.length)return;
 desertPictureStaged.rows.forEach((r,i)=>{const current=desertPictureMatches.find(x=>x.name===r.member_name);if(current?.thp)r.thp=current.thp.trim()});
 try{sync.disabled=true;const mainSync=document.getElementById('dsSyncMainBtn');if(mainSync){mainSync.disabled=true;mainSync.textContent='Sending…'}if(status)status.textContent='Sending the Desert Storm THP…';await saveDesertThpObservations(desertPictureStaged.rows);if(status)status.textContent='Sent. The THP is waiting to be added to Members and the growth history.';desertPictureStaged=null;if(mainSync)mainSync.textContent='Send THP';setTimeout(()=>{const review=document.getElementById('dsPictureReview');if(review)review.hidden=true},900)}
 catch(e){sync.disabled=false;const mainSync=document.getElementById('dsSyncMainBtn');if(mainSync){mainSync.disabled=false;mainSync.textContent='Send THP again'}if(status)status.textContent='Could not send: '+e.message}
}
function openDesertPictureImport(){desertPictureTarget=desertStormTeam;desertPictures.fresh();const input=document.getElementById('dsPictureInput');if(input)input.click()}
document.getElementById('dsPictureBtn')?.addEventListener('click',openDesertPictureImport);
const desertPictures=pictureReader('ds',{match:matchDesertPictureNames,prepare:()=>{desertPictureStaged=null;const b=document.getElementById('dsSyncMainBtn');b.disabled=true;b.textContent='Send THP';document.getElementById('dsPictureTitle').textContent='Team '+desertPictureTarget.toUpperCase()+' from pictures'}});
document.getElementById('dsMatchPictureNames')?.addEventListener('click',matchDesertPictureNames);
document.getElementById('dsApplyPictureNames')?.addEventListener('click',applyDesertPictureNames);
document.getElementById('dsSyncPictureData')?.addEventListener('click',syncDesertPictureData);
document.getElementById('dsSyncMainBtn')?.addEventListener('click',syncDesertPictureData);
document.getElementById('dsPictureClose')?.addEventListener('click',()=>document.getElementById('dsPictureReview').hidden=true);


const CANYON_STORM_KEY='unbeerable_canyon_storm_v1';let canyonStormTeam='a',canyonStormData=normalizeDesertStorm(null),canyonPictureMatches=[],canyonPictureTarget='a',canyonPictureStaged=null;
function canyonSlot(kind,i){
 const name=canyonStormData[canyonStormTeam][kind][i]||'',used=new Set([...canyonStormData.a.starters,...canyonStormData.a.subs,...canyonStormData.b.starters,...canyonStormData.b.subs].filter(Boolean));
 const opts=activeMembers().sort(byName).map(m=>'<option value="'+esc(m.name)+'" '+(m.name===name?'selected':'')+' '+(used.has(m.name)&&m.name!==name?'disabled':'')+'>'+esc(nameLabel(m.name))+'</option>').join('');
 const m=members.find(x=>x.name===name),thp=canyonStormData[canyonStormTeam].thp?.[name]||'—',meta=m?[m.t1&&'T1 '+m.t1,m.type].filter(Boolean).join(' · '):'';
 return '<div class="desert-slot"><span>#'+(i+1)+'</span><div class="desert-slot-member"><select data-cs-kind="'+kind+'" data-cs-index="'+i+'"><option value="">— Empty slot —</option>'+opts+'</select>'+(meta?'<small>'+esc(meta)+'</small>':'')+'</div><div class="desert-slot-thp"><small>THP</small><strong>'+esc(thp)+'</strong></div></div>'
}
function renderCanyonStorm(){const label=canyonStormTeam==='a'?'Team A':'Team B',d=canyonStormData[canyonStormTeam],se=document.getElementById('csStarters'),su=document.getElementById('csSubs');if(!se||!su)return;document.querySelectorAll('[data-cs-team]').forEach(b=>b.classList.toggle('active',b.dataset.csTeam===canyonStormTeam));se.innerHTML=d.starters.map((_,i)=>canyonSlot('starters',i)).join('');su.innerHTML=d.subs.map((_,i)=>canyonSlot('subs',i)).join('');const sc=d.starters.filter(Boolean).length,uc=d.subs.filter(Boolean).length;document.getElementById('csPictureBtn').textContent='Import '+label+' from pictures';document.getElementById('csTeamLabel').textContent=label;document.getElementById('csTeamFilled').textContent=(sc+uc)+'/30';document.getElementById('csStarterCount').textContent=sc+'/20';document.getElementById('csSubCount').textContent=uc+'/10';document.getElementById('csStartersTitle').textContent=label+' · 20 Starters';document.getElementById('csSubsTitle').textContent=label+' · 10 Subs';document.querySelectorAll('[data-cs-kind]').forEach(sel=>sel.onchange=()=>{canyonStormData[canyonStormTeam][sel.dataset.csKind][Number(sel.dataset.csIndex)]=sel.value;renderCanyonStorm();saveCanyonStorm()})}
const canyonShared=sharedRow({table:'canyon_storm_roster',column:'roster_data',page:'canyon-storm',status:'canyonStormSaveStatus',name:'the Canyon Storm teams',get:()=>canyonStormData,set:x=>{canyonStormData=normalizeDesertStorm(x)},render:()=>renderCanyonStorm()});
function loadCanyonStorm(){return canyonShared.load()}
function saveCanyonStorm(){canyonShared.save()}
function matchCanyonPictureNames(){const raw=document.getElementById('csPictureNames')?.value||'',lines=raw.split(/\n+/).map(x=>x.trim()).filter(Boolean),roster=activeMembers().sort((a,b)=>b.name.length-a.name.length),found=[];for(let i=0;i<lines.length;i++){const line=lines[i],norm=normalizeNameMatch(line);if(PICTURE_LINE.test(line)||!norm)continue;let hit=roster.find(m=>{const n=normalizeNameMatch(m.name);return n&&norm.includes(n)});if(!hit)continue;const thp=pictureThp.cs[hit.name]??(extractDsThp(line)||extractDsThp(lines[i+1]||'')),old=found.find(x=>x.name===hit.name);if(old){if(!old.thp)old.thp=thp;continue}found.push({name:hit.name,thp})}canyonPictureMatches=found;const root=document.getElementById('csPictureMatches');root.innerHTML=canyonPictureMatches.length?canyonPictureMatches.map((x,i)=>'<div class="ds-picture-match"><span>'+(i+1)+'. <strong>'+esc(x.name)+'</strong></span><label>THP <input data-cs-thp-index="'+i+'" value="'+esc(x.thp)+'" placeholder="e.g. 172M"></label></div>').join(''):'<div class="train-empty">No roster names matched yet. Correct the text and re-scan.</div>';root.querySelectorAll('[data-cs-thp-index]').forEach(inp=>inp.oninput=()=>{const x=canyonPictureMatches[Number(inp.dataset.csThpIndex)];x.thp=pictureThp.cs[x.name]=inp.value.trim();document.getElementById('csApplyPictureNames').disabled=!canyonPictureMatches.some(x=>x.name&&x.thp)});document.getElementById('csApplyPictureNames').disabled=!canyonPictureMatches.some(x=>x.name&&x.thp);document.getElementById('csPictureStatus').textContent=pictureSummary(canyonPictureMatches)}
async function saveCanyonThpObservations(rows){if(!rows.length)return;await api('/rest/v1/canyon_storm_thp_observations?on_conflict=event_date,member_name',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify(rows)})}
function stageCanyonPicture(){const approved=canyonPictureMatches.filter(x=>x.name&&x.thp).slice(0,30),names=[...new Set(approved.map(x=>x.name))],d=canyonStormData[canyonPictureTarget],status=document.getElementById('csPictureStatus'),date=document.getElementById('csPictureEventDate')?.value||upcomingFridayIso();if(!approved.length)return;d.starters=Array(20).fill('');d.subs=Array(10).fill('');names.slice(0,20).forEach((n,i)=>d.starters[i]=n);names.slice(20,30).forEach((n,i)=>d.subs[i]=n);canyonPictureStaged={rows:approved.map((x,i)=>({event_date:date,team:canyonPictureTarget.toUpperCase(),role:i<20?'starter':'substitute',slot_number:i<20?i+1:i-19,member_name:x.name,thp:x.thp,sync_status:'pending'}))};canyonStormTeam=canyonPictureTarget;renderCanyonStorm();saveCanyonStorm();document.getElementById('csSyncPictureData').disabled=false;const b=document.getElementById('csSyncMainBtn');b.disabled=false;b.textContent='Send THP · '+approved.length;status.textContent='Added '+approved.length+' THP values to the team. Check them once more above, then press Send THP.'}
async function syncCanyonPicture(){const status=document.getElementById('csPictureStatus'),main=document.getElementById('csSyncMainBtn'),inner=document.getElementById('csSyncPictureData');if(!canyonPictureStaged?.rows?.length)return;canyonPictureStaged.rows.forEach(r=>{const x=canyonPictureMatches.find(m=>m.name===r.member_name);if(x?.thp)r.thp=x.thp.trim()});try{main.disabled=true;inner.disabled=true;main.textContent='Sending…';status.textContent='Sending the Canyon Storm THP…';await saveCanyonThpObservations(canyonPictureStaged.rows);canyonPictureStaged=null;main.textContent='Send THP';status.textContent='Sent. The THP is waiting to be processed.';setTimeout(()=>document.getElementById('csPictureReview').hidden=true,900)}catch(e){main.disabled=false;inner.disabled=false;main.textContent='Send THP again';status.textContent='Could not send: '+e.message}}
document.querySelectorAll('[data-cs-team]').forEach(b=>b.addEventListener('click',()=>{canyonStormTeam=b.dataset.csTeam;renderCanyonStorm()}));
document.getElementById('csPictureBtn')?.addEventListener('click',()=>{canyonPictureTarget=canyonStormTeam;canyonPictures.fresh();document.getElementById('csPictureInput').click()});
const canyonPictures=pictureReader('cs',{match:matchCanyonPictureNames,prepare:()=>{canyonPictureStaged=null;const b=document.getElementById('csSyncMainBtn');b.disabled=true;b.textContent='Send THP';document.getElementById('csPictureTitle').textContent='Team '+canyonPictureTarget.toUpperCase()+' from pictures'}});
document.getElementById('csMatchPictureNames')?.addEventListener('click',matchCanyonPictureNames);document.getElementById('csApplyPictureNames')?.addEventListener('click',stageCanyonPicture);document.getElementById('csSyncPictureData')?.addEventListener('click',syncCanyonPicture);document.getElementById('csSyncMainBtn')?.addEventListener('click',syncCanyonPicture);document.getElementById('csPictureClose')?.addEventListener('click',()=>document.getElementById('csPictureReview').hidden=true);
let dsSkipHistory=[],dsSkipDraft=[],dsSkipMode=false;
function dsPreviousSkipped(){return new Set((dsSkipHistory[0]?.skipped_members||[]).map(n=>String(n).toLocaleLowerCase()))}
function renderDsSkip(){
 const view=document.getElementById('dsSkippedView');if(!view)return;view.hidden=!dsSkipMode;
 const summary=document.querySelector('#desert-storm .desert-team-summary'),starters=document.querySelector('#dsStarters')?.closest('article'),subs=document.querySelector('#dsSubs')?.closest('article');
 [summary,starters,subs].forEach(e=>{if(e)e.hidden=dsSkipMode});const pic=document.getElementById('dsPictureBtn');if(pic)pic.hidden=dsSkipMode;if(!dsSkipMode)return;
 const blocked=dsPreviousSkipped(),chosen=new Set(dsSkipDraft.map(n=>n.toLocaleLowerCase())),eligible=activeMembers().filter(m=>!blocked.has(m.name.toLocaleLowerCase())&&!chosen.has(m.name.toLocaleLowerCase())).sort(byName),sel=document.getElementById('dsSkipMember');
 sel.innerHTML='<option value="">Select eligible member</option>'+eligible.map(m=>'<option value="'+esc(m.name)+'">'+esc(nameLabel(m.name))+'</option>').join('');
 document.getElementById('dsSkipCount').textContent=dsSkipDraft.length;document.getElementById('dsLastSkipCount').textContent=blocked.size;document.getElementById('dsEligibleSkipCount').textContent=eligible.length;
 document.getElementById('dsCurrentSkipped').innerHTML=dsSkipDraft.length?dsSkipDraft.map((n,i)=>'<button class="ds-skip-chip" data-remove-skip="'+i+'">'+esc(n)+' ×</button>').join(''):'<div class="train-empty">No members selected yet.</div>';
 document.querySelectorAll('[data-remove-skip]').forEach(b=>b.onclick=()=>{dsSkipDraft.splice(Number(b.dataset.removeSkip),1);renderDsSkip()});
 document.getElementById('dsSkipHistoryCount').textContent=dsSkipHistory.length+' events';document.getElementById('dsSkipHistory').innerHTML=dsSkipHistory.length?dsSkipHistory.map((h,i)=>'<div class="ds-skip-history-item"><div><strong>'+h.event_date+'</strong><span>'+h.skipped_members.length+' skipped</span></div><p>'+h.skipped_members.map(esc).join(' · ')+'</p>'+(i===0?'<small>Blocked from next event</small>':'')+'</div>').join(''):'<div class="train-empty">No skip history saved yet.</div>'
}
async function loadDsSkipHistory(){try{dsSkipHistory=await api('/rest/v1/desert_storm_skip_history?select=event_date,skipped_members&order=event_date.desc&limit=52')||[]}catch(e){console.warn(e)}const d=document.getElementById('dsSkipDate');if(d&&!d.value){const n=new Date(),add=(5-n.getDay()+7)%7;n.setDate(n.getDate()+add);d.value=n.toISOString().slice(0,10)}renderDsSkip()}
async function saveDsSkipEvent(){const date=document.getElementById('dsSkipDate')?.value;if(!date)return;const blocked=dsPreviousSkipped();if(dsSkipDraft.some(n=>blocked.has(n.toLocaleLowerCase())))return;try{await api('/rest/v1/desert_storm_skip_history?on_conflict=event_date',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({event_date:date,skipped_members:dsSkipDraft,updated_at:new Date().toISOString()})});dsSkipDraft=[];await loadDsSkipHistory()}catch(e){console.warn(e)}}
document.getElementById('dsSkippedTab')?.addEventListener('click',()=>{dsSkipMode=true;document.querySelectorAll('[data-ds-team]').forEach(b=>b.classList.remove('active'));document.getElementById('dsSkippedTab').classList.add('active');renderDsSkip()});
document.querySelectorAll('[data-ds-team]').forEach(b=>b.addEventListener('click',()=>{dsSkipMode=false;document.getElementById('dsSkippedTab')?.classList.remove('active');renderDsSkip()}));
document.getElementById('dsAddSkipped')?.addEventListener('click',()=>{const s=document.getElementById('dsSkipMember');if(s?.value){dsSkipDraft.push(s.value);renderDsSkip()}});
document.getElementById('dsSaveSkipped')?.addEventListener('click',saveDsSkipEvent);loadDsSkipHistory();


const TRANSFER_KEY='unbeerable_transfer_planning_v1',TRANSFER_START={Elite:0,Contributor:3,Pioneer:30,Follower:40};
let transferLimits={...TRANSFER_START},transferApplicants=[];
const transferShared=sharedRow({table:'transfer_planning',column:'plan',page:'transfer',status:'transferSaveStatus',name:'the transfer plan',editorsOnly:true,
 get:()=>({limits:transferLimits,applicants:transferApplicants}),
 set:x=>{transferLimits=Object.fromEntries(Object.entries(TRANSFER_START).map(([k,v])=>{const n=Number(x?.limits?.[k]??v);return[k,Number.isFinite(n)&&n>=0?Math.floor(n):v]}));transferApplicants=Array.isArray(x?.applicants)?x.applicants.filter(a=>a&&typeof a==='object'):[]},
 render:()=>renderTransfer()});
function loadTransfer(){return transferShared.load()}
function saveTransfer(){transferShared.save()}
const saveTransferLimits=saveTransfer;
// applicants from before the plan was shared are still in this browser: offer to bring them in
function oldTransfer(){try{const x=JSON.parse(localStorage.getItem(TRANSFER_KEY)||'[]');return Array.isArray(x)?x.filter(a=>a&&(a.name||a.server)):[]}catch{return[]}}
function renderOldTransfer(){const box=document.getElementById('transferOld'),old=oldTransfer();box.hidden=!old.length||!transferShared.isLoaded();if(box.hidden)return;box.innerHTML='<span>'+old.length+' applicant'+(old.length===1?' is':'s are')+' saved only in this browser, from before the list was shared.</span><button type="button" class="secondary">Add to the shared list</button>';
 box.querySelector('button').onclick=()=>{transferApplicants.push(...old);saveTransfer();try{localStorage.setItem(TRANSFER_KEY+'_added',localStorage.getItem(TRANSFER_KEY));localStorage.removeItem(TRANSFER_KEY)}catch{}renderTransfer()}}
function renderTransfer(){
 const cap=document.getElementById('transferCapacity'),body=document.getElementById('transferRows');if(!cap||!body)return;
 cap.innerHTML=Object.entries(transferLimits).map(([rank,max])=>{const used=transferApplicants.filter(x=>x.seat===rank).length,pct=max?Math.min(100,used/max*100):0,remain=Math.max(0,max-used);return '<article class="panel transfer-cap-card"><span>'+rank+'</span><div class="transfer-cap-numbers"><strong>'+used+'</strong><label>of <input aria-label="Seats for '+rank+'" class="transfer-limit-input" type="number" min="0" step="1" value="'+max+'" data-transfer-limit="'+rank+'"></label></div><small>'+(max?Math.round(used/max*100)+'% filled · '+remain+' remaining':used?'No seats configured · '+used+' assigned':'No seats configured')+'</small><div class="transfer-bar"><i style="width:'+pct+'%"></i></div></article>'}).join('');
 document.getElementById('transferApplicantCount').textContent=transferApplicants.length+' applicant'+(transferApplicants.length===1?'':'s');
 body.innerHTML=transferApplicants.length?transferApplicants.map((x,i)=>'<tr><td>'+(i+1)+'</td><td data-l="Server"><input data-tf="'+i+'" data-k="server" value="'+esc(x.server||'')+'" placeholder="681"></td><td data-l="Name"><input data-tf="'+i+'" data-k="name" value="'+esc(x.name||'')+'" placeholder="Player"></td><td data-l="Seat"><select data-tf="'+i+'" data-k="seat"><option value="">Select</option>'+Object.keys(transferLimits).map(r=>'<option '+(x.seat===r?'selected':'')+'>'+r+'</option>').join('')+'</select></td><td data-l="Hero power (M)"><input data-tf="'+i+'" data-k="power" type="number" min="0" step="0.1" value="'+esc(x.power||'')+'"></td><td data-l="Preferred alliance"><input data-tf="'+i+'" data-k="alliance" value="'+esc(x.alliance||'')+'"></td><td data-l="Group"><input data-tf="'+i+'" data-k="group" value="'+esc(x.group||'')+'"></td><td data-l="Comments"><input data-tf="'+i+'" data-k="comments" value="'+esc(x.comments||'')+'"></td><td><button class="secondary transfer-remove" data-remove-transfer="'+i+'" aria-label="Remove '+esc(x.name||'applicant '+(i+1))+'">Remove</button></td></tr>').join(''):'<tr><td colspan="9"><div class="train-empty">No transfer applicants yet.</div></td></tr>';
 cap.querySelectorAll('[data-transfer-limit]').forEach(el=>el.onchange=()=>{transferLimits[el.dataset.transferLimit]=Math.max(0,Math.floor(Number(el.value)||0));saveTransferLimits();renderTransfer()});
 body.querySelectorAll('[data-tf]').forEach(el=>el.onchange=()=>{const i=Number(el.dataset.tf);transferApplicants[i][el.dataset.k]=el.value;saveTransfer();renderTransfer()});
 body.querySelectorAll('[data-remove-transfer]').forEach(b=>b.onclick=()=>{const k=Number(b.dataset.removeTransfer);if(!confirm('Remove '+(transferApplicants[k]?.name||'this applicant')+' from the list?'))return;transferApplicants.splice(k,1);saveTransfer();renderTransfer()});
 renderOldTransfer();
}
document.getElementById('transferAddBtn')?.addEventListener('click',()=>{if(!transferShared.isLoaded())return alert('The transfer plan has not loaded yet. Try again in a moment.');transferApplicants.push({server:'',name:'',seat:'',power:'',alliance:'',group:'',comments:''});saveTransfer();renderTransfer()});renderTransfer();

/* ---------- Desert Storm: battle mail (squads balanced by THP) ---------- */
const DS_MAIL_SQUADS=[
 {title:'🔴 SQUAD 1 – SUPPORT & NUCLEAR SILO'},
 {title:'🏥 SQUAD 2 – HOSPITALS',hospitals:true},
 {title:'🔬 SQUAD 3.1 – SCIENCE HUB'},
 {title:'🛢️ SQUAD 3.2 – REFINERIES'},
 {title:'🏭 SQUAD 3.3 – BUFFS & SUPPORT'}
];
let dsMailMode=false,dsMailTeam='a',dsMailEdited=false;
function dsPlayerThp(team,name){const own=parseTHP(desertStormData[team]?.thp?.[name]);if(own)return own;return parseTHP(desertMember(name)?.power)}
// Split players into squads of (almost) equal size with total THP as even as possible.
function dsBalanceSquads(players,count){
 const n=players.length,cap=Array.from({length:count},(_,i)=>Math.floor(n/count)+(i<n%count?1:0)),sq=cap.map(()=>[]),tot=Array(count).fill(0);
 players.slice().sort((a,b)=>b.thp-a.thp||a.name.localeCompare(b.name)).forEach(p=>{let best=-1;for(let i=0;i<count;i++)if(sq[i].length<cap[i]&&(best<0||tot[i]<tot[best]))best=i;sq[best].push(p);tot[best]+=p.thp});
 for(let pass=0,improved=true;improved&&pass<100;pass++){improved=false;for(let a=0;a<count;a++)for(let b=a+1;b<count;b++)for(let i=0;i<sq[a].length;i++)for(let j=0;j<sq[b].length;j++){const d=sq[a][i].thp-sq[b][j].thp;if(!d)continue;if(Math.abs(tot[a]-tot[b]-2*d)<Math.abs(tot[a]-tot[b])-1){const t=sq[a][i];sq[a][i]=sq[b][j];sq[b][j]=t;tot[a]-=d;tot[b]+=d;improved=true}}}
 return sq.map((s,i)=>({players:s.sort((a,b)=>b.thp-a.thp||a.name.localeCompare(b.name)),total:tot[i]}))
}
function dsMailPlan(team){
 const d=desertStormData[team],names=d.starters.filter(Boolean),subs=d.subs.filter(Boolean);
 const known=names.map(n=>dsPlayerThp(team,n)).filter(Boolean).sort((a,b)=>a-b),median=known.length?known[Math.floor(known.length/2)]:0;
 const missing=[];const players=names.map(n=>{let thp=dsPlayerThp(team,n);if(!thp){missing.push(n);thp=median}return{name:n,thp}});
 const squads=dsBalanceSquads(players,DS_MAIL_SQUADS.length).map((s,i)=>({...DS_MAIL_SQUADS[i],...s}));
 const h=squads.find(s=>s.hospitals);if(h){const p=h.players;h.pairs=[[p[0],p[3]].filter(Boolean),[p[1],p[2]].filter(Boolean)]}
 return{team,label:team==='a'?'TEAM A':'TEAM B',squads,subs,missing,starters:names.length}
}
function dsMailFields(plan){const dot=a=>a.length?a.map(p=>p.name||p).join(' • '):null,f={team:plan.label,substitutes:dot(plan.subs)||'—',substitute_count:String(plan.subs.length)};plan.squads.forEach((q,i)=>{f['squad_'+(i+1)]=dot(q.players);if(q.hospitals)q.pairs.forEach((p,k)=>{f['hospital_'+(k+1)]=dot(p)})});return f}
function dsMailText(plan){return fillTemplate(templateBody('ds_mail'),dsMailFields(plan))}
function renderDsMail(regenerate=false){
 const view=document.getElementById('dsMailView');if(!view||!dsMailMode)return;
 document.querySelectorAll('[data-ds-mail-team]').forEach(b=>b.classList.toggle('active',b.dataset.dsMailTeam===dsMailTeam));
 const plan=dsMailPlan(dsMailTeam),box=document.getElementById('dsMailSquads'),note=document.getElementById('dsMailNote'),text=document.getElementById('dsMailText');
 if(!plan.starters){box.innerHTML='<div class="train-empty">Add starters to '+(dsMailTeam==='a'?'Team A':'Team B')+' first. The message is built from that team’s starters and substitutes.</div>';note.textContent='';text.value='';dsMailEdited=false;return}
 const totals=plan.squads.map(s=>s.total).filter((t,i)=>plan.squads[i].players.length),spread=totals.length?Math.max(...totals)-Math.min(...totals):0;
 box.innerHTML=plan.squads.map(s=>'<div class="ds-mail-squad"><div class="ds-mail-squad-head"><strong>'+esc(s.title)+'</strong><span>'+compactTHP(s.total)+'</span></div>'+(s.hospitals&&s.pairs?s.pairs.map((pair,i)=>'<small>Hospital '+(i+1)+'</small>'+pair.map(p=>'<div><span>'+esc(p.name)+'</span><em>'+compactTHP(p.thp)+'</em></div>').join('')).join(''):s.players.map(p=>'<div><span>'+esc(p.name)+'</span><em>'+compactTHP(p.thp)+'</em></div>').join(''))+'</div>').join('');
 note.textContent=plan.starters+' starters in '+plan.squads.length+' squads · difference between strongest and weakest squad: '+compactTHP(spread)+(plan.missing.length?' · no THP for '+plan.missing.join(', ')+' (counted as an average player)':'')+' · '+plan.subs.length+' substitutes.';
 if(regenerate||!dsMailEdited){text.value=dsMailText(plan);dsMailEdited=false}
}
function setDsMailMode(on){
 dsMailMode=on;const view=document.getElementById('dsMailView'),tab=document.getElementById('dsMailTab');if(!view)return;view.hidden=!on;tab?.classList.toggle('active',on);
 if(on){dsSkipMode=false;document.getElementById('dsSkippedTab')?.classList.remove('active');document.querySelectorAll('[data-ds-team]').forEach(b=>b.classList.remove('active'));
  const summary=document.querySelector('#desert-storm .desert-team-summary'),starters=document.querySelector('#dsStarters')?.closest('article'),subs=document.querySelector('#dsSubs')?.closest('article');
  [summary,starters,subs,document.getElementById('dsSkippedView'),document.getElementById('dsPictureBtn')].forEach(e=>{if(e)e.hidden=true});renderDsMail()}
 else{const sm=document.querySelector('#desert-storm .desert-team-summary');if(sm)sm.hidden=false;renderDsSkip()}
}
(function setupDsMail(){
 const tabs=document.querySelector('#desert-storm .desert-team-tabs'),skip=document.getElementById('dsSkippedView');if(!tabs||!skip||document.getElementById('dsMailTab'))return;
 const tab=document.createElement('button');tab.className='train-tab';tab.id='dsMailTab';tab.textContent='Battle message';tabs.appendChild(tab);
 const v=document.createElement('div');v.id='dsMailView';v.hidden=true;
 v.innerHTML='<article class="panel"><div class="panel-head"><div><span class="eyebrow">BATTLE PLAN</span><h3>Desert Storm message</h3></div><div class="desert-team-tabs"><button class="train-tab active" data-ds-mail-team="a">Team A</button><button class="train-tab" data-ds-mail-team="b">Team B</button></div></div><p class="muted ds-mail-intro">Starters are split into the 5 squads with about the same total THP (Hospitals as two even pairs). Substitutes are listed separately. Change the roster on the Team A / Team B tabs, then come back here.</p><div id="dsMailSquads" class="ds-mail-squads"></div><p class="muted small" id="dsMailNote"></p></article><article class="panel"><div class="panel-head"><div><span class="eyebrow">MESSAGE</span><h3>Ready to send</h3></div><div class="member-actions"><button class="secondary" id="dsMailRegenBtn">Rebuild message</button><button class="primary" id="dsMailCopyBtn">Copy message</button></div></div><textarea id="dsMailText" class="train-email-text" spellcheck="false"></textarea><p class="muted small" id="dsMailCopyStatus"></p></article>';
 skip.after(v);
 tab.addEventListener('click',()=>{dsMailTeam=desertStormTeam;dsMailEdited=false;setDsMailMode(true)});
 document.getElementById('dsSkippedTab')?.addEventListener('click',()=>setDsMailMode(false));
 document.querySelectorAll('[data-ds-team]').forEach(b=>b.addEventListener('click',()=>setDsMailMode(false)));
 v.querySelectorAll('[data-ds-mail-team]').forEach(b=>b.addEventListener('click',()=>{dsMailTeam=b.dataset.dsMailTeam;renderDsMail(true)}));
 document.getElementById('dsMailText').addEventListener('input',()=>{dsMailEdited=true});
 document.getElementById('dsMailRegenBtn').addEventListener('click',()=>renderDsMail(true));
 document.getElementById('dsMailCopyBtn').addEventListener('click',async()=>{const box=document.getElementById('dsMailText'),st=document.getElementById('dsMailCopyStatus');if(!box.value)return;try{await navigator.clipboard.writeText(box.value)}catch{box.focus();box.select();document.execCommand('copy')}st.textContent='Copied to clipboard.';setTimeout(()=>{st.textContent=''},2500)});
 // keep the mail view in place when the roster re-renders (auto-refresh)
 const origSkip=renderDsSkip;renderDsSkip=function(){origSkip.apply(this,arguments);if(dsMailMode)setDsMailMode(true)};
 const origDs=renderDesertStorm;renderDesertStorm=function(){origDs.apply(this,arguments);if(dsMailMode)setDsMailMode(true)};
})();

// --- Member progress: pop-up per member + top list on the dashboard -----------
// Data: public.member_progress_history (one point per member and day, saved by a
// database trigger) and the function member_progress(p_days).
(function setupMemberProgress(){
 const METRICS={thp:{label:'THP',color:'var(--accent2)',fmt:compactTHP,cur:m=>parseTHP(m.power)},kills:{label:'Kills',color:'var(--green)',fmt:n=>Math.round(n).toLocaleString(),cur:m=>Number(m.kills)||0}};
 const day=d=>new Date(d+'T12:00:00'),dayText=d=>day(d).toLocaleDateString(undefined,{month:'short',day:'numeric'});
 const pct=(from,to)=>{if(!(from>0))return '';const p=(to-from)/from*100,a=Math.abs(p);return (p>0?'+':p<0?'−':'')+a.toFixed(a>=100?0:1)+'%'};
 const signed=(k,n)=>k==='thp'?signedCompact(n):(n>0?'+':n<0?'−':'')+Math.abs(Math.round(n)).toLocaleString();

 // pop-up -------------------------------------------------------------------
 const box=document.createElement('div');box.className='modal-backdrop';box.id='progressModal';box.hidden=true;
 box.innerHTML='<div class="modal progress-modal" role="dialog" aria-modal="true" aria-labelledby="progressTitle"><div class="modal-head"><div><span class="eyebrow accent">MEMBER PROGRESS</span><h3 id="progressTitle"></h3><div id="progressSub"></div></div><button type="button" class="modal-close" id="progressClose" aria-label="Close">×</button></div><div id="progressBody"></div></div>';
 document.body.appendChild(box);
 let openToken=0,lastFocus=null;
 const close=()=>{if(box.hidden)return;box.hidden=true;openToken++;lastFocus?.isConnected&&lastFocus.focus()};
 document.getElementById('progressClose').onclick=close;
 box.addEventListener('click',e=>{if(e.target===box)close()});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')close()});

 function chart(k,pts){
  const M=METRICS[k],W=window.innerWidth<560?320:600,H=170,L=16,R=16,T=34,B=30,t0=+day(pts[0].day),t1=+day(pts[pts.length-1].day),vals=pts.map(p=>p.v),min=Math.min(...vals),max=Math.max(...vals),span=max-min||1;
  const xy=pts.map(p=>[L+(+day(p.day)-t0)/(t1-t0||1)*(W-L-R),H-B-(p.v-min)/span*(H-T-B)]);
  const line=xy.map(p=>p.map(n=>n.toFixed(1)).join(',')).join(' ');
  const many=pts.length>6;
  return '<svg class="progress-chart" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+M.label+' from '+dayText(pts[0].day)+' to '+dayText(pts[pts.length-1].day)+'" style="color:'+M.color+'"><polygon points="'+L+','+(H-B)+' '+line+' '+(W-R)+','+(H-B)+'" fill="currentColor" opacity=".1"/><polyline points="'+line+'" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>'
   +xy.map((p,i)=>{const edge=i===0||i===pts.length-1,anchor=i===0?'start':i===pts.length-1?'end':'middle',show=edge||!many&&p[0]-xy[0][0]>62&&xy[xy.length-1][0]-p[0]>62&&(i<2||p[0]-xy[i-1][0]>62);return '<g><circle cx="'+p[0].toFixed(1)+'" cy="'+p[1].toFixed(1)+'" r="4.5" fill="currentColor"/><circle cx="'+p[0].toFixed(1)+'" cy="'+p[1].toFixed(1)+'" r="14" fill="transparent"><title>'+esc(dayText(pts[i].day)+': '+M.fmt(pts[i].v))+'</title></circle>'+(show?'<text x="'+p[0].toFixed(1)+'" y="'+(p[1]-12).toFixed(1)+'" text-anchor="'+anchor+'" class="progress-value">'+esc(compactTHP(pts[i].v))+'</text><text x="'+p[0].toFixed(1)+'" y="'+(H-8)+'" text-anchor="'+anchor+'" class="progress-day">'+esc(dayText(pts[i].day))+'</text>':'')+'</g>'}).join('')+'</svg>';
 }
 function section(k,m,history){
  const M=METRICS[k],now=M.cur(m),pts=history.filter(h=>Number(h[k])>0).map(h=>({day:h.day,v:Number(h[k])}));
  const act=activeMembers().filter(x=>M.cur(x)>0),rank=m.active!==false&&now>0?act.filter(x=>M.cur(x)>now).length+1:0;
  const delta=(label,from)=>{const d=pts[pts.length-1].v-from.v;return '<div><span>'+label+' '+esc(dayText(from.day))+'</span><strong class="'+growthClass(d)+'">'+signed(k,d)+'</strong><small class="'+growthClass(d)+'">'+(d?pct(from.v,pts[pts.length-1].v):'No change')+'</small></div>'};
  let body;
  if(pts.length<2)body='<div class="train-empty">'+(pts.length?'First measured '+esc(dayText(pts[0].day))+'. Progress shows after the next change.':'No '+M.label+' measured yet.')+'</div>';
  else body='<div class="progress-deltas">'+delta('Since last sync,',pts[pts.length-2])+(pts.length>2?delta('Since start,',pts[0]):'')+'</div>'+chart(k,pts);
  return '<section class="progress-section"><div class="progress-head"><div><span class="eyebrow">'+M.label.toUpperCase()+'</span><strong>'+(now>0?M.fmt(now):'—')+'</strong></div>'+(rank?'<span class="pill">#'+rank+' of '+act.length+'</span>':'')+'</div>'+body+'</section>';
 }
 async function openProgress(key){
  const m=findMember(key);if(!m)return;
  const token=++openToken,body=document.getElementById('progressBody');
  lastFocus=document.activeElement;
  document.getElementById('progressTitle').textContent=m.name;
  document.getElementById('progressSub').innerHTML=memberStatusTag(m);window.decorateProgress?.(m,key,close);
  body.innerHTML='<div class="train-empty">Loading progress…</div>';
  box.hidden=false;document.getElementById('progressClose').focus();
  try{
   if(!cloudReady||!m.id)throw Error('Not connected');
   const [h,extra]=await Promise.all([api('/rest/v1/member_progress_history?select=day,thp,kills&member_id=eq.'+encodeURIComponent(m.id)+'&order=day.desc&limit=400').then(r=>r||[]),window.memberScores?.forMember(m)]);
   if(token!==openToken)return;
   h.reverse();body.innerHTML=(extra?.tiles||'')+section('thp',m,h)+section('kills',m,h)+(extra?.more||'');
  }catch(e){console.warn('Member progress failed',e);if(token===openToken)body.innerHTML='<div class="train-empty">Progress is temporarily unavailable. Try again in a moment.</div>'}
 }
 document.addEventListener('click',e=>{const b=e.target.closest?.('[data-progress]');if(b)openProgress(b.dataset.progress)});

 // top list on the dashboard --------------------------------------------------
 let metric='thp',showAll=false,rows=null,loadNo=0,loadedAt=0;
 const list=document.getElementById('topProgressList'),period=document.getElementById('topProgressPeriod'),daysEl=document.getElementById('topProgressDays');
 if(!list)return;
 const allBtn=document.createElement('button');allBtn.type='button';allBtn.id='topProgressAll';allBtn.className='secondary top-progress-all';allBtn.hidden=true;list.after(allBtn);
 allBtn.onclick=()=>{showAll=!showAll;renderTop();if(!showAll)document.getElementById('topProgressPanel').scrollIntoView({block:'start'})};
 function renderTop(){
  if(!rows)return;
  // ranked by the amount gained; members without two measurements come last, so everyone is listed
  const all=rows.filter(r=>r.metric===metric).map(r=>({...r,from:Number(r.start_value),to:Number(r.end_value)})).map(r=>({...r,gain:r.to-r.from})).sort((a,b)=>b.gain-a.gain||b.to-a.to||a.name.localeCompare(b.name));
  const have=new Set(all.map(r=>r.member_id)),rest=activeMembers().filter(m=>m.id&&!have.has(m.id)).map(m=>({member_id:m.id,name:m.name,to:METRICS[metric].cur(m),gain:null})).sort((a,b)=>b.to-a.to);
  const full=[...all,...rest];
  if(!all.length){period.textContent='—';allBtn.hidden=true;list.innerHTML='<div class="train-empty">No '+METRICS[metric].label+' progress in this period yet. It fills in after the next sync.</div>';return}
  const starts=all.map(r=>r.start_day).sort(),ends=all.map(r=>r.end_day).sort(),shown=showAll?full:all.slice(0,5),best=Math.max(1,all[0].gain),total=all.reduce((n,r)=>n+r.gain,0);
  period.textContent=dayText(starts[0])+' → '+dayText(ends[ends.length-1]);
  const row=(r,i)=>{const nm='<button type="button" class="member-link" data-progress="id:'+esc(r.member_id)+'">'+esc(r.name)+'</button>';
   if(r.gain===null)return '<li class="no-gain"><span class="top-progress-rank">–</span><span class="top-progress-name">'+(window.progressFace?.(r.member_id)||'')+nm+'</span><small>'+(r.to>0?esc(compactTHP(r.to))+' · no earlier measurement':'Not measured yet')+'</small><div class="top-progress-bar"></div><b class="flat">—</b></li>';
   return '<li><span class="top-progress-rank">'+(i+1)+'</span><span class="top-progress-name">'+(window.progressFace?.(r.member_id)||'')+nm+'</span><small>'+esc(compactTHP(r.from))+' → '+esc(compactTHP(r.to))+(r.gain?' · '+pct(r.from,r.to):'')+(r.start_day!==starts[0]?' · since '+esc(dayText(r.start_day)):'')+'</small><div class="top-progress-bar"><i style="width:'+(r.gain>0?Math.max(1,r.gain/best*100):0).toFixed(1)+'%"></i></div><b class="'+growthClass(r.gain)+'">'+(r.gain?signed(metric,r.gain):'0')+'</b></li>'};
  const asked=Number(daysEl.value),gapDays=Math.round((Date.now()-new Date(starts[0]+'T12:00:00'))/864e5);
  list.innerHTML=(asked&&gapDays>asked+1?'<p class="progress-gap">There are no measurements from '+asked+' days ago yet, so this counts from '+dayText(starts[0])+'.</p>':'')+'<ol class="top-progress-list">'+shown.map(row).join('')+'</ol><p class="muted top-progress-note">Ranked by '+METRICS[metric].label+' gained. All measured members together: '+signed(metric,total)+'.</p>';
  allBtn.hidden=full.length<=5;allBtn.textContent=showAll?'Show top 5':'Show all '+full.length+' members';allBtn.setAttribute('aria-expanded',String(showAll));
 }
 window.redrawProgress=renderTop;
 async function loadTop(){
  if(!cloudReady)return;const no=++loadNo;loadedAt=Date.now();
  try{const d=await api('/rest/v1/rpc/member_progress',{method:'POST',body:JSON.stringify({p_days:daysEl.value?Number(daysEl.value):null})});if(no===loadNo){rows=d||[];renderTop()}}
  catch(e){console.warn('Top progress failed',e);if(no===loadNo&&!rows)list.innerHTML='<div class="train-empty">Member progress is temporarily unavailable.</div>'}
 }
 document.querySelectorAll('[data-progress-metric]').forEach(b=>b.addEventListener('click',()=>{metric=b.dataset.progressMetric;document.querySelectorAll('[data-progress-metric]').forEach(x=>x.classList.toggle('active',x===b));renderTop()}));
 daysEl.addEventListener('change',loadTop);
 // follow the normal dashboard refresh, but ask the database at most every 2 minutes
 const origGrowth=loadRosterGrowth;loadRosterGrowth=function(){if(Date.now()-loadedAt>120000)loadTop();return origGrowth.apply(this,arguments)};
 const origRole=applyRole;applyRole=function(){const r=origRole.apply(this,arguments);renderTop();return r};
})();

// --- Name change: join a member's old and new entry (database function merge_members) ---
(function setupNameChange(){
 const box=document.createElement('div');box.className='modal-backdrop';box.id='renameModal';box.hidden=true;
 box.innerHTML='<div class="modal rename-modal" role="dialog" aria-modal="true" aria-labelledby="renameTitle"><div class="modal-head"><h3 id="renameTitle">Name change</h3><button type="button" class="modal-close" id="renameClose" aria-label="Close">×</button></div><p class="muted rename-help">After a sync, a member with a new name shows up twice: the old name as inactive and the new name as a new member. Join them here. THP, kills, progress history and train place move to the new name, and the old entry disappears.</p><div class="rename-fields"><label>Old name (inactive)<select id="renameOld"></select></label><label>New name<select id="renameNew"></select></label></div><div id="renameCheck"></div><p class="rename-error" id="renameError" role="alert"></p><div class="modal-actions"><button type="button" class="secondary" id="renameCancel">Cancel</button><button type="button" class="primary" id="renameSave" disabled>Join them</button></div></div>';
 document.body.appendChild(box);
 const $=id=>document.getElementById(id),date=d=>d?new Date(d).toLocaleDateString(undefined,{month:'short',day:'numeric'}):'—',thp=m=>parseTHP(m.power)?compactTHP(parseTHP(m.power)):'—',kills=m=>Number(m.kills)?Number(m.kills).toLocaleString():'—';
 let busy=false;
 const close=()=>{if(!busy)box.hidden=true};
 // members added around or after the day the old name disappeared come first
 function options(oldId){const old=members.find(m=>m.id===oldId),from=old?.inactive_since?+new Date(old.inactive_since)-2*864e5:Infinity,act=activeMembers().filter(m=>m.id).sort(byName),fresh=act.filter(m=>m.created_at&&+new Date(m.created_at)>=from),rest=act.filter(m=>!fresh.includes(m)),o=m=>'<option value="'+esc(m.id)+'">'+esc(m.name)+'</option>';
  return '<option value="">Choose…</option>'+(fresh.length?'<optgroup label="New since then">'+fresh.map(o).join('')+'</optgroup><optgroup label="Other members">'+rest.map(o).join('')+'</optgroup>':rest.map(o).join(''))}
 function check(){
  const a=members.find(m=>m.id===$('renameOld').value),b=members.find(m=>m.id===$('renameNew').value);$('renameError').textContent='';$('renameSave').disabled=!(a&&b);
  if(!a||!b){$('renameCheck').innerHTML='';return}
  const warn=[],ka=Number(a.kills)||0,kb=Number(b.kills)||0,ta=parseTHP(a.power),tb=parseTHP(b.power);
  if(ka&&kb&&kb<ka)warn.push('The new name has fewer kills than the old one. Kills never go down, so these are probably two different people.');
  else if(ka&&kb&&kb>ka*1.6)warn.push('The new name has many more kills than the old one.');
  if(ta&&tb&&(tb<ta*.85||tb>ta*1.4))warn.push('Their THP is very different.');
  if(b.created_at&&a.inactive_since&&+new Date(b.created_at)<+new Date(a.inactive_since)-2*864e5)warn.push(b.name+' was already a member before '+a.name+' disappeared.');
  $('renameCheck').innerHTML='<table class="rename-table"><thead><tr><th></th><th>'+esc(a.name)+'</th><th>'+esc(b.name)+'</th></tr></thead><tbody><tr><td>THP</td><td>'+thp(a)+'</td><td>'+thp(b)+'</td></tr><tr><td>Kills</td><td>'+kills(a)+'</td><td>'+kills(b)+'</td></tr><tr><td>Rank</td><td>'+esc(a.game_rank||'—')+'</td><td>'+esc(b.game_rank||'—')+'</td></tr><tr><td></td><td>gone since '+date(a.inactive_since)+'</td><td>added '+date(b.created_at)+'</td></tr></tbody></table>'+(warn.length?'<div class="rename-warn"><b>Check this first</b><ul>'+warn.map(w=>'<li>'+esc(w)+'</li>').join('')+'</ul></div>':'<p class="rename-ok">Looks like the same person.</p>');
  $('renameSave').textContent=warn.length?'Join them anyway':'Join them';
 }
 function open(oldId){
  const off=members.filter(m=>m.active===false&&m.id).sort((a,b)=>String(b.inactive_since||'').localeCompare(String(a.inactive_since||'')));
  if(!off.length)return alert('There are no inactive members. A name change shows up here after the next member sync. If no sync has run yet, press Edit on the member and change the name there.');
  $('renameOld').innerHTML='<option value="">Choose…</option>'+off.map(m=>'<option value="'+esc(m.id)+'">'+esc(m.name)+'</option>').join('');$('renameOld').value=oldId||(off.length===1?off[0].id:'');$('renameNew').innerHTML=options($('renameOld').value);check();box.hidden=false;$(oldId?'renameNew':'renameOld').focus();
 }
 async function save(){
  const a=members.find(m=>m.id===$('renameOld').value),b=members.find(m=>m.id===$('renameNew').value);if(!a||!b||busy)return;
  if(!cloudReady)return void($('renameError').textContent='Not connected. Try again in a moment.');
  busy=true;$('renameSave').disabled=true;$('renameSave').textContent='Joining…';let done=false;
  try{await api('/rest/v1/rpc/merge_members',{method:'POST',body:JSON.stringify({p_old:a.id,p_new:b.id})});done=true}
  catch(e){$('renameError').textContent='Not saved: '+e.message}
  if(!done){busy=false;$('renameSave').disabled=false;$('renameSave').textContent='Try again';return}
  await pullCloudRoster();await loadTrainData();loadRosterGrowth();busy=false;box.hidden=true;const n=$('renameNotice');if(n){n.textContent=a.name+' is now '+b.name+'. Everything was moved to the new name.';n.hidden=false}
 }
 $('renameClose').onclick=$('renameCancel').onclick=close;box.addEventListener('click',e=>{if(e.target===box)close()});document.addEventListener('keydown',e=>{if(e.key==='Escape')close()});
 $('renameOld').onchange=()=>{$('renameNew').innerHTML=options($('renameOld').value);check()};$('renameNew').onchange=check;$('renameSave').onclick=save;
 $('nameChangeBtn').onclick=()=>open();
 $('memberTable').addEventListener('click',e=>{const b=e.target.closest('[data-rename]');if(b)open(b.dataset.rename)});
})();

// --- Settings: email templates --------------------------------------------------
(function setupTemplates(){
 const page=document.getElementById('settings');if(!page)return;
 const F={week:'Dates of the week, like 4 Jan – 10 Jan',train_list:'All days with drivers and VIPs',times:'The line with the train times',events:'Today\u2019s events with times',reminders:'Desert Storm registration and VS reminders',shiny_servers:'Servers with shiny tasks today',weekday:'Day name, like Monday',date:'Date, like 30 December',team:'TEAM A or TEAM B',substitutes:'Names of the substitutes',substitute_count:'Number of substitutes',hospital_1:'Players for Hospital 1',hospital_2:'Players for Hospital 2',squad_1:'Players in squad 1',squad_2:'Players in squad 2',squad_3:'Players in squad 3.1',squad_4:'Players in squad 3.2',squad_5:'Players in squad 3.3'};
 const T={
  train:{tab:'Train · website',info:'The message on the Train page.',fields:['train_list','times','week'],need:['train_list']},
  train_discord:{tab:'Train · Discord',info:'Posted to Discord with @everyone after next week is generated. Discord adds the title and the week above it. A saved change is used from the next post; it does not send anything now.',fields:['train_list','times','week'],need:['train_list'],max:4000},
  daily:{tab:'Today\u2019s schedule · website',info:'The message on the Today\u2019s Schedule page. Press Generate there to see a change.',fields:['events','reminders','shiny_servers','weekday','date'],need:['events']},
  daily_discord:{tab:'Today\u2019s schedule · Discord',info:'Only used while the daily Discord post is switched on. Discord adds the title and date above it.',fields:['events','reminders','shiny_servers','weekday','date'],need:['events'],max:4000},
  ds_mail:{tab:'Desert Storm message',info:'The battle plan on the Desert Storm page. The website splits the squads; squad 2 is the hospital squad.',fields:['team','squad_1','hospital_1','hospital_2','squad_2','squad_3','squad_4','squad_5','substitutes','substitute_count'],need:['squad_1','squad_3','squad_4','squad_5','substitutes'],needOne:[['hospital_1','squad_2'],['hospital_2','squad_2']]}
 };
 const box=document.createElement('article');box.className='panel';box.id='templatePanel';
 box.innerHTML='<div class="panel-head"><div><span class="eyebrow">MESSAGES</span><h3>Message templates</h3></div><button type="button" class="secondary" id="tplToggle" aria-expanded="false" aria-controls="tplBody">Open</button></div><p class="muted tpl-info" id="tplIntro">Change the train times and the text of the train, schedule and Desert Storm messages.</p><div id="tplBody" hidden><div class="tpl-top"><span class="pill" id="tplState"></span></div><div class="tpl-tabs" role="tablist">'+Object.entries(T).map(([k,t])=>'<button type="button" class="train-tab" role="tab" data-tpl="'+k+'">'+t.tab+'</button>').join('')+'</div><p class="muted tpl-info" id="tplInfo"></p><section class="tt-box" id="ttBox" aria-label="Train times"><h4>Train times</h4><p class="muted tpl-info">In CET. Server time is filled in for you. Used in both train messages, on the Train page and on the dashboard.</p><div class="tt-rows"><fieldset><legend id="ttDays">Every day</legend><label>1st train<input type="time" id="tt0"></label><label>2nd train<input type="time" id="tt1"></label><span id="ttSt"></span></fieldset><fieldset id="ttWeekend" hidden><legend>Saturday and Sunday</legend><label>1st train<input type="time" id="tt2"></label><label>2nd train<input type="time" id="tt3"></label><span id="ttSt2"></span></fieldset></div><label class="tt-check"><input type="checkbox" id="ttSplit">Other times on Saturday and Sunday</label><div class="tt-save"><label>From<select id="ttFrom"></select></label><button type="button" class="secondary" id="ttUndo">Discard</button><button type="button" class="primary" id="ttSave">Save times</button></div><div id="ttMsg" class="tpl-check" role="status"></div></section><div class="tpl-grid"><div><label class="tpl-label" for="tplText">Text</label><textarea id="tplText" class="train-email-text" spellcheck="false"></textarea><div class="tpl-label">Fields the website fills in. Click to insert at the cursor.</div><div class="tpl-fields" id="tplFields"></div></div><div><div class="tpl-label" id="tplPreviewLabel">Preview</div><div id="tplPreview" class="tpl-preview" tabindex="0"></div></div></div><div id="tplCheck" class="tpl-check" role="status"></div><div class="member-actions tpl-actions"><button type="button" class="secondary" id="tplOriginal">Back to original</button><button type="button" class="secondary" id="tplDiscard">Discard changes</button><button type="button" class="primary" id="tplSave">Save for everyone</button></div></div>';
 page.appendChild(box);
 const $=id=>document.getElementById(id),drafts={};let key='train',busy=false,confirmMissing='',seen={};
 const toggle=open=>{$('tplBody').hidden=!open;$('tplIntro').hidden=open;$('tplToggle').textContent=open?'Close':'Open';$('tplToggle').setAttribute('aria-expanded',String(open));if(!open)$('tplIntro').textContent=tt.draft||Object.keys(T).some(dirty)?'You have changes that are not saved yet.':'Change the train times and the text of the train, schedule and Desert Storm messages.'};
 $('tplToggle').onclick=()=>{toggle($('tplBody').hidden);if(!$('tplBody').hidden)draw()};
 const text=()=>drafts[key]??templateBody(key),dirty=k=>drafts[k]!==undefined&&drafts[k]!==templateBody(k);
 // train times: kept apart from the texts, with their own Save button
 const tt={draft:null,busy:false,seen:()=>trainTimes.reduce((m,x)=>!m||x.updated_at>m?x.updated_at:m,null),
  saved:()=>{const x=trainTimesFor(comingWeekStart());return{from_week:comingWeekStart(),weekday:[...x.weekday],weekend:[...x.weekend]}},
  error:d=>[...d.weekday,...d.weekend].some(x=>!/^([01]\d|2[0-3]):[0-5]\d$/.test(x))?'Fill in all times.':d.weekday[0]>=d.weekday[1]||d.weekend[0]>=d.weekend[1]?'The 1st train must leave before the 2nd.':'',
  st:x=>x.every(Boolean)?'= '+x.map(y=>cetSt(y).split(' / ')[1].replace(' ST','')).join(' and ')+' ST':'',
  read(){const v=i=>$('tt'+i).value.slice(0,5),split=$('ttSplit').checked,day=[v(0),v(1)];tt.draft={from_week:$('ttFrom').value,weekday:day,weekend:split?[v(2),v(3)]:[...day]};tt.draw(false);draw(false)},
  draw(all=true){
   $('ttBox').hidden=!key.startsWith('train');const d=tt.draft||tt.saved(),split=all?d.weekday.join()!==d.weekend.join():$('ttSplit').checked,err=tt.error(d);
   if(all){$('ttFrom').innerHTML=[[comingWeekStart(),'Next week'],[currentWeekStart(),'This week']].map(([w,n])=>'<option value="'+w+'">'+n+' ('+esc(shortDay(w))+')</option>').join('');$('ttFrom').value=d.from_week;[...d.weekday,...d.weekend].forEach((x,i)=>{$('tt'+i).value=x});$('ttSplit').checked=split}
   $('ttWeekend').hidden=!split;$('ttDays').textContent=split?'Monday to Friday':'Every day';$('ttSt').textContent=tt.st(d.weekday);$('ttSt2').textContent=tt.st(d.weekend);
   const off=!trainTimesOk||tt.busy;for(const i of ['tt0','tt1','tt2','tt3','ttSplit','ttFrom'])$(i).disabled=off;
   $('ttSave').disabled=off||!tt.draft||!!err;$('ttUndo').disabled=off||!tt.draft;$('ttSave').textContent=tt.busy?'Saving…':'Save times';
   $('ttMsg').innerHTML=!trainTimesOk?'<p class="warn">The train times could not be loaded, so they can’t be changed right now.</p>':tt.draft?(err?'<p class="bad">'+err+'</p>':'<p class="warn">Not saved yet. The preview shows the new times.</p>'):'';
  },
  async save(){
   if(tt.busy||!tt.draft||tt.error(tt.draft))return;const d=tt.draft,posted=d.from_week<=comingWeekStart()&&trainHistory.some(x=>x.week_start===comingWeekStart());let msg='',bad=false;tt.busy=true;tt.draw(false);
   try{await api('/rest/v1/rpc/save_train_times',{method:'POST',body:JSON.stringify({p_from:d.from_week,p_weekday:d.weekday,p_weekend:d.weekend,p_seen:tt.seen()})});tt.draft=null;await loadTrainTimes();renderTrain();msg='Saved for everyone.'+(posted?' Next week’s list is already made. If it is on Discord too, it is not posted again by itself, so tell people about the new times.':'')}
   catch(e){bad=true;if(/Someone else changed/.test(e.message)){await loadTrainTimes();msg='Someone else changed the times in the meantime. Yours are still here, not saved. Press Save times again to replace theirs, or Discard to see theirs.'}else msg='Not saved: '+e.message}
   tt.busy=false;tt.draw(!bad);draw(false);$('ttMsg').innerHTML='<p class="'+(bad?'bad':'good')+'">'+esc(msg)+'</p>';
  }};
 for(const i of ['tt0','tt1','tt2','tt3','ttFrom'])$(i).addEventListener('input',()=>tt.read());
 $('ttSplit').addEventListener('change',()=>{if($('ttSplit').checked){$('tt2').value=$('tt0').value;$('tt3').value=$('tt1').value}tt.read()});
 $('ttUndo').onclick=()=>{tt.draft=null;tt.draw();draw(false)};$('ttSave').onclick=()=>tt.save();
 document.addEventListener('train-times-loaded',()=>{if(!tt.draft&&!tt.busy&&page.classList.contains('active')&&!$('ttBox').contains(document.activeElement)){tt.draw();draw(false)}});
 // real data when there is any, otherwise an example
 function example(k){
  if(k.startsWith('train')){const w=comingWeekStart();trainTimesDraft=tt.draft&&!tt.error(tt.draft)?tt.draft:null;try{let rows=trainHistory.filter(x=>x.week_start===w),real=rows.length>0,week=w;if(!real&&trainHistory.length){week=trainHistory[0].week_start;rows=trainHistory.filter(x=>x.week_start===week)}return{fields:trainFields(w,rows),note:real?'':rows.length?'example with the names of the latest week':'no names yet'}}finally{trainTimesDraft=null}}
  if(k.startsWith('daily'))return{fields:dailyFields(),note:'today'};
  for(const t of ['a','b']){const p=dsMailPlan(t);if(p.starters)return{fields:dsMailFields(p),note:p.label}}
  const saved=desertStormData,names=activeMembers().map(m=>m.name);try{desertStormData={...saved,a:{...saved.a,starters:names.slice(0,20),subs:names.slice(20,30)}};return{fields:dsMailFields(dsMailPlan('a')),note:'example, no team is set yet'}}finally{desertStormData=saved}
 }
 function check(){
  const t=T[key],v=text(),used=[...v.matchAll(/\{([^{}\n]*)\}/g)].map(m=>m[1]),has=f=>used.includes(f),bad=[],warn=[];
  const unknown=[...new Set(used.filter(f=>!t.fields.includes(f)))];if(unknown.length)bad.push('Unknown field: '+unknown.map(u=>'{'+u+'}').join(', ')+'. Use the buttons to insert fields, or remove the brackets.');
  if(!v.trim())bad.push('The text is empty. Use Back to original if you want the first text again.');
  const miss=[...t.need.filter(f=>!has(f)),...(t.needOne||[]).filter(g=>!g.some(has)).map(g=>g[0])];if(miss.length&&v.trim())warn.push('Missing: '+miss.map(u=>'{'+u+'}').join(', ')+'. That part will not be in the message.');
  const out=fillTemplate(v,example(key).fields);if(t.max&&[...out].length>t.max)bad.push('Too long for Discord: '+[...out].length+' of at most '+t.max+' characters.');if(v.length>8000)bad.push('The text is too long.');
  return{bad,warn,out};
 }
 function draw(all=true){
  const t=T[key],c=check(),ex=example(key);
  if(all){$('tplText').value=text();$('tplInfo').textContent=t.info;$('tplFields').innerHTML=t.fields.map(f=>'<button type="button" class="mini-btn" data-field="'+f+'" title="'+esc(F[f])+'">{'+f+'}<small>'+esc(F[f])+'</small></button>').join('')}
  document.querySelectorAll('[data-tpl]').forEach(b=>{const k=b.dataset.tpl;b.classList.toggle('active',k===key);b.setAttribute('aria-selected',String(k===key));b.textContent=T[k].tab+(dirty(k)?' •':'')});
  $('tplPreview').textContent=c.out;$('tplPreviewLabel').textContent='Preview'+(ex.note?' ('+ex.note+')':'');
  $('tplCheck').innerHTML=c.bad.map(x=>'<p class="bad">'+esc(x)+'</p>').join('')+c.warn.map(x=>'<p class="warn">'+esc(x)+'</p>').join('');
  const r=savedTemplates[key];$('tplState').textContent=dirty(key)?'Not saved yet':r?'Changed '+new Date(r.updated_at).toLocaleDateString(undefined,{month:'short',day:'numeric'}):'Original text';
  $('tplSave').disabled=busy||!dirty(key)||c.bad.length>0;$('tplDiscard').disabled=busy||!dirty(key);$('tplOriginal').disabled=busy||text()===TEMPLATE_ORIGINALS[key];
  if(!c.warn.length)confirmMissing='';$('tplSave').textContent=busy?'Saving…':confirmMissing===key?'Save anyway':'Save for everyone';
 }
 function note(m,bad){$('tplCheck').innerHTML='<p class="'+(bad?'bad':'good')+'">'+esc(m)+'</p>'}
 async function save(){
  if(busy)return;const k=key,c=check(),body=text();if(c.bad.length)return;
  if(c.warn.length&&confirmMissing!==k){confirmMissing=k;return draw(false)}
  busy=true;draw(false);let msg='',bad=false;
  try{
   const back=body===TEMPLATE_ORIGINALS[k],at=await api('/rest/v1/rpc/save_message_template',{method:'POST',body:JSON.stringify({p_key:k,p_body:back?null:body,p_seen:seen[k]||null})});
   if(back){delete savedTemplates[k];seen[k]=''}else{savedTemplates[k]={key:k,body,updated_at:at};seen[k]=at}
   msg=back?'The original text is back for everyone.':'Saved. Everyone gets the new text from now on.';
   delete drafts[k];confirmMissing='';renderTrainEmail();
  }catch(e){bad=true;if(/Someone else changed/.test(e.message)){try{const now=(await api('/rest/v1/message_templates?select=key,body,updated_at&key=eq.'+k))?.[0];if(now)savedTemplates[k]=now;else delete savedTemplates[k];seen[k]=now?.updated_at||''}catch{}msg='Someone else changed this text in the meantime. Yours is still here, not saved. Press Save again to replace theirs, or Discard changes to see theirs.'}else msg='Not saved: '+e.message}
  busy=false;draw(k===key);note(msg,bad);
 }
 box.addEventListener('click',e=>{const t=e.target.closest('[data-tpl]'),f=e.target.closest('[data-field]');
  if(t){key=t.dataset.tpl;confirmMissing='';tt.draw();draw()}
  if(f){const a=$('tplText'),v='{'+f.dataset.field+'}',i=a.selectionStart??a.value.length,j=a.selectionEnd??i;a.value=a.value.slice(0,i)+v+a.value.slice(j);a.focus();a.setSelectionRange(i+v.length,i+v.length);drafts[key]=a.value;draw(false)}});
 $('tplText').addEventListener('input',()=>{drafts[key]=$('tplText').value;confirmMissing='';draw(false)});
 $('tplOriginal').onclick=()=>{drafts[key]=TEMPLATE_ORIGINALS[key];draw()};
 $('tplDiscard').onclick=()=>{delete drafts[key];confirmMissing='';draw()};
 $('tplSave').onclick=save;
 document.addEventListener('templates-loaded',()=>{for(const k in T)if(!dirty(k)){const at=savedTemplates[k]?.updated_at||'',changed=at!==(seen[k]||'');seen[k]=at;if(changed&&k===key&&document.activeElement!==$('tplText')&&!busy&&page.classList.contains('active'))draw()}});
 window.addEventListener('beforeunload',e=>{if(tt.draft||Object.keys(T).some(dirty))e.preventDefault()});
 const show=showPage;showPage=function(id){const r=show.apply(this,arguments);if(id==='settings'&&page.classList.contains('active')){toggle(false);loadTemplates();loadTrainTimes();tt.draw();draw()}return r};
 navItems.forEach(n=>n.onclick=()=>showPage(n.dataset.page));
})();

// --- Every box can be opened and closed; always closed when a page is opened -----
(function setupFolding(){
 const PANELS='section.page article.panel:not(#templatePanel):not(.open-panel)',openWeeks=new Set(),weeks=document.getElementById('versusWeeks');
 const heading=p=>p.querySelector(':scope>.panel-head h3');
 function set(p,open){
  const b=p.querySelector(':scope>.panel-head>.fold-btn');if(!b)return;
  p.classList.toggle('folded',!open);b.textContent=open?'Close':'Open';b.setAttribute('aria-expanded',String(open));
  if(p.parentElement===weeks){const i=[...weeks.children].indexOf(p);if(open)openWeeks.add(i);else openWeeks.delete(i)}
 }
 function add(p){
  const head=p.querySelector(':scope>.panel-head'),h=heading(p);if(!head||!h||head.querySelector(':scope>.fold-btn'))return;
  const b=document.createElement('button');b.type='button';b.className='secondary fold-btn';h.id=h.id||'foldTitle'+(add.n=(add.n||0)+1);b.id=h.id+'Fold';b.setAttribute('aria-labelledby',b.id+' '+h.id);head.appendChild(b);
  head.addEventListener('click',e=>{const c=e.target.closest('button,a,input,select,textarea,label');if(c&&c!==b)return;set(p,p.classList.contains('folded'))});
  set(p,p.parentElement===weeks&&openWeeks.has([...weeks.children].indexOf(p)));
 }
 document.querySelectorAll(PANELS).forEach(add);
 // the Versus weeks are drawn again after every change: keep what was open
 if(weeks)new MutationObserver(()=>weeks.querySelectorAll(':scope>article.panel:not(.open-panel)').forEach(add)).observe(weeks,{childList:true});
 // controls outside a box open the box they work on
 const opens=(id,type,inner)=>document.getElementById(id)?.addEventListener(type,()=>{const p=document.getElementById(inner)?.closest('article.panel');if(p)set(p,true)});
 opens('transferAddBtn','click','transferApplicantCount');
 const show=showPage;showPage=function(id){const r=show.apply(this,arguments),page=document.getElementById(id);if(page?.classList.contains('active'))page.querySelectorAll('article.panel:not(#templatePanel)').forEach(p=>set(p,false));return r};
 navItems.forEach(n=>n.onclick=()=>showPage(n.dataset.page));
})();

// --- Today's Schedule: add, change and remove events per day ----------------------
// Used twice: the "Today's schedule" box at the top of the page (always today) and the
// pop-up for any day clicked in the calendar.
// Saved events: every own event ("Other event") that was ever put on a day, most used first. They come from
// scheduleDays; public.schedule_saved_events holds only what R4s changed: name, time, reminder, removed.
let savedEventRows=[],savedEventsOk=false;
const eventKey=t=>String(t||'').replace(/\s+/g,' ').trim().toLowerCase();
async function loadSavedEvents(){if(!cloudReady||!isEditor)return;const was=savedEventsOk+JSON.stringify(savedEventRows);try{savedEventRows=await api('/rest/v1/schedule_saved_events?select=name_key,title,time,remind,hidden&order=name_key')||[];savedEventsOk=true}catch(e){console.warn('Saved events failed to load',e);savedEventsOk=false}if(was!==savedEventsOk+JSON.stringify(savedEventRows))document.dispatchEvent(new Event('saved-events-changed'))}
function savedEvents(){
 const rows=new Map(savedEventRows.map(x=>[x.name_key,x])),out=new Map(),standard=new Set(Object.values(EVENT_KINDS).map(k=>eventKey(k.title)));
 const slot=title=>{const k=eventKey(title);if(!out.has(k))out.set(k,{key:k,title,count:0,keys:new Set([k]),last:'',time:'',remind:false});return out.get(k)};
 for(const d of Object.values(scheduleDays))for(const e of d.events||[]){if(e.kind!=='custom')continue;const k=eventKey(e.title);if(standard.has(k))continue;const x=rows.get(k);if(x?.hidden)continue;const it=slot(x?.title||e.title);it.count++;it.keys.add(k);if((d.updated_at||'')>=it.last){it.last=d.updated_at||'';it.time=e.time;it.remind=!!e.remind;it.title=x?.title||e.title}}
 for(const x of savedEventRows)if(!x.hidden&&eventKey(x.title)===x.name_key){const it=slot(x.title);it.title=x.title;if(x.time)it.time=x.time;if(x.remind!==null)it.remind=x.remind}
 return[...out.values()].sort((a,b)=>b.count-a.count||(a.last<b.last?1:a.last>b.last?-1:0)||a.title.localeCompare(b.title));
}
async function writeSavedEvent(keys,change){const list=[...new Set(keys)].map(k=>({name_key:k,time:null,remind:null,hidden:false,...change,updated_at:new Date().toISOString()}));await api('/rest/v1/schedule_saved_events',{method:'POST',headers:{Prefer:'resolution=merge-duplicates'},body:JSON.stringify(list)});await loadSavedEvents()}
function createScheduleEditor(root,{popup}){
 const body='<div class="schList"></div><div class="sch-add"><div class="tpl-label">Add an event</div><div class="sch-chips schChips"></div><div class="sch-saved schSaved"></div><form class="sch-own schOwn" hidden><label>Event name<input class="schName" maxlength="60" autocomplete="off" placeholder="For example Alliance meeting"></label><button type="submit" class="secondary">Add</button></form></div><p class="muted small">Write the time in CET. Server time (ST) is filled in for you. Discord only reminds of events with the box ticked, once per event, also if you change it afterwards. '+(popup?'Changes count for this day only.':'Changes count for today only. Saving also updates the calendar and the dashboard.')+'</p><div class="tpl-check schMsg" role="status"></div><div class="modal-actions sch-actions"><button type="button" class="secondary schAuto">Back to automatic</button><button type="button" class="primary schSave">'+(popup?'Save day':'Save today')+'</button></div>';
 if(popup)root.innerHTML='<div class="modal schedule-modal" role="dialog" aria-modal="true" aria-labelledby="schTitle"><div class="modal-head"><div><span class="eyebrow">EVENTS</span><h3 id="schTitle" class="schTitle"></h3></div><button type="button" class="modal-close schClose" aria-label="Close">×</button></div><div class="sch-nav"><button type="button" class="secondary schPrev">← Day before</button><button type="button" class="secondary schNext">Next day →</button><span class="pill schState"></span></div>'+body+'</div>';
 else root.querySelector('.sch-inline').innerHTML=body;
 const box=root,$=c=>root.querySelector('.'+c);let date=null,draft=[],seen='',start='',busy=false,lastFocus=null,fromList='rotationCalendarBody',leaving=false,editing='',showAll=false,chipBusy=false,typed=[];
 const auto=()=>automaticEvents(date),newId=()=>crypto.randomUUID().replace(/-/g,'').slice(0,10),same=list=>JSON.stringify(sortEvents(list).map(e=>[e.kind,e.time,e.title||'',!!e.remind])),dirty=()=>same(draft)!==start;
 const names=d=>['Sunday',...DAYS][d.getDay()]+' '+d.getDate()+' '+MONTHS[d.getMonth()];
 function load(d){date=new Date(d.getFullYear(),d.getMonth(),d.getDate(),12);const saved=scheduleDays[dayKey(date)];seen=saved?.updated_at||'';draft=eventsForDate(date).map(e=>({...e}));start=same(draft);leaving=false;editing='';typed=[];$('schOwn').hidden=true;$('schName').value='';$('schMsg').innerHTML='';draw()}
 function draw(){
  if(popup)$('schTitle').textContent=names(date)+(dayKey(date)===dayKey(allianceNow())?' (today)':'');
  $('schList').innerHTML=draft.length?draft.map((e,i)=>{const k=EVENT_KINDS[e.kind],t=eventTitle(e);return '<div class="sch-row"><strong>'+k.icon+' '+esc(t)+'</strong><div class="sch-time"><label>CET<input type="time" data-time="'+i+'" value="'+esc(e.time)+'" aria-label="Time in CET for '+esc(t)+'" required></label><span data-st="'+i+'"></span></div><button type="button" class="mini-btn" data-remove="'+i+'" aria-label="Remove '+esc(t)+'">Remove</button>'+'<label class="sch-remind"><input type="checkbox" data-remind="'+i+'"'+(e.remind?' checked':'')+'> Remind @everyone on Discord 30 minutes before</label></div>'}).join(''):'<div class="train-empty">No events. The day is shown as free time.</div>';
  chips();
  state();
 }
 // the buttons under "Add an event", most used first
 function chips(){
  const uses={};for(const d of Object.values(scheduleDays))for(const e of d.events||[])uses[e.kind]=(uses[e.kind]||0)+1;
  $('schChips').innerHTML=Object.entries(EVENT_KINDS).filter(([k])=>k!=='custom'&&(EVENT_KINDS[k].many||!draft.some(e=>e.kind===k))).sort((a,b)=>(uses[b[0]]||0)-(uses[a[0]]||0)).map(([k,v])=>'<button type="button" class="mini-btn" data-add="'+k+'">'+v.icon+' '+v.title+'</button>').join('')+'<button type="button" class="mini-btn" data-add="custom" aria-expanded="'+!$('schOwn').hidden+'">📌 Other event</button>';
  const all=savedEvents(),list=showAll?all:all.slice(0,8);if(editing&&!all.some(x=>x.key===editing))editing='';
  $('schSaved').innerHTML=all.length?'<div class="tpl-label">Your saved events, most used first</div><div class="sch-chips">'+list.map(x=>{const k=esc(x.key),t=esc(x.title);return editing===x.key?'<form class="sch-edit" data-edit-form="'+k+'"><label>Name<input name="title" maxlength="60" autocomplete="off" required value="'+t+'"></label><label>Usual time (CET)<input type="time" name="time" value="'+esc(x.time)+'" required></label><label class="sch-edit-remind"><input type="checkbox" name="remind"'+(x.remind?' checked':'')+'> Remind on Discord 30 minutes before</label><div><button type="submit" class="secondary">Save event</button><button type="button" class="mini-btn" data-edit-cancel>Cancel</button></div></form>'
   :'<span class="sch-own-chip"><button type="button" class="mini-btn" data-add-saved="'+k+'">📌 '+t+(x.time?' <small>'+esc(x.time)+'</small>':'')+'</button>'+(savedEventsOk?'<button type="button" class="mini-btn" data-edit="'+k+'" aria-label="Edit '+t+'">Edit</button><button type="button" class="mini-btn" data-hide="'+k+'" aria-label="Remove '+t+' from the saved events">×</button>':'')+'</span>'}).join('')+(all.length>8?'<button type="button" class="mini-btn" data-all>'+(showAll?'Show fewer':'Show all '+all.length)+'</button>':'')+'</div>':'';
 }
 // change, remove or bring back a saved event; the days in the calendar are never touched
 async function saved(fn,done,undo){
  if(chipBusy)return;chipBusy=true;try{await fn();editing='';chips();msg(done,'good');if(undo){const b=document.createElement('button');b.type='button';b.className='mini-btn';b.textContent='Undo';b.onclick=()=>saved(undo,'It is back.');$('schMsg').firstChild.append(' ',b)}}catch(e){msg('Not saved: '+e.message,'bad')}chipBusy=false;
 }
 function state(){
  draft.forEach((e,i)=>{const st=box.querySelector('[data-st="'+i+'"]');if(st)st.textContent=e.time?hourText(e.time,-3)+' ST':''});
  $('schState').textContent=dirty()?'Not saved yet':scheduleDays[dayKey(date)]?'Changed by an R4':'Automatic';
  $('schSave').disabled=busy||!dirty();$('schSave').textContent=busy?'Saving…':popup?'Save day':'Save today';$('schAuto').disabled=busy||same(draft)===same(auto());if(popup)$('schPrev').disabled=$('schNext').disabled=busy;
 }
 function msg(t,c){$('schMsg').innerHTML=t?'<p class="'+c+'">'+esc(t)+'</p>':''}
 // first press warns when there are unsaved changes, second press goes on
 function leave(){if(busy)return false;if(dirty()&&!leaving){leaving=true;msg('This day is not saved. Press Save day, or press again to go on without saving.','warn');return false}return true}
 function open(d){lastFocus=document.activeElement;fromList=lastFocus?.closest?.('#scheduleWeek')?'scheduleWeek':'rotationCalendarBody';load(d);box.hidden=false;$('schClose').focus()}
 function close(){if(box.hidden||!leave())return;const key=dayKey(date);box.hidden=true;(lastFocus?.dataset?.day&&document.querySelector('#'+fromList+' [data-day="'+key+'"]')||lastFocus)?.focus?.()}
 function move(n){if(!leave())return;const d=new Date(date);d.setDate(d.getDate()+n);load(d)}
 async function save(){
  if(busy)return;
  if(draft.some(e=>!/^\d\d:\d\d$/.test(e.time)))return (msg('Write a time for '+draft.filter(e=>!/^\d\d:\d\d$/.test(e.time)).map(eventTitle).join(', ')+'.','bad'),[...box.querySelectorAll('[data-time]')].find(x=>!x.value)?.focus());
  const back=same(draft)===same(auto()),key=dayKey(date),list=sortEvents(draft).map(e=>({kind:e.kind,time:e.time,...(e.kind==='custom'?{title:e.title}:{}),...(EVENT_KINDS[e.kind].many?{id:e.id||newId()}:{}),remind:!!e.remind}));
  busy=true;msg('');state();
  try{const at=await api('/rest/v1/rpc/save_schedule_day',{method:'POST',body:JSON.stringify({p_day:key,p_events:back?null:list,p_seen:seen||null})});
   if(back)delete scheduleDays[key];else scheduleDays[key]={day:key,events:list,updated_at:at};
   const again=typed.filter(t=>list.some(e=>e.title===t)&&savedEventRows.some(x=>x.name_key===eventKey(t)&&(x.hidden||eventKey(x.title)!==x.name_key)));
   busy=false;renderSchedule();load(date);for(const t of again)writeSavedEvent([eventKey(t)],{title:t}).catch(e=>console.warn('Saved event not restored',e));const mail=document.getElementById('dailyEmailText')?.value&&key===dayKey(allianceNow());if(mail)document.getElementById('dailyEmailStatus').textContent='Today’s events were changed. Press Generate message again.';
   msg(back?'Saved. This day follows the automatic calendar.':'Saved. Everyone sees the new events.'+(mail?' Remember to generate today’s message again.':''),'good');
  }catch(e){busy=false;
   if(/Someone else changed/.test(e.message)){try{const r=(await api('/rest/v1/schedule_days?select=day,events,updated_at&day=eq.'+key))?.[0];if(r)scheduleDays[key]=r;else delete scheduleDays[key];seen=r?.updated_at||'';start=same(eventsForDate(date));renderSchedule()}catch{}state();msg('Someone else changed this day in the meantime. Yours is not saved yet. Press '+(popup?'Save day':'Save today')+' to replace theirs'+(popup?', or close to keep theirs.':', or refresh the page to see theirs.'),'bad')}
   else{state();msg('Not saved: '+e.message,'bad')}}
 }
 if(popup){$('schClose').onclick=close;$('schPrev').onclick=()=>move(-1);$('schNext').onclick=()=>move(1);box.addEventListener('click',e=>{if(e.target===box)close()});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!box.hidden)close()})}
 else{
  // follow the shared schedule and the change of day, but never throw away what someone is typing
  const today=()=>dayKey(allianceNow()),changed=()=>(scheduleDays[today()]?.updated_at||'')!==seen;
  const follow=()=>{if(busy)return;if(date&&dayKey(date)!==today()){const lost=dirty();load(allianceNow());if(lost)msg('A new day has started, so today’s events were loaded again.','warn');return}
   if(!date||changed()&&!dirty()&&!root.querySelector('.sch-inline').contains(document.activeElement))load(allianceNow())};
  document.addEventListener('schedule-changed',follow);setInterval(follow,60000);follow();
 }
 $('schSave').onclick=save;
 $('schAuto').onclick=()=>{draft=auto();leaving=false;msg('');draw()};
 box.addEventListener('click',e=>{const a=e.target.closest('[data-add]'),r=e.target.closest('[data-remove]');if(busy)return;
  const own=e.target.closest('[data-add-saved],[data-edit],[data-hide],[data-edit-cancel],[data-all]');
  if(own){const d=own.dataset,find=k=>savedEvents().find(x=>x.key===k);
   if(d.addSaved!==undefined){const x=find(d.addSaved);if(!x)return;if(draft.length>=12)return msg('A day can have at most 12 events.','warn');draft.push({kind:'custom',title:x.title,time:x.time,remind:x.remind,id:newId()});leaving=false;msg('“'+x.title+'” is added. Press '+(popup?'Save day':'Save today')+' to keep it.','warn');draw();box.querySelector('[data-time="'+(draft.length-1)+'"]').focus()}
   if(d.edit!==undefined){editing=d.edit;msg('');chips();root.querySelector('.sch-edit input').focus()}
   if(d.editCancel!==undefined){editing='';chips()}
   if(d.all!==undefined){showAll=!showAll;chips()}
   if(d.hide!==undefined){const x=find(d.hide);if(x){const was=savedEventRows.filter(y=>x.keys.has(y.name_key));saved(()=>writeSavedEvent(x.keys,{title:x.title,hidden:true}),'“'+x.title+'” is removed from the saved events. Days in the calendar stay as they are.',async()=>{for(const k of x.keys){const w=was.find(y=>y.name_key===k);await writeSavedEvent([k],w||{title:x.title})}})}}
   return}
  if(r){draft.splice(+r.dataset.remove,1);leaving=false;msg('');draw()}
  if(a){if(draft.length>=12)return msg('A day can have at most 12 events.','warn');const k=a.dataset.add;leaving=false;msg('');if(k==='custom'){$('schOwn').hidden=!$('schOwn').hidden;draw();if(!$('schOwn').hidden)$('schName').focus()}else{draft.push({kind:k,time:EVENT_KINDS[k].time,remind:false,...(EVENT_KINDS[k].many?{id:newId()}:{})});draw();box.querySelector('[data-time="'+(draft.length-1)+'"]').focus()}}});
 $('schOwn').addEventListener('submit',e=>{e.preventDefault();const t=$('schName').value.replace(/\s+/g,' ').trim();if(!t)return msg('Write a name for the event.','warn');if(draft.length>=12)return msg('A day can have at most 12 events.','warn');typed.push(t);draft.push({kind:'custom',title:t,time:'',remind:false,id:newId()});$('schName').value='';$('schOwn').hidden=true;leaving=false;msg('');draw();box.querySelector('[data-time="'+(draft.length-1)+'"]').focus()});
 root.addEventListener('submit',e=>{const f=e.target.closest('[data-edit-form]');if(!f)return;e.preventDefault();const x=savedEvents().find(y=>y.key===f.dataset.editForm),t=f.elements.title.value.replace(/\s+/g,' ').trim(),time=f.elements.time.value.slice(0,5);if(!x)return;if(!t||!time)return msg('Write a name and a time.','warn');
  const other=savedEvents().find(y=>y.key===eventKey(t)&&y.key!==x.key);saved(()=>writeSavedEvent([...x.keys,...(other?.keys||[]),eventKey(t)],{title:t,time,remind:f.elements.remind.checked}),'Saved for all R4s. Days in the calendar stay as they are.')});
 for(const ev of ['saved-events-changed','schedule-changed'])document.addEventListener(ev,()=>{if(date&&!editing&&!chipBusy)chips()});
 const change=e=>{const x=e.target;if(x.dataset.time!==undefined)draft[+x.dataset.time].time=x.value.slice(0,5);else if(x.dataset.remind!==undefined)draft[+x.dataset.remind].remind=x.checked;else return;leaving=false;msg('');state()};
 box.addEventListener('input',change);box.addEventListener('change',change);
 window.addEventListener('beforeunload',e=>{if((!popup||!box.hidden)&&dirty())e.preventDefault()});
 return{open};
}
(function setupScheduleEditors(){
 const today=document.getElementById('todayPanel');if(!today)return;
 createScheduleEditor(today,{popup:false});
 const box=document.createElement('div');box.className='modal-backdrop';box.id='scheduleModal';box.hidden=true;document.body.appendChild(box);
 const editor=createScheduleEditor(box,{popup:true});
 for(const id of ['rotationCalendarBody','scheduleWeek'])document.getElementById(id)?.addEventListener('click',e=>{const b=e.target.closest('[data-day]');if(b)editor.open(new Date(b.dataset.day+'T12:00:00'))});
 const line=()=>{document.getElementById('todayEventsLine').textContent=rotationEventsForDate(allianceNow()).join('  +  ')};document.addEventListener('schedule-changed',line);setInterval(line,60000);line();
})();
