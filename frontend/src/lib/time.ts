export function parseUtcIso(iso?: string | null): Date | null {
  if (!iso) return null;
  const normalized = iso.endsWith('Z') || iso.includes('+') ? iso : `${iso}Z`;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatLocalDateTime(iso?: string | null, timeZone = 'Asia/Kolkata'): string {
  const d = parseUtcIso(iso);
  if (!d) return 'No deadline';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export function formatLocalTime(iso?: string | null, timeZone = 'Asia/Kolkata'): string {
  const d = parseUtcIso(iso);
  if (!d) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export function toDatetimeLocalInput(iso?: string | null, timeZone = 'Asia/Kolkata'): string {
  const d = parseUtcIso(iso);
  if (!d) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hour = map.hour === '24' ? '00' : map.hour;
  return `${map.year}-${map.month}-${map.day}T${hour}:${map.minute}`;
}

export function isOverdue(dueIso?: string | null, status?: string): boolean {
  if (!dueIso || status === 'completed' || status === 'cancelled') return false;
  const d = parseUtcIso(dueIso);
  return d ? d.getTime() < Date.now() : false;
}

export function isSameLocalDay(iso: string | null | undefined, refDate: Date, timeZone = 'Asia/Kolkata'): boolean {
  const d = parseUtcIso(iso);
  if (!d) return false;
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return fmt.format(d) === fmt.format(refDate);
}

export function getGreeting(timeZone = 'Asia/Kolkata'): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', hour12: false }).format(new Date())
  );
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}
