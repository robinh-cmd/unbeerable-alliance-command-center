// Versus tabs, Discord posts in Settings, last week on the dashboard, and pictures to share. Loaded last.
(function setupExtras(){
 const $=id=>document.getElementById(id);

 // --- Versus: one part at a time ------------------------------------------------
 const vs=$('vs');
 $('versusTabs').onclick=e=>{const t=e.target.closest('[data-vs-tab]');if(!t)return;vs.dataset.tab=t.dataset.vsTab;$('versusTabs').querySelectorAll('button').forEach(b=>{b.classList.toggle('active',b===t);b.setAttribute('aria-pressed',b===t)})};

 // small menus close with Escape, a press outside, or after a choice
 const menus=[...document.querySelectorAll('.more-menu')];
 document.addEventListener('click',e=>{for(const m of menus)if(m.open&&(!m.contains(e.target)||e.target.closest('.more-menu>div button')))m.open=false});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')for(const m of menus)if(m.open){m.open=false;m.querySelector('summary').focus()}});
 // a start number in the closed menu must not be a surprise when the week is made
 const start=$('trainStartNumber'),label=()=>{$('trainMoreLabel').textContent=start.value?'More · starts at #'+start.value:'More'};start.addEventListener('input',label);$('generateTrainWeekBtn').addEventListener('click',()=>setTimeout(label));$('undoTrainWeekBtn').addEventListener('click',()=>setTimeout(label,3000));

 // --- Discord posts (Settings) ---------------------------------------------------------------
 const POSTS={
  daily:{title:'Today’s schedule',text:'Today’s events, the reminders, push or save and the shiny servers.',tpl:'daily_discord',when:p=>'Every day at '+cet(p.time_utc)},
  reminders:{title:'Event reminders',text:'A short message before an event starts.',when:p=>p.minutes+' minutes before each event with the Discord box ticked'},
  train:{title:'Train list for next week',text:'All days with drivers and VIPs.',tpl:'train_discord',when:()=>'About 30 minutes after you generate next week, and again if the names change'},
  storm:{title:'Desert Storm strategy',text:'The battle plan of each team, in the Strategy channel.',tpl:'ds_discord',who:'No one is tagged',when:p=>p.hours+' hours before Team A and before Team B, when the teams are ready'}};
 const cet=t=>{const [h,m]=String(t).split(':').map(Number);return String((h+1)%24).padStart(2,'0')+':'+String(m).padStart(2,'0')+' CET'};
 const stamp=s=>s?new Date(Date.parse(s)+36e5).toLocaleString('en-GB',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' CET':'';
 let posts=null,postsError='',postBusy=false;
 function nextReminder(){const now=Date.now(),min=posts?.reminders?.minutes||30;for(let n=0;n<14;n++){const d=allianceNow();d.setDate(d.getDate()+n);const e=eventsForDate(d).filter(x=>x.remind&&Date.UTC(d.getFullYear(),d.getMonth(),d.getDate(),+x.time.slice(0,2)-1,+x.time.slice(3))-min*6e4>now)[0];if(e)return 'Next: '+eventTitle(e)+', '+(n===0?'today':n===1?'tomorrow':['Sunday',...DAYS][d.getDay()]+' '+d.getDate()+' '+MONTHS[d.getMonth()])+' at '+e.time+' CET'}return 'No events with the box ticked in the next two weeks'}
 const sw=(key,on,name)=>'<button type="button" class="switch" role="switch" aria-checked="'+on+'" aria-label="'+esc(name)+'" data-post="'+key+'"'+(postBusy?' disabled':'')+'><i></i><span>'+(on?'On':'Off')+'</span></button>';
 function drawPosts(){
  const box=$('discordPosts'),focus=document.activeElement?.dataset?.post;const on=posts?Object.keys(POSTS).filter(k=>posts[k]?.on).length:0;$('discordPill').textContent=!posts?(postsError?'Not available':'Loading…'):posts.enabled?on+' of '+Object.keys(POSTS).length+' on':'All paused';
  if(!posts){box.innerHTML='<div class="train-empty">'+(postsError?'The Discord posts could not be loaded. '+esc(postsError):'Loading the Discord posts…')+'</div>';return}
  box.innerHTML='<div class="post-all'+(posts.enabled?'':' off')+'"><div><strong>All Discord posts</strong><p>'+(posts.enabled?'Turn this off to pause everything below.':'Everything is paused. Nothing is posted until you turn this on again.')+'</p></div>'+sw('all',posts.enabled,'All Discord posts')+'</div><div class="post-grid">'+Object.entries(POSTS).filter(([k])=>posts[k]).map(([k,t])=>{const p=posts[k];return '<article class="post-card'+(p.on&&posts.enabled?'':' off')+'"><div class="post-head"><h3>'+t.title+'</h3>'+sw(k,p.on,t.title)+'</div><p>'+t.text+'</p><dl><dt>When</dt><dd>'+esc(t.when(p))+'</dd><dt>Who</dt><dd>'+esc(t.who||posts.ping||'No one is tagged')+'</dd><dt>Last sent</dt><dd>'+(stamp(p.last)||'Not yet')+'</dd></dl>'+(k==='reminders'?'<p class="post-next">'+esc(nextReminder())+'</p>':'')+(t.tpl?'<button type="button" class="secondary" data-post-text="'+t.tpl+'">Change the text</button>':'<button type="button" class="secondary" data-post-go="todays-schedule">Choose the events</button>')+'</article>'}).join('')+'</div>';
  if(focus)box.querySelector('[data-post="'+focus+'"]')?.focus();
 }
 async function loadPosts(){if(!cloudReady||!isEditor||postBusy)return;try{const p=await api('/rest/v1/rpc/discord_posts',{method:'POST',body:'{}'});if(postBusy)return;if(!p?.daily)throw Error('Try again in a moment.');posts=p;postsError=''}catch(e){console.warn('Discord posts failed to load',e);if(!posts)postsError=/discord_posts/.test(e.message)?'The database needs an update first.':e.message}drawPosts()}
 const say=(t,bad)=>{$('discordMsg').innerHTML=t?'<p class="'+(bad?'bad':'good')+'">'+esc(t)+'</p>':''};
 $('discordPosts').addEventListener('click',async e=>{
  const go=e.target.closest('[data-post-go]'),text=e.target.closest('[data-post-text]'),b=e.target.closest('[data-post]');
  if(go)return showPage(go.dataset.postGo);
  if(text){if($('tplBody').hidden)$('tplToggle').click();document.querySelector('[data-tpl="'+text.dataset.postText+'"]').click();$('templatePanel').scrollIntoView({block:'start'});return}
  if(!b||postBusy)return;const key=b.dataset.post,on=b.getAttribute('aria-checked')!=='true',name=key==='all'?'All Discord posts':POSTS[key].title;
  postBusy=true;say('');drawPosts();
  try{const p=await api('/rest/v1/rpc/set_discord_post',{method:'POST',body:JSON.stringify({p_key:key,p_on:on})});posts=p;say(!on?name+': off for everyone.':name+': on. '+(key==='storm'?'If a battle starts within '+p.storm.hours+' hours and its team is not posted yet, that goes out in the next minutes':'Nothing is sent right now')+(p.skipped?.length?'. '+p.skipped.map(x=>x==='daily'?'Today’s schedule starts tomorrow':'Next week’s train list is already made, so it is not posted by itself').join('. '):'')+'.')}
  catch(err){say('Not saved: '+err.message,true)}
  postBusy=false;drawPosts();
 });
 const show=showPage;showPage=function(id){const r=show.apply(this,arguments);if($('settings').classList.contains('active')){say('');drawPosts();loadPosts()}if(id==='dashboard')loadLastWeek();return r};
 navItems.forEach(n=>n.onclick=()=>showPage(n.dataset.page));
 setInterval(()=>{if(!document.hidden&&$('settings').classList.contains('active'))loadPosts()},30000);

 // --- Last week (Monday to Sunday, CET) --------------------------------------------
 let weekAt=0,weekFor='';
 async function loadLastWeek(){
  const mon=mondayOf(-1),sun=new Date(mon);sun.setDate(sun.getDate()+6);const key=dayKey(mon);if(!cloudReady||(Date.now()-weekAt<6e5&&weekFor===key+isEditor))return;weekAt=Date.now();weekFor=key+isEditor;
  const from=Date.UTC(mon.getFullYear(),mon.getMonth(),mon.getDate())-36e5,to=from+7*864e5,tiles=[];
  const tile=(name,value,info,cls='')=>tiles.push('<div class="lw-tile"><span>'+name+'</span><strong class="'+cls+'">'+value+'</strong><small>'+info+'</small></div>');
  try{
   const q=s=>'/rest/v1/roster_growth_history?select=recorded_at,member_count,total_thp,total_kills&order=recorded_at.desc&limit=1&recorded_at=lt.'+new Date(s).toISOString(),[a,b]=(await Promise.all([api(q(from)),api(q(to))])).map(x=>x?.[0]);
   // the first count ever can be inside the week: compare with that one then
   const first=a||(await api('/rest/v1/roster_growth_history?select=recorded_at,member_count,total_thp,total_kills&order=recorded_at.asc&limit=1'))?.[0];
   if(first&&b&&Date.parse(b.recorded_at)>=from&&Date.parse(b.recorded_at)>Date.parse(first.recorded_at)){
    const d=k=>Number(b[k]||0)-Number(first[k]||0),n=d('member_count');
    tile('Total power',signedCompact(d('total_thp')),'now '+compactTHP(Number(b.total_thp)),growthClass(d('total_thp')));
    tile('Kills',signedCompact(d('total_kills')),'now '+compactTHP(Number(b.total_kills)),growthClass(d('total_kills')));
    tile('Members',(n>0?'+':n<0?'−':'')+Math.abs(n),b.member_count+' at the end of the week',growthClass(n));
   }
  }catch(e){console.warn('Last week: growth failed',e)}
  try{
   const k1=key,k2=dayKey(sun),r=(await api('/rest/v1/contest_rounds?select=id,name,start_date,end_date&start_date=lte.'+k2+'&end_date=gte.'+k1+'&order=start_date.desc&limit=1'))?.[0];
   if(r){const s=await api('/rest/v1/rpc/contest_standings',{method:'POST',body:JSON.stringify({p_round:r.id})}),out=s.filter(p=>p.status==='out'&&p.out_day>=k1&&p.out_day<=k2).length;if(s.length)tile('Giveaway VS Contest',out+' out',s.filter(p=>p.status!=='out').length+' still in')}
  }catch(e){console.warn('Last week: contest failed',e)}
  {const i=versusData.teams.findIndex(t=>(t.name||'').trim().toUpperCase()==='8EER');let w=0;if(i>=0)for(let x=1;x<=VERSUS_WEEKS&&resultFor(i,x);x++)w=x;if(w){const p=versusPairings(w).find(p=>p.a===i||p.b===i),won=resultFor(i,w)==='W';tile('Latest VS result',won?'Won':'Lost','week '+w+(p?' against '+esc(versusData.teams[p.a===i?p.b:p.a].name):''),won?'up':'down')}}
  $('lastWeekDates').textContent=shortDay(key)+' – '+shortDay(key,6);$('lastWeekTiles').innerHTML=tiles.join('');$('lastWeek').hidden=!tiles.length;
 }
 const growth=loadRosterGrowth;loadRosterGrowth=function(){loadLastWeek();if(!posts&&$('settings').classList.contains('active'))loadPosts();return growth.apply(this,arguments)};
 const role=applyRole;applyRole=function(){const r=role.apply(this,arguments);loadLastWeek();if($('settings').classList.contains('active'))loadPosts();return r};
 let tileFresh=false;const versus=renderVersus;renderVersus=function(){const r=versus.apply(this,arguments);weekAt=0;if(versusCloudLoaded&&!tileFresh){tileFresh=true;loadLastWeek()}return r};

 // --- Pictures to share: drawn here in the browser, nothing is uploaded -------------
 const box=document.createElement('div');box.className='modal-backdrop';box.id='imageModal';box.hidden=true;
 box.innerHTML='<div class="modal image-modal" role="dialog" aria-modal="true" aria-labelledby="imageTitle"><div class="modal-head"><h3 id="imageTitle">Picture</h3><button type="button" class="modal-close" id="imageClose" aria-label="Close">×</button></div><div class="image-view" tabindex="0"><img id="imageView" alt=""></div><div class="tpl-check" id="imageMsg" role="status"></div><div class="modal-actions"><button type="button" class="secondary" id="imageShare" hidden>Share</button><button type="button" class="secondary" id="imageCopy">Copy image</button><a class="primary" id="imageSave">Save image</a></div></div>';document.body.appendChild(box);
 let blob=null,url='',back=null;
 const info=(t,bad)=>{$('imageMsg').innerHTML=t?'<p class="'+(bad?'bad':'good')+'">'+esc(t)+'</p>':''};
 function closeImage(){if(box.hidden)return;box.hidden=true;URL.revokeObjectURL(url);url='';blob=null;back?.focus?.()}
 $('imageClose').onclick=closeImage;box.addEventListener('click',e=>{if(e.target===box)closeImage()});document.addEventListener('keydown',e=>{if(e.key==='Escape')closeImage()});
 $('imageCopy').onclick=async()=>{try{await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);info('Copied. Paste it in Discord.')}catch{info('This browser can’t copy pictures. Use Save image, or press and hold the picture.',true)}};
 $('imageShare').onclick=async()=>{try{await navigator.share({files:[new File([blob],$('imageSave').download,{type:'image/png'})]})}catch(e){if(e.name!=='AbortError')info('Sharing did not work. Use Save image.',true)}};
 // columns: [[{head,rows:[{left,main,right,mainTag,rightTag}]}], …]; every block is a box
 async function picture({title,sub,file,columns}){
  const W=1200,P=48,G=24,S=2,F='Inter, "Segoe UI", Roboto, Arial, sans-serif',HEAD=150,bh=b=>64+b.rows.length*b.rowH+14,cw=(W-P*2-G*(columns.length-1))/columns.length,H=HEAD+Math.max(...columns.map(c=>c.reduce((n,b)=>n+bh(b)+G,0)))+P-G+30;
  const c=document.createElement('canvas');c.width=W*S;c.height=H*S;const x=c.getContext('2d');x.scale(S,S);await document.fonts?.ready;
  const text=(t,px,py,size,color,weight=600,align='left',max=0)=>{x.font=weight+' '+size+'px '+F;x.fillStyle=color;x.textAlign=align;t=String(t);if(max&&x.measureText(t).width>max){const g=[...t];while(g.length>1&&x.measureText(g.join('')+'…').width>max)g.pop();t=g.join('')+'…'}x.fillText(t,px,py)};
  const round=(px,py,w,h,r,color)=>{x.beginPath();x.roundRect(px,py,w,h,r);x.fillStyle=color;x.fill()};
  x.fillStyle='#080e1a';x.fillRect(0,0,W,H);const logo=document.querySelector('.brand-logo');let tx=P;if(logo?.complete&&logo.naturalWidth){x.save();x.beginPath();x.roundRect(P,38,80,80,16);x.clip();x.drawImage(logo,P,38,80,80);x.restore();tx=P+104}
  text(title,tx,76,38,'#ffffff',800,'left',W-tx-P);text(sub,tx,110,22,'#b8a6ff',600,'left',W-tx-P);
  columns.forEach((col,i)=>{let y=HEAD;const px=P+i*(cw+G);for(const b of col){const h=bh(b);round(px,y,cw,h,16,'#101a2c');text(b.head,px+22,y+41,23,'#ffffff',700,'left',cw-44);
   b.rows.forEach((r,n)=>{const ry=y+64+n*b.rowH,mid=ry+b.rowH/2+8;if(n%2===0)round(px+10,ry,cw-20,b.rowH,10,'#13203a');const lw=r.leftW||56;text(r.left,px+24,mid,20,'#b8a6ff',700);
    if(r.mainTag){const half=(cw-24-lw-24)/2;text(r.main,px+24+lw,ry+b.rowH/2,22,'#ffffff',700,'left',half-14);text(r.mainTag,px+24+lw,ry+b.rowH/2+22,15,'#9fb0c9',500);text(r.right,px+24+lw+half,ry+b.rowH/2,22,'#ffffff',700,'left',half-8);text(r.rightTag,px+24+lw+half,ry+b.rowH/2+22,15,'#9fb0c9',500)}
    else{text(r.main,px+24+lw,mid,22,r.main==='—'?'#6f8099':'#ffffff',600,'left',cw-lw-170);if(r.right)text(r.right,px+cw-24,mid,20,'#9fb0c9',600,'right')}});y+=h+G}});
  text('8EER · UnBEERable · #681',P,H-24,16,'#9fb0c9',500);
  blob=await new Promise(ok=>c.toBlob(ok,'image/png'));if(!blob)throw Error('The picture could not be made.');
  back=document.activeElement;URL.revokeObjectURL(url);url=URL.createObjectURL(blob);$('imageTitle').textContent=title;$('imageView').src=url;$('imageView').alt=title+', '+sub;$('imageSave').href=url;$('imageSave').download=file;info('');
  let can=false;try{can=!!navigator.canShare?.({files:[new File([blob],file,{type:'image/png'})]})}catch{}$('imageShare').hidden=!can;box.hidden=false;$('imageClose').focus();
 }
 const make=fn=>async()=>{try{await fn()}catch(e){alert('Could not make the picture: '+e.message)}};
 $('trainImageBtn').onclick=make(()=>{
  const week=trainWeekTab==='now'?currentWeekStart():comingWeekStart(),rows=trainHistory.filter(r=>r.week_start===week);if(!rows.length)throw Error('There are no trains in this week.');const n=trainsInWeek(rows);
  const days=DAYS.map((day,i)=>({head:day+' '+shortDay(week,i),rowH:66,rows:Array.from({length:n},(_,k)=>({left:n>1?trainTime(i,k+1,week):'🚂',leftW:n>1?76:50,main:trainRow(rows,'conductor',i,k+1)?.member_name||'—',mainTag:'Driver',right:trainRow(rows,'vip',i,k+1)?.member_name||'—',rightTag:'VIP'}))}));
  return picture({title:'Alliance trains',sub:shortDay(week)+' – '+shortDay(week,6)+' · times in CET',file:'8EER trains '+week+'.png',columns:[days.slice(0,4),days.slice(4)]});
 });
 function team(name,data,side,file){
  const t=data[side],thp=n=>{const m=activeMembers().find(x=>x.name===n);return m&&Number(m.power)?compactTHP(Number(m.power)):''};if(![...t.starters,...t.subs].some(Boolean))throw Error('The team is empty.');
  const row=(n,i)=>({left:'#'+(i+1),main:n||'—',right:n?thp(n):''});
  return picture({title:name+' · Team '+side.toUpperCase(),sub:t.starters.filter(Boolean).length+' starters · '+t.subs.filter(Boolean).length+' substitutes',file:'8EER '+file+' team '+side.toUpperCase()+'.png',columns:[[{head:'Starters',rowH:42,rows:t.starters.map(row)}],[{head:'Substitutes',rowH:42,rows:t.subs.map(row)}]]});
 }
 window.stormImage=(name,data,side)=>make(()=>team(name,data,side,name))();
 renderVersus();renderTrainWeek();
})();
