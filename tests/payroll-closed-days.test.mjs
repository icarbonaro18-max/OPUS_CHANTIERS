import test from 'node:test';
import assert from 'node:assert/strict';
import {monthSheet,payrollCells,validateSheet} from '../lib/payroll-sheet.js';
import {payrollRows,payrollCsv} from '../lib/workforce.js';

const standardNote='Journée contractuelle retenue par le bureau, hors pause déjeuner';
const month='2026-11',holiday='2026-11-11';
const data=()=>({people:[{id:'p',name:'Salarié test',active:true,weeklyTarget:39}],events:[],interventions:[],visits:[],closures:[]});
const day=(db,saved={},date=holiday)=>monthSheet(db,'p',month,saved).find(row=>row.date===date);
const planned={kind:'project',title:'2026-009000 Chantiers test',teamIds:['p'],start:holiday+'T08:00:00',end:holiday+'T17:00:00',pauseHours:1};
const legacy=(hours,note=standardNote,nature='Travail')=>({date:holiday,hours,actual:0,nature,note,reviewed:true,fingerprint:'[]'});

test('novembre 2026 : une ancienne journée contractuelle sans pointage passe de 8 à 0, sans toucher aux autres journées',()=>{
 const db=data();
 const fullDays=[2,3,4,5,9,10,12,16,17,18,19,23,24,25,26,30];
 const entries=[...fullDays.map(number=>[number,8]),[6,7],[13,4],[11,8]];
 const saved={days:entries.map(([number,hours])=>({...legacy(hours),date:month+'-'+String(number).padStart(2,'0')}))};
 const original=structuredClone(saved),days=monthSheet(db,'p',month,saved);
 assert.equal(saved.days.reduce((total,row)=>total+row.hours,0),147);
 assert.equal(days.reduce((total,row)=>total+payrollCells(row)[0],0),139);
 const corrected=days.find(row=>row.date===holiday);
 assert.match(corrected.holiday,/Armistice/);
 assert.equal(corrected.nature,'Férié');
 assert.equal(corrected.hours,0);
 assert.equal(corrected.standard,0);
 assert.equal(corrected.note,'');
 assert.equal(corrected.previousWorkHours,8);
 assert.equal(corrected.reviewed,false);
 assert.equal(days[0].holiday,'Toussaint');
 assert.deepEqual(original,saved);
 const reread=day(db,{days:[{...corrected,reviewed:true}]});
 assert.equal(reread.reviewed,true);
 assert.equal(reread.previousWorkHours,null);
});

test('un planning, une fermeture et une absence superposés au jour férié conservent leurs libellés sans créer de travail',()=>{
 const db=data();
 db.events.push(planned);
 db.people[0].absences=[{start:holiday,end:holiday,type:'conge'}];
 db.closures=[{start:holiday,end:'2026-11-12',label:'Fermeture de novembre'}];
 const d=day(db,{days:[legacy(8,'')]});
 assert.equal(d.actual,0);
 assert.equal(d.hours,0);
 assert.equal(d.closure,'Fermeture de novembre');
 assert.equal(d.nature,'Férié');
 const rows=payrollRows(db,month).filter(r=>r.date===holiday);
 assert.equal(rows.reduce((total,row)=>total+row.planned,0),8);
 assert.equal(rows.reduce((total,row)=>total+row.actual+row.absenceHours,0),0);
 assert.equal(rows.filter(row=>row.type==='Jour férié').length,1);
 assert.equal(rows.filter(row=>row.type==='Fermeture entreprise').length,1);
 assert.match(payrollCsv(db,month),/Jour férié";"";"Armistice/);
 const closed=day(db,{days:[{...legacy(8),date:'2026-11-12'}]},'2026-11-12');
 assert.equal(closed.holiday,'');
 assert.equal(closed.nature,'Fermeture à qualifier');
 assert.equal(closed.hours,0);
 assert.equal(closed.standard,0);
});

test('un pointage exceptionnel et une correction motivée sont conservés sans double comptage',()=>{
 const db=data(),unworked={...day(db),reviewed:true};
 db.events=[{...planned,actualStart:holiday+'T09:00:00',actualEnd:holiday+'T12:00:00'}];
 for(const saved of [{days:[legacy(8)]},{days:[unworked]},{}]){
  const d=day(db,saved);
  assert.equal(d.actual,3);
  assert.deepEqual(payrollCells(d),[3,0,0,0,0,0]);
  assert.equal(d.reviewed,false);
 }
 const override=day(db,{days:[legacy(4,'Dépannage et retour au dépôt confirmés')]});
 assert.equal(override.hours,4);
 assert.equal(override.calendarDefault,false);
 assert.equal(override.nature,'Travail');
 validateSheet([override]);
 assert.throws(()=>validateSheet([{...override,note:standardNote}]),/motif/);
 const absence=day(db,{days:[legacy(5,'Arrêt déclaré','Maladie')]});
 assert.deepEqual(payrollCells(absence),[0,5,0,0,0,0]);
});

test('une fermeture ajoutée puis retirée restaure les données terrain et conserve une saisie humaine',()=>{
 const db=data();
 const date='2026-11-12';
 const scheduled={date,actual:0,hours:8,nature:'Travail',note:standardNote,calendarDefault:true};
 assert.equal(day(db,{days:[scheduled]},date).hours,8);
 db.closures=[{start:date,end:date,label:'Inventaire'}];
 const closed=day(db,{days:[scheduled]},date);
 assert.equal(closed.hours,0);
 const draft={...closed,hours:2,nature:'Travail',calendarDefault:false,note:''};
 assert.equal(day(db,{days:[draft]},date).hours,2);
 assert.throws(()=>validateSheet([draft]),/motif/);
 db.closures=[];
 const reopened=day(db,{days:[{...closed,reviewed:true}]},date);
 assert.equal(reopened.nature,'Travail');
 assert.equal(reopened.standard,8);
 assert.equal(reopened.reviewed,false);
 assert.equal(day(db,{days:[{...draft,note:'Permanence confirmée'}]},date).hours,2);
});

test('un vendredi férié distingue le bouton horaire du travail exceptionnel documenté',()=>{
 const db=data(),date='2026-12-25';
 db.people[0]={...db.people[0],role:'apprenti',weeklyTarget:35};
 const note='Vendredi confirmé par le bureau : 8h–16h, pause déjeuner 1h, soit 7h travaillées (4h en plus à valider en paie).';
 const old={...legacy(7,note),date};
 const result=previous=>monthSheet(db,'p','2026-12',{days:[previous]}).find(d=>d.date===date);
 const unworked=result(old);
 assert.equal(unworked.holiday,'Noël');
 assert.equal(unworked.hours,0);
 assert.equal(unworked.previousWorkHours,7);
 assert.equal(unworked.reviewed,false);
 assert.equal(unworked.note,'');
 const confirmed=result({...old,note:'Dépannage du 25 décembre confirmé par le responsable'});
 assert.equal(confirmed.hours,7);
 assert.equal(confirmed.nature,'Travail');
 db.events=[{...planned,start:date+'T08:00:00',end:date+'T17:00:00',actualStart:date+'T08:00:00',actualEnd:date+'T10:00:00'}];
 assert.equal(result(old).hours,2);
});
