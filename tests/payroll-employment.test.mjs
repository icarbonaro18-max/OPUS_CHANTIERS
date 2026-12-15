import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {monthSheet,openPayroll,payrollCells,sheetPdf,validateSheet} from '../lib/payroll-sheet.js';

const person={
 id:'tech',name:'Technicien test',type:'internal',active:true,weeklyTarget:39,
 availableFrom:'2026-12-09',availableTo:'2026-12-23',
 absences:[{type:'preavis_dispense',start:'2026-12-17',end:'2026-12-23',label:'Indisponible'}]
};
const course={
 kind:'free',linkId:'',title:'Habilitation electrique · note confidentielle',
 teamIds:['tech'],start:'2026-12-09T08:00:00',end:'2026-12-09T17:00:00'
};
const data={people:[person],events:[course],interventions:[],visits:[],closures:[]};
const month='2026-12';
const sheet=(db=data,saved={})=>monthSheet(db,person.id,month,saved);

test('embauche, préavis dispensé et sortie excluent les forfaits sans effacer les corrections du bureau',()=>{
 const old=sheet({...data,people:[{...person,availableFrom:'',availableTo:'',absences:[]}]});
 for(const d of old){
  d.hours=d.standard;
  d.calendarDefault=true;
  d.reviewed=true;
  d.note='Journée contractuelle retenue par le bureau, hors pause déjeuner';
 }
 const revised=sheet(data,{days:old});
 for(const [number,label] of [[8,'Hors contrat'],[17,'Préavis dispensé'],[23,'Préavis dispensé'],[24,'Hors contrat']]){
  const day=revised[number-1];
  assert.equal(day.employmentNotice,label);
  assert.equal(day.nature,label);
  assert.equal(day.reviewed,false);
  assert.equal(day.standard,0);
  assert.equal(day.previousWorkHours,8);
  assert.deepEqual(payrollCells(day),[0,0,0,0,0,0]);
  assert.throws(()=>validateSheet([{...day,nature:'Travail',hours:8,note:old[number-1].note}]),/motif/);
 }
 assert.equal(revised[8].standard,8);
 assert.equal(revised[15].hours,8);
 assert.equal(revised[15].reviewed,true);
 const punch={...course,title:'Visite',start:'2026-12-17T08:00:00',end:'2026-12-17T10:00:00'};
 const actual={...data,events:[{...punch,actualStart:punch.start,actualEnd:punch.end}]};
 const pointed=sheet(actual,{days:revised})[16];
 assert.equal(pointed.nature,'Travail');
 assert.equal(pointed.employmentNotice,'Préavis dispensé');
 assert.equal(pointed.hours,2);
 const correction={...pointed,hours:2.5,calendarDefault:false,note:'Retour au dépôt confirmé'};
 assert.equal(sheet(actual,{days:[correction]})[16].hours,2.5);
 const normal=sheet({...data,people:[{...person,absences:[]}]},{days:revised})[16];
 assert.equal(normal.nature,'Travail');
 assert.equal(normal.reviewed,false);
 assert.equal(normal.standard,8);
});

test('le bureau voit les jours hors contrat et le préavis sans raccourci de journée prévue',async()=>{
 const dom=new JSDOM('<div id="body"></div>');
 const previous=globalThis.document;
 globalThis.document=dom.window.document;
 try{
  const ui={role:()=> 'admin',data,repo:{load:async()=>({})},c:{modal:(title,html)=>{document.querySelector('#body').innerHTML=html;}}};
  await openPayroll(ui,month);
  const select=document.querySelector('#psPerson');
  select.value=person.id;
  await select.onchange();
  for(const [index,label] of [[7,'Hors contrat'],[22,'Préavis dispensé'],[23,'Hors contrat']]){
   const row=document.querySelector(`[data-day="${index}"]`);
   assert.equal(row.querySelector('[data-k="nature"]').value,label);
   assert.equal(row.querySelector('[data-standard]'),null);
   assert.equal(row.querySelector('.psDayNotice').textContent,label);
  }
  const courseDay=document.querySelector('[data-day="8"]');
  assert.equal(courseDay.querySelector('.psDayDetail').textContent,'Habilitation électrique');
  assert.equal(courseDay.querySelector('[data-k="hours"]').value,'0');
  assert.ok(courseDay.querySelector('[data-standard]'));
 }finally{globalThis.document=previous;dom.window.close();}
});

test('le PDF indique la formation, le préavis et les dates hors contrat sans heure fictive',async()=>{
 const oldFetch=globalThis.fetch;
 globalThis.fetch=async url=>new Response(await readFile(url));
 let task;
 try{
  const blob=await sheetPdf(person,month,sheet());
  const pdfjs=await import('../vendor/pdf.mjs');
  task=pdfjs.getDocument({data:new Uint8Array(await blob.arrayBuffer()),useSystemFonts:true});
  const pdf=await task.promise;
  assert.equal(pdf.numPages,1);
  const page=await pdf.getPage(1),{items}=await page.getTextContent();
  const strings=items.map(item=>item.str);
  assert.equal(strings.filter(s=>s==='Hors contrat').length,16);
  assert.equal(strings.filter(s=>s==='Préavis dispensé').length,7);
  assert.ok(strings.includes('Habilitation électrique'));
  assert.doesNotMatch(strings.join(' '),/confidentielle/);
  const total=items.find(item=>item.str==='TOTAL');
  assert.equal(items.filter(item=>item.str==='0.00'&&Math.abs(item.transform[5]-total.transform[5])<0.5).length,6);
 }finally{if(task)await task.destroy();globalThis.fetch=oldFetch;}
});
