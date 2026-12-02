import {publicHolidayLabel} from './public-holidays.js';
import {closureAt} from './workforce.js';

const escapeText=value=>String(value).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));

export function calendarDayNotice(closures,date){
  if(!date)return null;
  const holiday=publicHolidayLabel(date);
  const closed=closureAt(closures,date);
  if(!closed&&!holiday)return null;
  const label=closed?(closed.label||'Entreprise fermée'):'';
  return holiday?{label,holiday}:{label};
}

export function dayNoticeBadges(notice){
  if(!notice)return '';
  const holiday=notice.holiday?`<span class="calendarClosureBadge" data-day-status="holiday"><strong>Férié</strong> · ${escapeText(notice.holiday)}</span>`:'';
  const closure=notice.label?`<span class="calendarClosureBadge" data-day-status="closure"><strong>Fermeture</strong> · ${escapeText(notice.label)}</span>`:'';
  return holiday+closure;
}

export function bindCalendarDateNotice(ui,input){
  const notice=input.ownerDocument.createElement('span');
  notice.className='calendarDateNotice';
  notice.setAttribute('aria-live','polite');
  input.after(notice);
  const show=()=>{notice.innerHTML=dayNoticeBadges(calendarDayNotice(ui.data.closures,input.value.slice(0,10)));};
  input.addEventListener('input',show);
  input.addEventListener('change',show);
  show();
}
