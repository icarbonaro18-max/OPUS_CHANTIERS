import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {monthSheet,openPayroll,sheetPdf} from '../lib/payroll-sheet.js';

const person={id:'tech',name:'Technicien test',type:'internal',active:true,weeklyTarget:39};
const data={
 people:[person],events:[],visits:[],
 closures:[{start:'2026-11-12',end:'2026-11-12',label:'Inventaire'}],
 interventions:[{id:'emergency',number:'INT-2026-0012',teamIds:['tech'],actualStart:'2026-11-12T10:00:00',actualEnd:'2026-11-12T12:00:00'}]
};
const legacy={days:[{date:'2026-11-11',hours:8,nature:'Travail',note:'Journée contractuelle retenue par le bureau, hors pause déjeuner',reviewed:true}]};

test('payroll review identifies corrected contract hours on Armistice and allows documented exceptional work',async()=>{
 const dom=new JSDOM('<div id="body"></div>');
 const oldDocument=globalThis.document;globalThis.document=dom.window.document;
 try{
  let saved=structuredClone(legacy);
  const ui={role:()=> 'admin',data,repo:{load:async()=>structuredClone(saved),save:async(k,v)=>saved=structuredClone(v)},c:{modal:(t,html)=>{document.querySelector('#body').innerHTML=html;}}};
  await openPayroll(ui,'2026-11');
  const select=document.querySelector('#psPerson');select.value=person.id;await select.onchange();
  const day=document.querySelector('[data-day="10"]'),closure=document.querySelector('[data-day="11"]');
  assert.match(day.querySelector('.psDayNotice').textContent,/Férié.*Armistice/);
  assert.match(day.querySelector('.psDayReview').textContent,/8 h/);
  assert.equal(day.querySelector('[data-k="hours"]').value,'0');
  assert.equal(day.querySelector('[data-k="nature"]').value,'Férié');
  assert.equal(day.querySelector('[data-k="reviewed"]').checked,false);
  assert.match(closure.querySelector('.psDayNotice').textContent,/Fermeture.*Inventaire/);
  assert.equal(closure.querySelector('[data-k="hours"]').value,'2');
  assert.equal(closure.querySelector('[data-k="nature"]').value,'Travail');
  assert.equal(day.querySelector('[data-standard]'),null);
  assert.equal(closure.querySelector('[data-standard]'),null);
  assert.match(document.querySelector('#psTotal').textContent,/Travail retenu : 2.00 h/);
  for(const [key,value] of [['nature','Travail'],['hours','1.5'],['note','Dépannage confirmé par le bureau']]){
   const field=day.querySelector(`[data-k="${key}"]`);field.value=value;field.oninput();
  }
  await document.querySelector('#psSave').onclick();
  await select.onchange();
  assert.equal(document.querySelector('[data-day="10"] [data-k="hours"]').value,'1.5');
  assert.match(document.querySelector('#psTotal').textContent,/Travail retenu : 3.50 h/);
 }finally{globalThis.document=oldDocument;dom.window.close();}
});

test('exported PDF prints calendar notices in red with correct work and totals in their columns',async()=>{
 const oldFetch=globalThis.fetch;globalThis.fetch=async url=>new Response(await readFile(url));
 let task;
 try{
  const days=monthSheet(data,person.id,'2026-11',legacy);
  const blob=await sheetPdf(person,'2026-11',days);
  const pdfjs=await import('../vendor/pdf.mjs');
  task=pdfjs.getDocument({data:new Uint8Array(await blob.arrayBuffer()),useSystemFonts:true});
  const pdf=await task.promise;assert.equal(pdf.numPages,1);
  const page=await pdf.getPage(1),{items}=await page.getTextContent(),ops=await page.getOperatorList();
  function workCell(label){
   const date=items.find(item=>item.str===label);
   return items.find(item=>item.transform?.[4]>250&&item.transform[4]<310&&Math.abs(item.transform[5]-date.transform[5])<0.5)?.str;
  }
  assert.equal(workCell('11/11'),'0.00');
  assert.equal(workCell('12/11'),'2.00');
  assert.equal(workCell('TOTAL'),'2.00');
  const colors=new Map();let fill;
  ops.fnArray.forEach((op,i)=>{
   if(op===pdfjs.OPS.setFillRGBColor)fill=ops.argsArray[i][0];
   if(op===pdfjs.OPS.showText)colors.set(ops.argsArray[i][0].map(glyph=>glyph.unicode||'').join(''),fill);
  });
  assert.equal(colors.get('Férié – Armistice de 1918'),'#a01c28');
  assert.equal(colors.get('Fermeture – Inventaire'),'#a01c28');
  assert.equal(colors.get('INT-2026-0012'),'#16344b');
 }finally{if(task)await task.destroy();globalThis.fetch=oldFetch;}
});
