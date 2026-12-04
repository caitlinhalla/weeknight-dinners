// The whole page's behaviour. Kept out of index.html so the Content-Security-Policy can forbid inline scripts.
{
const C=window.APP||{};
const READY=!!(C.apiUrl&&C.authDomain&&C.clientId);
const KEY='fourdinners.v1',AUTH_KEY='wd.auth',PENDING='wd.pending',NUDGE='wd.nudges',SYNCED='wd.synced';
const AVOID=['Gluten','Dairy','Eggs','Peanuts','Tree nuts','Shellfish','Fish','Soy','Sesame','Pork','Red meat'];
const LEAN=['No preference','Paleo-leaning','Vegetarian','Pescatarian','Low-carb','Mediterranean','Kosher','Halal'];
const EQUIP=['Instant Pot','Air fryer','Slow cooker','Cast iron','Dutch oven','Sheet pan','Grill','Rice cooker'];
const SERVE=['Plain kids\' plates set aside','Sauce on the side','Build-your-own (bowls, tacos)','Keep it all mild','Toddler-safe cuts'];
const INSPO=['Mary\'s Whole Life','Nom Nom Paleo','Half Baked Harvest','Budget Bytes','Pinch of Yum','Minimalist Baker','Smitten Kitchen','Love & Lemons','Skinnytaste','Once Upon a Chef'];
const DAYS=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const TONES=[['#e9c46a','#b5654a'],['#b9c7a5','#6f7f60'],['#e7b7a3','#a65a40'],['#d8c3a5','#8a6b4e'],['#c9b3c1','#6b4e5e'],['#a9c2c4','#4f7275']];
const TRIAL=C.trialDays||14,PRICE=C.priceLabel||'a small monthly fee';
const h=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const $=id=>document.getElementById(id);
const rid=()=>Math.random().toString(36).slice(2,10);
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const hash=s=>{let x=7;for(const c of String(s))x=(x*31+c.charCodeAt(0))>>>0;return x};
const hourLabel=hr=>new Date(2000,0,1,hr).toLocaleTimeString(undefined,{hour:'numeric'});

/* ---------- example week ---------- */
const EX=[
 ['Pineapple chicken rice bowls',35,25,'Plain chicken, broccoli, pineapple and rice, plated before the glaze.',['Mix the glaze in the morning.','Cook the rice up to a day ahead.'],['1½ lb ground chicken','1 can pineapple chunks','3 cups frozen broccoli','1½ cups rice*','¼ cup coconut aminos'],['Cook the rice. Drain the pineapple, keeping ½ cup of the juice.','Whisk ¼ cup coconut aminos, the juice and 2 tsp cornstarch.','Brown 1½ lb ground chicken with ½ tsp salt, 7–8 minutes.','Kids\' plates: set aside plain chicken with broccoli, pineapple and rice.','Add the pineapple and glaze and simmer 2–3 minutes.']],
 ['Lamb kofta with cucumber salad',30,20,'Plain meatballs, cucumber and rice.',['Roll the meatballs the night before.'],['1 lb ground lamb','½ lb ground beef','1 egg','¼ cup parsley','1 cucumber','1 cup cherry tomatoes*'],['Mix the meat, egg, grated onion, parsley, 1 tsp cumin and 1 tsp salt. Roll 20 balls.','Air fry at 400°F for 12–14 minutes, to 160°F inside.','Dice the cucumber; set some plain aside for the kids. Toss the rest with tomatoes and olive oil.']],
 ['Creamy tomato basil chicken',30,25,'Plain seared chicken and rice, before it goes into the sauce.',['Cube the chicken at lunch.'],['1½ lb chicken breast','1 jar tomato basil soup','½ cup parmesan','1 cup cherry tomatoes'],['Sear the cubed chicken with ½ tsp salt, 6–8 minutes.','Kids\' plates: set plain chicken aside with rice.','Soften ½ onion with 2 garlic cloves and the tomatoes, add the soup and simmer 5 minutes.','Return the chicken and stir in the parmesan.']],
 ['Beef & black bean quesadillas',30,30,'Cheese and plain beef quesadillas, made before the spices go in.',['Cook the filling a day ahead.'],['1 lb ground beef','1 can black beans','8 tortillas','2 cups shredded cheese','1 avocado*'],['Brown the beef with ¼ tsp salt and drain.','Kids\' filling: set aside a third of the plain beef.','Add onion, beans, 1 tsp chili powder and 1 tsp cumin to the rest.','Fill the tortillas and crisp 2–3 minutes a side.']]];
const example=()=>({example:true,recipes:EX.map(([title,totalMin,handsOnMin,serving,prepAhead,ing,steps])=>({id:rid(),made:false,checked:[],title,totalMin,handsOnMin,serving,check:'',prepAhead,steps,serves:'2 adults, 2 kids',ingredients:ing.map(x=>({item:x.replace('*',''),name:x.replace(/^[\d½¼¾\/ ]+(lb|cups?|can|jar|tbsp|tsp)?\s*/,'').replace('*',''),need:x.endsWith('*')}))}))});

/* ---------- state ---------- */
const DEFP={adults:2,kids:'',avoid:[],avoidOther:'',lean:['No preference'],equip:[],handsOn:'30',serve:['Plain kids\' plates set aside'],inspiration:[],loves:'',dinners:4};
let S={profile:{...DEFP},week:example(),box:[],pantryItems:[],onboarded:false,at:0};
function fix(){S.profile={...DEFP,...S.profile};for(const k of ['avoid','lean','equip','serve','inspiration'])if(!Array.isArray(S.profile[k]))S.profile[k]=[];
 if(!Array.isArray(S.pantryItems))S.pantryItems=String(S.pantry||'').split(/[,\n]/).map(x=>x.trim()).filter(Boolean);
 S.box=S.box||[];if(!S.week)S.week=example()}
try{const l=JSON.parse(localStorage.getItem(KEY)||'null');if(l&&typeof l==='object')S=l}catch(e){}
fix();
let open=null,me=null,rem=null,busy=false,installEvt=null;
const week=()=>S.week?.recipes||[];

/* ---------- account ---------- */
let auth=null;try{auth=JSON.parse(localStorage.getItem(AUTH_KEY)||'null')}catch(e){}
const b64url=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const rnd=n=>b64url(crypto.getRandomValues(new Uint8Array(n)));
async function signIn(){if(!READY){toast('Sign-in isn\'t connected yet.');return}const v=rnd(48),st=rnd(16);
 try{sessionStorage.setItem('wd.pkce',JSON.stringify({v,st}))}catch(e){}
 const ch=b64url(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)));
 location.href='https://'+C.authDomain+'/oauth2/authorize?'+new URLSearchParams({response_type:'code',client_id:C.clientId,redirect_uri:C.redirectUri,scope:'openid email profile',code_challenge_method:'S256',code_challenge:ch,state:st})}
