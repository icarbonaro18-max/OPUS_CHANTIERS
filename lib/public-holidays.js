// Jours fériés nationaux du calendrier français (régime général).
const fixedHolidays = [
  ['01-01', 'Jour de l’an'],
  ['05-01', 'Fête du Travail'],
  ['05-08', 'Victoire de 1945'],
  ['07-14', 'Fête nationale'],
  ['08-15', 'Assomption'],
  ['11-01', 'Toussaint'],
  ['11-11', 'Armistice de 1918'],
  ['12-25', 'Noël'],
];
const holidaysByYear = new Map();

// Comput grégorien de Meeus/Jones/Butcher. Le résultat est le dimanche de Pâques.
function easterSunday(year) {
  const cycle = year % 19;
  const century = Math.floor(year / 100);
  const yearInCentury = year % 100;
  const solarCorrection = century - Math.floor(century / 4);
  const lunarCorrection = Math.floor((century - Math.floor((century + 8) / 25) + 1) / 3);
  const epact = (19 * cycle + solarCorrection - lunarCorrection + 15) % 30;
  const weekdayOffset = (32 + 2 * (century % 4) + 2 * Math.floor(yearInCentury / 4) - epact - yearInCentury % 4) % 7;
  const leapCorrection = Math.floor((cycle + 11 * epact + 22 * weekdayOffset) / 451);
  const calendarOffset = epact + weekdayOffset - 7 * leapCorrection + 114;
  return new Date(Date.UTC(year, Math.floor(calendarOffset / 31) - 1, calendarOffset % 31 + 1));
}

function holidaysForYear(year) {
  const holidays = new Map(fixedHolidays);
  const easter = easterSunday(year);
  for (const [daysAfterEaster, label] of [[1, 'Lundi de Pâques'], [39, 'Ascension'], [50, 'Lundi de Pentecôte']]) {
    const day = new Date(easter);
    day.setUTCDate(day.getUTCDate() + daysAfterEaster);
    const key = day.toISOString().slice(5, 10);
    const fixed = holidays.get(key);
    holidays.set(key, fixed ? `${fixed} / ${label}` : label);
  }
  return holidays;
}

export function publicHolidayLabel(isoDate) {
  if (typeof isoDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '';
  const year = Number(isoDate.slice(0, 4));
  if (year < 1583) return '';
  if (!holidaysByYear.has(year)) holidaysByYear.set(year, holidaysForYear(year));
  return holidaysByYear.get(year).get(isoDate.slice(5)) || '';
}
