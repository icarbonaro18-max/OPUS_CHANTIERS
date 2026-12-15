import {publicHolidayLabel} from './public-holidays.js';
import {personPlan,isOwnerSchedule} from './person-planning.js';
import {isoDate,addDays,isWithin,isOutsideEmployment,isNoticeLeave,standardDayHours,durationHours,isSchoolDay,eventKindLabel} from './ops.js?v=3.4.2';
export {isNoticeLeave};
export const ABSENCE_TYPES={conge:'Congés payés',maladie:'Maladie',sans_solde:'Congé sans solde',preavis_dispense:'Préavis dispensé',autre:'Autre absence'};
export const validDate=s=>/^\d{4}-\d{2}-\d{2}$/.test(s||'')&&new Date(s+'T12:00:00').toISOString().slice(0,10)===s;
export function validatePeriods(periods){for(const p of periods)if(!validDate(p.start)||!validDate(p.end)||p.end<p.start)throw new Error('Chaque période doit avoir une date de début et de fin valides, dans cet ordre.');}
export function closureAt(closures,date){return (closures||[]).find(p=>p.start&&p.end&&isWithin(date,p.start,p.end));}
export function absenceAt(person,date){return (person.absences||[]).filter(p=>p.start&&p.end&&isWithin(date,p.start,p.end));}
export function absenceLabel(a){return ABSENCE_TYPES[a.type]||a.label||'Absence à qualifier';}
export function blockedAssignments(data,date,teamIds=[]){
 const closure=closureAt(data.closures,date);
 if(closure&&(!teamIds.length||teamIds.some(id=>!isOwnerSchedule(data.people.find(p=>p.id===id)))))
  return ['Entreprise fermée : '+(closure.label||'Fermeture')];
 return teamIds.flatMap(id=>{
  const person=data.people.find(p=>p.id===id);
  if(!person)return ['Ressource inconnue'];
  if(person.active===false)return [person.name+' : inactif'];
  if(isOutsideEmployment(person,date)||isNoticeLeave(person,date))return [person.name+' : Indisponible'];
  const absences=absenceAt(person,date);
  if(absences.length)return [person.name+' : '+absences.map(absenceLabel).join(', ')];
  if(isSchoolDay(person,date))return [person.name+' : école'];
  return [];
 });
}
export function payrollRows(data,month){
 if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw new Error('Choisissez un mois valide.');
 const [y,m]=month.split('-').map(Number),last=new Date(y,m,0,23,59,59),rows=[],seenActual=new Set();
 // Calendar facts only. Leave payroll treatment, leave-day counting and overtime to payroll.
 for(const p of data.people.filter(p=>p.type!=='external'))for(let d=new Date(y,m-1,1,12);d<=last;d=addDays(d,1)){
  const date=isoDate(d),dayHours=standardDayHours(p,date),absences=absenceAt(p,date),closed=closureAt(data.closures,date),holiday=publicHolidayLabel(date),school=isSchoolDay(p,date);
  const outside=isOutsideEmployment(p,date);
  const push=(values)=>rows.push({person:p.name,employeeCode:p.employeeCode||'',date,actual:0,planned:0,absenceHours:0,type:'',ref:'',label:'',alert:'',...values});
  const events=data.events.filter(e=>e.status!=='annulee'&&(e.teamIds||[]).includes(p.id)&&isoDate(e.start)===date);
  const linked=new Set(events.map(e=>e.kind+'|'+e.linkId));
  const extra=[];for(const [kind,list] of [['intervention',data.interventions],['visit',data.visits]])for(const x of list||[])if((x.teamIds||[]).includes(p.id)&&x.actualStart&&x.actualEnd&&isoDate(x.actualStart)===date&&!linked.has(kind+'|'+x.id))extra.push({kind,linkId:x.id,title:x.number,start:x.actualStart,end:x.actualEnd});
  let actual=0;
  for(const e of [...events,...extra]){
   const x=(e.kind==='intervention'?data.interventions:e.kind==='visit'?data.visits:[])?.find(x=>x.id===e.linkId);
   if(x?.status==='annulee')continue;
   const actualKey=p.id+'|'+e.kind+'|'+e.linkId+'|'+date;const entityActual=x?.actualStart&&x?.actualEnd&&isoDate(x.actualStart)===date&&!seenActual.has(actualKey);const actualPair=entityActual?[x.actualStart,x.actualEnd,x.pauseHours]:!x?.actualStart&&e.actualStart&&e.actualEnd&&isoDate(e.actualStart)===date?[e.actualStart,e.actualEnd,e.actualPauseHours]:null;if(entityActual)seenActual.add(actualKey);
   const h=actualPair?durationHours(...actualPair):0;actual+=h;
   push({type:eventKindLabel(e.kind),ref:x?.number||e.linkId,label:x?.clientName||e.title||'',actual:h,actualStart:actualPair?.[0]||'',actualEnd:actualPair?.[1]||'',actualPauseHours:actualPair?.[2]||0,planned:personPlan(e,p).hours,alert:outside||absences.length||closed||holiday||school?'Chevauchement avec indisponibilité : à vérifier':actualPair?'':'Horaires réels non renseignés'});
  }
  // Keep the source records for review, even when employment dates were corrected later.
  if(outside)continue;
  if(absences.length)push({type:absences.map(absenceLabel).join(' / '),absenceHours:holiday?0:dayHours,label:absences.map(a=>a.start+' → '+a.end).join(' ; '),alert:absences.length>1?'Absences superposées : à vérifier':holiday?'Pendant un jour férié : à vérifier':closed?'Pendant fermeture : ne pas compter deux fois':''});
  const reportCalendarDay=p.active!==false||absences.length||events.length||extra.length;
  if(holiday&&reportCalendarDay)push({type:'Jour férié',label:holiday,alert:'Aucune heure de travail ajoutée pour le jour férié'});
  if(closed&&reportCalendarDay)push({type:'Fermeture entreprise',label:closed.label||'Fermeture',alert:'Motif de paie individuel à confirmer ; aucune imputation automatique en congés'});
  if(school&&!absences.length&&!closed&&!holiday)push({type:'École',planned:dayHours,label:'Centre de formation',alert:'Présence à confirmer'});
  if(p.active!==false&&dayHours&&!actual&&!absences.length&&!closed&&!holiday&&!school&&!events.length&&!extra.length)push({type:'À compléter',alert:'Aucun horaire réel ni absence renseignée'});
 }
 return rows;
}
export function payrollCsv(data,month){const cols=[['person','Salarié'],['employeeCode','Matricule'],['date','Date'],['type','Nature'],['ref','Référence'],['label','Client / détail'],['actual','Heures réalisées déclarées'],['planned','Heures planifiées (non validées)'],['absenceHours','Horaire théorique concerné par absence (h)'],['alert','Contrôle bureau / paie']];const cell=v=>'"'+String(v??'').replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"';return '\ufeff'+[cols.map(c=>c[1]),...payrollRows(data,month).map(r=>cols.map(([k])=>typeof r[k]==='number'?r[k].toFixed(2).replace('.',','):r[k]))].map(r=>r.map(cell).join(';')).join('\r\n');}
