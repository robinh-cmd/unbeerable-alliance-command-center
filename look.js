// New look: chips, "Next up", week view, today's trains, troop rings, member cards, ranking and
// player pictures. Loaded last; app.js calls these through window.<name>?.() after its own updates.
(function setupLook(){
 const $=id=>document.getElementById(id),put=(id,html)=>{const e=$(id);if(e&&e._html!==html){e._html=html;e.innerHTML=html}};
 const HOUR=36e5,dayAt=n=>{const d=allianceNow();d.setDate(d.getDate()+n);return d};
 // "CET" on this site is UTC+1 all year
 const moment=(d,t)=>{const [h,m]=t.split(':').map(Number);return Date.UTC(d.getFullYear(),d.getMonth(),d.getDate(),h-1,m)};
 const WD=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],LONG=['Sunday',...DAYS],short=e=>eventTitle(e).replace(' Team ',' '),dateText=d=>LONG[d.getDay()]+' '+d.getDate()+' '+MONTHS[d.getMonth()];
 function when(n,d){return n===0?'Today':n===1?'Tomorrow':LONG[d.getDay()]}
 function wait(ms){const m=Math.max(1,Math.ceil(ms/6e4)),d=Math.floor(m/1440),h=Math.floor(m/60)%24;return 'in '+(d?d+'d '+h+'h':h?h+'h '+m%60+'m':m+'m')}
 // the next events in the coming two weeks; an event stays "now" for its first 30 minutes
 function coming(){const out=[],now=Date.now();for(let n=-1;n<14;n++){const d=dayAt(n);for(const e of eventsForDate(d)){const at=moment(d,e.time);if(at+HOUR/2>now)out.push({e,d,n,at})}}return out.sort((a,b)=>a.at-b.at)}
 function trainsOf(d){const week=currentTrainRows(),i=(d.getDay()||7)-1,out=[];for(let t=1;t<=trainsInWeek(week);t++){const c=trainRow(week,'conductor',i,t),v=trainRow(week,'vip',i,t);if(c||v)out.push({time:trainTime(i,t),driver:c?.member_name||'—',vip:v?.member_name||'—',at:moment(d,trainTime(i,t))})}return out}
 function weekHtml(tag){const today=dayKey(allianceNow()),mon=mondayOf(0);return Array.from({length:7},(_,i)=>{const d=new Date(mon);d.setDate(mon.getDate()+i);const key=dayKey(d),ev=eventsForDate(d);
  return '<'+tag+' class="week-day'+(key===today?' today':key<today?' past':'')+'"'+(tag==='button'?' type="button" data-day="'+key+'"':'')+'><span class="week-date">'+WD[d.getDay()]+' '+d.getDate()+(key===today?'<em>TODAY</em>':'')+'</span>'+(ev.length?ev.map(e=>'<span class="week-event"><b>'+esc(hourText(e.time))+'</b>'+esc(short(e))+'</span>').join(''):'<span class="week-free">Free time</span>')+'</'+tag+'>'}).join('')}
 const chip=(t,v,s,hot)=>'<div class="look-chip'+(hot?' hot':'')+'"><strong>'+esc(t)+'</strong>'+esc(v)+(s?'<em>'+esc(s)+'</em>':'')+'</div>';
 function isoWeek(d){const x=new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()));x.setUTCDate(x.getUTCDate()+4-(x.getUTCDay()||7));return Math.ceil(((x-Date.UTC(x.getUTCFullYear(),0,1))/864e5+1)/7)}
 window.renderOverview=function(){
  const today=allianceNow(),mon=mondayOf(0),sun=new Date(mon),next=coming(),first=next[0];sun.setDate(sun.getDate()+6);
  const m=d=>MONTHS[d.getMonth()].slice(0,3);$('weekPill').textContent='Week '+isoWeek(today)+' · '+mon.getDate()+' '+m(mon)+' – '+sun.getDate()+' '+m(sun);
  const head=(first?'<span class="look-label">'+(first.at<=Date.now()?'Now':'Next up')+'</span><strong>'+esc(eventTitle(first.e))+'</strong><span>'+when(first.n,first.d)+', '+eventTimes(first.e.time)+'</span><b>'+(first.at<=Date.now()?'started':wait(first.at-Date.now()))+'</b>':'<span class="look-label">Next up</span><span>No events planned in the next two weeks</span>');
  let chips='<h2>'+dateText(today)+'</h2>';
  // push or save is in the Versus box; without a match it stays here
  if(isEditor&&$('dashboardVersus').hidden)chips+='<span>'+esc(vsShort(today))+'</span>';
  const line=(time,name,tag)=>'<li><span>'+esc(time)+'</span><strong>'+esc(name)+'</strong><em>'+esc(tag)+'</em></li>';
  const now=Date.now();let rows=eventsForDate(today).filter(e=>!(first&&first.n===0&&e===first.e)).map(e=>{const at=moment(today,e.time);return line(eventTimes(e.time),short(e),at+HOUR/2<=now?'Done':at<=now?'Now':wait(at-now))}).join('');
  const todays=trainsOf(today),tr=todays.find(t=>t.at>Date.now()),tm=dayAt(1),next1=tr||(tm.getDay()!==1?trainsOf(tm)[0]:null);
  
  const later=next.find(x=>x.n>0);if(later&&later!==first)rows+=line(LONG[later.d.getDay()]+' '+eventTimes(later.e.time),short(later.e),later.n===1?'Tomorrow':'in '+later.n+' days');
  put('nextUp',head+(rows?'<ul class="today-list">'+rows+'</ul>':''));
  put('dashboardChips',chips);put('dashboardWeek',weekHtml('div'));put('scheduleWeek',weekHtml('button'));
  $('todayTrainsDate').textContent=dateText(today);
  put('todayTrains',(todays.length?todays.map(t=>'<div class="train-card'+(t.at+HOUR<Date.now()?' gone':'')+'"><b>'+hourText(t.time)+' CET<small>'+(t.at+HOUR<Date.now()?'Left':hourText(t.time,-3)+' ST')+'</small></b><div><strong>'+esc(t.driver)+'</strong><small>Driver</small></div><div><strong>'+esc(t.vip)+'</strong><small>VIP</small></div></div>').join(''):'<div class="train-empty">'+(!trainsTried&&(cloudReady||document.body.classList.contains('loading'))?'Loading today’s trains…':trainListReady?'No trains are planned for today.':'The trains could not be loaded. Try again in a moment.')+'</div>')+(!tr&&next1&&trainsTried?'<p class="next-train">Next train: tomorrow '+eventTimes(next1.time)+', <b>'+esc(next1.driver)+'</b> drives</p>':''));$('weekMore').classList.toggle('none',!$('dashboardWeek').querySelector('.past'));
 };
 let trainsTried=false;const trainLoad=loadTrainData;loadTrainData=async function(){const r=await trainLoad.apply(this,arguments);if(cloudReady)trainsTried=true;renderOverview();return r};
 // phone: the days that have passed are folded away
 $('weekMore').onclick=e=>{const open=$('dashboardWeek').classList.toggle('all');e.currentTarget.setAttribute('aria-expanded',open);e.currentTarget.textContent=open?'Hide earlier days':'Show earlier this week'};
 // phone menu: closes with Escape or a press beside it
 const side=$('sidebar'),shade=$('menuShade'),menu=$('menuBtn');
 new MutationObserver(()=>{const open=side.classList.contains('open');shade.hidden=!open;menu.setAttribute('aria-expanded',open)}).observe(side,{attributes:true,attributeFilter:['class']});
 shade.onclick=()=>side.classList.remove('open');document.addEventListener('keydown',e=>{if(e.key==='Escape'&&side.classList.contains('open')){side.classList.remove('open');(menu.offsetParent?menu:bar.querySelector('[data-go=more]')).focus()}});
 window.renderRings=function(c){for(const [id,n] of [['ringTank',c.tank],['ringAir',c.air],['ringMissile',c.missile],['ringNone',c.unspecified]]){const e=$(id);e.style.flexGrow=n;e.hidden=!n}$('dashboardUnspecifiedCount').parentElement.hidden=!c.unspecified};
 // phone: the menu bar at the bottom; More opens the full menu
 const bar=$('tabbar');
 function markTab(){markGroup();const here=document.querySelector('.page.active')?.id,own=bar.querySelector('[data-go="'+here+'"]:not([data-for="'+(isEditor?'guest':'r4')+'"])');bar.querySelectorAll('button').forEach(b=>{const on=b===(own||bar.querySelector('[data-go=more]'));b.classList.toggle('on',on);if(on&&own)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')})}
 // menu groups (R4s only; visitors see the pages without groups). Open groups are remembered on this device.
 const groups=[...document.querySelectorAll('.nav-group')];let openGroups=['r4'];
 try{const x=JSON.parse(localStorage.getItem('unbeerable_menu_groups'));if(Array.isArray(x))openGroups=x}catch{}
 function setGroup(g,open){const k=g.dataset.group;g.classList.toggle('open',open);g.querySelector('.nav-group-btn').setAttribute('aria-expanded',open);openGroups=openGroups.filter(x=>x!==k).concat(open?k:[])}
 for(const g of groups){setGroup(g,openGroups.includes(g.dataset.group));g.querySelector('.nav-group-btn').onclick=()=>{setGroup(g,!g.classList.contains('open'));try{localStorage.setItem('unbeerable_menu_groups',JSON.stringify(openGroups))}catch{}}}
 let groupPage='';function markGroup(){const here=document.querySelector('.page.active')?.id;for(const g of groups){const has=!!g.querySelector('[data-page="'+here+'"]');g.classList.toggle('here',has);if(has&&here!==groupPage)setGroup(g,true)}groupPage=here}
 bar.onclick=e=>{const go=e.target.closest('[data-go]')?.dataset.go;if(!go)return;if(go==='more')$('sidebar').classList.toggle('open');else showPage(go)};

 // pictures: saved by the syncs in member_pictures; everyone can see them, except the ones marked hidden ---------------------
 // kept in this browser (IndexedDB), so they show at once next time; only new or changed ones are downloaded
 let faces={},facesWhen={},facesAt=0,facesBusy=false;
 const store=(mode,work)=>new Promise((ok,no)=>{const o=indexedDB.open('unbeerable-pictures',1);o.onupgradeneeded=()=>o.result.createObjectStore('faces',{keyPath:'id'});o.onerror=()=>no(o.error);o.onsuccess=()=>{const db=o.result,t=db.transaction('faces',mode),r=work(t.objectStore('faces'));t.oncomplete=()=>{db.close();ok(r?.result)};t.onerror=t.onabort=()=>{db.close();no(t.error)}}});
 function setFace(id,blob,at){if(faces[id])URL.revokeObjectURL(faces[id]);faces[id]=URL.createObjectURL(blob);facesWhen[id]=at}
 function dropFace(id){URL.revokeObjectURL(faces[id]);delete faces[id];delete facesWhen[id]}
 const facesReady=(async()=>{try{const rows=await store('readonly',st=>st.getAll())||[];for(const r of rows)setFace(r.id,r.blob,r.at);if(rows.length)drawPeople()}catch(e){/* no storage in this browser: download as usual */}})();
 const initials=n=>(n.replace(/[^\p{L}\p{N} ]/gu,'').split(' ').filter(Boolean).map(w=>[...w][0]).join('').slice(0,2)||'?').toUpperCase();
 function face(m,size){const p=m.id&&faces[m.id];return '<span class="face" style="--s:'+size+'px" aria-hidden="true">'+(p?'<img alt="" src="'+p+'">':esc(initials(m.name)))+'</span>'}
 async function loadFaces(){
  if(!cloudReady||facesBusy||Date.now()-facesAt<3e5)return;facesBusy=true;facesAt=Date.now();
  try{
   await facesReady;
   // first only the dates, then just the pictures that are new or changed
   const list=await api('/rest/v1/member_pictures?select=member_id,updated_at&hidden=is.false')||[],when=Object.fromEntries(list.map(r=>[r.member_id,r.updated_at])),gone=Object.keys(faces).filter(id=>!when[id]),need=list.filter(r=>facesWhen[r.member_id]!==r.updated_at).map(r=>r.member_id),parts=[];
   if(gone.length){gone.forEach(dropFace);drawPeople();store('readwrite',st=>{gone.forEach(id=>st.delete(id))}).catch(()=>{})}
   while(need.length)parts.push(need.splice(0,20));
   await Promise.all(parts.map(async part=>{
    const rows=await api('/rest/v1/member_pictures?select=member_id,updated_at,jpeg_base64&hidden=is.false&member_id=in.('+part.join(',')+')')||[];
    const fresh=rows.filter(r=>/^[A-Za-z0-9+/=]+$/.test(r.jpeg_base64)).map(r=>({id:r.member_id,at:r.updated_at,blob:new Blob([Uint8Array.from(atob(r.jpeg_base64),c=>c.charCodeAt(0))],{type:'image/jpeg'})}));
    for(const f of fresh)setFace(f.id,f.blob,f.at);if(fresh.length){drawPeople();store('readwrite',st=>{fresh.forEach(f=>st.put(f))}).catch(()=>{})}
   }));
  }catch(e){facesAt=0;/* no pictures yet: initials are shown */}
  facesBusy=false;
 }

 // members page ----------------------------------------------------------------------------------
 let list=[],rank='All',by='thp',showAll=false,allCards=false;
 const thp=m=>{const n=parseTHP(m.power);return n?compactTHP(n):'—'},kills=m=>Number(m.kills)?compactTHP(Number(m.kills)):'—',badge=m=>m.active===false?'<span class="rank-badge off">Inactive</span>':m.game_rank?'<span class="rank-badge">'+esc(m.game_rank)+'</span>':'';
 const pills=(id,items,now)=>put(id,items.map(([v,t])=>'<button type="button" data-pick="'+esc(v)+'" aria-pressed="'+(v===now)+'">'+esc(t)+'</button>').join(''));
 const card=(m,size,more)=>'<button type="button" class="member-card'+(m.active===false?' off':'')+'" data-progress="'+esc(memberKey(m))+'">'+face(m,size)+'<span><span class="card-name"><strong>'+esc(m.name)+'</strong>'+(more?badge(m):'')+'</span><small>'+thp(m)+' THP</small>'+(more?'<small>'+kills(m)+' kills'+(m.type?' · '+esc(m.type[0].toUpperCase()+m.type.slice(1)):'')+'</small>':'')+'</span></button>';
 function drawMembers(){
  const act=activeMembers(),strong=(a,b)=>parseTHP(b.power)-parseTHP(a.power),boss=act.find(m=>m.game_rank==='R5'),off=act.filter(m=>m.game_rank==='R4').sort(strong);
  put('leadership',boss||off.length?'<span class="look-label">Alliance leadership</span>'+(boss?'<div class="leader">'+face(boss,84)+'<div><div class="leader-name"><strong>'+esc(boss.name)+'</strong>'+badge(boss)+'</div><small>Alliance leader</small></div><div><strong>'+thp(boss)+'</strong><small>THP</small></div><div><strong>'+kills(boss)+'</strong><small>Kills</small></div></div>':'')+'<div class="officers">'+off.map(m=>card(m,46,false)).join('')+'</div>':'');
  const ranks=[...new Set(act.map(m=>m.game_rank).filter(Boolean))].sort().reverse(),gone=members.some(m=>m.active===false);
  if(rank!=='All'&&!ranks.includes(rank)&&!(rank==='Inactive'&&gone))rank='All';
  pills('memberRanks',[['All','All'],...ranks.map(r=>[r,r]),...(gone?[['Inactive','Inactive']]:[])],rank);
  const show=list.filter(m=>rank==='Inactive'?m.active===false:m.active!==false&&(rank==='All'||m.game_rank===rank));
  const few=allCards?show:show.slice(0,20);$('memberCardsInfo').textContent=few.length<show.length?few.length+' of '+show.length+' shown':show.length+' shown';$('memberAll').hidden=show.length<=20;$('memberAll').textContent=allCards?'Show 20':'Show all '+show.length+' members';put('memberCards',few.map(m=>card(m,56,true)).join('')||'<p>No member matches.</p>');
 }
 function drawRanking(){
  // donations and VS: every active member is listed, also with 0
  const S=window.memberScores,sc=isScore(),has=m=>!sc||S.value(scoreData,m.id,by,scoreDay)!=null,val=m=>sc?S.value(scoreData,m.id,by,scoreDay)||0:by==='thp'?parseTHP(m.power):Number(m.kills)||0,fmt=sc?S.FMT[by]:compactTHP,all=activeMembers().filter(m=>sc?has(m):val(m)>0).sort((a,b)=>val(b)-val(a)||a.name.localeCompare(b.name)),unit=sc?S.UNIT[by]:by==='thp'?'THP':'kills',rest=all.slice(3,showAll?undefined:10),top=rest.length&&val(rest[0])||1,place=m=>all.filter(x=>val(x)>val(m)).length+1;
  pills('rankingTabs',[['thp','THP'],['kills','Kills'],['don','Donations'],['vs','VS']],by);
  $('ranking').classList.toggle('scores',sc);drawScoreBar();
  put('podium',all.slice(0,3).map((m,i)=>'<button type="button" data-progress="'+esc(memberKey(m))+'" style="--c:'+['#f0b445','#c9d5e8','#d9925f'][i]+'"><em>'+['1st','2nd','3rd'][i]+'</em>'+face(m,96)+'<strong>'+esc(m.name)+'</strong><b>'+fmt(val(m))+'</b><small>'+unit+'</small></button>').join('')||'<div class="train-empty">'+(sc&&!scoreData?(scoreError||'Loading…'):'Nothing to rank yet. It fills in after the next sync.')+'</div>');
  put('rankList',rest.map((m,i)=>'<li><span>'+(sc?place(m):i+4)+'</span>'+face(m,46)+'<div>'+'<button type="button" class="member-link" data-progress="'+esc(memberKey(m))+'">'+esc(m.name)+'</button>'+'<small>'+esc(m.game_rank||'')+'</small></div><i style="--w:'+(val(m)/top*100).toFixed(1)+'%"></i><b>'+fmt(val(m))+'</b></li>').join(''));
  $('rankAll').hidden=all.length<=10;$('rankAll').textContent=showAll?'Show top 10':'Show all '+all.length+' members';
 }
 // donations and VS: pick a week, and the whole week or one day
 let scoreData=null,scoreWeek='',scoreDay='',scoreError='',scoreNo=0;const isScore=()=>by==='don'||by==='vs';
 function drawScoreBar(){
  const on=isScore();$('scoreBar').hidden=!on;if(!on)return;
  const S=window.memberScores,d=scoreData;$('scoreBar').classList.toggle('none',!d?.week);if(!d?.week)return;
  put('scoreWeek',S.weeks().map(w=>'<option value="'+w+'">'+esc(S.weekText(w))+'</option>').join(''));$('scoreWeek').value=d.week;
  const days=S.days(d,by);if(scoreDay&&!days.some(x=>x.d===scoreDay&&x.has))scoreDay='';
  put('scoreDays',[{d:'',name:'Whole week',has:true},...days].map(x=>'<button type="button" data-pick="'+x.d+'" aria-pressed="'+(x.d===scoreDay)+'"'+(x.has?'':' disabled title="Not measured"')+'>'+x.name+'</button>').join(''));
  const day=days.find(x=>x.d===scoreDay);$('strongTitle').textContent=by==='don'?'Most donated':'Most VS points';
  $('strongHint').textContent=(day?day.long+(day.d===S.gameDay()?', so far':''):'Whole week'+(d.week===S.weeks()[0]?', so far':''))+(d.updated?' · updated '+new Date(d.updated).toLocaleString(undefined,{weekday:'short',hour:'2-digit',minute:'2-digit'}):'');
 }
 async function loadScores(){
  if(!isScore()||!cloudReady)return;const no=++scoreNo;
  try{const d=await window.memberScores.load(scoreWeek);if(no!==scoreNo)return;scoreData=d;scoreError=''}catch(e){if(no!==scoreNo)return;console.warn('Scores failed',e);scoreError='Donations and VS could not be loaded. Try again in a moment.'}
  drawRanking();
 }
 $('scoreWeek').onchange=e=>{scoreWeek=e.target.value;scoreDay='';scoreData=null;drawRanking();loadScores()};
 $('scoreDays').onclick=e=>{const b=e.target.closest('[data-pick]');if(b){scoreDay=b.dataset.pick;drawRanking();$('scoreDays').querySelector('[aria-pressed=true]').focus()}};
 function drawPeople(){drawMembers();drawRanking();window.redrawProgress?.()}
 window.progressFace=id=>{const m=members.find(x=>x.id===id);return m?face(m,34):''};
 window.renderMemberLook=function(rows){list=rows;drawPeople();loadFaces();loadScores()};
 $('memberRanks').onclick=e=>{const b=e.target.closest('[data-pick]');if(b){rank=b.dataset.pick;drawMembers();$('memberRanks').querySelector('[aria-pressed=true]').focus()}};
 $('memberAll').onclick=()=>{allCards=!allCards;drawMembers();if(!allCards)$('memberRanks').scrollIntoView({block:'center'})};
 $('rankingTabs').onclick=e=>{const b=e.target.closest('[data-pick]');if(b){by=b.dataset.pick;drawRanking();followGrowth();loadScores();$('rankingTabs').querySelector('[aria-pressed=true]').focus()}};
 // the growth list is one box: under the ranking it is open and follows THP/Kills, on the dashboard it is closed as before
 const growth=$('topProgressPanel'),home=document.createComment('growth list');growth.before(home);
 function followGrowth(){if(isScore())return;$('strongTitle').textContent='Strongest right now';const what=by==='thp'?'THP':'kills';$('growthHint').textContent='Who gained the most '+what;$('strongHint').textContent='Who has the most '+what;const b=growth.querySelector('[data-progress-metric="'+by+'"]');if(!b.classList.contains('active'))b.click()}
 const page=showPage;showPage=function(id){const r=page.apply(this,arguments);if($('ranking').classList.contains('active')){$('growthSlot').append(growth);if(growth.classList.contains('folded'))growth.querySelector('.fold-btn')?.click();followGrowth()}else if(growth.parentElement!==home.parentElement){home.after(growth);if(!growth.classList.contains('folded'))growth.querySelector('.fold-btn')?.click()}return r};
 {const go=showPage;showPage=function(){const r=go.apply(this,arguments);markTab();return r};markTab()}
 navItems.forEach(n=>n.onclick=()=>showPage(n.dataset.page));if($('ranking').classList.contains('active'))showPage('ranking');
 $('rankAll').onclick=()=>{showAll=!showAll;drawRanking();if(!showAll)$('ranking').scrollIntoView({block:'start'})};
 // picture and Edit button in the progress pop-up
 window.decorateProgress=function(m,key,close){
  const head=document.querySelector('#progressModal .modal-head');head.querySelector(':scope>.face')?.remove();head.insertAdjacentHTML('afterbegin',face(m,64));
  if(isEditor){const b=document.createElement('button');b.type='button';b.className='mini-btn progress-edit';b.textContent='Edit member';b.onclick=()=>{close();openMember(key)};$('progressSub').appendChild(b)}
 };
 // Dashboard is first in the menu and the page everyone arrives on; visitors have Ranking right after it
 const nav=document.querySelector('.nav'),item=id=>nav.querySelector('[data-page="'+id+'"]');let landed=!!location.hash;
 $('dashboardVersusOpen').onclick=()=>showPage('vs');
 // Alliance strength: on the dashboard for R4s, on top of Ranking for visitors
 const strength=$('strengthBox'),strengthHome=document.createComment('alliance strength');strength.before(strengthHome);
 function menuOrder(){if(isEditor){item('members').after(item('ranking'));strengthHome.after(strength)}else{item('dashboard').after(item('ranking'));$('ranking').prepend(strength)}}
 function land(){if(landed)return;landed=true;routing=true;try{showPage('dashboard')}finally{routing=false}history.replaceState(null,'','#dashboard')}
 {const s=readSession(SESSION_KEY);if(!s||s.user?.is_anonymous){menuOrder();land()}}
 const cloud=cloudUI;cloudUI=function(){const r=cloud.apply(this,arguments);loadFaces();return r};
 const role=applyRole;applyRole=function(){const r=role.apply(this,arguments);loadFaces();renderOverview();drawRanking();menuOrder();markTab();if(!isEditor)land();return r};
 renderOverview();renderMembers();setInterval(renderOverview,20000);
 // show the page in one go when everything is in (at most 4 seconds), so nothing jumps while it loads
 const t0=Date.now(),boot=setInterval(()=>{const here=document.querySelector('.page.active')?.id,all=cloudReady&&trainsTried&&scheduleReady&&!/Loading/.test($('topProgressList').textContent);if(all||!['dashboard','ranking','members'].includes(here)||(!cloudReady&&!document.body.classList.contains('loading'))||Date.now()-t0>4000){clearInterval(boot);document.body.classList.remove('booting')}},60);
})();
