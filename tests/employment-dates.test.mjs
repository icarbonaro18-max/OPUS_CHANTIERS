import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {isOutsideEmployment,personUnavailable,standardDayHours} from '../lib/ops.js';
import {blockedAssignments,isNoticeLeave,payrollRows} from '../lib/workforce.js';
import {absenceBadges,editResource} from '../lib/workforce-ui.js';

function employee(){
 return {
  id:'tech',name:'Test',type:'internal',role:'technicien',weeklyTarget:39,active:true,
  availableFrom:'2026-12-09',availableTo:'2026-12-23',schoolPeriods:[],absences:[]
 };
}
function planning(person){
 return {people:[person],events:[],interventions:[],visits:[],closures:[]};
}

test('employment dates are inclusive, optional and independent of external assignments',()=>{
 const person=employee(),data=planning(person);
 for(const date of ['2026-12-09','2026-12-23']){
  assert.equal(isOutsideEmployment(person,date),false);
  assert.equal(personUnavailable(person,date).unavailable,false);
  assert.equal(standardDayHours(person,date),8);
  assert.deepEqual(blockedAssignments(data,date,['tech']),[]);
 }
 for(const date of ['2026-12-08','2026-12-24']){
  assert.ok(isOutsideEmployment(person,date));
  assert.equal(personUnavailable(person,date).label,'Indisponible');
  assert.equal(standardDayHours(person,date),0);
  assert.deepEqual(blockedAssignments(data,date,['tech']),['Test : Indisponible']);
 }
 assert.equal(isOutsideEmployment({...person,availableTo:''},'2027-01-11'),false);
 assert.equal(isOutsideEmployment({...person,availableFrom:''},'2026-04-09'),false);
 assert.equal(isOutsideEmployment({type:'internal'},'2026-12-01'),false);
 const external={...person,type:'external'};
 assert.equal(isOutsideEmployment(external,'2026-12-24'),false);
 assert.equal(personUnavailable(external,'2026-12-24').label,'Hors mission');
});

test('notice leave blocks work, protects the reason in the team calendar and creates no automatic hours',()=>{
 const person=employee(),data=planning(person);
 person.absences=[
  {type:'preavis_dispense',label:'Indisponible',start:'2026-12-14',end:'2026-12-23'},
  {type:'maladie',label:'Maladie',start:'2026-12-15',end:'2026-12-15'}
 ];
 const date='2026-12-15';
 assert.equal(isNoticeLeave(person,'2026-12-13'),false);
 assert.equal(isNoticeLeave(person,'2026-12-14'),true);
 assert.equal(isNoticeLeave(person,'2026-12-23'),true);
 assert.equal(isNoticeLeave(person,'2026-12-24'),false);
 assert.equal(standardDayHours(person,date),0);
 assert.deepEqual(blockedAssignments(data,date,['tech']),['Test : Indisponible']);
 for(const role of ['manager','technician']){
  const badges=absenceBadges({data,role:()=>role},date);
  assert.match(badges,/Indisponible/);
  assert.doesNotMatch(badges,/préavis|maladie/i);
 }
 assert.match(absenceBadges({data,role:()=>'admin'},date),/Préavis dispensé/);
 assert.equal(absenceBadges({data,role:()=>'admin',calendarPersonId:'other'},date),'');
 const rows=payrollRows(data,'2026-12');
 assert.ok(rows.every(row=>row.date>=person.availableFrom&&row.date<=person.availableTo));
 const notice=rows.filter(row=>row.date>='2026-12-14');
 assert.equal(notice.length,10);
 for(const row of notice){
  assert.match(row.type,/Préavis dispensé/);
  assert.equal(row.actual+row.planned+row.absenceHours,0);
 }
 assert.match(notice.find(r=>r.date===date).alert,/superposées/);
});

test('actual time already recorded is retained and flagged even outside employment and during notice leave',()=>{
 const person=employee(),data=planning(person);
 person.absences=[{type:'preavis_dispense',start:'2026-12-14',end:'2026-12-23'}];
 const dates=['2026-12-08','2026-12-21','2026-12-24'];
 data.events=dates.map(date=>({
  id:date,kind:'free',linkId:'',title:'Formation',teamIds:['tech'],start:date+'T08:00:00',end:date+'T17:00:00',
  actualStart:date+'T09:00:00',actualEnd:date+'T11:00:00'
 }));
 const rows=payrollRows(data,'2026-12').filter(row=>row.actual);
 assert.deepEqual(rows.map(row=>row.date),dates);
 for(const row of rows){
  assert.equal(row.actual,2);
  assert.match(row.alert,/à vérifier/);
 }
});

test('the office can edit one-sided employment dates and save a neutral team label for notice leave',async t=>{
 const dom=new JSDOM('<main></main>');
 const previous=globalThis.document;
 globalThis.document=dom.window.document;
 t.after(()=>{globalThis.document=previous;dom.window.close();});
 const person=employee(),data=planning(person);
 let saved;
 const ui={
  data,canPlan:()=>true,role:()=>'admin',peopleManager(){},
  c:{modal(title,html){document.querySelector('main').innerHTML=html;},toast(){}},
  repo:{async save(key,value){assert.equal(key,'people');saved=value;}}
 };
 editResource(ui,person);
 const field=id=>document.getElementById(id);
 assert.equal(field('wrFrom').value,person.availableFrom);
 assert.equal(field('wrTo').value,person.availableTo);
 const form=field('resourceForm');
 const submit=()=>form.onsubmit({target:form,preventDefault(){}});
 field('wrTo').value='2026-12-01';
 await submit();
 assert.equal(saved,undefined);
 assert.ok(field('wrError').textContent);
 field('wrFrom').value='';
 field('wrTo').value=person.availableTo;
 field('wrAddAbsence').click();
 for(const [key,value] of Object.entries({type:'preavis_dispense',start:'2026-12-14',end:'2026-12-23'})){
  const input=form.querySelector('[data-field='+key+']');
  input.value=value;
  input.onchange();
 }
 await submit();
 assert.equal(saved[0].availableFrom,'');
 assert.equal(saved[0].availableTo,person.availableTo);
 assert.equal(saved[0].absences[0].type,'preavis_dispense');
 assert.equal(saved[0].absences[0].label,'Indisponible');
 assert.equal(person.absences.length,0);
 editResource(ui,{...person,type:'external',role:'prestataire'});
 assert.match(form.ownerDocument.body.textContent,/Début de mission/);
 assert.doesNotMatch(form.ownerDocument.body.textContent,/Préavis dispensé/);
});
