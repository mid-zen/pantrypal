import { Item } from './types';
import { daysUntil, effectiveDate } from './expiry';

const LAST_NOTIFIED_KEY = 'pantrypal:lastNotified';

export function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function notificationPermission(): NotificationPermission | 'unsupported' {
  if (!notificationsSupported()) return 'unsupported';
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (!notificationsSupported()) return 'denied';
  return Notification.requestPermission();
}

/** Items expiring within `days` (or already expired). */
export function expiringItems(items: Item[], days = 3): Item[] {
  return items.filter((it) => {
    const d = daysUntil(effectiveDate(it));
    return d !== null && d <= days;
  });
}

/**
 * Show one summary notification per day for items expiring soon.
 * Called when the app loads with permission granted.
 */
export function maybeNotifyExpiring(items: Item[]): void {
  if (notificationPermission() !== 'granted') return;

  const today = new Date().toISOString().slice(0, 10);
  if (localStorage.getItem(LAST_NOTIFIED_KEY) === today) return;

  const soon = expiringItems(items, 3);
  if (soon.length === 0) return;

  const names = soon.slice(0, 3).map((i) => i.name).join(', ');
  const extra = soon.length > 3 ? ` +${soon.length - 3} more` : '';
  new Notification('PantryPal — items need attention', {
    body: `${soon.length} item${soon.length === 1 ? '' : 's'} expiring soon: ${names}${extra}`,
  });
  localStorage.setItem(LAST_NOTIFIED_KEY, today);
}