async function tokens(params){const r=await fetch('https://'+C.authDomain+'/oauth2/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:C.clientId,...params})});
 if(!r.ok)throw Object.assign(new Error('token'),{status:r.status});const j=await r.json();
 auth={id:j.id_token,refresh:j.refresh_token||auth?.refresh,exp:Date.now()+(j.expires_in-60)*1000};try{localStorage.setItem(AUTH_KEY,JSON.stringify(auth))}catch(e){}}
async function finishSignIn(){const u=new URL(location.href),code=u.searchParams.get('code'),st=u.searchParams.get('state');if(!code)return;
 let p=null;try{p=JSON.parse(sessionStorage.getItem('wd.pkce')||'null');sessionStorage.removeItem('wd.pkce')}catch(e){}
 history.replaceState(null,'',u.pathname+u.hash);if(p&&p.st===st)await tokens({grant_type:'authorization_code',code,redirect_uri:C.redirectUri,code_verifier:p.v}).catch(()=>{})}
function forget(){auth=null;me=null;rem=null;try{localStorage.removeItem(AUTH_KEY);localStorage.removeItem(SYNCED)}catch(e){}}
function signOut(){forget();location.href='https://'+C.authDomain+'/logout?'+new URLSearchParams({client_id:C.clientId,logout_uri:C.redirectUri})}
async function idToken(){if(!auth)return null;if(Date.now()<auth.exp)return auth.id;
 try{await tokens({grant_type:'refresh_token',refresh_token:auth.refresh});return auth.id}
 catch(e){if(e.status===400||e.status===401){forget();renderAll()}return null}} // offline: stay signed in
async function api(method,path,body){const t=await idToken();if(!t)throw auth?{message:'Can\'t reach the server. Check your connection.'}:{status:401};
 const r=await fetch(C.apiUrl+path,{method,headers:{authorization:'Bearer '+t,...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
 const j=await r.json().catch(()=>({}));if(r.status===401){forget();renderAll()}if(!r.ok)throw{status:r.status,...j};return j}
async function loadMe(){try{me=await api('GET','/me')}catch(e){me=null}renderAccount()}
async function loadRem(){try{rem=await api('GET','/reminders')}catch(e){rem=null}renderNudges()}

/* ---------- storage ---------- */
let t=null;
function save(){S.at=Date.now();try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){}if(auth){clearTimeout(t);t=setTimeout(push,1500)}}
async function push(){try{await api('PUT','/state',{state:S})}catch(e){}}
/* First sync on this device: the account's saved copy wins (so a few taps before signing in can't
   overwrite weeks of data), with this device's pantry items and recipe box added in. After that,
   the newer copy wins. */
async function pull(){try{const r=await api('GET','/state');const x=r.state;let first=true;try{first=localStorage.getItem(SYNCED)!=='1'}catch(e){}
 if(x&&x.week&&first){const mine=S;S=x;fix();
  for(const p of mine.pantryItems||[])if(!S.pantryItems.some(y=>y.toLowerCase()===p.toLowerCase()))S.pantryItems.push(p);
  for(const b of mine.box||[])if(!S.box.some(y=>y.title===b.title))S.box.push(b);S.box=S.box.slice(0,60);
  if(S.week.example&&mine.week&&!mine.week.example)S.week=mine.week;
  S.onboarded=S.onboarded||mine.onboarded;save();renderAll()}
 else if(x&&x.week&&(x.at||0)>(S.at||0)){S=x;fix();try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){}renderAll()}
 else if(!S.week?.example||S.pantryItems.length)push();
 try{localStorage.setItem(SYNCED,'1')}catch(e){}}catch(e){}}

/* ---------- plate picture ---------- */
function plate(title,i){const x=hash(title),[a,b]=TONES[(i??x)%TONES.length],rot=x%360,G='#7d8f63',g2='#a7b98a';
 let leaves='';for(let k=0;k<5;k++){const an=(rot+k*72)*Math.PI/180,lx=80+Math.cos(an)*(14+(x>>k)%6),ly=50+Math.sin(an)*(12+(x>>(k+2))%5);leaves+='<ellipse cx="'+lx.toFixed(1)+'" cy="'+ly.toFixed(1)+'" rx="3.4" ry="1.6" fill="'+(k%2?G:g2)+'" transform="rotate('+((rot+k*47)%180)+' '+lx.toFixed(1)+' '+ly.toFixed(1)+')"/>'}
 const mx=72+(x%9),my=46+(x>>3)%7;
 return '<span class="plate" aria-hidden="true"><svg viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice"><rect width="160" height="100" fill="'+a+'" opacity=".3"/><ellipse cx="83" cy="55" rx="41" ry="39" fill="#000" opacity=".07"/><circle cx="80" cy="50" r="40" fill="#fbf9f5"/><circle cx="80" cy="50" r="31.5" fill="none" stroke="#e8e2d8" stroke-width=".8"/>'+
 '<g transform="translate(80 50) scale(1.32) translate(-80 -50)"><path d="M62 52c0-11 9-18 19-18s17 6 18 15-6 17-18 17-19-4-19-14z" fill="'+a+'" opacity=".55"/>'+
 '<path d="M'+mx+' '+my+'c4-6 14-7 18-1s1 13-7 14-15-6-11-13z" fill="'+b+'"/>'+
 '<path d="M'+(mx-4)+' '+(my+12)+'c3-3 8-2 9 1s-2 6-6 6-5-4-3-7z" fill="'+b+'" opacity=".8"/>'+leaves+'</g></svg></span>'}

/* ---------- render ---------- */
const srv=r=>r.serving||r.kidsPlate||'';
function renderHero(){const r=week().find(x=>!x.made),signed=!!auth&&S.onboarded,el=$('tonight');
 $('hero').classList.toggle('solo',signed);$('pitch').hidden=signed;
 if(!week().length||!r){el.innerHTML='<div><p class="kicker">Tonight</p><h2>'+(week().length?'All made this week':'Nothing planned yet')+'</h2><p class="meta">'+(week().length?'Nicely done. Plan the next few whenever you\'re ready.':'Add what you have and plan your dinners.')+'</p><a class="btn filled" href="#plan">Plan dinners</a></div>';return}
 el.innerHTML=plate(r.title,week().indexOf(r))+'<div><p class="kicker">'+(S.week.example?'Tonight, for example':'Tonight')+'</p><h2>'+h(r.title)+'</h2><p class="meta">'+h(r.totalMin)+' minutes · '+h(r.handsOnMin)+' hands-on</p>'+(srv(r)?'<p>'+h(srv(r))+'</p>':'')+'<div class="row"><button class="btn filled" data-open="'+h(r.id)+'">Open recipe</button><button class="btn outline" data-made="'+h(r.id)+'">We made it</button></div></div>'}
function renderWeek(){const w=week(),n=w.filter(r=>r.made).length;
 $('progress').innerHTML=w.length?w.map(r=>'<i class="'+(r.made?'on':'')+'"></i>').join('')+'<span>'+n+' of '+w.length+' made</span>':'';
 $('exnote').innerHTML=S.week?.example?'<div class="example">An example week. Your own dinners appear here once you plan.</div>':'';
 $('cards').innerHTML=w.map((r,i)=>'<button class="card'+(r.made?' made':'')+(open===r.id?' sel':'')+'" data-open="'+h(r.id)+'" aria-expanded="'+(open===r.id)+'">'+plate(r.title,i)+(r.made?'<span class="badge">Made</span>':'')+'<h3>'+h(r.title)+'</h3><span class="meta">'+h(r.totalMin)+' min · '+h(r.handsOnMin)+' hands-on</span>'+(srv(r)?'<span class="srv">'+h(srv(r))+'</span>':'')+'</button>').join('');
 renderDetail()}
function renderDetail(){const r=week().find(x=>x.id===open),el=$('detail');if(!r){el.innerHTML='';return}
 el.innerHTML='<article class="detail"><div><h3>'+h(r.title)+'</h3><p class="meta">'+h(r.totalMin)+' minutes · '+h(r.handsOnMin)+' hands-on'+(r.serves?' · '+h(r.serves):'')+'</p>'+
 (srv(r)?'<div class="callout"><strong>Serving.</strong> '+h(srv(r))+'</div>':'')+(r.check?'<div class="check">'+h(r.check)+'</div>':'')+
 '<h4>Ingredients</h4><ul class="ing">'+(r.ingredients||[]).map((g,i)=>'<li><input type="checkbox" id="g'+i+'" data-chk="'+i+'"'+((r.checked||[]).includes(i)?' checked':'')+'><label for="g'+i+'">'+h(g.item)+'</label>'+(g.need?'<span class="buy">To buy</span>':'')+'</li>').join('')+'</ul>'+
 '<div class="row" style="margin-top:24px"><button class="btn '+(r.made?'outline':'filled')+'" data-made="'+h(r.id)+'">'+(r.made?'Not made yet':'We made it')+'</button><button class="btn text" data-swap="'+h(r.id)+'">Swap this one</button></div><div class="status" id="swapstatus"></div></div>'+
 '<div>'+((r.prepAhead||[]).length?'<h4 style="margin-top:0">Prep ahead</h4><ul class="prep">'+r.prepAhead.map(p=>'<li>'+h(p)+'</li>').join('')+'</ul>':'')+
 '<h4'+((r.prepAhead||[]).length?'':' style="margin-top:0"')+'>Method</h4><ol class="steps">'+(r.steps||[]).map(s=>'<li><span>'+h(s)+'</span></li>').join('')+'</ol></div></article>'}
function toBuy(){const m=new Map();week().filter(r=>!r.made).forEach(r=>(r.ingredients||[]).forEach(g=>{if(!g.need)return;const k=(g.name||g.item).toLowerCase()+'|'+(g.unit||'');const c=m.get(k);
 if(!c){m.set(k,{...g,for:[r.title],n:1});return}c.for.push(r.title);c.n++;if(c.quantity&&g.quantity)c.quantity+=g.quantity}));
 return [...m.values()].map(g=>({...g,item:g.n>1&&g.quantity&&g.name?(Math.round(g.quantity*100)/100+' '+(g.unit&&g.unit!=='each'?g.unit+' ':'')+g.name):g.item,for:g.for.length>2?g.for.slice(0,-1).join(', ')+' and '+g.for.at(-1):g.for.join(' and ')}))}
function amazonUrl(name){const d=C.amazonDomain||'amazon.ca';return 'https://www.'+d+'/s?'+new URLSearchParams({k:name,i:'grocery',...(C.amazonTag?{tag:C.amazonTag}:{})})}
function renderShop(){const items=toBuy();$('shopsec').hidden=!items.length;
 $('shop').innerHTML=items.map(g=>'<li><span>'+h(g.item)+'<small>For '+h(g.for)+'</small></span><a href="'+h(amazonUrl(g.name||g.item))+'" target="_blank" rel="noopener">Find on Amazon</a></li>').join('');
 $('order').innerHTML=(C.instacart?'<button class="btn filled" data-act="instacart">Shop this list on Instacart</button>':'')+'<button class="btn outline" data-act="copy">Copy list</button>'}
function chips(id,list,key){$(id).innerHTML=list.map(v=>'<button type="button" class="chip" aria-pressed="'+S.profile[key].includes(v)+'" data-chip="'+key+'" data-v="'+h(v)+'">'+h(v)+'</button>').join('')}
function renderPantry(){const a=S.pantryItems;$('pantryList').innerHTML=a.map((x,i)=>'<button type="button" class="chip" data-rm="'+i+'" aria-label="Remove '+h(x)+'">'+h(x)+'</button>').join('');
 $('pantryCount').textContent=a.length?a.length+' item'+(a.length>1?'s':''):'Nothing added yet';$('pantryClear').hidden=!a.length;$('countOut').textContent=S.profile.dinners}
function renderPrefs(){const p=S.profile,bits=[...p.avoid.map(x=>'No '+x.toLowerCase()),...(p.avoidOther?['Avoid '+p.avoidOther]:[]),...p.lean.filter(x=>x!=='No preference'),...p.serve,...p.inspiration.map(x=>'Like '+x),p.handsOn+' min hands-on'];
 $('prefsSummary').innerHTML=bits.map(b=>'<span>'+h(b)+'</span>').join('')||'<span>No preferences yet</span>'}
function renderBox(){$('box').innerHTML=S.box.length?S.box.map((r,i)=>'<div class="boxi">'+plate(r.title)+'<div><strong>'+h(r.title)+'</strong><button class="btn text small" style="padding:0" data-add="'+h(r.id)+'">Add to this week</button></div></div>').join(''):'<p class="meta">Dinners you mark as made land here, ready for another week.</p>'}
function renderAccount(){
 $('acct').innerHTML=!READY?'':auth?'<span class="who">'+h(me?.email||'')+'</span><button class="btn text small" data-act="settings">Settings</button><button class="btn text small wide" data-act="out">Sign out</button>':'<button class="btn text small" data-act="in">Sign in</button><button class="btn tonal small" data-act="start">Start free</button>';
 let txt='',btn='';
 if(!READY)txt='Planning isn\'t connected yet.';
 else if(!auth){txt='Your first '+TRIAL+' days are free, then '+h(PRICE)+'.'}
 else if(me){const used=h(me.used)+' of '+h(me.limit)+' plans this week';
  if(me.plan==='subscribed'){txt='Member'+(me.cancelAtPeriodEnd&&me.periodEnd?', ends '+h(new Date(me.periodEnd).toLocaleDateString(undefined,{month:'short',day:'numeric'})):'')+' · '+used;btn='<button class="btn text small" data-act="manage">Manage billing</button>'}
  else if(me.plan==='trial'&&!me.trialStarted)txt='Your '+TRIAL+' free days start with your first plan.';
  else if(me.plan==='trial'){const d=Math.max(1,Math.ceil((me.trialEndsAt-Date.now())/864e5));txt='Free trial · '+d+' day'+(d>1?'s':'')+' left · '+used;btn='<button class="btn text small" data-act="sub">Subscribe</button>'}
  else{txt='Your free trial has ended. Keep planning for '+h(PRICE)+'.';btn='<button class="btn filled small" data-act="sub">Subscribe</button>'}}
 $('planinfo').innerHTML=txt?'<span>'+txt+'</span>'+btn:'';
 $('gen').disabled=busy||!READY||(me&&me.plan==='expired');
 $('savenote').textContent=auth?'Saved to your account.':'Saved on this device. Sign in to keep it everywhere.'}
function renderNudges(){
 const seen=(()=>{try{return JSON.parse(localStorage.getItem(NUDGE)||'{}')}catch(e){return {}}})();
 $('remindNudge').innerHTML=auth&&rem&&!rem.set&&!S.week.example&&!seen.remind?'<div class="nudge"><div><h3>A gentle nudge?</h3><p>We\'ll email you Sundays at 9 am to plan the week, and at 4 pm with tonight\'s dinner. Change the times or stop any time.</p></div><div class="row"><button class="btn filled" data-act="remindYes">Yes, remind me</button><button class="btn text" data-act="remindNo">Not now</button></div></div>':'';
 const standalone=matchMedia('(display-mode: standalone)').matches||navigator.standalone;
 const ios=/iphone|ipad|ipod/i.test(navigator.userAgent);
 $('installNudge').innerHTML=!standalone&&!seen.install&&(installEvt||ios)&&!S.week.example?'<div class="nudge" style="background:var(--sand)"><div><h3>Keep it on your home screen</h3><p>'+(installEvt?'Add Weeknight Dinners as an app, so tonight\'s dinner is one tap away.':'In Safari, tap Share, then Add to Home Screen, so tonight\'s dinner is one tap away.')+'</p></div><div class="row">'+(installEvt?'<button class="btn filled" data-act="install">Add to home screen</button>':'')+'<button class="btn text" data-act="installNo">Not now</button></div></div>':''}
function renderAll(){$('startBtn').textContent='Start your free '+(TRIAL===14?'two weeks':TRIAL===7?'week':TRIAL+' days');renderHero();renderWeek();renderShop();renderPantry();renderPrefs();renderBox();renderAccount();renderNudges()}

/* ---------- sheets: onboarding and settings ---------- */
let step=0,mode=null;
function openSheet(m,s=0){mode=m;step=s;$('sheet').hidden=false;document.body.style.overflow='hidden';drawSheet();if(matchMedia('(pointer:fine)').matches)setTimeout(()=>$('sheetBody').querySelector('.field,.chip')?.focus(),50);if(m==='settings'&&auth&&!rem)loadRem().then(()=>mode==='settings'&&drawSheet())}
function closeSheet(){$('sheet').hidden=true;document.body.style.overflow='';mode=null;renderAll()}
function chipHtml(list,key){return '<div class="chips">'+list.map(v=>'<button type="button" class="chip" aria-pressed="'+S.profile[key].includes(v)+'" data-chip="'+key+'" data-v="'+h(v)+'">'+h(v)+'</button>').join('')+'</div>'}
function pantryHtml(){return '<form class="addrow" id="obForm"><input class="field" id="obIn" placeholder="2 lb chicken thighs, rice, broccoli" autocomplete="off" aria-label="Add an item"><button class="btn tonal" type="submit">Add</button></form><div class="chips pantry" id="obList">'+S.pantryItems.map((x,i)=>'<button type="button" class="chip" data-rm="'+i+'">'+h(x)+'</button>').join('')+'</div>'}
function remindHtml(){if(!auth)return '<p class="meta">Sign in to get reminder emails.</p>';if(!rem)return '<p class="meta">Loading…</p>';
 const r={weekly:false,weeklyDay:0,weeklyHour:9,nightly:false,nightlyHour:16,...rem};
 const hours=(sel,from,to)=>Array.from({length:to-from+1},(_,i)=>from+i).map(x=>'<option value="'+x+'"'+(x===sel?' selected':'')+'>'+h(hourLabel(x))+'</option>').join('');
 return '<div class="switch"><label for="rw">Weekly "plan your week" email</label><input type="checkbox" id="rw" data-rem="weekly"'+(r.weekly?' checked':'')+'></div><div class="whenrow"><select class="field" data-rem="weeklyDay" aria-label="Day">'+DAYS.map((d,i)=>'<option value="'+i+'"'+(i===r.weeklyDay?' selected':'')+'>'+d+'s</option>').join('')+'</select><select class="field" data-rem="weeklyHour" aria-label="Time">'+hours(r.weeklyHour,6,21)+'</select></div>'+
 '<div class="switch"><label for="rn">Daily "tonight\'s dinner" email</label><input type="checkbox" id="rn" data-rem="nightly"'+(r.nightly?' checked':'')+'></div><div class="whenrow"><select class="field" data-rem="nightlyHour" aria-label="Time">'+hours(r.nightlyHour,10,20)+'</select></div><p class="meta" style="font-size:13px">Sent to '+h(me?.email||'your email')+'. Every email has a link to stop them.</p>'}
function drawSheet(){const p=S.profile,ob=mode==='onboard';
 $('dots').innerHTML=ob?[0,1,2].map(i=>'<i class="'+(i<=step?'on':'')+'"></i>').join(''):'';
 let body='',foot='';
 if(ob&&step===0){body='<p class="kicker">Step 1 of 3</p><h2 id="sheetTitle">What\'s in your kitchen?</h2><p class="meta">The main things: proteins, vegetables, jars and freezer staples. We\'ll plan around them first.</p>'+pantryHtml()}
 if(ob&&step===1){body='<p class="kicker">Step 2 of 3</p><h2 id="sheetTitle">Who are you feeding?</h2><span class="lbl">Must avoid <span>Allergies and strict no\'s</span></span>'+chipHtml(AVOID,'avoid')+'<label class="lbl" for="obKids">Kids\' ages <span>Optional, e.g. 5, 3</span></label><input class="field" id="obKids" data-prof="kids" value="'+h(p.kids)+'"><span class="lbl">Serving options <span>For kids who like things plain</span></span>'+chipHtml(SERVE,'serve')}
 if(ob&&step===2){body='<p class="kicker">Step 3 of 3</p><h2 id="sheetTitle">Whose recipes do you love?</h2><p class="meta">We\'ll cook in their spirit: their flavours, techniques and kinds of dishes. Pick any, or add your own.</p>'+chipHtml(INSPO,'inspiration')+'<label class="lbl" for="obLoves">Other favourites <span>Creators, cuisines, dishes</span></label><input class="field" id="obLoves" data-prof="loves" value="'+h(p.loves)+'" placeholder="Sheet pans, soups, Ottolenghi">'}
 if(ob)foot=(step?'<button class="btn text" data-act="back">Back</button>':'<button class="btn text" data-act="close">Not now</button>')+(step<2?'<button class="btn filled" data-act="next">Next</button>':'<button class="btn filled" data-act="finish">'+(auth?'Plan my first dinners':'Create account and plan')+'</button>');
 if(!ob){body='<h2 id="sheetTitle">Preferences</h2>'+
  '<div class="two"><div><label class="lbl" for="sAdults">Adults</label><input class="field" type="number" min="0" max="12" id="sAdults" data-prof="adults" value="'+h(p.adults)+'"></div><div><label class="lbl" for="sKids">Kids\' ages</label><input class="field" id="sKids" data-prof="kids" value="'+h(p.kids)+'"></div></div>'+
  '<span class="lbl">Must avoid</span>'+chipHtml(AVOID,'avoid')+'<label class="lbl" for="sAvoid">Also avoid</label><input class="field" id="sAvoid" data-prof="avoidOther" value="'+h(p.avoidOther)+'" placeholder="Mushrooms, cilantro, very spicy">'+
  '<span class="lbl">Serving options</span>'+chipHtml(SERVE,'serve')+'<span class="lbl">How you like to eat</span>'+chipHtml(LEAN,'lean')+
  '<span class="lbl">Recipes you love</span>'+chipHtml(INSPO,'inspiration')+'<label class="lbl" for="sLoves">Other favourites</label><input class="field" id="sLoves" data-prof="loves" value="'+h(p.loves)+'">'+
  '<span class="lbl">Kitchen gear</span>'+chipHtml(EQUIP,'equip')+'<label class="lbl" for="sHands">Hands-on time, at most</label><select class="field" id="sHands" data-prof="handsOn" style="max-width:14em">'+[20,30,45,60].map(m=>'<option value="'+m+'"'+(String(m)===String(p.handsOn)?' selected':'')+'>'+m+' minutes</option>').join('')+'</select>'+
  '<h3 style="font-size:28px;margin:34px 0 4px">Reminders</h3>'+remindHtml()+(auth?'<div class="row" style="margin-top:28px">'+(me?.hasCustomer?'<button class="btn outline small" data-act="manage">Manage billing</button>':'')+'<button class="btn text small" data-act="out">Sign out</button><button class="btn text small" data-act="delAsk">Delete my account</button></div><div id="delBox"></div>':'');
  foot='<span class="meta">Changes save as you go.</span><button class="btn filled" data-act="close">Done</button>'}
 $('sheetBody').innerHTML=body;$('sheetFoot').innerHTML=foot;$('sheetBody').scrollTop=0}
$('sheet').addEventListener('click',e=>{if(e.target===$('sheet'))closeSheet()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&mode)closeSheet()});
document.addEventListener('submit',e=>{if(e.target.id!=='obForm'&&e.target.id!=='pantryForm')return;e.preventDefault();const inp=e.target.querySelector('input');
 inp.value.split(/[,\n]/).map(x=>x.trim()).filter(Boolean).forEach(x=>{if(!S.pantryItems.some(y=>y.toLowerCase()===x.toLowerCase()))S.pantryItems.push(x)});inp.value='';save();
 if(mode==='onboard'){$('obList').innerHTML=S.pantryItems.map((x,i)=>'<button type="button" class="chip" data-rm="'+i+'">'+h(x)+'</button>').join('')}renderPantry();inp.focus()});
document.addEventListener('input',e=>{const el=e.target;
 if(el.dataset.prof){const k=el.dataset.prof;S.profile[k]=k==='adults'?(+el.value||0):el.value;save();renderPrefs()}
 if(el.id==='extra')S.extra=el.value});
let remT=null;
document.addEventListener('change',e=>{const el=e.target;
 if(el.dataset.chk!==undefined){const r=week().find(x=>x.id===open);if(!r)return;const i=+el.dataset.chk;r.checked=(r.checked||[]).filter(x=>x!==i);if(el.checked)r.checked.push(i);save();return}
 if(el.dataset.rem){rem={...rem,[el.dataset.rem]:el.type==='checkbox'?el.checked:+el.value};clearTimeout(remT);remT=setTimeout(saveRem,400)}});
async function saveRem(){try{await api('PUT','/reminders',{weekly:!!rem.weekly,weeklyDay:rem.weeklyDay??0,weeklyHour:rem.weeklyHour??9,nightly:!!rem.nightly,nightlyHour:rem.nightlyHour??16,tz:Intl.DateTimeFormat().resolvedOptions().timeZone});rem.set=true}catch(e){toast('Couldn\'t save reminder settings.')}}

/* ---------- actions ---------- */
function toast(msg,err){const st=$('status');st.className='status'+(err?' err':'');st.textContent=msg}
function setMade(id){const r=week().find(x=>x.id===id);if(!r)return;r.made=!r.made;
 if(r.made&&!S.box.some(b=>b.title===r.title)){const c=JSON.parse(JSON.stringify(r));c.id=rid();c.made=false;c.checked=[];S.box.unshift(c);S.box=S.box.slice(0,60)}
 if(r.made&&open===id)open=null;save();renderAll()}
function seen(k){try{const s=JSON.parse(localStorage.getItem(NUDGE)||'{}');s[k]=1;localStorage.setItem(NUDGE,JSON.stringify(s))}catch(e){}renderNudges()}
document.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;const d=b.dataset;
 if(d.rm!==undefined){S.pantryItems.splice(+d.rm,1);save();renderPantry();if(mode==='onboard')drawSheet();return}
 if(d.chip){const k=d.chip,v=d.v,a=S.profile[k];
  if(k==='lean'){S.profile.lean=v==='No preference'?['No preference']:(a.includes(v)?a.filter(x=>x!==v):[...a.filter(x=>x!=='No preference'),v]);if(!S.profile.lean.length)S.profile.lean=['No preference']}
  else S.profile[k]=a.includes(v)?a.filter(x=>x!==v):[...a,v];
  save();b.setAttribute('aria-pressed',S.profile[k].includes(v));if(k==='lean'&&mode)drawSheet();renderPrefs();return}
 if(d.step){S.profile.dinners=Math.min(7,Math.max(1,(+S.profile.dinners||4)+(+d.step)));save();renderPantry();return}
 if(d.open){open=open===d.open?null:d.open;renderWeek();if(open)$('detail').scrollIntoView({behavior:'smooth',block:'start'});return}
 if(d.made){setMade(d.made);return}
 if(d.add){const r=S.box.find(x=>x.id===d.add);if(!r)return;if(S.week.example)S.week={recipes:[]};const c=JSON.parse(JSON.stringify(r));c.id=rid();c.made=false;c.checked=[];S.week.recipes.push(c);open=c.id;save();renderAll();$('detail').scrollIntoView({behavior:'smooth'});return}
 if(d.swap){swap(b,d.swap);return}
 switch(d.act){
  case 'start':if(!S.onboarded)openSheet('onboard');else if(!auth)signIn();else{location.hash='plan';$('pantryIn').focus()}break;
  case 'in':signIn();break;
  case 'out':signOut();break;
  case 'settings':openSheet('settings');break;
  case 'close':closeSheet();break;
  case 'next':step=Math.min(2,step+1);drawSheet();break;
  case 'back':step=Math.max(0,step-1);drawSheet();break;
  case 'finish':S.onboarded=true;save();closeSheet();if(!auth){try{localStorage.setItem(PENDING,'1')}catch(x){}signIn()}else plan();break;
  case 'sub':case 'manage':b.disabled=true;try{const r=await api('POST',d.act==='sub'?'/billing/checkout':'/billing/portal');location.href=r.url}catch(x){b.disabled=false;toast('Couldn\'t open billing. Try again.',1)}break;
  case 'remindYes':rem={weekly:true,weeklyDay:0,weeklyHour:9,nightly:true,nightlyHour:16};await saveRem();seen('remind');toast('Reminders are on. Change them any time in Settings.');break;
  case 'remindNo':seen('remind');break;
  case 'install':installEvt?.prompt();installEvt=null;seen('install');break;
  case 'installNo':seen('install');break;
  case 'delAsk':$('delBox').innerHTML='<div class="callout"><strong>Delete your account?</strong> This erases your saved dinners, recipe box, preferences and reminder settings, and removes your sign-in.'+(me?.plan==='subscribed'?' Your subscription is cancelled right away, with no further charges.':'')+' It can\'t be undone.'+(me?.trialStarted||me?.hasCustomer?' <span class="meta" style="display:block;margin-top:8px;font-size:14px">To stop the free trial restarting, we keep a scrambled code made from your email address (not the address itself) for a year. A new account with the same email carries on from your original trial.</span>':'')+'<div class="row" style="margin-top:14px"><button class="btn filled small" data-act="delYes">Delete everything</button><button class="btn text small" data-act="delNo">Keep my account</button></div><div class="status" id="delStatus" role="status"></div></div>';$('delBox').scrollIntoView({behavior:'smooth',block:'nearest'});break;
  case 'delNo':$('delBox').innerHTML='';break;
  case 'delYes':b.disabled=true;$('delStatus').textContent='Deleting your account…';
   try{await api('DELETE','/account');
    try{for(const k of [KEY,AUTH_KEY,SYNCED,PENDING,NUDGE])localStorage.removeItem(k);sessionStorage.setItem('wd.deleted','1')}catch(x){}
    location.href='https://'+C.authDomain+'/logout?'+new URLSearchParams({client_id:C.clientId,logout_uri:C.redirectUri})}
   catch(x){b.disabled=false;$('delStatus').className='status err';$('delStatus').textContent='Your account wasn\'t fully deleted. Please try again in a moment.'}break;
  case 'copy':{const txt=toBuy().map(g=>'- '+g.item).join('\n');try{await navigator.clipboard.writeText(txt);$('shopstatus').textContent='Copied to your clipboard.'}catch(x){$('shopstatus').textContent='Couldn\'t copy. Select the list and copy it instead.'}break}
  case 'instacart':if(!auth){signIn();break}b.disabled=true;$('shopstatus').textContent='Building your Instacart list…';
   try{const r=await api('POST','/groceries/instacart',{items:toBuy().map(g=>({name:g.name||g.item,display:g.item,quantity:g.quantity,unit:g.unit}))});location.href=r.url}
   catch(x){b.disabled=false;$('shopstatus').textContent=x.message||'Instacart isn\'t available right now.'}break;
 }});
