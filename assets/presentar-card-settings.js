(function (root) {
  'use strict';

  function webUrl(value, allowContactLinks = false) {
    const text = String(value || '').trim();
    if (!text || /[\u0000-\u001f\u007f\\]/.test(text)) return '';
    if (allowContactLinks && /^(mailto|tel):[^\s]+$/i.test(text)) return text;
    if (/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^https?:\/\//i.test(text)
        && !/^[^/:]+[.][^/:]+:\d+(?:\/|$)/.test(text)) return '';
    try {
      const url = new URL(/^https?:\/\//i.test(text) ? text : 'https://' + text.replace(/^\/\//, ''));
      if (!url.hostname.includes('.') || url.username || url.password) return '';
      if (url.hostname === 'linkedin.com' || url.hostname.endsWith('.linkedin.com')) {
        url.searchParams.delete('viewAsMember');
      }
      return url.href;
    } catch {
      return '';
    }
  }

  function html(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => (
      {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]
    ));
  }

  function whatsappNumber(value) {
    const source = String(value || '').trim();
    const digits = source.replace(/\D/g, '');
    if (source.startsWith('+') && !digits.startsWith('54')) return digits;
    if (digits.startsWith('549') && digits.length === 13) return digits;
    if (digits.startsWith('54') && digits.length === 12) return '549' + digits.slice(2);
    if (digits.length === 10) return '549' + digits;
    return digits;
  }

  // National holidays and nationwide tourist closures, per the published 2026 and 2027 calendars.
  // https://www.argentina.gob.ar/feriados
  // https://www.argentina.travel/novedades/feriados-en-argentina-2027-calendario-para-planificar-tu-viaje
  const holidays = new Set([
    '2026-01-01','2026-02-16','2026-02-17','2026-03-23','2026-03-24','2026-04-02','2026-04-03',
    '2026-05-01','2026-05-25','2026-06-15','2026-06-20','2026-07-09','2026-07-10','2026-08-17',
    '2026-10-12','2026-11-23','2026-12-07','2026-12-08','2026-12-25',
    '2027-01-01','2027-02-08','2027-02-09','2027-03-24','2027-03-26','2027-04-02',
    '2027-05-01','2027-05-25','2027-06-20','2027-06-21','2027-07-09','2027-08-16',
    '2027-10-11','2027-11-20','2027-12-08','2027-12-25'
  ]);
  const fixedHolidays = new Set(['01-01','03-24','04-02','05-01','05-25','06-20','07-09','12-08','12-25']);
  const localTime = new Intl.DateTimeFormat('en-CA', {
    timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',hourCycle:'h23'
  });
  const dateKey = utcDate => utcDate.toISOString().slice(0,10);
  const clockParts = now => {
    const parts = Object.fromEntries(localTime.formatToParts(now).map(({type,value})=>[type,value]));
    return {date:parts.year+'-'+parts.month+'-'+parts.day,minutes:+parts.hour*60 + +parts.minute};
  };
  function validDates(value) {
    return [...new Set(String(value || '').split(/[\s,;]+/).filter(Boolean))].filter(date=>{
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
      const parsed = new Date(date+'T00:00:00Z');
      return !Number.isNaN(+parsed) && dateKey(parsed)===date;
    });
  }

  function bookingHours(value) {
    const match = String(value || '').match(/\b([01]?\d|2[0-3])(?::([0-5]\d))?\s*(?:h(?:s)?\.?\s*)?(?:a|[-–—]|hasta)\s*([01]?\d|2[0-4])(?::([0-5]\d))?\b/i);
    const range = match ? [Number(match[1])*60+Number(match[2]||0),Number(match[3])*60+Number(match[4]||0)] : [540,1020];
    return range[1]>range[0] && range[1]<=1440 ? range : [540,1020];
  }

  function bookingSlots(date, hours, blockedDates, now = new Date()) {
    const today = clockParts(now);
    if (date < today.date || holidays.has(date) || fixedHolidays.has(date.slice(5)) || blockedDates.includes(date)) return [];
    const weekday = new Date(date+'T00:00:00Z').getUTCDay();
    if (weekday===0 || weekday===6) return [];
    const [opening,closing] = bookingHours(hours);
    const slots = [];
    for (let minutes=opening;minutes+60<=closing;minutes+=60) {
      if (date===today.date && minutes<=today.minutes) continue;
      slots.push(String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0'));
    }
    return slots;
  }

  const settings = {webUrl,html,whatsappNumber,dateKey,clockParts,validDates,bookingSlots};
  if (typeof module!=='undefined' && module.exports) module.exports=settings;
  else root.PresentarCardSettings=settings;
})(globalThis);
