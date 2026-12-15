import {publicHolidayLabel} from './public-holidays.js';
import {payrollRows,closureAt,isNoticeLeave} from './workforce.js';
import {standardDayHours,isoDate,isOutsideEmployment,eventKindLabel} from './ops.js';
import {installPdfFonts} from './pdf-fonts.js';
import {addPdfLogo} from './pdf-logo.js';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function shortWorkLabel(value){
 const s=String(value||'');const project=s.match(/(?<![A-Za-z0-9-])20\d{2}-\d{4,8}[_ ][^;·\n]*/g);
 if(project)return project.map(x=>x.replaceAll('_',' ').trim()).join(' / ');
 const refs=s.match(/\b(?:INT|VIS|VAD)-20\d{2}-\d+/g);return refs?[...new Set(refs)].join(' / '):'';
}
export const PAYROLL_COLUMNS=[['Travail','Travail'],['Maladie','Maladie'],['Sans solde','Sans solde'],['Congés payés','Congés payés'],['École','École'],['Autre','Autres*']];
export function payrollCells(day){return PAYROLL_COLUMNS.map(([nature])=>(nature==='Autre'?!PAYROLL_COLUMNS.slice(0,5).some(([n])=>n===day.nature):day.nature===nature)?Number(day.hours)||0:0);}
export function fridayExtra(person,day){
 return (person.role==='apprenti'||Number(person.weeklyTarget)===35)&&new Date(day.date+'T12:00:00').getDay()===5&&day.nature==='Travail'?Math.max(0,Number(day.hours||0)-3):0;
}
const standardDayNote='Journée contractuelle retenue par le bureau, hors pause déjeuner';
const extendedFridayNote='Vendredi confirmé par le bureau : 8h–16h, pause déjeuner 1h, soit 7h travaillées (4h en plus à valider en paie).';
const presetNotes=new Set([standardDayNote,extendedFridayNote]);
const trainingLabel='Habilitation électrique';

function activityLine(row){
 // Only retain the course name from a free appointment, which may contain private instructions.
 if(row.type===eventKindLabel('free')&&/\bhabilitations?\s+[eé]lectriques?\b/i.test(row.label))return trainingLabel;
 return [row.type,row.ref,row.label].filter(Boolean).join(' · ');
}

