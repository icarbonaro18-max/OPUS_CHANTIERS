const $=id=>document.getElementById(id);let key='',events=[],dayNotices=[],busy=false,sequence=0;
const date=d=>d.toISOString().slice(0,10),plus=(s,n)=>date(new Date(Date.parse(s)+n*86400000));
const today=new Date(),monday=new Date(Date.UTC(today.getFullYear(),today.getMonth(),today.getDate()));monday.setUTCDate(monday.getUTCDate()-(monday.getUTCDay()+6)%7);$('from').value=date(monday);
function text(tag,value,parent){const el=document.createElement(tag);el.textContent=value;parent.append(el);return el;}
function draw(){
 $('days').replaceChildren();for(let i=0;i<7;i++){
  const d=plus($('from').value,i),card=document.createElement('article');text('h2',new Date(d+'T12:00:00Z').toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long',timeZone:'Europe/Paris'}),card);
  const notice=dayNotices.find(n=>n.date===d);
  if(notice?.holiday)text('p','Férié · '+notice.holiday,card).className='dayNotice';
  if(notice?.closed)text('p','Fermeture de l’entreprise',card).className='dayNotice';
  const list=events.filter(e=>e.date===d&&(!$('person').value||e.team.some(p=>p.name===$('person').value)));
  for(const e of list){const block=document.createElement('section');block.className='event';text('h3',e.title,block);text('p',e.start+' – '+e.end+(e.endDate!==e.date?' · fin le '+e.endDate:''),block);const ul=document.createElement('ul');for(const p of e.team)text('li',p.name+' : '+p.start+'–'+p.end,ul);block.append(ul);card.append(block);}
  if(!list.length)text('p','Aucune affectation affichée',card);$('days').append(card);
 }
}
async function load(){if(busy||!key)return;busy=true;$('from').disabled=true;const request=++sequence;$('status').textContent='Chargement…';$('days').replaceChildren();events=[];dayNotices=[];
 try{const r=await fetch('/api/planning-reader',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:key,from:$('from').value}),cache:'no-store',signal:AbortSignal.timeout(45000)});const data=await r.json();if(request!==sequence)return;if(!r.ok)throw Error(data.error||'Planning indisponible.');events=data.events;dayNotices=data.dayNotices||[];$('calendar').hidden=false;$('login').hidden=true;const selected=$('person').value;$('person').replaceChildren(new Option('Toute l’équipe',''));for(const name of [...new Set(events.flatMap(e=>e.team.map(p=>p.name)))].sort())$('person').add(new Option(name,name));$('person').value=[...$('person').options].some(o=>o.value===selected)?selected:'';draw();$('status').textContent='Planning actualisé à '+new Date(data.checkedAt).toLocaleTimeString('fr-FR');if(data.closuresAvailable===false)$('status').textContent+=' · Fermetures de l’entreprise indisponibles pour le moment.';}
 catch(e){if(request!==sequence)return;$('status').textContent=e.message;$('login').hidden=false;}
 finally{if(request===sequence){busy=false;$('from').disabled=false;}}
}
$('login').onsubmit=e=>{e.preventDefault();key=$('code').value.trim();$('code').value='';load();};$('refresh').onclick=load;$('from').onchange=load;$('person').onchange=draw;
$('previous').onclick=()=>{if(!busy){$('from').value=plus($('from').value,-7);load();}};$('next').onclick=()=>{if(!busy){$('from').value=plus($('from').value,7);load();}};
$('logout').onclick=()=>{++sequence;busy=false;$('from').disabled=false;key='';events=[];dayNotices=[];$('days').replaceChildren();$('calendar').hidden=true;$('login').hidden=false;$('status').textContent='Planning fermé.';};
const fragment=new URLSearchParams(location.hash.slice(1));if(fragment.has('code')){key=fragment.get('code');history.replaceState(null,'',location.pathname);load();}
// No mailbox, personnel file, access code or calendar data in persistent storage.
if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
// Refresh immediately after a sleeping tablet becomes visible again.
let lastAutoRefresh=0;
const resumePlanning=()=>{if(!key||document.hidden||Date.now()-lastAutoRefresh<1500)return;lastAutoRefresh=Date.now();void load();};
document.addEventListener('visibilitychange',()=>{if(document.hidden&&key)$('status').textContent='Planning à vérifier au retour de veille…';else resumePlanning();});
window.addEventListener('focus',resumePlanning);window.addEventListener('pageshow',resumePlanning);window.addEventListener('online',resumePlanning);
setInterval(()=>{if(!document.hidden&&key)void load();},45000);
