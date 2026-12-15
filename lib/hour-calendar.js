import {absenceBadges} from './workforce-ui.js';
import {calendarDayNotice,dayNoticeBadges} from './calendar-day-notice.js';
import {schoolCalendarBadges} from './school-calendar.js';
import {calendarEvents} from './planning-reassign.js';
import {calendarLabel} from './calendar-preview.js';
import {planningSpan,planningSummary} from './person-planning.js';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function calendarClosure(ui,date){
 const notice=calendarDayNotice(ui.data.closures,date);if(!notice)return null;
 return {...notice,start:480,end:new Date(date+'T12:00:00').getDay()===5?960:1020};
}
function closureBand(closure,date,begin){
 if(!closure)return '';
 const stamp=closure.holiday?'FÉRIÉ':'FERMETURE';
 const description=[closure.holiday&&('Férié · '+closure.holiday),closure.label&&('Fermeture · '+closure.label)].filter(Boolean).join(', ');
 const hours='08:00–'+(closure.end===960?'16:00':'17:00');
 return `<div class="calendarClosureBand" data-closure-date="${date}" data-closure-start="08:00" data-closure-end="${closure.end===960?'16:00':'17:00'}" role="note" aria-label="${esc(description)}, ${hours}" style="top:calc(${closure.start-begin} * var(--minute));height:calc(${closure.end-closure.start} * var(--minute))"><span class="calendarClosureStamp">${stamp}</span><small>${hours}</small></div>`;
}
export function hourLayout(events,date){
 const day=new Date(date+'T00:00:00'),next=new Date(day);next.setDate(next.getDate()+1);
 const rows=events.filter(e=>e.status!=='annulee'&&new Date(e.start)<next&&new Date(e.end)>day).map(e=>{const a=new Date(Math.max(+day,+new Date(e.start))),b=new Date(Math.min(+next,+new Date(e.end)));return {e,start:a.getHours()*60+a.getMinutes(),end:+b===+next?1440:b.getHours()*60+b.getMinutes()};}).sort((a,b)=>a.start-b.start);
 let group=[],limit=-1;const finish=()=>{const lanes=[];for(const r of group){let lane=lanes.findIndex(end=>end<=r.start);if(lane<0)lane=lanes.length;lanes[lane]=r.end;r.lane=lane;}for(const r of group)r.columns=lanes.length;group=[];};
 for(const r of rows){if(r.start>=limit){finish();limit=-1;}group.push(r);limit=Math.max(limit,r.end);}finish();return rows;
}
export function hourWeek(ui,days){
 const dates=days.map(d=>d.toLocaleDateString('en-CA'));
 const events=calendarEvents(ui).map(e=>planningSpan(e,ui.data.people||[]));
 const layouts=dates.map(date=>hourLayout(events,date));
 const closures=dates.map(date=>calendarClosure(ui,date));
 const all=layouts.flat(),begin=Math.min(420,...all.map(r=>Math.floor(r.start/60)*60)),end=Math.max(1080,...all.map(r=>Math.ceil(r.end/60)*60));
 const time=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
 return `<div class="hourScroll"><div class="hourGrid" style="--days:${days.length};--span:${end-begin}"><div class="hourHead">Heures</div>${days.map((d,i)=>`<div class="hourHead"><button class="hourDayDetails" data-day-detail="${dates[i]}" aria-label="Voir les rendez-vous du ${dates[i]}">${esc(d.toLocaleDateString('fr-FR',{weekday:'short',day:'2-digit',month:'2-digit'}))}</button>${dayNoticeBadges(closures[i])}${absenceBadges(ui,dates[i])}${schoolCalendarBadges(ui,dates[i])}</div>`).join('')}<div class="hourAxis" style="height:calc(${end-begin} * var(--minute))">${Array.from({length:(end-begin)/60+1},(_,i)=>`<span style="top:calc(${i*60} * var(--minute))">${time(begin+i*60)}</span>`).join('')}</div>${layouts.map((rows,i)=>`<div class="hourDay" style="height:calc(${end-begin} * var(--minute))">${ui.canPlan()?Array.from({length:(end-begin)/30},(_,n)=>`<button class="hourSlot" data-slot-date="${dates[i]}" data-slot-time="${time(begin+n*30)}" style="top:calc(${n*30} * var(--minute))" aria-label="Planifier le ${dates[i]} à ${time(begin+n*30)}"></button>`).join(''):''}${closureBand(closures[i],dates[i],begin)}${rows.map(r=>`<button class="hourEvent ${esc(r.e.kind)} ${r.e.kind==='private'&&r.e.category==='Rendez-vous de chantier'?'privateSiteMeeting':''}" data-event="${esc(r.e.id)}" style="top:calc(${r.start-begin} * var(--minute));height:max(10px,calc(${r.end-r.start} * var(--minute)));left:${r.lane*100/r.columns}%;width:${100/r.columns}%" title="${esc(ui.linkLabel(r.e)+' · '+ui.teamNames(r.e.teamIds))}"><b>${time(r.start)}–${time(r.end)}</b><strong>${esc(calendarLabel(ui,r.e))}</strong></button>`).join('')}</div>`).join('')}</div></div>`;
}
