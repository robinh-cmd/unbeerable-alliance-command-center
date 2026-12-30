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
  return '<'+tag+' class="week-day'+(key===today?' today':'')+'"'+(tag==='button'?' type="button" data-day="'+key+'"':'')+'><span class="week-date">'+WD[d.getDay()]+' '+d.getDate()+(key===today?'<em>TODAY</em>':'')+'</span>'+(ev.length?ev.map(e=>'<span class="week-event"><b>'+esc(hourText(e.time))+'</b>'+esc(short(e))+'</span>').join(''):'<span class="week-free">Free time</span>')+'</'+tag+'>'}).join('')}
 const chip=(t,v,s,hot)=>'<div class="look-chip'+(hot?' hot':'')+'"><strong>'+esc(t)+'</strong>'+esc(v)+(s?'<em>'+esc(s)+'</em>':'')+'</div>';
 function isoWeek(d){const x=new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()));x.setUTCDate(x.getUTCDate()+4-(x.getUTCDay()||7));return Math.ceil(((x-Date.UTC(x.getUTCFullYear(),0,1))/864e5+1)/7)}
 window.renderOverview=function(){
  const today=allianceNow(),mon=mondayOf(0),sun=new Date(mon),next=coming(),first=next[0];sun.setDate(sun.getDate()+6);
  const m=d=>MONTHS[d.getMonth()].slice(0,3);$('weekPill').textContent='Week '+isoWeek(today)+' · '+mon.getDate()+' '+m(mon)+' – '+sun.getDate()+' '+m(sun);
  put('nextUp',first?'<span class="look-label">'+(first.at<=Date.now()?'Now':'Next up')+'</span><strong>'+esc(eventTitle(first.e))+'</strong><span>'+when(first.n,first.d)+', '+eventTimes(first.e.time)+'</span><b>'+(first.at<=Date.now()?'started':wait(first.at-Date.now()))+'</b>':'<span class="look-label">Next up</span><span>No events planned in the next two weeks</span>');
  let chips=chip(LONG[today.getDay()],today.getDate()+' '+MONTHS[today.getMonth()],'',true);
  if(isEditor){const vs=vsStrategy(today);chips+=chip('VS this week',vs==='push'?'Push':vs==='save'?'Save':'Not set yet')}
  const day=eventsForDate(today);chips+=day.length?day.map(e=>chip(short(e),eventTimes(e.time),'Today')).join(''):chip('No events today','Free time');
  const todays=trainsOf(today),tr=todays.find(t=>t.at>Date.now()),tm=dayAt(1),next1=tr||(tm.getDay()!==1?trainsOf(tm)[0]:null);
  if(next1)chips+=chip('Next train',(tr?'':'Tomorrow ')+eventTimes(next1.time),next1.driver+' drives');
  const later=next.find(x=>x.n>0);if(later)chips+=chip(short(later.e),LONG[later.d.getDay()]+' '+eventTimes(later.e.time),later.n===1?'Tomorrow':'in '+later.n+' days');
  put('dashboardChips',chips);put('dashboardWeek',weekHtml('div'));put('scheduleWeek',weekHtml('button'));
  $('todayTrainsDate').textContent=dateText(today);
  put('todayTrains',todays.length?todays.map(t=>'<div class="train-card'+(t.at+HOUR<Date.now()?' gone':'')+'"><b>'+t.time+'<small>CET</small></b><div><strong>'+esc(t.driver)+'</strong><small>Driver</small></div><div><strong>'+esc(t.vip)+'</strong><small>VIP</small></div></div>').join(''):'<div class="train-empty">No trains are planned for today.</div>');
 };
 window.renderRings=function(c){const all=Math.max(1,c.tank+c.air+c.missile+c.unspecified);for(const [id,n] of [['ringTank',c.tank],['ringAir',c.air],['ringMissile',c.missile],['ringNone',c.unspecified]]){const e=$(id);e.setAttribute('stroke-dasharray',n/all*100+' 100');e.classList.toggle('zero',!n)}};

 // pictures: saved by the syncs in member_pictures, readable by editors only ---------------------
 let faces={},facesWhen={},facesAt=0,facesBusy=false;
 const initials=n=>(n.replace(/[^\p{L}\p{N} ]/gu,'').split(' ').filter(Boolean).map(w=>[...w][0]).join('').slice(0,2)||'?').toUpperCase();
 function face(m,size){const p=m.id&&faces[m.id];return '<span class="face" style="--s:'+size+'px" aria-hidden="true">'+(p?'<img alt="" src="data:image/jpeg;base64,'+p+'">':esc(initials(m.name)))+'</span>'}
 async function loadFaces(){
  if(!isEditor){if(Object.keys(faces).length){faces={};facesWhen={};drawPeople()}facesAt=0;return}
  if(!cloudReady||facesBusy||Date.now()-facesAt<3e5)return;facesBusy=true;facesAt=Date.now();
  try{
   // first only the dates, then just the pictures that are new or changed
   const list=await api('/rest/v1/member_pictures?select=member_id,updated_at&hidden=is.false')||[],when=Object.fromEntries(list.map(r=>[r.member_id,r.updated_at])),need=list.filter(r=>facesWhen[r.member_id]!==r.updated_at).map(r=>r.member_id);let changed=false;
   for(const id of Object.keys(faces))if(!when[id]){delete faces[id];delete facesWhen[id];changed=true}
   for(let k=0;k<need.length;k+=25){const part=need.slice(k,k+25),rows=await api('/rest/v1/member_pictures?select=member_id,updated_at,jpeg_base64&hidden=is.false&member_id=in.('+part.join(',')+')')||[];if(!isEditor)break;for(const r of rows)if(/^[A-Za-z0-9+/=]+$/.test(r.jpeg_base64)){faces[r.member_id]=r.jpeg_base64;facesWhen[r.member_id]=r.updated_at;changed=true}if(rows.length)drawPeople()}
   if(changed)drawPeople();
  }catch(e){/* no pictures yet: initials are shown */}
  facesBusy=false;if(!isEditor&&Object.keys(faces).length){faces={};facesWhen={};drawPeople()}
 }

 // members page ----------------------------------------------------------------------------------
 let list=[],rank='All',by='kills',showAll=false,allCards=false;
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
  const val=m=>by==='thp'?parseTHP(m.power):Number(m.kills)||0,all=activeMembers().filter(m=>val(m)>0).sort((a,b)=>val(b)-val(a)||a.name.localeCompare(b.name)),unit=by==='thp'?'THP':'kills',rest=all.slice(3,showAll?undefined:10),top=rest.length?val(rest[0]):1;
  pills('rankingTabs',[['kills','Kills'],['thp','THP']],by);
  put('podium',all.slice(0,3).map((m,i)=>'<'+(isEditor?'button type="button" data-progress="'+esc(memberKey(m))+'"':'div')+' style="--c:'+['#f0b445','#c9d5e8','#d9925f'][i]+'"><em>'+['1st','2nd','3rd'][i]+'</em>'+face(m,96)+'<strong>'+esc(m.name)+'</strong><b>'+compactTHP(val(m))+'</b><small>'+unit+'</small></'+(isEditor?'button':'div')+'>').join('')||'<div class="train-empty">Nothing to rank yet. It fills in after the next sync.</div>');
  put('rankList',rest.map((m,i)=>'<li><span>'+(i+4)+'</span>'+face(m,46)+'<div>'+(isEditor?'<button type="button" class="member-link" data-progress="'+esc(memberKey(m))+'">'+esc(m.name)+'</button>':'<strong class="rank-name">'+esc(m.name)+'</strong>')+'<small>'+esc(m.game_rank||'')+'</small></div><i style="--w:'+(val(m)/top*100).toFixed(1)+'%"></i><b>'+compactTHP(val(m))+'</b></li>').join(''));
  $('rankAll').hidden=all.length<=10;$('rankAll').textContent=showAll?'Show top 10':'Show all '+all.length+' members';
 }
 function drawPeople(){drawMembers();drawRanking()}
 window.renderMemberLook=function(rows){list=rows;drawPeople();loadFaces()};
 $('memberRanks').onclick=e=>{const b=e.target.closest('[data-pick]');if(b){rank=b.dataset.pick;drawMembers();$('memberRanks').querySelector('[aria-pressed=true]').focus()}};
 $('memberAll').onclick=()=>{allCards=!allCards;drawMembers();if(!allCards)$('memberRanks').scrollIntoView({block:'center'})};
 $('rankingTabs').onclick=e=>{const b=e.target.closest('[data-pick]');if(b){by=b.dataset.pick;drawRanking();$('rankingTabs').querySelector('[aria-pressed=true]').focus()}};
 $('rankAll').onclick=()=>{showAll=!showAll;drawRanking();if(!showAll)$('ranking').scrollIntoView({block:'start'})};
 // picture and Edit button in the progress pop-up
 window.decorateProgress=function(m,key,close){
  const head=document.querySelector('#progressModal .modal-head');head.querySelector(':scope>.face')?.remove();head.insertAdjacentHTML('afterbegin',face(m,64));
  if(isEditor){const b=document.createElement('button');b.type='button';b.className='mini-btn progress-edit';b.textContent='Edit member';b.onclick=()=>{close();openMember(key)};$('progressSub').appendChild(b)}
 };
 const cloud=cloudUI;cloudUI=function(){const r=cloud.apply(this,arguments);loadFaces();return r};
 const role=applyRole;applyRole=function(){const r=role.apply(this,arguments);facesAt=0;loadFaces();renderOverview();drawRanking();return r};
 renderOverview();renderMembers();setInterval(renderOverview,20000);
})();
