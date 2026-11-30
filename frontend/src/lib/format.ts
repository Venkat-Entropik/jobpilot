import { format, formatDistanceToNow } from 'date-fns';

export const fmtDate = (d?: string | Date | null) => (d ? format(new Date(d), 'MMM d, yyyy HH:mm') : '—');
export const fromNow = (d?: string | Date | null) => (d ? formatDistanceToNow(new Date(d), { addSuffix: true }) : 'never');

export function fmtSalary(min?: number | null, max?: number | null, cur?: string | null) {
  if (!min && !max) return '—';
  const k = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));
  const c = cur ? `${cur} ` : '';
  return min && max ? `${c}${k(min)}–${k(max)}` : `${c}${k((min ?? max)!)}${min ? '+' : ''}`;
}

export function fmtExperience(min?: number | null, max?: number | null) {
  if (min == null && max == null) return '—';
  if (min != null && max != null) return `${min}–${max} yrs`;
  return min != null ? `${min}+ yrs` : `≤ ${max} yrs`;
}

export function fmtDuration(start: string, end?: string | null) {
  if (!end) return '…';
  const s = Math.max(0, Math.round((new Date(end).getTime() - new Date(start).getTime()) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

export const labelize = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

export function download(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}