export function monthSheet(data,personId,month,saved={}){
 const person=data.people.find(p=>p.id===personId);
 if(!person)throw Error('Salarié introuvable.');
 const facts=payrollRows({...data,people:[person]},month);
 const [year,number]=month.split('-').map(Number),daysInMonth=new Date(year,number,0).getDate();
 return Array.from({length:daysInMonth},(_,index)=>{
  const date=isoDate(new Date(year,number-1,index+1,12));
  const rows=facts.filter(row=>row.date===date);
  const actual=rows.reduce((sum,row)=>sum+row.actual,0),fingerprint=JSON.stringify(rows);
  const holiday=publicHolidayLabel(date),period=closureAt(data.closures,date);
  const closure=period?(period.label||'Fermeture de l’entreprise'):'';
  const employmentNotice=isOutsideEmployment(person,date)?'Hors contrat':isNoticeLeave(person,date)?'Préavis dispensé':'';
  const nonWorkingDay=Boolean(holiday||closure||employmentNotice);
  const old=saved.days?.find(day=>day.date===date);
  const note=old?.note||'';
  const previouslyNonWorking=Boolean(old?.holiday||old?.closure||old?.employmentNotice);
  // Older sheets stored both the proposed contract hours and manual corrections in "hours".
  // The old presets and bulk review could be used before the calendar identified the holiday.
  const explicitEntry=old && !old.calendarDefault && (
   (previouslyNonWorking&&old.calendarDefault===false) ||
   (old.nature&&old.nature!=='Travail') ||
   (note.trim()&&!presetNotes.has(note.trim()))
  );
  const useCalendarHours=nonWorkingDay&&!explicitEntry;
  // On a normal day, an existing contractual preset remains until the office edits it.
  const wasPreset=old?.calendarDefault===true;
  const calendarDefault=nonWorkingDay?useCalendarHours:wasPreset&&!previouslyNonWorking;
  const followActual=nonWorkingDay?useCalendarHours:wasPreset&&previouslyNonWorking;
  const hours=followActual?actual:(old?.hours??actual);
  const nature=useCalendarHours&&!actual?(employmentNotice||(holiday?'Férié':'Fermeture à qualifier')):
   followActual?'Travail':(old?.nature||'Travail');
  const changed=Boolean(old&&(old.fingerprint!==fingerprint||(old.holiday||'')!==holiday||
   (old.closure||'')!==closure||(old.employmentNotice||'')!==employmentNotice||
   Number(old.hours)!==Number(hours)||(old.nature||'Travail')!==nature));
  const previousWorkHours=useCalendarHours&&(old?.nature||'Travail')==='Travail'&&
   Number(old?.hours)>0&&Number(old.hours)!==hours?Number(old.hours):
   useCalendarHours&&!old?.reviewed?(old?.previousWorkHours??null):null;
  const actualSchedule=rows.filter(r=>r.actualStart&&r.actualEnd).map(r=>{
   const time=value=>new Date(value).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
   return time(r.actualStart)+'–'+time(r.actualEnd)+' · pause '+r.actualPauseHours+' h';
  }).join(' ; ');
  return {
   date,actual,actualSchedule,standard:nonWorkingDay?0:standardDayHours(person,date),
   details:rows.filter(r=>r.type!=='Jour férié'&&r.type!=='Fermeture entreprise'&&r.type!=='Préavis dispensé')
    .map(activityLine).join(' ; '),
   fingerprint,holiday,closure,employmentNotice,hours,nature,calendarDefault,previousWorkHours,
   note:followActual&&presetNotes.has(note.trim())?'':note,reviewed:Boolean(old?.reviewed&&!changed),changed
  };
 });
}
export function validateSheet(days,{requireReason=true}={}){
 for(const d of days){
  if(!Number.isFinite(Number(d.hours))||Number(d.hours)<0||Number(d.hours)>24)
   throw Error(d.date+' : saisissez une durée entre 0 et 24 heures.');
  const reason=(d.note||'').trim();
  if(requireReason&&Number(d.hours)!==Number(d.actual)&&
   (!reason||((d.holiday||d.closure||d.employmentNotice)&&d.nature==='Travail'&&presetNotes.has(reason))))
   throw Error(d.date+' : ajoutez un motif pour la différence avec le pointage terrain.');
 }
}
function activityDescription(day,compact=false){
 const details=String(day.details||'');
 const work=shortWorkLabel(details);
 if(details.split(' ; ').includes(trainingLabel))return [trainingLabel,work].filter(Boolean).join(' · ');
 return work||(compact?'':details.replace(/\b[A-Z0-9]{20,}\b/g,'').trim());
}
function calendarLabels(day){
 const labels=[];
 if(day.employmentNotice)labels.push(day.employmentNotice);
 if(day.holiday)labels.push('Férié – '+day.holiday);
 if(day.closure)labels.push(/^fermeture\b/i.test(day.closure)?day.closure:'Fermeture – '+day.closure);
 return labels;
}
export async function sheetPdf(person,month,days){
 const {jsPDF}=await import('../vendor/jspdf.js');const p=new jsPDF();await installPdfFonts(p);
 const r=await fetch(new URL('../assets/logo.png',import.meta.url));if(!r.ok)throw Error('Logo OPUS indisponible.');addPdfLogo(p,new Uint8Array(await r.arrayBuffer()),12,10,43,14);
 p.setTextColor(12,61,99);p.setFont('OpusSans','bold');p.setFontSize(15);p.text('FICHE MENSUELLE D’HEURES',198,18,{align:'right'});
 p.setFontSize(11);p.text(person.name+' — '+month,12,34);p.setFont('OpusSans','normal');p.setFontSize(8);p.text('Matricule : '+(person.employeeCode||'—')+' | Heures retenues et validées par le bureau',12,40);
 p.text('Heures de travail hors pause déjeuner. Ne pas déduire la pause une seconde fois.',12,46);
 const widths=[14,64,18,18,18,20,16,18],heads=['Jour','Chantier / intervention',...PAYROLL_COLUMNS.map(c=>c[1])];let y=53;
 const compact=(text,width)=>{
  if(p.getTextWidth(text)<=width)return text;
  let left=0,right=text.length;
  while(left<right){
   const middle=Math.ceil((left+right)/2);
   if(p.getTextWidth(text.slice(0,middle)+'…')<=width)left=middle;
   else right=middle-1;
  }
  return text.slice(0,left).trimEnd()+'…';
 };
 const ink=[22,52,75],red=[160,28,40];
 function row(values,h,{header=false,highlight=false,activity=[]}={}){
  let x=12;
  for(let i=0;i<values.length;i++){
   const w=widths[i],align=i<2?'left':'right',left=i<2?x+1.5:x+w-1.5;
   p.setFillColor(...(header?[12,61,99]:highlight?[255,241,170]:[248,250,252]));
   p.setDrawColor(213,225,234);p.rect(x,y,w,h,'FD');
   p.setFont('OpusSans',header?'bold':'normal');p.setFontSize(7.1);
   p.setTextColor(...(header?[255,255,255]:ink));
   if(header){
    const lines=p.splitTextToSize(String(values[i]),w-3);
    p.text(lines,left,y+(h-lines.length*2.7)/2+2,{align,lineHeightFactor:1.1});
   }else if(i===1&&activity.length){
    activity.forEach(({text,notice},j)=>{
     p.setTextColor(...(notice?red:ink));p.setFont('OpusSans',notice?'bold':'normal');
     p.text(compact(text,w-3),left,y+(h-(activity.length-1)*3)/2+0.9+j*3);
    });
   }else{
    p.text(compact(String(values[i]),w-3),left,y+h/2+1,{align});
   }
   x+=w;
  }
  y+=h;
 }
 function continueTable(){
  p.addPage();p.setFont('OpusSans','bold');p.setTextColor(12,61,99);p.setFontSize(11);
  p.text(person.name+' — '+month,12,16);y=21;row(heads,10,{header:true});
 }
 row(heads,10,{header:true});const totals=Array(6).fill(0);
 for(const d of days){
  const cells=payrollCells(d),labels=calendarLabels(d),work=activityDescription(d,!labels.length);
  cells.forEach((v,i)=>totals[i]+=v);
  const activity=labels.map(text=>({text,notice:true}));
  if(work&&activity.length)activity.push({text:work,notice:false});
  const height=Math.max(5.7,activity.length*3+1.9);
  if(y+height>274)continueTable();
  const numbers=cells.map((v,i)=>v||i===0&&labels.length?v.toFixed(2):'—');
  row([d.date.slice(8)+'/'+d.date.slice(5,7),work||'—',...numbers],height,{activity,highlight:fridayExtra(person,d)>0});
 }
 if(y+25>274)continueTable();
 row(['TOTAL','Heures du mois',...totals.map(v=>v.toFixed(2))],8,{header:true});
 y+=7;p.setTextColor(40,65,85);p.setFont('OpusSans','normal');p.setFontSize(8);p.text('* Autres : fermetures à qualifier et autres natures. Détail conservé dans l’application.',12,y);y+=5;
 p.text('Les absences sont présentées séparément des heures de travail.',12,y);
 const extras=days.filter(d=>fridayExtra(person,d)>0);
 if(extras.length){
  p.addPage();p.setFontSize(14);p.setTextColor(12,61,99);p.text('VENDREDIS APPRENTI — HEURES EN PLUS',12,20);
  p.setFontSize(10);p.text(person.name+' — '+month,12,29);
  p.setFontSize(8);p.text('Heures supplémentaires proposées au comptable, à valider avec le total hebdomadaire.',12,38);
  p.text('Déjà incluses dans le travail du mois : ne pas les ajouter une seconde fois.',12,44);
  let yy=54;for(const d of extras){
   const lines=p.splitTextToSize(d.date+' · '+Number(d.hours).toFixed(2)+' h travaillées · '+fridayExtra(person,d).toFixed(2)+' h en plus\n'+(d.actualSchedule||'Horaires détaillés non pointés')+(d.note?'\nBureau : '+d.note:''),178);
   const h=lines.length*4+8;if(yy+h>275){p.addPage();yy=20;}
   p.setFillColor(255,241,170);p.rect(12,yy,186,h,'F');p.text(lines,16,yy+6);yy+=h+4;
  }
  p.text('Total signalé : '+extras.reduce((n,d)=>n+fridayExtra(person,d),0).toFixed(2)+' h',12,yy+6);
 }
 for(let page=1;page<=p.getNumberOfPages();page++){p.setPage(page);p.setFillColor(255,255,255);p.rect(10,281,190,10,'F');p.setFontSize(7);p.setTextColor(40,65,85);p.text('OPUS ELEC · Synthèse préparatoire à la paie · '+month+' · '+page+'/'+p.getNumberOfPages(),12,286);}
 return p.output('blob');
}
export async function openPayroll(ui,month){
 if(ui.role()!=='admin')return;
 ui.c.modal('Fiches mensuelles par salarié',`<p><strong>Saisissez uniquement les heures de travail, pause déjeuner déjà déduite.</strong> Du lundi au jeudi : 8h–17h moins 1h de pause = 8h. Vendredi : 8h–16h moins 1h = 7h, soit 39h par semaine. Apprentis : vendredi 8h–11h sans pause = 3h, soit 35h par semaine.</p><p>Le pointage terrain reste intact. Corrigez les heures retenues pour la paie, indiquez leur nature et le motif. Les absences et l’école sont rappelées pour contrôle.</p><label>Salarié<select id="psPerson"><option value="">Choisir</option>${ui.data.people.filter(p=>p.type!=='external').map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></label><p id="psStatus" role="status"></p><div id="psBody"></div>`);
 const select=document.getElementById('psPerson'),body=document.getElementById('psBody'),status=document.getElementById('psStatus');let dirty=false,serial=0;
 select.onchange=async()=>{if(dirty&&!confirm('Abandonner les modifications non enregistrées ?')){select.value=select.dataset.previous||'';return;}select.dataset.previous=select.value;dirty=false;const personId=select.value,call=++serial;body.replaceChildren();if(!personId)return;status.textContent='Chargement…';try{
 const key='payroll_'+month+'_'+personId;let saved=await ui.repo.load(key,{});if(call!==serial)return;const days=monthSheet(ui.data,personId,month,saved),person=ui.data.people.find(p=>p.id===personId);status.textContent=month+' · '+person.name;
 const apprentice=person.role==='apprenti'||Number(person.weeklyTarget)===35;
 function dayRow(d,i){
  const labels=calendarLabels(d),date=esc(d.date),detail=activityDescription(d);
  return `<tr data-day="${i}"><td>${date}
   ${labels.map(label=>`<strong class="psDayNotice">${esc(label)}</strong>`).join('')}
   ${detail?`<small class="psDayDetail">${esc(detail)}</small>`:''}
   ${d.previousWorkHours!=null?`<small class="psDayReview">Ancienne valeur de travail : ${esc(d.previousWorkHours)} h. Vérifiez les heures retenues.</small>`:d.changed?'<small class="psDayReview">Sources modifiées, à revérifier.</small>':''}</td>
   <td>${d.actual.toFixed(2)} h<small class="psDayDetail">${esc(d.actualSchedule||'')}</small></td>
   <td><input data-k="hours" aria-label="Heures retenues le ${date}" type="number" min="0" max="24" step="0.25" value="${d.hours}" style="width:90px">
   ${!labels.length?`<button type="button" data-standard="${i}">Journée prévue (${d.standard} h)</button>`:''}
   ${!labels.length&&apprentice&&new Date(d.date+'T12:00:00').getDay()===5?`<button type="button" data-friday="${i}" style="background:#fff1aa;color:#594300">Confirmer vendredi 8h–16h · pause 1h</button>`:''}
   <span data-extra-hours style="display:block;background:#fff1aa;color:#594300"></span></td>
   <td><select data-k="nature" aria-label="Nature des heures le ${date}">${['Travail','École','Congés payés','Maladie','Sans solde',...(d.holiday||d.nature==='Férié'?['Férié']:[]),...['Préavis dispensé','Hors contrat'].filter(n=>n===d.employmentNotice||n===d.nature),'Fermeture à qualifier','Autre'].map(n=>`<option ${n===d.nature?'selected':''}>${n}</option>`).join('')}</select></td>
   <td><textarea data-k="note" aria-label="Motif le ${date}" rows="2" placeholder="Motif de correction…">${esc(d.note)}</textarea></td>
   <td><input data-k="reviewed" aria-label="Journée du ${date} vérifiée" type="checkbox" ${d.reviewed?'checked':''}></td></tr>`;
 }
 body.innerHTML=`<p>« Journée prévue » applique ${apprentice?'35':'39'} h par semaine, y compris les horaires du vendredi. Pour déclarer des heures travaillées pendant un jour férié ou une fermeture, choisissez « Travail », saisissez les heures et indiquez le motif.</p><div class="psTableWrap"><table class="psTable"><thead><tr><th>Jour / activité</th><th>Terrain</th><th>Heures retenues<br>(hors déjeuner)</th><th>Nature</th><th>Motif</th><th>Vérifié</th></tr></thead><tbody>${days.map(dayRow).join('')}</tbody></table></div><div class="psFooter"><p id="psTotal"></p><p id="psFeedback" role="status" aria-live="polite"></p><div class="actionRow"><button id="psSave">Enregistrer la fiche</button><button id="psReview" class="secondary">Valider toutes les journées relues</button><button id="psPdf">Enregistrer et exporter le PDF de ce salarié</button></div></div>`;
 const total=()=>{body.querySelectorAll('[data-day]').forEach(tr=>{const h=fridayExtra(person,days[+tr.dataset.day]);tr.querySelector('[data-extra-hours]').textContent=h?'Heures supplémentaires à valider : '+h.toFixed(2)+' h':'';});const work=days.reduce((n,d)=>n+payrollCells(d)[0],0),all=days.reduce((n,d)=>n+Number(d.hours||0),0);document.getElementById('psTotal').textContent='Travail retenu : '+work.toFixed(2)+' h · Autres natures : '+(all-work).toFixed(2)+' h';};total();
 body.querySelectorAll('[data-k]').forEach(el=>el.oninput=()=>{const d=days[+el.closest('tr').dataset.day];d[el.dataset.k]=el.type==='checkbox'?el.checked:el.dataset.k==='hours'?Number(el.value):el.value;if(el.dataset.k==='hours'||el.dataset.k==='nature')d.calendarDefault=false;if(el.dataset.k!=='reviewed'){d.reviewed=false;el.closest('tr').querySelector('[data-k=reviewed]').checked=false;}dirty=true;total();});
 body.querySelectorAll('[data-standard]').forEach(b=>b.onclick=()=>{const d=days[+b.dataset.standard],tr=b.closest('tr');d.hours=d.standard;d.calendarDefault=true;if(!d.note.trim()){d.note='Journée contractuelle retenue par le bureau, hors pause déjeuner';tr.querySelector('[data-k=note]').value=d.note;}d.reviewed=false;tr.querySelector('[data-k=hours]').value=d.hours;tr.querySelector('[data-k=reviewed]').checked=false;dirty=true;total();});
 body.querySelectorAll('[data-friday]').forEach(b=>b.onclick=()=>{const d=days[+b.dataset.friday],tr=b.closest('tr');d.hours=7;d.nature='Travail';d.calendarDefault=false;d.note='Vendredi confirmé par le bureau : 8h–16h, pause déjeuner 1h, soit 7h travaillées (4h en plus à valider en paie).';d.reviewed=false;tr.querySelector('[data-k=hours]').value=7;tr.querySelector('[data-k=nature]').value='Travail';tr.querySelector('[data-k=note]').value=d.note;tr.querySelector('[data-k=reviewed]').checked=false;dirty=true;total();});
 const feedback=(message,error=false)=>{status.textContent=message;const f=document.getElementById('psFeedback');f.textContent=message;f.className=error?'psError':'psSuccess';};
 document.getElementById('psReview').onclick=()=>{if(!confirm('Confirmez-vous avoir relu toutes les dates, heures, natures et motifs de ce mois ?'))return;days.forEach(d=>d.reviewed=true);body.querySelectorAll('[data-k=reviewed]').forEach(i=>i.checked=true);dirty=true;feedback('Journées marquées comme relues. Enregistrez ou exportez la fiche.');};
 let saving=false;const save=async(exportPdf)=>{
  if(saving)return;saving=true;select.disabled=true;body.querySelectorAll('button,input,select,textarea').forEach(b=>b.disabled=true);let recorded=false;
  feedback('Enregistrement en cours…');
  try{
   if(ui.role()!=='admin')throw Error('Accès réservé au gérant.');
   validateSheet(days,{requireReason:false});
   const current=await ui.repo.load(key,{});if(JSON.stringify(current)!==JSON.stringify(saved))throw Error('Cette fiche a changé sur un autre ordinateur. Rouvrez-la avant de modifier.');
   const next={personId,month,days:structuredClone(days),updatedAt:new Date().toISOString(),by:ui.c.getUser?.()?.displayName||'Administrateur',history:[...(saved.history||[]),{at:new Date().toISOString(),days:saved.days||[]}]};
   await ui.repo.save(key,next);saved=next;dirty=false;recorded=true;feedback('Fiche enregistrée dans OPUS. Vous pouvez continuer à la compléter.');
   if(exportPdf){
    validateSheet(days);const pending=days.filter(d=>!d.reviewed);if(pending.length)throw Error(pending.length+' journée(s) à vérifier, à partir du '+pending[0].date+'. Cochez les journées relues ou utilisez le bouton de validation du mois.');
    feedback('Fiche enregistrée. Création du PDF…');
    ui.c.download(await sheetPdf(person,month,days),'OPUS_HEURES_'+person.name.replace(/[^a-z0-9]/gi,'_')+'_'+month+'.pdf');feedback('Fiche enregistrée et PDF téléchargé.');
   }
  }catch(e){feedback((recorded?'Fiche enregistrée ; PDF non exporté. ':'Enregistrement non effectué. ')+e.message,true);}
  finally{saving=false;select.disabled=false;body.querySelectorAll('button,input,select,textarea').forEach(b=>b.disabled=false);}
 };
 document.getElementById('psSave').onclick=()=>save(false);document.getElementById('psPdf').onclick=()=>save(true);
 }catch(e){status.textContent=e.message;}};
}
