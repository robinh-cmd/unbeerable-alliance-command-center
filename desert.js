// Desert Storm and Canyon Storm: one page, used twice (stormPage). The teams are one shared row per storm
// (desertStormData / canyonStormData in app.js). R4s can change them; for Desert Storm the game sync fills them.
//   event = the day the teams are for · draft = members don't see them yet · a/b.edited = an R4 changed the team,
//   so the sync leaves it alone · plan = the squads an R4 made
// What the game says (sign-ups, times, teams) is in public.desert_storm_game, for R4s only; written by net_sync.py.
function stormPage(o){
 const P=o.p,$=id=>document.getElementById(id),page=$(o.page),D=o.data;
 const KINDS=[['starters','Starters',20,'starter'],['subs','Substitutes',10,'substitute']],T=['a','b'],low=n=>String(n).toLocaleLowerCase(),NAME={a:'Team A',b:'Team B'};
 let tab='teams',open=null,game=null,gameOk=false,leftOk=true,history=[],posts=null,find='',mailEdited={};
 const put=(id,html)=>{const e=$(id);if(e&&e._html!==html){e._html=html;e.innerHTML=html}};
 const power=(t,n)=>parseTHP(D()[t].thp?.[n])||parseTHP(desertMember(n)?.power);
 const list=(t,k)=>D()[t][k].filter(Boolean),all=t=>[...list(t,'starters'),...list(t,'subs')];
 const date=iso=>{const d=new Date(iso+'T12:00:00');return ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getDay()]+' '+d.getDate()+' '+MONTHS[d.getMonth()].slice(0,3)};
 const thisEvent=()=>stormDay(o.day);
 const time=(t,iso)=>{if(o.paused())return'';const k=o.kind(t),e=eventsForDate(new Date(iso+'T12:00:00')).find(e=>e.kind===k);return eventTimes(e?.time||EVENT_KINDS[k].time)};
 const thp=(t,n)=>{const v=power(t,n);return v?compactTHP(v):'—'},sum=(t,names)=>compactTHP(names.reduce((n,x)=>n+power(t,x),0));
 const where=n=>{for(const t of T)for(const [k] of KINDS){const i=D()[t][k].findIndex(x=>x&&low(x)===low(n));if(i>=0)return{t,k,i}}return null};
 const gameNow=()=>game&&game.event_date===D().event?game:null;
 const gameTeam=(t,k)=>(gameNow()?.players||[]).filter(p=>p.team===t&&p.role===(k==='starters'?'starter':'sub')).sort((a,b)=>(b.thp||0)-(a.thp||0));
 const gameHas=()=>(gameNow()?.players||[]).some(p=>p.team);
 const btn=(act,text,cls='secondary',more='')=>'<button type="button" class="'+cls+'" data-act="'+act+'"'+more+'>'+text+'</button>';

 // ---- suggestion: everybody at the time they chose, first who was left out last time, then the strongest
 function suggest(players,leftBefore){
  const before=new Set(leftBefore.map(low)),signed=players.filter(p=>p.apply).sort((a,b)=>(b.thp||0)-(a.thp||0)),can=(p,t)=>!p.times?.length||p.times.includes(t==='a'?1:2);
  const pool={a:signed.filter(p=>can(p,'a')&&!can(p,'b')),b:signed.filter(p=>can(p,'b')&&!can(p,'a'))};
  for(const p of signed.filter(p=>can(p,'a')&&can(p,'b')))pool[pool.a.length<=pool.b.length?'a':'b'].push(p);
  const out=[],res={};
  for(const t of T){const first=[...pool[t]].sort((x,y)=>before.has(low(y.name))-before.has(low(x.name))||(y.thp||0)-(x.thp||0));
   const inn=first.slice(0,30).sort((x,y)=>(y.thp||0)-(x.thp||0));out.push(...first.slice(30));
   res[t]={starters:inn.slice(0,20).map(p=>p.name),subs:inn.slice(20).map(p=>p.name),thp:Object.fromEntries(inn.map(p=>[p.name,p.thp||0]))}}
  return{...res,out:out.map(p=>p.name)};
 }
 const fill=(x,n)=>Array.from({length:n},(_,i)=>x[i]||'');
 function setTeams(teams,extra){o.set({...extra,a:{starters:fill(teams.a.starters,20),subs:fill(teams.a.subs,10),thp:{...teams.a.thp},...(teams.edited?{edited:true}:{})},b:{starters:fill(teams.b.starters,20),subs:fill(teams.b.subs,10),thp:{...teams.b.thp},...(teams.edited?{edited:true}:{})}});open=null;mailEdited={};save()}
 const leftLast=()=>history.find(h=>h.event_date<thisEvent())?.skipped_members||[];
 function save(){render();o.save()}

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
  const places=[];for(const u of T)for(const [q,,max,word] of KINDS){if(u===t&&q===k)continue;const e=D()[u][q].findIndex(x=>!x);if(e>=0)places.push(opt('to:'+u+':'+q+':'+e,NAME[u]+', as '+word))}
  const swap=[];for(const u of T)for(const [q,title] of KINDS){if(u===t&&q===k)continue;swap.push(group('Swap with '+NAME[u]+' · '+title.toLowerCase(),D()[u][q].map((x,j)=>x?opt('to:'+u+':'+q+':'+j,nameLabel(x)+' · '+thp(u,x)):'').filter(Boolean)))}
  const at=' data-at="'+t+':'+k+':'+i+'"';
  return '<div class="ds-edit">'+(n?'<label>Move or swap<select data-ds-move'+at+'><option value="">Choose…</option>'+group('Free place',places)+swap.join('')+'</select></label>':'')+'<label>'+(n?'Replace with':'Add')+'<select data-ds-put'+at+'><option value="">Choose…</option>'+freeOptions()+'</select></label>'+(n?'<button type="button" class="secondary" data-ds-remove'+at+'>Remove</button>':'')+'</div>';
 }
 function teamCard(t){
  const iso=D().event||thisEvent();
  return '<section class="ds-team'+(o.team()===t?' now':'')+'" aria-label="'+NAME[t]+'"><header><div><h3>'+NAME[t]+'</h3><span>'+time(t,iso)+'</span></div><div class="ds-total"><b>'+(all(t).length?sum(t,all(t)):'—')+'</b><span>'+all(t).length+' of 30</span></div></header>'
   +KINDS.map(([k,title,max])=>{const d=D()[t][k],names=list(t,k),e=d.findIndex(x=>!x),id=t+k+'+';return '<h4>'+title+'<span>'+names.length+' of '+max+(names.length?' · '+sum(t,names):'')+'</span></h4>'+(names.length?'<ol>'+d.map((n,i)=>n?row(t,k,i,n):'').join('')+'</ol>':'<p class="ds-none">Nobody yet.</p>')+(isEditor&&e>=0?'<button type="button" class="ds-add" data-open="'+id+'" aria-expanded="'+(open===id)+'">+ Add '+(k==='subs'?'a substitute':'a starter')+'</button>'+(open===id?editor(t,k,e,''):''):'')}).join('')
   +(all(t).length?'<footer>'+btn('image','Save image','secondary',' data-team="'+t+'"')+(isEditor&&!o.plan?btn('discord','Post to Discord','secondary',' data-team="'+t+'"'):'')+'</footer>':'')+(o.pictures&&isEditor?'<footer>'+btn('pictures','Fill from pictures','secondary',' data-team="'+t+'"')+'</footer>':'')+'</section>';
 }

 // ---- what an R4 should know ---------------------------------------------------------------
 function difference(){
  if(!gameHas())return'';const parts=[];
  for(const t of T)for(const [k,,,word] of KINDS){const g=gameTeam(t,k).map(p=>p.name),s=list(t,k),miss=g.filter(n=>!s.some(x=>low(x)===low(n))),extra=s.filter(n=>!g.some(x=>low(x)===low(n)));if(miss.length||extra.length)parts.push('<li><b>'+NAME[t]+', '+word+'s:</b> '+(miss.length?'the game has '+miss.map(esc).join(', '):'')+(miss.length&&extra.length?', ':'')+(extra.length?'here it is '+extra.map(esc).join(', '):'')+'</li>')}
  return parts.length?'<div class="ds-note"><p><strong>The teams here are not the same as in the game</strong><span>Last look in the game: '+seen()+'</span></p><details><summary>Show the differences</summary><ul>'+parts.join('')+'</ul></details><div>'+btn('usegame','Use the teams from the game')+'</div></div>':'';
 }
 const seen=()=>game?.seen_at?new Date(game.seen_at).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'not yet';
 function notes(){
  const d=D(),cur=thisEvent(),some=all('a').length+all('b').length;
  if(!isEditor)return'';if(o.paused())return '<div class="ds-note"><p><strong>'+o.name+' is paused in the game</strong><span>Members can’t see this page now. You can already prepare teams here. When the event is back, we connect it to the game like Desert Storm.</span></p>'+(some?'<div>'+btn('empty','Start with empty teams')+'</div>':'')+'</div>';
  if(some&&d.event!==cur){const n=game?.event_date===cur?game.players.filter(p=>p.apply).length:0;
   return '<div class="ds-note"><p><strong>'+(d.event?'These are the teams of '+date(d.event):'These teams have no date')+'</strong><span>Next: '+date(cur)+'. '+(n?n+' members have signed up so far.':o.game?'No sign-ups read yet.':'')+'</span></p><div>'+(n?btn('suggest','Suggest teams for '+date(cur),'primary'):'')+btn('empty','Start with empty teams')+'</div></div>'}
  return (d.draft?'<div class="ds-note"><p><strong>Only R4s can see these teams</strong><span>Members see them when you press the button, or when the game has the same teams.'+(o.plan?' The automatic Discord post waits for that too.':'')+'</span></p><div>'+btn('show','Show to members','primary')+'</div></div>':'')+difference();
 }
 function drawFind(){
  const r=find.length>1?T.flatMap(t=>KINDS.flatMap(([k,,,word])=>list(t,k).filter(mark).map(n=>({t,k,n,word})))):[];
  put(P+'Found',find.length<2?'':r.length?r.slice(0,3).map(x=>{const s=o.plan&&x.k==='starters'?dsMailPlan(x.t).squads.find(q=>q.players.some(p=>p.name===x.n)):null;return '<p><strong>'+esc(x.n)+'</strong>: '+[NAME[x.t],time(x.t,D().event||thisEvent())].filter(Boolean).join(', ')+', '+x.word+(s?' · '+esc(s.short):'')+'</p>'}).join(''):'<p>Not in a team.</p>');
 }

 // ---- battle plan --------------------------------------------------------------------------
 function drawPlan(){
  const t=o.team(),plan=dsMailPlan(t),own=!!D().plan?.[t];
  if(!plan.starters){put(P+'Plan','<p class="ds-none">'+NAME[t]+' has no starters yet.</p>');$(P+'Message').hidden=true;return}
  const line=(p,i)=>{const id='plan'+t+p.name,on=open===id,body='<strong>'+esc(p.name)+'</strong><b>'+compactTHP(p.thp)+'</b>';return '<li class="ds-row'+(mark(p.name)?' found':'')+'">'+(isEditor?'<button type="button" data-open="'+esc(id)+'" aria-expanded="'+on+'">'+body+'</button>':'<div>'+body+'</div>')+(on?'<div class="ds-edit"><label>Move to<select data-ds-squad="'+esc(p.name)+'">'+DS_MAIL_SQUADS.map((s,j)=>'<option value="'+j+'"'+(j===i?' selected':'')+'>'+esc(s.short)+'</option>').join('')+'</select></label></div>':'')+'</li>'};
  put(P+'Plan','<div class="ds-squads">'+plan.squads.map((s,i)=>'<section class="ds-squad"><h4>'+esc(s.short)+'<span>'+s.players.length+' · '+compactTHP(s.total)+'</span></h4><p>'+esc(s.job)+'</p>'+(s.pairs?s.pairs.map((x,k)=>'<h5>Hospital '+(k+1)+'</h5><ol>'+x.map(p=>line(p,i)).join('')+'</ol>').join(''):'<ol>'+s.players.map(p=>line(p,i)).join('')+'</ol>')+'</section>').join('')
   +'<section class="ds-squad"><h4>Substitutes<span>'+plan.subs.length+'</span></h4><p>Ready to replace a starter or help where needed.</p><ol>'+plan.subs.map(n=>'<li class="ds-row'+(mark(n)?' found':'')+'"><div><strong>'+esc(n)+'</strong><b>'+thp(t,n)+'</b></div></li>').join('')+'</ol></section></div>'
   +(isEditor?'<p class="ds-hint">'+(own?'You made these squads. '+btn('balance','Balance by THP again'):'The squads are balanced by THP. Press a name to move somebody.')+(plan.missing.length?' No THP for '+esc(plan.missing.join(', '))+': counted as an average player.':'')+'</p>':''));
  $(P+'Message').hidden=!isEditor;if(isEditor)put(P+'Auto',autoText(t));if(isEditor&&!mailEdited[t]){const v=dsMailText(plan);if($(P+'MailText').value!==v)$(P+'MailText').value=v}
 }

 // what Discord gets by itself: 3 hours before the battle (supabase-storm-auto.sql)
 function autoText(t){
  const day=D().event;if(!posts||!posts.on||!posts.auto||!posts.ready||!day)return posts&&posts.ready&&(!posts.on||!posts.auto)?'The automatic Discord post is off. You can turn it on in Settings.':'';
  const last=posts.last?.[P+':'+day+':'+t],cet=ms=>new Date(ms+36e5).toLocaleString('en-GB',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' CET';if(last)return 'Posted in the Strategy channel on '+cet(Date.parse(last))+'.';
  const k=o.kind(t),e=eventsForDate(new Date(day+'T12:00:00')).find(e=>e.kind===k);if(!e)return '';const [h,m]=e.time.split(':').map(Number),start=Date.parse(day+'T00:00:00Z')+((h-1)*60+m)*6e4;if(Date.now()>=start)return '';
  return 'Goes to the Strategy channel by itself on '+cet(start-posts.auto*36e5)+(D().draft?', but only if you have pressed Show to members.':'.');
 }

 // ---- sign-ups (R4s) -------------------------------------------------------------------------
 function drawSign(){
  if(!isEditor)return;if(!game){put(P+'Sign','<p class="ds-none">'+(gameOk?'Nothing from the game yet. The next sync fills this in.':'The sign-ups could not be loaded.')+'</p>');return}
  const cur=game.event_date===D().event&&all('a').length+all('b').length>0,placed=p=>cur?!!where(p.name):!!p.team,before=new Set(leftOutBefore().map(low)),s=game.players.filter(p=>p.apply).sort((a,b)=>(b.thp||0)-(a.thp||0)),no=game.players.filter(p=>!p.apply).sort((a,b)=>plainName(a.name).localeCompare(plainName(b.name)));
  const chip=p=>'<li'+(placed(p)||!p.apply?'':' class="out"')+'><strong>'+esc(p.name)+'</strong><span>'+(p.thp?compactTHP(p.thp):'—')+'</span>'+(before.has(low(p.name))?'<em>left out last time</em>':'')+'</li>',box=(title,x,info='',more='')=>'<section class="ds-sign"><h4>'+title+'<span>'+x.length+'</span>'+more+'</h4>'+(info?'<p>'+info+'</p>':'')+(x.length?'<ul>'+x.map(chip).join('')+'</ul>':'<p class="ds-none">Nobody.</p>')+'</section>';
  const only=n=>s.filter(p=>p.times?.length===1&&p.times[0]===n),both=s.filter(p=>p.times?.length!==1),out=s.filter(p=>!placed(p)),teams=s.some(placed);
  put(P+'Sign','<p class="ds-hint"><strong>'+date(game.event_date)+'</strong><span>'+s.length+' of '+game.players.length+' signed up · last look in the game: '+seen()+'</span></p>'
   +(teams?box('Signed up, but no place',out,out.length?'They go first when you let the website suggest the next teams.':''):'')
   +'<div class="ds-two">'+box('Team A · '+time('a',game.event_date),only(1))+box('Team B · '+time('b',game.event_date),only(2))+'</div>'+(both.length?box('Both times are fine',both):'')
   +box('Not signed up',no,'',no.length?btn('copyno','Copy names'):''));
 }
 // ---- skipped (R4s): who signed up but got no place, per week ----------------------------------
 // Desert Storm: written by the game sync. Canyon Storm: by hand, as long as the game sends nothing.
 let skipDay='',skipMsg='';
 function drawSkip(){
  if(!isEditor)return;if(!leftOk){put(P+'Skip','<p class="ds-none">The skipped list could not be loaded.</p>');return}
  const people=new Map();history.forEach((h,i)=>new Set(h.skipped_members).forEach(n=>{const p=people.get(low(n))||{name:n,weeks:[]};p.weeks.push(i);people.set(low(n),p)}));
  const row=p=>{let run=0;while(p.weeks.includes(p.weeks[0]+run))run++;return{...p,n:p.weeks.length,run}},top=[...people.values()].map(row).sort((a,b)=>b.n-a.n||a.weeks[0]-b.weeks[0]||plainName(a.name).localeCompare(plainName(b.name)));
  const week=h=>'<section class="ds-sign"><h4>'+date(h.event_date)+(h.event_date.slice(0,4)!==thisEvent().slice(0,4)?' '+h.event_date.slice(0,4):'')+'<span>'+h.skipped_members.length+'</span></h4>'+(h.skipped_members.length?'<ul>'+h.skipped_members.map(n=>'<li><strong>'+esc(n)+'</strong>'+(o.game?'':'<button type="button" class="ds-x" data-unskip="'+h.event_date+'" data-name="'+esc(n)+'" aria-label="Remove '+esc(n)+' from '+date(h.event_date)+'">×</button>')+'</li>').join('')+'</ul>':'<p class="ds-none">Everybody who signed up got a place.</p>')+'</section>';
  skipDay=skipDay||thisEvent();const there=history.find(h=>h.event_date===skipDay)?.skipped_members.map(low)||[];
  put(P+'Skip','<p class="ds-hint">'+(o.game?'Signed up, but no place in a team. The game sync fills this in every week.':'Signed up, but no place in a team. '+o.name+' has no link to the game yet, so add the names here.')+'</p>'
   +(o.game?'':'<section class="ds-sign"><h4>Add a skipped member</h4><div class="ds-skipadd"><label>Event day<input type="date" data-skip="day" value="'+skipDay+'"></label><label>Member<select data-skip="who"><option value="">Choose…</option>'+activeMembers().filter(m=>!there.includes(low(m.name))).sort(byName).map(m=>opt(m.name,nameLabel(m.name))).join('')+'</select></label></div><p class="ds-skipmsg" role="status">'+esc(skipMsg)+'</p></section>')
   +(history.length?'<section class="ds-sign"><h4>Skipped most often<span>'+top.length+'</span></h4>'+(top.length?'<ul>'+top.map(p=>'<li><strong>'+esc(p.name)+'</strong><span>'+p.n+(p.n===1?' time':' times')+'</span><em>'+(p.run>1&&p.weeks[0]===0?p.run+' weeks in a row':'last on '+date(history[p.weeks[0]].event_date))+'</em></li>').join('')+'</ul>':'<p class="ds-none">Nobody.</p>')+'</section>'
     +history.slice(0,8).map(week).join('')+(history.length>8?'<details class="ds-older"><summary>'+(history.length-8)+' earlier weeks</summary>'+history.slice(8).map(week).join('')+'</details>':'')
    :'<p class="ds-none">'+(o.game?'Nothing logged yet. The next sync adds the latest event.':'Nobody added yet.')+'</p>'));
 }
 // reads the day again first, so two R4s don't undo each other
 async function saveSkip(day,fn,done){
  if(!isEditor||skipBusy)return;skipBusy=true;
  try{
   const now=await api('/rest/v1/'+o.left+'?select=skipped_members&event_date=eq.'+day),names=fn(now?.[0]?.skipped_members||[]);
   if(names.length)await api('/rest/v1/'+o.left+'?on_conflict=event_date',{method:'POST',headers:{Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({event_date:day,skipped_members:names,updated_at:new Date().toISOString()})});
   else await api('/rest/v1/'+o.left+'?event_date=eq.'+day,{method:'DELETE',headers:{Prefer:'return=minimal'}});
   skipMsg=done;
  }catch(e){skipMsg='Not saved: '+e.message}
  skipBusy=false;await loadLeft();render();
 }
 let skipBusy=false;
 async function loadLeft(){try{history=await api('/rest/v1/'+o.left+'?select=event_date,skipped_members&order=event_date.desc&limit=60')||[];history.forEach(h=>{h.skipped_members=(h.skipped_members||[]).filter(Boolean).map(String)});leftOk=true}catch(e){console.warn(o.name+': skipped list not loaded',e);leftOk=false}}
 const leftOutBefore=()=>history.find(h=>h.event_date<game.event_date)?.skipped_members||[];

 // ---- Discord: an R4 posts one team, after seeing the text ----------------------------------
 function discord(t){
  const day=D().event||thisEvent(),when=[date(day),time(t,day)].filter(Boolean).join(', '),plain=x=>String(x).replace(/[_~`|]/g,'\\$&'),names=(k)=>list(t,k).map((n,i)=>(i+1)+'. '+plain(n).replace(/\*/g,'\\*')).join('\n');
  let text='';if(o.plan){const plan=dsMailPlan(t);if(plan.starters)text=dsDiscordText(plan)}else if(all(t).length)text='**Starters**\n'+(names('starters')||'—')+'\n\n**Substitutes**\n'+(names('subs')||'—');
  stormPost({storm:P,team:t,day,title:(P==='ds'?'🌪️':'🏜️')+' **'+o.name+' · '+NAME[t]+'** · '+when,text,name:o.name+' · '+NAME[t],draft:!!D().draft});
 }

 // ---- the page -------------------------------------------------------------------------------
 function render(){
  const d=D(),hide=!isEditor&&d.draft,iso=d.event||thisEvent();if(!isEditor&&['signups','skipped'].includes(tab))tab='teams';
  $(P+'Date').textContent=hide?'':(d.event?date(d.event):'');page.classList.toggle('ds-hidden',!!hide);
  const tabs=[['teams','Teams'],...(o.plan?[['plan','Battle plan']]:[]),...(isEditor&&o.game?[['signups','Sign-ups']]:[]),...(isEditor?[['skipped','Skipped']]:[])],lists=['signups','skipped'].includes(tab);put(P+'Tabs',tabs.map(([v,t])=>'<button type="button" data-tab="'+v+'" aria-pressed="'+(v===tab)+'">'+t+'</button>').join(''));
  put(P+'Notes',hide?'<div class="ds-note"><p><strong>The teams for '+date(iso)+' are not ready yet</strong><span>They show here as soon as the R4s are done.</span></p></div>':notes());
  for(const v of ['teams','plan','signups','skipped']){const e=$(P+'-'+v);if(e)e.hidden=hide||v!==tab}$(P+'Tabs').hidden=tabs.length<2;$(P+'FindBox').hidden=hide||lists;$(P+'Side').hidden=hide||lists;page.dataset.tab=tab;
  put(P+'Side',T.map(t=>'<button type="button" data-side="'+t+'" aria-pressed="'+(t===o.team())+'">'+NAME[t]+'</button>').join(''));if(hide)return;
  if(tab==='teams')put(P+'-teams',T.map(teamCard).join(''));if(tab==='plan')drawPlan();if(tab==='signups')drawSign();if(tab==='skipped')drawSkip();drawFind();
 };
 const change=(teams,fn)=>{fn();for(const t of teams)D()[t].edited=true;const m={};for(const t of T)for(const n of all(t)){const v=D().a.thp?.[n]||D().b.thp?.[n];if(v)m[n]=v}for(const t of T)D()[t].thp=Object.fromEntries(all(t).filter(n=>m[n]).map(n=>[n,m[n]]));open=null;save()};
 page.addEventListener('change',e=>{
  const x=e.target,at=x.dataset.at?.split(':');if(!isEditor||x.value==='')return;
  if(x.dataset.skip==='day'){skipDay=x.value;skipMsg='';return render()}
  if(x.dataset.skip==='who'){const n=x.value,day=skipDay;return saveSkip(day,l=>l.some(y=>low(y)===low(n))?l:[...l,n],n+' added to '+date(day)+'.').then(()=>page.querySelector('[data-skip=who]')?.focus())}
  if(x.dataset.dsPut!==undefined)change([at[0]],()=>{D()[at[0]][at[1]][+at[2]]=x.value});
  else if(x.dataset.dsMove!==undefined){const [,t,k,i]=x.value.split(':');change([...new Set([at[0],t])],()=>{const A=D()[at[0]][at[1]],B=D()[t][k];[A[+at[2]],B[+i]]=[B[+i],A[+at[2]]]})}
  else if(x.dataset.dsSquad!==undefined){const t=o.team(),now=dsMailPlan(t),map={};now.squads.forEach((s,i)=>s.players.forEach(p=>map[p.name]=i));map[x.dataset.dsSquad]=+x.value;D().plan={...D().plan,[t]:map};open=null;mailEdited[t]=false;save()}
 });
 page.addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b||!page.contains(b))return;const d=b.dataset;
  if(d.tab){tab=d.tab;open=null;render();page.querySelector('[data-tab="'+tab+'"]').focus();return}
  if(d.side){o.pick(d.side);open=null;render();page.querySelector('[data-side="'+d.side+'"]').focus();return}
  if(!isEditor&&d.act!=='image')return;
  if(d.unskip)return saveSkip(d.unskip,l=>l.filter(y=>low(y)!==low(d.name)),d.name+' removed from '+date(d.unskip)+'.');
  if(d.open){open=open===d.open?null:d.open;render();const again=page.querySelector('[data-open="'+CSS.escape(d.open)+'"]');(open&&again?.parentElement.querySelector('.ds-edit select')||again)?.focus();return}
  if(d.dsRemove!==undefined){const [t,k,i]=d.at.split(':');change([t],()=>{D()[t][k].splice(+i,1);D()[t][k].push('')});return}
  if(d.act==='image')return window.stormImage?.(o.name,D(),d.team);
  if(d.act==='pictures')return o.pictures(d.team);
  if(d.act==='discord')return discord(d.team||o.team());
  if(d.act==='show'){delete D().draft;return save()}
  if(d.act==='balance'){D().plan={...D().plan};delete D().plan[o.team()];mailEdited[o.team()]=false;return save()}
  if(d.act==='empty')return setTeams({a:{starters:[],subs:[]},b:{starters:[],subs:[]},edited:true},{event:thisEvent(),draft:true});
  if(d.act==='suggest'){const r=suggest(game.players,leftLast());return setTeams({...r,edited:true},{event:thisEvent(),draft:true})}
  if(d.act==='usegame'){const r={};for(const t of T){const s=gameTeam(t,'starters'),u=gameTeam(t,'subs');r[t]={starters:s.map(p=>p.name),subs:u.map(p=>p.name),thp:Object.fromEntries([...s,...u].map(p=>[p.name,p.thp||0]))}}return setTeams(r,{event:D().event,...(D().plan?{plan:D().plan}:{})})}
  const copy=async(text,b)=>{const old=b.textContent;try{await navigator.clipboard.writeText(text);b.textContent='Copied'}catch{b.textContent='Could not copy'}setTimeout(()=>{b.textContent=old},2000)};
  if(d.act==='copyno')return copy(game.players.filter(p=>!p.apply).map(p=>p.name).join(', '),b);
  if(b.id===P+'MailCopyBtn')return copy($(P+'MailText').value,b);
  if(b.id===P+'MailRegenBtn'){mailEdited[o.team()]=false;drawPlan()}
 });
 if(o.plan)$(P+'MailText').addEventListener('input',()=>{mailEdited[o.team()]=true});
 $(P+'Find').addEventListener('input',e=>{find=e.target.value.trim();render()});
 document.addEventListener('templates-loaded',()=>{if(page.classList.contains('active'))render()});
 let asked=0;async function loadGame(force){
  if(!cloudReady||!isEditor||(!force&&Date.now()-asked<6e4))return;asked=Date.now();await loadLeft();
  if(o.game)try{const g=await api('/rest/v1/'+o.game+'?select=event_date,players,seen_at&order=event_date.desc&limit=1');game=g?.[0]||null;if(game)game.players=(game.players||[]).map(p=>({...p,name:members.find(m=>m.id===p.id)?.name||p.name}));gameOk=true}catch(e){console.warn(o.name+': sign-ups not loaded',e);gameOk=false}
  if(o.plan)try{posts=await api('/rest/v1/rpc/storm_posts',{method:'POST',body:'{}'})}catch(e){console.warn('Discord posts not loaded',e)}
  if(!page.querySelector('.ds-edit'))render();
 }
 const show=showPage;showPage=function(id){const r=show.apply(this,arguments);if(id===o.page){loadGame();render()}return r};
 const role=applyRole;applyRole=function(){const r=role.apply(this,arguments);render();loadGame(true);return r};
 const again=window.redrawProgress;window.redrawProgress=function(){again?.apply(this,arguments);if(page.classList.contains('active')&&!page.querySelector('.ds-edit'))render()};
 render();return{render,loadGame};
}

// The box with the text, and the post itself. Nothing is sent before "Post now" is pressed. (supabase-storm-posts.sql)
const stormPost=(()=>{
 const $=id=>document.getElementById(id),box=document.createElement('div');box.id='stormPost';box.className='modal-backdrop';box.hidden=true;
 box.innerHTML='<div class="modal storm-post" role="dialog" aria-modal="true" aria-labelledby="spTitle"><div class="modal-head"><h3 id="spTitle"></h3><button type="button" class="modal-close" id="spClose" aria-label="Close">×</button></div><p class="ds-hint" id="spInfo"></p><div class="sp-text" id="spText" tabindex="0"></div><label class="sp-ping"><input type="checkbox" id="spPing"> Notify @everyone in the channel</label><div class="tpl-check" id="spMsg" role="status"></div><div class="modal-actions"><button type="button" class="secondary" id="spCancel">Cancel</button><button type="button" class="primary" id="spSend">Post now</button></div></div>';document.body.appendChild(box);
 let now=null,back=null,busy=false;const say=(t,bad)=>{$('spMsg').innerHTML=t?'<p class="'+(bad?'bad':'good')+'">'+esc(t)+'</p>':''},rpc=(n,b={})=>api('/rest/v1/rpc/'+n,{method:'POST',body:JSON.stringify(b)});
 const close=()=>{if(busy||box.hidden)return;box.hidden=true;now=null;back?.focus?.()};
 $('spClose').onclick=$('spCancel').onclick=close;box.addEventListener('click',e=>{if(e.target===box)close()});document.addEventListener('keydown',e=>{if(e.key==='Escape')close()});
 $('spSend').onclick=async()=>{
  const me=now;if(!me||busy)return;busy=true;$('spSend').disabled=true;say('Posting…');
  try{
   const id=await rpc('post_storm',{p_storm:me.storm,p_team:me.team,p_day:me.day,p_title:me.title,p_text:me.text,p_ping:$('spPing').checked});let r=null;
   for(let i=0;i<8&&!r;i++){await new Promise(ok=>setTimeout(ok,1000));r=await rpc('storm_post_result',{p_request:id})}
   if(r&&!r.ok)throw Error(r.why);say(r?'Posted in the Strategy channel.':'Sent, but Discord has not answered yet. Look in the channel before you post again.');$('spCancel').textContent='Close';
  }catch(e){say('Not posted: '+e.message,true);$('spSend').disabled=false}
  busy=false;
 };
 return async x=>{
  if(!x.text)return alert('There is nobody in this team yet.');
  now=x;back=document.activeElement;$('spTitle').textContent='Post '+x.name+' to Discord';$('spText').textContent=x.title.replace(/\*\*/g,'')+'\n\n'+x.text.replace(/\\([_~`|*])/g,'$1').replace(/\*\*/g,'');$('spPing').checked=false;$('spCancel').textContent='Cancel';$('spSend').disabled=true;$('spInfo').textContent='';say('');box.hidden=false;$('spClose').focus();
  try{
   const s=await rpc('storm_posts');if(now!==x)return;const last=s.last?.[x.storm+':'+x.day+':'+x.team];
   $('spInfo').textContent=(last?'Posted before on '+new Date(last).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+'. A new post does not replace the old one. ':'')+(x.draft?'These teams are not shown to members on the website yet. ':'');
   const why=!s.on?'Discord posts are turned off in Settings.':!s.ready?'The Strategy channel is not connected yet.':[...x.text].length>4096?'The text is too long for Discord: '+[...x.text].length+' of at most 4096 characters.':'';if(why)say(why,true);else $('spSend').disabled=false;
  }catch(e){if(now===x)say('Could not reach the Discord connection: '+e.message,true)}
 };
})();
const desertPage=stormPage({p:'ds',page:'desert-storm',name:'Desert Storm',day:4,kind:t=>'desert_'+t,paused:()=>false,plan:true,game:'desert_storm_game',left:'desert_storm_skip_history',
 data:()=>desertStormData,set:x=>{desertStormData=x},team:()=>desertStormTeam,pick:t=>{desertStormTeam=t},save:()=>saveDesertStorm()});
// Canyon Storm is paused in the game (1 Jan 2027). When it is back: add game, and plan once its squads are known.
const canyonPage=stormPage({p:'cs',page:'canyon-storm',name:'Canyon Storm',day:3,kind:()=>'canyon',paused:()=>CANYON_STORM_PAUSED,plan:false,game:null,left:'canyon_storm_skip_history',pictures:t=>openCanyonPictures(t),
 data:()=>canyonStormData,set:x=>{canyonStormData=x},team:()=>canyonStormTeam,pick:t=>{canyonStormTeam=t},save:()=>saveCanyonStorm()});
function renderDesertStorm(){desertPage.render()}
function renderCanyonStorm(){canyonPage.render()}
{const load=loadDesertStorm;loadDesertStorm=function(){desertPage.loadGame(true);return load.apply(this,arguments)}}
navItems.forEach(n=>n.onclick=()=>showPage(n.dataset.page));
