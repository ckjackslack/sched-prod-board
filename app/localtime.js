// Times for the viewer's own place: their clock, their date order.
//
// EU locales write the day before the month (dd/mm); locales that write it
// the other way round (en-US) keep their own order (mm/dd). The full UTC
// value stays in the <time datetime> attribute, so nothing is lost.

const DAY_FIRST_REGIONS = new Set([
  // EU locales
  'AT', 'BE', 'BG', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR',
  'HU', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PL', 'PT', 'RO', 'SE', 'SI',
  'SK',
  // other locales that write the day before the month
  'GB', 'IS', 'ZA', 'AU', 'NZ', 'IN', 'LK', 'KE', 'NG', 'EG', 'SA', 'AE',
]);

function regionOf(locale) {
  const parts = String(locale).split('-');
  const region = parts.length > 1 && /^[A-Za-z]{2}$/.test(parts[1]) ? parts[1] : parts[0];
  return region.toUpperCase();
}

function localIso(date) {
  const pad = (n, width = 2) => String(Math.abs(n)).padStart(width, '0');
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `${sign}${pad(Math.trunc(offset / 60))}:${pad(offset % 60)}`
  );
}

/** One incident time, in the viewer's own zone and date order. */
export function formatLocal(iso) {
  const date = new Date(iso);
  const parts = new Intl.DateTimeFormat('en-GB', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const p = {};
  for (const part of parts) if (part.type !== 'literal') p[part.type] = part.value;

  const locale = new Intl.DateTimeFormat().resolvedOptions().locale || 'en';
  const dayFirst = DAY_FIRST_REGIONS.has(regionOf(locale));
  const day = dayFirst ? `${p.day}/${p.month}/${p.year}` : `${p.month}/${p.day}/${p.year}`;
  const clock = `${p.hour}:${p.minute}`;

  return {
    text: `${day} ${clock}`,
    date: day,
    clock,
    iso: localIso(date),
    dayFirst,
    locale,
  };
}
