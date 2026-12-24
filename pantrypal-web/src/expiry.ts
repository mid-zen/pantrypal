import { Item } from './types';

export type ExpiryLevel = 'none' | 'fresh' | 'soon' | 'urgent' | 'expired';

/** Whole days from today until the given date (negative = in the past). */
export function daysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const d = new Date(dateStr + 'T00:00:00');
  if (isNaN(d.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - today.getTime()) / 86400000);
}

/** The date that drives expiry: explicit expiry_date, else best_before. */
export function effectiveDate(item: Item): string | null {
  return item.expiry_date || item.best_before || null;
}

export function expiryLevel(item: Item): ExpiryLevel {
  const days = daysUntil(effectiveDate(item));
  if (days === null) return 'none';
  if (days < 0) return 'expired';
  if (days <= 2) return 'urgent';
  if (days <= 6) return 'soon';
  return 'fresh';
}

export function levelColor(level: ExpiryLevel): string {
  switch (level) {
    case 'expired':
      return '#dc2626'; // red
    case 'urgent':
      return '#ea580c'; // orange
    case 'soon':
      return '#d97706'; // amber
    case 'fresh':
      return '#16a34a'; // green
    default:
      return '#9ca3af'; // grey
  }
}

/** Short human label for the expiry state, e.g. "2 days", "Today", "3d ago". */
export function expiryText(item: Item): string | null {
  const days = daysUntil(effectiveDate(item));
  if (days === null) return null;
  if (days < 0) return `${Math.abs(days)}d overdue`;
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `${days} days`;
}