$('pantryClear').addEventListener('click',()=>{const b=$('pantryClear');if(b.dataset.armed){delete b.dataset.armed;S.pantryItems=[];save();renderPantry();b.textContent='Clear list';return}b.dataset.armed=1;b.textContent='Tap again to clear';setTimeout(()=>{delete b.dataset.armed;b.textContent='Clear list'},3000)});

/* ---------- planning ---------- */
function errText(e){if(e?.status===402)return 'Your free trial has ended. Subscribe to keep planning.';if(e?.status===429)return e.message||'You\'ve reached this week\'s plan limit.';if(e?.status===401)return 'Please sign in again.';return e?.message||'Something went wrong. Try again in a moment.'}
async function runPlan(count,tick){
 const body={count,profile:S.profile,pantry:S.pantryItems,extra:$('extra').value,avoidTitles:[...S.box.slice(0,15),...week()].map(r=>r.title)};
 const {jobId}=await api('POST','/plan',body);const t0=Date.now();
 while(Date.now()-t0<330000){await sleep(3000);tick?.(Math.round((Date.now()-t0)/1000));
  const j=await api('GET','/jobs/'+encodeURIComponent(jobId));
  if(j.status==='done')return (j.recipes||[]).map(r=>({...r,id:rid(),made:false,checked:[]}));if(j.status==='error')throw{message:j.error}}
 throw{message:'This is taking longer than usual. Check back in a minute.'}}
