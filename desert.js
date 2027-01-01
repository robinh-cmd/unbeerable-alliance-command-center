// Desert Storm page. The teams are one shared row (desertStormData in app.js). The game sync fills it, R4s can change it.
//   event = the Friday the teams are for · draft = members don't see them yet · a/b.edited = an R4 changed the team,
//   so the sync leaves it alone · plan = the squads an R4 made
// What the game says (sign-ups, times, teams) is in public.desert_storm_game, for R4s only; written by net_sync.py.
(function(){
 const $=id=>document.getElementById(id),page=$('desert-storm');
 const KINDS=[['starters','Starters',20,'starter'],['subs','Substitutes',10,'substitute']],T=['a','b'],low=n=>String(n).toLocaleLowerCase(),NAME={a:'Team A',b:'Team B'};
 let tab='teams',open=null,game=null,gameOk=false,history=[],find='',mailEdited={};
 const put=(id,html)=>{const e=$(id);if(e&&e._html!==html){e._html=html;e.innerHTML=html}};
 const list=(t,k)=>desertStormData[t][k].filter(Boolean),all=t=>[...list(t,'starters'),...list(t,'subs')];
 const date=iso=>{const d=new Date(iso+'T12:00:00');return ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getDay()]+' '+d.getDate()+' '+MONTHS[d.getMonth()].slice(0,3)};
 const thisEvent=()=>{const d=mondayOf(0);d.setDate(d.getDate()+4);return dayKey(d)};
 const time=(t,iso)=>{const e=eventsForDate(new Date(iso+'T12:00:00')).find(e=>e.kind==='desert_'+t);return eventTimes(e?.time||EVENT_KINDS['desert_'+t].time)};
 const thp=(t,n)=>{const v=dsPlayerThp(t,n);return v?compactTHP(v):'—'},sum=(t,names)=>compactTHP(names.reduce((n,x)=>n+dsPlayerThp(t,x),0));
 const where=n=>{for(const t of T)for(const [k] of KINDS){const i=desertStormData[t][k].findIndex(x=>x&&low(x)===low(n));if(i>=0)return{t,k,i}}return null};
 const gameNow=()=>game&&game.event_date===desertStormData.event?game:null;
 const gameTeam=(t,k)=>(gameNow()?.players||[]).filter(p=>p.team===t&&p.role===(k==='starters'?'starter':'sub')).sort((a,b)=>(b.thp||0)-(a.thp||0));
 const gameHas=()=>(gameNow()?.players||[]).some(p=>p.team);
 const btn=(act,text,cls='secondary',more='')=>'<button type="button" class="'+cls+'" data-act="'+act+'"'+more+'>'+text+'</button>';

 // ---- suggestion: everybody at the time they chose, first who was left out last time, then the strongest
 window.dsSuggest=function(players,leftBefore){
  const before=new Set(leftBefore.map(low)),signed=players.filter(p=>p.apply).sort((a,b)=>(b.thp||0)-(a.thp||0)),can=(p,t)=>!p.times?.length||p.times.includes(t==='a'?1:2);
  const pool={a:signed.filter(p=>can(p,'a')&&!can(p,'b')),b:signed.filter(p=>can(p,'b')&&!can(p,'a'))};
  for(const p of signed.filter(p=>can(p,'a')&&can(p,'b')))pool[pool.a.length<=pool.b.length?'a':'b'].push(p);
  const out=[],res={};
  for(const t of T){const first=[...pool[t]].sort((x,y)=>before.has(low(y.name))-before.has(low(x.name))||(y.thp||0)-(x.thp||0));
   const inn=first.slice(0,30).sort((x,y)=>(y.thp||0)-(x.thp||0));out.push(...first.slice(30));
   res[t]={starters:inn.slice(0,20).map(p=>p.name),subs:inn.slice(20).map(p=>p.name),thp:Object.fromEntries(inn.map(p=>[p.name,p.thp||0]))}}
  return{...res,out:out.map(p=>p.name)};
 };
 const fill=(x,n)=>Array.from({length:n},(_,i)=>x[i]||'');
 function setTeams(teams,extra){desertStormData={...extra,a:{starters:fill(teams.a.starters,20),subs:fill(teams.a.subs,10),thp:{...teams.a.thp},...(teams.edited?{edited:true}:{})},b:{starters:fill(teams.b.starters,20),subs:fill(teams.b.subs,10),thp:{...teams.b.thp},...(teams.edited?{edited:true}:{})}};open=null;mailEdited={};save()}
 const leftLast=()=>history.find(h=>h.event_date<thisEvent())?.skipped_members||[];
 function save(){renderDesertStorm();saveDesertStorm()}

 // ---- one player -------------------------------------------------------------------------
 const mark=n=>find&&plainName(n).includes(plainName(find));
 function row(t,k,i,n){
  const m=desertMember(n),id=t+k+i,on=open===id,body='<span class="ds-no">'+(i+1)+'</span>'+(window.progressFace?.(m?.id)||'<span class="face" style="--s:34px"></span>')+'<strong>'+esc(n)+(m?.type?'<small>'+esc(m.type[0].toUpperCase()+m.type.slice(1))+'</small>':'')+'</strong><b>'+thp(t,n)+'</b>';
  return '<li class="ds-row'+(mark(n)?' found':'')+(on?' open':'')+'">'+(isEditor?'<button type="button" data-open="'+id+'" aria-expanded="'+on+'">'+body+'</button>':'<div>'+body+'</div>')+(on?editor(t,k,i,n):'')+'</li>';
 }
 const opt=(v,t)=>'<option value="'+esc(v)+'">'+esc(t)+'</option>',group=(l,x)=>x.length?'<optgroup label="'+esc(l)+'">'+x.join('')+'</optgroup>':'';
 function freeOptions(){
  const g=new Map((gameNow()?.players||[]).map(p=>[low(p.name),p])),free=activeMembers().filter(m=>!where(m.name)).sort(byName),signed=m=>g.get(low(m.name))?.apply,label=m=>nameLabel(m.name)+(parseTHP(m.power)?' · '+compactTHP(parseTHP(m.power)):'');
  const o=m=>opt(m.name,label(m));return g.size?group('Signed up, no place',free.filter(signed).map(o))+group('Not signed up',free.filter(m=>!signed(m)).map(o)):free.map(o).join('');
 }
 function editor(t,k,i,n){
  const places=[];for(const u of T)for(const [q,,max,word] of KINDS){if(u===t&&q===k)continue;const e=desertStormData[u][q].findIndex(x=>!x);if(e>=0)places.push(opt('to:'+u+':'+q+':'+e,NAME[u]+', as '+word))}
  const swap=[];for(const u of T)for(const [q,title] of KINDS){if(u===t&&q===k)continue;swap.push(group('Swap with '+NAME[u]+' · '+title.toLowerCase(),desertStormData[u][q].map((x,j)=>x?opt('to:'+u+':'+q+':'+j,nameLabel(x)+' · '+thp(u,x)):'').filter(Boolean)))}
  const at=' data-at="'+t+':'+k+':'+i+'"';
  return '<div class="ds-edit">'+(n?'<label>Move or swap<select data-ds-move'+at+'><option value="">Choose…</option>'+group('Free place',places)+swap.join('')+'</select></label>':'')+'<label>'+(n?'Replace with':'Add')+'<select data-ds-put'+at+'><option value="">Choose…</option>'+freeOptions()+'</select></label>'+(n?'<button type="button" class="secondary" data-ds-remove'+at+'>Remove</button>':'')+'</div>';
 }
 function teamCard(t){
  const iso=desertStormData.event||thisEvent();
  return '<section class="ds-team'+(desertStormTeam===t?' now':'')+'" aria-label="'+NAME[t]+'"><header><div><h3>'+NAME[t]+'</h3><span>'+time(t,iso)+'</span></div><div class="ds-total"><b>'+(all(t).length?sum(t,all(t)):'—')+'</b><span>'+all(t).length+' of 30</span></div></header>'
   +KINDS.map(([k,title,max])=>{const d=desertStormData[t][k],names=list(t,k),e=d.findIndex(x=>!x),id=t+k+'+';return '<h4>'+title+'<span>'+names.length+' of '+max+(names.length?' · '+sum(t,names):'')+'</span></h4>'+(names.length?'<ol>'+d.map((n,i)=>n?row(t,k,i,n):'').join('')+'</ol>':'<p class="ds-none">Nobody yet.</p>')+(isEditor&&e>=0?'<button type="button" class="ds-add" data-open="'+id+'" aria-expanded="'+(open===id)+'">+ Add '+(k==='subs'?'a substitute':'a starter')+'</button>'+(open===id?editor(t,k,e,''):''):'')}).join('')
   +(all(t).length?'<footer>'+btn('image','Save image','secondary',' data-team="'+t+'"')+'</footer>':'')+'</section>';
 }

 // ---- what an R4 should know ---------------------------------------------------------------
 function difference(){
  if(!gameHas())return'';const parts=[];
  for(const t of T)for(const [k,,,word] of KINDS){const g=gameTeam(t,k).map(p=>p.name),s=list(t,k),miss=g.filter(n=>!s.some(x=>low(x)===low(n))),extra=s.filter(n=>!g.some(x=>low(x)===low(n)));if(miss.length||extra.length)parts.push('<li><b>'+NAME[t]+', '+word+'s:</b> '+(miss.length?'the game has '+miss.map(esc).join(', '):'')+(miss.length&&extra.length?', ':'')+(extra.length?'here it is '+extra.map(esc).join(', '):'')+'</li>')}
  return parts.length?'<div class="ds-note"><p><strong>The teams here are not the same as in the game</strong><span>Last look in the game: '+seen()+'</span></p><details><summary>Show the differences</summary><ul>'+parts.join('')+'</ul></details><div>'+btn('usegame','Use the teams from the game')+'</div></div>':'';
 }
 const seen=()=>game?.seen_at?new Date(game.seen_at).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'not yet';
 function notes(){
  const d=desertStormData,cur=thisEvent(),some=all('a').length+all('b').length;
  if(!isEditor)return'';
  if(some&&d.event!==cur){const n=game?.event_date===cur?game.players.filter(p=>p.apply).length:0;
   return '<div class="ds-note"><p><strong>'+(d.event?'These are the teams of '+date(d.event):'These teams have no date')+'</strong><span>Next: '+date(cur)+'. '+(n?n+' members have signed up so far.':'No sign-ups read yet.')+'</span></p><div>'+(n?btn('suggest','Suggest teams for '+date(cur),'primary'):'')+btn('empty','Start with empty teams')+'</div></div>'}
  return (d.draft?'<div class="ds-note"><p><strong>Only R4s can see these teams</strong><span>Members see them when you press the button, or when the game has the same teams.</span></p><div>'+btn('show','Show to members','primary')+'</div></div>':'')+difference();
 }
 function drawFind(){
  const r=find.length>1?T.flatMap(t=>KINDS.flatMap(([k,,,word])=>list(t,k).filter(mark).map(n=>({t,k,n,word})))):[];
  put('dsFound',find.length<2?'':r.length?r.slice(0,3).map(x=>{const s=x.k==='starters'?dsMailPlan(x.t).squads.find(q=>q.players.some(p=>p.name===x.n)):null;return '<p><strong>'+esc(x.n)+'</strong>: '+NAME[x.t]+', '+time(x.t,desertStormData.event||thisEvent())+', '+x.word+(s?' · '+esc(s.short):'')+'</p>'}).join(''):'<p>Not in a team.</p>');
 }

 // ---- battle plan --------------------------------------------------------------------------
 function drawPlan(){
  const t=desertStormTeam,plan=dsMailPlan(t),own=!!desertStormData.plan?.[t];
  if(!plan.starters){put('dsPlan','<p class="ds-none">'+NAME[t]+' has no starters yet.</p>');$('dsMessage').hidden=true;return}
  const line=(p,i)=>{const id='plan'+t+p.name,on=open===id,body='<strong>'+esc(p.name)+'</strong><b>'+compactTHP(p.thp)+'</b>';return '<li class="ds-row'+(mark(p.name)?' found':'')+'">'+(isEditor?'<button type="button" data-open="'+esc(id)+'" aria-expanded="'+on+'">'+body+'</button>':'<div>'+body+'</div>')+(on?'<div class="ds-edit"><label>Move to<select data-ds-squad="'+esc(p.name)+'">'+DS_MAIL_SQUADS.map((s,j)=>'<option value="'+j+'"'+(j===i?' selected':'')+'>'+esc(s.short)+'</option>').join('')+'</select></label></div>':'')+'</li>'};
  put('dsPlan','<div class="ds-squads">'+plan.squads.map((s,i)=>'<section class="ds-squad"><h4>'+esc(s.short)+'<span>'+s.players.length+' · '+compactTHP(s.total)+'</span></h4><p>'+esc(s.job)+'</p>'+(s.pairs?s.pairs.map((x,k)=>'<h5>Hospital '+(k+1)+'</h5><ol>'+x.map(p=>line(p,i)).join('')+'</ol>').join(''):'<ol>'+s.players.map(p=>line(p,i)).join('')+'</ol>')+'</section>').join('')
   +'<section class="ds-squad"><h4>Substitutes<span>'+plan.subs.length+'</span></h4><p>Ready to replace a starter or help where needed.</p><ol>'+plan.subs.map(n=>'<li class="ds-row'+(mark(n)?' found':'')+'"><div><strong>'+esc(n)+'</strong><b>'+thp(t,n)+'</b></div></li>').join('')+'</ol></section></div>'
   +(isEditor?'<p class="ds-hint">'+(own?'You made these squads. '+btn('balance','Balance by THP again'):'The squads are balanced by THP. Press a name to move somebody.')+(plan.missing.length?' No THP for '+esc(plan.missing.join(', '))+': counted as an average player.':'')+'</p>':''));
  $('dsMessage').hidden=!isEditor;if(isEditor&&!mailEdited[t]){const v=dsMailText(plan);if($('dsMailText').value!==v)$('dsMailText').value=v}
 }

 // ---- sign-ups (R4s) -------------------------------------------------------------------------
 function drawSign(){
  if(!isEditor)return;if(!game){put('dsSign','<p class="ds-none">'+(gameOk?'Nothing from the game yet. The next sync fills this in.':'The sign-ups could not be loaded.')+'</p>');return}
  const cur=game.event_date===desertStormData.event&&all('a').length+all('b').length>0,placed=p=>cur?!!where(p.name):!!p.team,before=new Set(leftOutBefore().map(low)),s=game.players.filter(p=>p.apply).sort((a,b)=>(b.thp||0)-(a.thp||0)),no=game.players.filter(p=>!p.apply).sort((a,b)=>plainName(a.name).localeCompare(plainName(b.name)));
  const chip=p=>'<li'+(placed(p)||!p.apply?'':' class="out"')+'><strong>'+esc(p.name)+'</strong><span>'+(p.thp?compactTHP(p.thp):'—')+'</span>'+(before.has(low(p.name))?'<em>left out last time</em>':'')+'</li>',box=(title,x,info='',more='')=>'<section class="ds-sign"><h4>'+title+'<span>'+x.length+'</span>'+more+'</h4>'+(info?'<p>'+info+'</p>':'')+(x.length?'<ul>'+x.map(chip).join('')+'</ul>':'<p class="ds-none">Nobody.</p>')+'</section>';
  const only=n=>s.filter(p=>p.times?.length===1&&p.times[0]===n),both=s.filter(p=>p.times?.length!==1),out=s.filter(p=>!placed(p)),teams=s.some(placed);
  put('dsSign','<p class="ds-hint"><strong>'+date(game.event_date)+'</strong><span>'+s.length+' of '+game.players.length+' signed up · last look in the game: '+seen()+'</span></p>'
   +(teams?box('Signed up, but no place',out,out.length?'They go first when you let the website suggest the next teams.':''):'')
   +'<div class="ds-two">'+box('Team A · '+time('a',game.event_date),only(1))+box('Team B · '+time('b',game.event_date),only(2))+'</div>'+(both.length?box('Both times are fine',both):'')
   +box('Not signed up',no,'',no.length?btn('copyno','Copy names'):'')
   +(history.length?'<section class="ds-sign"><details><summary>Left out at earlier events</summary>'+history.slice(0,10).map(h=>'<p><b>'+date(h.event_date)+'</b> '+(h.skipped_members.length?h.skipped_members.map(esc).join(', '):'nobody')+'</p>').join('')+'</details></section>':''));
 }
 const leftOutBefore=()=>history.find(h=>h.event_date<game.event_date)?.skipped_members||[];

 // ---- the page -------------------------------------------------------------------------------
 window.renderDesertStorm=function(){
  const d=desertStormData,hide=!isEditor&&d.draft,iso=d.event||thisEvent();if(!isEditor&&tab==='signups')tab='teams';
  $('dsDate').textContent=hide?'':(d.event?date(d.event):'');page.classList.toggle('ds-hidden',!!hide);
  put('dsTabs',[['teams','Teams'],['plan','Battle plan'],...(isEditor?[['signups','Sign-ups']]:[])].map(([v,t])=>'<button type="button" data-tab="'+v+'" aria-pressed="'+(v===tab)+'">'+t+'</button>').join(''));
  put('dsNotes',hide?'<div class="ds-note"><p><strong>The teams for '+date(iso)+' are not ready yet</strong><span>They show here as soon as the R4s are done.</span></p></div>':notes());
  for(const v of ['teams','plan','signups'])$('ds-'+v).hidden=hide||v!==tab;$('dsFindBox').hidden=hide||tab==='signups';$('dsSide').hidden=hide||tab==='signups';page.dataset.tab=tab;
  put('dsSide',T.map(t=>'<button type="button" data-side="'+t+'" aria-pressed="'+(t===desertStormTeam)+'">'+NAME[t]+'</button>').join(''));if(hide)return;
  if(tab==='teams')put('ds-teams',T.map(teamCard).join(''));if(tab==='plan')drawPlan();if(tab==='signups')drawSign();drawFind();
 };
 const change=(teams,fn)=>{fn();for(const t of teams)desertStormData[t].edited=true;const m={};for(const t of T)for(const n of all(t)){const v=desertStormData.a.thp?.[n]||desertStormData.b.thp?.[n];if(v)m[n]=v}for(const t of T)desertStormData[t].thp=Object.fromEntries(all(t).filter(n=>m[n]).map(n=>[n,m[n]]));open=null;save()};
 page.addEventListener('change',e=>{
  const x=e.target,at=x.dataset.at?.split(':');if(!isEditor||x.value==='')return;
  if(x.dataset.dsPut!==undefined)change([at[0]],()=>{desertStormData[at[0]][at[1]][+at[2]]=x.value});
  else if(x.dataset.dsMove!==undefined){const [,t,k,i]=x.value.split(':');change([...new Set([at[0],t])],()=>{const A=desertStormData[at[0]][at[1]],B=desertStormData[t][k];[A[+at[2]],B[+i]]=[B[+i],A[+at[2]]]})}
  else if(x.dataset.dsSquad!==undefined){const t=desertStormTeam,now=dsMailPlan(t),map={};now.squads.forEach((s,i)=>s.players.forEach(p=>map[p.name]=i));map[x.dataset.dsSquad]=+x.value;desertStormData.plan={...desertStormData.plan,[t]:map};open=null;mailEdited[t]=false;save()}
 });
 page.addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b||!page.contains(b))return;const d=b.dataset;
  if(d.tab){tab=d.tab;open=null;renderDesertStorm();page.querySelector('[data-tab="'+tab+'"]').focus();return}
  if(d.side){desertStormTeam=d.side;open=null;renderDesertStorm();page.querySelector('[data-side="'+d.side+'"]').focus();return}
  if(!isEditor&&d.act!=='image')return;
  if(d.open){open=open===d.open?null:d.open;renderDesertStorm();const again=page.querySelector('[data-open="'+CSS.escape(d.open)+'"]');(open&&again?.parentElement.querySelector('.ds-edit select')||again)?.focus();return}
  if(d.dsRemove!==undefined){const [t,k,i]=d.at.split(':');change([t],()=>{desertStormData[t][k].splice(+i,1);desertStormData[t][k].push('')});return}
  if(d.act==='image')return window.stormImage?.(d.team);
  if(d.act==='show'){delete desertStormData.draft;return save()}
  if(d.act==='balance'){desertStormData.plan={...desertStormData.plan};delete desertStormData.plan[desertStormTeam];mailEdited[desertStormTeam]=false;return save()}
  if(d.act==='empty')return setTeams({a:{starters:[],subs:[]},b:{starters:[],subs:[]},edited:true},{event:thisEvent(),draft:true});
  if(d.act==='suggest'){const r=dsSuggest(game.players,leftLast());return setTeams({...r,edited:true},{event:thisEvent(),draft:true})}
  if(d.act==='usegame'){const r={};for(const t of T){const s=gameTeam(t,'starters'),u=gameTeam(t,'subs');r[t]={starters:s.map(p=>p.name),subs:u.map(p=>p.name),thp:Object.fromEntries([...s,...u].map(p=>[p.name,p.thp||0]))}}return setTeams(r,{event:desertStormData.event,...(desertStormData.plan?{plan:desertStormData.plan}:{})})}
  const copy=async(text,b)=>{const old=b.textContent;try{await navigator.clipboard.writeText(text);b.textContent='Copied'}catch{b.textContent='Could not copy'}setTimeout(()=>{b.textContent=old},2000)};
  if(d.act==='copyno')return copy(game.players.filter(p=>!p.apply).map(p=>p.name).join(', '),b);
  if(b.id==='dsMailCopyBtn')return copy($('dsMailText').value,b);
  if(b.id==='dsMailRegenBtn'){mailEdited[desertStormTeam]=false;drawPlan()}
 });
 $('dsMailText').addEventListener('input',()=>{mailEdited[desertStormTeam]=true});
 $('dsFind').addEventListener('input',e=>{find=e.target.value.trim();renderDesertStorm()});
 document.addEventListener('templates-loaded',()=>{if(page.classList.contains('active'))renderDesertStorm()});
 let asked=0;async function loadGame(force){
  if(!cloudReady||!isEditor||(!force&&Date.now()-asked<6e4))return;asked=Date.now();
  try{const [g,h]=await Promise.all([api('/rest/v1/desert_storm_game?select=event_date,players,seen_at&order=event_date.desc&limit=1'),api('/rest/v1/desert_storm_skip_history?select=event_date,skipped_members&order=event_date.desc&limit=20')]);game=g?.[0]||null;if(game)game.players=(game.players||[]).map(p=>({...p,name:members.find(m=>m.id===p.id)?.name||p.name}));history=h||[];gameOk=true}catch(e){console.warn('Desert Storm: sign-ups not loaded',e);gameOk=false}
  if(!page.querySelector('.ds-edit'))renderDesertStorm();
 }
 const load=loadDesertStorm;loadDesertStorm=function(){loadGame(true);return load.apply(this,arguments)};
 const show=showPage;showPage=function(id){const r=show.apply(this,arguments);if(id==='desert-storm'){loadGame();renderDesertStorm()}return r};
 navItems.forEach(n=>n.onclick=()=>showPage(n.dataset.page));
 const role=applyRole;applyRole=function(){const r=role.apply(this,arguments);renderDesertStorm();loadGame(true);return r};
 const again=window.redrawProgress;window.redrawProgress=function(){again?.apply(this,arguments);if(page.classList.contains('active')&&!page.querySelector('.ds-edit'))renderDesertStorm()};
 renderDesertStorm();
})();
