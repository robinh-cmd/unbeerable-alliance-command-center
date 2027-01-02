// Donations and VS scores, for everyone. Data: database functions member_scores and member_score_weeks,
// filled by the game sync. Used by the Ranking page (look.js) and the member pop-up (app.js).
(function setupScores(){
 const WD=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],LONG=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
 const addDays=(iso,n)=>{const d=new Date(iso+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
 const short=iso=>Number(iso.slice(8))+' '+MONTHS[Number(iso.slice(5,7))-1].slice(0,3);
 // the game's day changes at 02:00 UTC
 const gameDay=()=>new Date(Date.now()-72e5).toISOString().slice(0,10);
 const weekText=w=>{const age=Math.round((new Date(gameDay())-new Date(w))/864e5);return (age>=0&&age<7?'This week, ':age>=7&&age<14?'Last week, ':'')+short(w)+' – '+short(addDays(w,6))};
 const FMT={don:n=>Number(n).toLocaleString('en-US'),vs:n=>compactTHP(Number(n))},UNIT={don:'donation points',vs:'VS points'};
 const weeks={};let list=[],newest='',pending={};
 // week '' = the newest one. Kept for 2 minutes.
 function load(week=''){
  const key=week||newest||'';
  if(!cloudReady)return Promise.reject(Error('Not connected'));
  const have=weeks[key];if(have&&Date.now()-have.at<12e4)return Promise.resolve(have);
  return pending[key]||=api('/rest/v1/rpc/member_scores',{method:'POST',body:JSON.stringify({p_week:key&&key!==newest?key:null})}).then(d=>{
   list=d.weeks||[];if(!key||key===newest)newest=d.week||'';
   return weeks[d.week||'']={at:Date.now(),week:d.week||'',updated:d.updated,rows:Object.fromEntries((d.rows||[]).map(r=>[r.id,r]))};
  }).finally(()=>{delete pending[key]});
 }
 // points of one member in a loaded week: the whole week, or one day; null = not measured
 const value=(data,id,what,day)=>{const r=data?.rows[id],v=r&&(day?r[what+'_days'][day]:r[what]);return v==null?null:Number(v)};
 const place=(nums,n)=>n==null?0:nums.filter(x=>x!=null&&x>n).length+1;
 const days=(data,what)=>Array.from({length:what==='vs'?6:7},(_,i)=>{const d=addDays(data.week,i);return{d,name:WD[i],long:LONG[i],has:Object.values(data.rows).some(r=>r[what+'_days'][d]!=null)}});

 // member pop-up ---------------------------------------------------------------------------------
 const tile=(label,val,rank,of)=>'<div><span>'+label+'</span><strong>'+esc(val)+'</strong><em>'+(rank?'#'+rank+' of '+of:'No place')+'</em></div>';
 function bars(data,m,what){
  const list=days(data,what),vals=list.map(x=>value(data,m.id,what,x.d)),max=Math.max(1,...vals.map(Number)),today=gameDay();
  return '<div class="day-bars">'+list.map((x,i)=>{const n=vals[i];return '<div'+(x.d===today?' class="now"':'')+'><b>'+(n==null?'–':esc(what==='don'&&n>=1e5?compactTHP(n):FMT[what](n)))+'</b><i style="--h:'+(n>0?Math.max(3,n/max*100):0).toFixed(0)+'%"></i><span>'+x.name+'</span></div>'}).join('')+'</div>'
   +(vals.some((n,i)=>n==null&&list[i].d<today)?'<p class="muted small day-note">– means not measured that day.</p>':'');
 }
 function section(data,m,what,past){
  const act=activeMembers(),nums=act.map(x=>value(data,x.id,what)),n=value(data,m.id,what),rank=m.active===false?0:place(nums,n),of=nums.filter(x=>x!=null).length,older=past.filter(p=>p.what===what&&p.week!==data.week);
  return '<section class="progress-section"><div class="progress-head"><div><span class="eyebrow">'+(what==='don'?'DONATIONS':'VS POINTS')+' · '+esc(weekText(data.week).toUpperCase())+'</span><strong>'+(n==null?'—':FMT[what](n))+'</strong></div>'+(rank?'<span class="pill">#'+rank+' of '+of+'</span>':'')+'</div>'
   +(n==null?'<div class="train-empty">Nothing measured this week.</div>':bars(data,m,what))
   +(older.length?'<ul class="past-weeks">'+older.map(p=>'<li><span>'+short(p.week)+' – '+short(addDays(p.week,6))+'</span><b>'+FMT[what](p.n)+'</b><em>#'+p.place+' of '+p.of+'</em></li>').join('')+'</ul>':'')+'</section>';
 }
 // the squads seen in alliance rallies, strongest first (R4s only)
 const TYPES={tank:'Tank',air:'Air',missile:'Missile',mixed:'Mixed'};
 async function squads(m){
  if(!isEditor||!cloudReady||!m.id)return'';
  const wrap=b=>'<section class="progress-section"><div class="progress-head"><div><span class="eyebrow">SQUADS · R4 ONLY</span></div></div>'+b+'</section>';
  try{
   const rows=await api('/rest/v1/rpc/member_squads',{method:'POST',body:JSON.stringify({p_member:m.id})});
   if(!rows?.length)return wrap('<div class="train-empty">No squad seen yet. They fill in when this member starts or joins a rally by hand.</div>');
   return wrap('<ol class="squad-list">'+rows.map((r,i)=>'<li><b class="squad-rank">'+(i+1)+'</b><div><strong>'+(Number(r.power)/1e6).toFixed(1)+'M</strong><small>Squad '+Number(r.no)+' · seen '+short(new Date(r.at).toLocaleDateString('sv-SE'))+'</small></div>'+(r.gorilla?'<span class="squad-t1">🦍 T1</span>':'')+'<span class="squad-type '+(TYPES[r.type]?r.type:'mixed')+'">'+(TYPES[r.type]||'Mixed')+'</span></li>').join('')+'</ol>');
  }catch(e){console.warn('Squads failed',e);return wrap('<div class="train-empty">Squads could not be loaded. Try again in a moment.</div>')}
 }
 async function forMember(m){const [d,q]=await Promise.all([places(m),squads(m)]);return{tiles:d.tiles+q,more:d.more}}
 // the four places on top of the pop-up, and the two extra sections below THP and kills
 async function places(m){
  const act=activeMembers(),thp=act.map(x=>parseTHP(x.power)||null),kills=act.map(x=>Number(x.kills)||null),on=m.active!==false,t=parseTHP(m.power)||null,k=Number(m.kills)||null,count=a=>a.filter(x=>x!=null).length;
  const top=tile('THP',t?compactTHP(t):'—',on&&place(thp,t),count(thp))+tile('Kills',k?compactTHP(k):'—',on&&place(kills,k),count(kills));
  try{
   const [data,past]=await Promise.all([load(),api('/rest/v1/rpc/member_score_weeks',{method:'POST',body:JSON.stringify({p_member:m.id})})]);
   if(!data.week)return{tiles:'<div class="place-tiles">'+top+'</div>',more:''};
   const rest=['don','vs'].map(w=>{const nums=act.map(x=>value(data,x.id,w)),n=value(data,m.id,w);return tile(w==='don'?'Donations this week':'VS this week',n==null?'—':w==='don'?FMT.don(n):FMT.vs(n),on&&place(nums,n),count(nums))}).join('');
   return{tiles:'<div class="place-tiles">'+top+(data.week===addDays(gameDay(),-((new Date(gameDay()).getUTCDay()+6)%7))?rest:rest.replaceAll('this week','latest week'))+'</div>',more:section(data,m,'don',past||[])+section(data,m,'vs',past||[])};
  }catch(e){console.warn('Scores failed',e);return{tiles:'<div class="place-tiles">'+top+'</div>',more:'<section class="progress-section"><div class="train-empty">Donations and VS could not be loaded. Try again in a moment.</div></section>'}}
 }
 // dashboard: troop types of the second and third squad, seen in rallies (only numbers, for everyone)
 let troopsAt=0,troops=null;
 function drawTroops(){
  const box=document.getElementById('troopMore'),all=activeMembers().length;if(!box||!troops||!all)return;
  box.innerHTML=[2,3].map(t=>{
   const c=troops[t]||{},seen=Object.values(c).reduce((a,b)=>a+Number(b),0),rows=[['tank','Tank'],['air','Air'],['missile','Missile'],['mixed','Mixed']].map(([k,l])=>[k,l,Number(c[k])||0]).concat([['none','Not seen yet',Math.max(0,all-seen)]]).filter(x=>x[2]);
   return '<h3>T'+t+'<span>'+seen+' of '+all+' members</span></h3><div class="troop-bar" aria-hidden="true">'+rows.map(x=>'<i class="troop-'+x[0]+'" style="flex-grow:'+x[2]+'"></i>').join('')+'</div><ul>'+rows.map(x=>'<li class="troop-'+x[0]+'"><span>'+x[1]+'</span><strong>'+x[2]+'</strong></li>').join('')+'</ul>'}).join('');
 }
 let troopsWait=0;
 async function loadTroops(){drawTroops();clearTimeout(troopsWait);if(!cloudReady){troopsWait=setTimeout(loadTroops,1000);return}if(Date.now()-troopsAt<3e5)return;troopsAt=Date.now();try{troops=await api('/rest/v1/rpc/squad_type_counts',{method:'POST',body:'{}'})||{};drawTroops()}catch(e){console.warn('Troop types of T2 and T3 failed',e);troopsAt=Date.now()-24e4}}
 window.renderTroops=loadTroops;
 window.memberScores={load,value,place,days,forMember,weekText,FMT,UNIT,gameDay,weeks:()=>list};
})();
