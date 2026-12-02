import test from 'node:test';import assert from 'node:assert/strict';import {JSDOM} from 'jsdom';
import {hourWeek,calendarClosure} from '../lib/hour-calendar.js';import {OpsUI} from '../lib/ops-ui.js';import {blockedAssignments} from '../lib/workforce.js';
const closures=[{id:'closed',label:'Congés de l’entreprise',start:'2026-11-25',end:'2026-11-28'}];
const ui=admin=>({data:{closures:structuredClone(closures),events:[],people:[]},canPlan:()=>admin,role:()=>admin?'admin':'technician',linkLabel:e=>e.title,teamNames:()=>''});
const day=date=>new Date(date+'T12:00:00');
test('closure uses stored inclusive range, 08–17 on Wednesday and 08–16 on Friday',()=>{
 const u=ui(false);assert.equal(calendarClosure(u,'2026-11-24'),null);assert.deepEqual(calendarClosure(u,'2026-11-25'),{label:'Congés de l’entreprise',start:480,end:1020});assert.equal(calendarClosure(u,'2026-11-27').end,960);assert.equal(calendarClosure(u,'2026-11-28').end,1020);assert.equal(calendarClosure(u,'2026-11-29'),null);
});
test('all accounts see the closure even with no appointments, without creating events or worked hours',()=>{
 for(const admin of [false,true]){const u=ui(admin),before=JSON.stringify(u.data),dom=new JSDOM(hourWeek(u,[day('2026-11-25'),day('2026-11-27')]))[ 'window' ];try{
  const bands=dom.document.querySelectorAll('.calendarClosureBand');assert.equal(bands.length,2);assert.equal(bands[0].dataset.closureStart,'08:00');assert.equal(bands[0].dataset.closureEnd,'17:00');assert.equal(bands[1].dataset.closureEnd,'16:00');assert.equal(bands[0].style.top,'calc(60 * var(--minute))');assert.equal(bands[0].style.height,'calc(540 * var(--minute))');assert.equal(bands[1].style.height,'calc(480 * var(--minute))');assert.equal(dom.document.querySelectorAll('.calendarClosureStamp').length,2);assert.equal(dom.document.querySelectorAll('.calendarClosureBadge').length,2);assert.equal(JSON.stringify(u.data),before);
 }finally{dom.close();}}
});
test('existing appointments remain visible above closure background and the early hour stays unshaded',()=>{
 const u=ui(false);u.data.events=[{id:'e',kind:'free',title:'Rendez-vous exceptionnel',start:'2026-11-25T06:00:00',end:'2026-11-25T07:00:00'}];const w=new JSDOM(hourWeek(u,[day('2026-11-25')])).window;try{assert.ok(w.document.querySelector('[data-event="e"]'));assert.equal(w.document.querySelector('.calendarClosureBand').style.top,'calc(120 * var(--minute))');assert.match(w.document.querySelector('.hourEvent').textContent,/exceptionnel/);}finally{w.close();}
});
test('closure labels are escaped, and an ordinary date has neither band nor closure badge',()=>{
 const u=ui(false);u.data.closures[0].label='<img src=x onerror=alert(1)>';const w=new JSDOM(hourWeek(u,[day('2026-11-25'),day('2026-11-24')])).window;try{assert.equal(w.document.querySelectorAll('img').length,0);assert.equal(w.document.querySelectorAll('.calendarClosureBand').length,1);assert.equal(w.document.querySelectorAll('.calendarClosureBadge').length,1);}finally{w.close();}
});
test('month view remains marked closed and company assignment blocking still applies',()=>{
 const u=ui(false);u.monthCursor=day('2026-11-01');const w=new JSDOM(OpsUI.prototype.monthGrid.call(u)).window;try{assert.equal(w.document.querySelectorAll('.monthCell.opusClosed').length,4);assert.match(w.document.querySelector('.monthCell.opusClosed').textContent,/Fermeture/);assert.deepEqual(blockedAssignments(u.data,'2026-11-25'),['Entreprise fermée : Congés de l’entreprise']);}finally{w.close();}
});

test('day, week, month and day details identify public holidays for every role without altering appointments',()=>{
 for(const admin of [true,false]){
  const u=ui(admin);
  u.monthCursor=day('2026-11-01');
  u.data.interventions=[];
  u.data.events.push({id:'job',kind:'intervention',title:'Dépannage',start:'2026-11-11T09:00:00',end:'2026-11-11T10:00:00',teamIds:[]});
  const before=structuredClone(u.data);
  for(const days of [[day('2026-11-11')],[day('2026-11-10'),day('2026-11-11'),day('2026-11-12')]]){
   const fragment=JSDOM.fragment(hourWeek(u,days));
   assert.match(fragment.querySelector('[data-day-status="holiday"]').textContent,/Férié.*Armistice/);
   assert.equal(fragment.querySelector('.calendarClosureStamp').textContent,'FÉRIÉ');
   assert.ok(fragment.querySelector('[data-event="job"]'));
   assert.equal(fragment.querySelectorAll('.calendarClosureBand').length,1);
   if(admin)assert.equal(fragment.querySelector('[data-closure-date]').parentNode.firstElementChild.dataset.slotTime,'07:00');
  }
  const month=JSDOM.fragment(OpsUI.prototype.monthGrid.call(u));
  assert.match(month.querySelector('[data-calendar-date="2026-11-01"] [data-day-status="holiday"]').textContent,/Toussaint/);
  const cell=month.querySelector('[data-calendar-date="2026-11-11"]');
  assert.match(cell.querySelector('[data-day-status="holiday"]').textContent,/Armistice/);
  assert.ok(cell.querySelector('[data-event="job"]'));
  assert.match(OpsUI.prototype.hourNotice.call(u,'2026-11-11'),/Armistice/);
  assert.deepEqual(u.data,before);
 }
});
test('a closure overlapping a public holiday keeps both reasons and a single calendar band',()=>{
 const u=ui(false);
 u.data.closures=[{label:'Pont de novembre',start:'2026-11-10',end:'2026-11-12'}];
 const fragment=JSDOM.fragment(hourWeek(u,[day('2026-11-11')]));
 assert.equal(fragment.querySelectorAll('.calendarClosureBand').length,1);
 assert.match(fragment.querySelector('[data-day-status="holiday"]').textContent,/Armistice/);
 assert.match(fragment.querySelector('[data-day-status="closure"]').textContent,/Pont de novembre/);
 assert.match(fragment.querySelector('.calendarClosureBand').getAttribute('aria-label'),/Armistice.*Pont de novembre/);
});

test('the planning form marks the selected holiday before choosing a team and updates when the date changes',async()=>{
 const dom=new JSDOM('<div id="modal"></div>'),previous=globalThis.document;
 globalThis.document=dom.window.document;
 try{
  const u=Object.create(OpsUI.prototype);
  u.c={isAdmin:()=>true,getCatalog:()=>({projects:[]}),modal:(_title,html)=>{document.querySelector('#modal').innerHTML=html;}};
  u.data={interventions:[],visits:[],events:[],people:[],closures};
  await u.planEvent(null,{date:'2026-11-11',start:'08:00'});
  const notice=document.querySelector('#eventDate + .calendarDateNotice'),input=document.querySelector('#eventDate');
  assert.match(notice.textContent,/Armistice/);
  input.value='2026-11-25';input.dispatchEvent(new dom.window.Event('change'));
  assert.match(notice.textContent,/Fermeture.*Congés/);
  input.value='2026-11-12';input.dispatchEvent(new dom.window.Event('input'));
  assert.equal(notice.textContent,'');
 }finally{globalThis.document=previous;dom.window.close();}
});