async function plan(){
 if(!auth){signIn();return}
 if(!S.pantryItems.length){toast('Add a few things you already have first.',1);location.hash='plan';$('pantryIn').focus();return}
 const n=Math.min(7,Math.max(1,+S.profile.dinners||4)),label='Planning '+n+' dinner'+(n>1?'s':'');
 busy=true;renderAccount();toast(label+'. This usually takes under a minute…');document.getElementById('plan').scrollIntoView({behavior:'smooth'});
 try{const rs=await runPlan(n,s=>toast(label+'… '+s+'s'));S.week={recipes:rs};open=null;save();renderAll();toast('Your dinners are ready.');document.getElementById('week').scrollIntoView({behavior:'smooth'});if(!rem)loadRem()}
 catch(e){toast(errText(e),1)}
 busy=false;loadMe()}
$('gen').onclick=plan;
let armed=null;
async function swap(btn,id){const st=$('swapstatus');if(!auth){signIn();return}
 if(armed!==id){armed=id;btn.textContent='Tap again to swap';return}armed=null;
 btn.disabled=true;st.className='status';st.textContent='Finding a replacement…';
 try{const r=(await runPlan(1))[0];if(!r)throw{};const i=week().findIndex(x=>x.id===id);if(i<0)return;S.week.recipes[i]=r;S.week.example=false;open=r.id;save();renderAll()}
 catch(e){st.className='status err';st.textContent=errText(e);btn.disabled=false;btn.textContent='Swap this one'}
 loadMe()}

/* ---------- boot ---------- */
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvt=e;renderNudges()});
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
renderAll();
try{if(sessionStorage.getItem('wd.deleted')){sessionStorage.removeItem('wd.deleted');toast('Your account has been deleted.')}}catch(e){}
(async()=>{if(!READY)return;await finishSignIn();
 const q=new URL(location.href).searchParams.get('billing');
 if(q){history.replaceState(null,'',location.pathname+location.hash);toast(q==='success'?'Thank you for joining. Setting up your account…':'Checkout cancelled.')}
 renderAccount();if(!auth)return;
 await Promise.all([loadMe(),pull(),loadRem()]);renderAll();
 let pending=false;try{pending=localStorage.getItem(PENDING)==='1';localStorage.removeItem(PENDING)}catch(e){}
 if(pending&&me?.plan!=='expired')plan();
 if(q==='success'){for(let i=0;i<6&&me?.plan!=='subscribed';i++){await sleep(2000);await loadMe()}toast(me?.plan==='subscribed'?'You\'re a member. Happy cooking.':'Payment received. Your membership will show here shortly.')}
})();
}
