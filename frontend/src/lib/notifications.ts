import { api } from './api';

export interface NotificationDiagnostics {
  notificationApiSupported: boolean;
  serviceWorkerSupported: boolean;
  pushSupported: boolean;
  permission: NotificationPermission | 'unsupported';
  isSecureContext: boolean;
  localDevNote: string;
}

export function getNotificationDiagnostics(): NotificationDiagnostics {
  const notificationApiSupported = typeof window !== 'undefined' && 'Notification' in window;
  const serviceWorkerSupported = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
  const pushSupported = serviceWorkerSupported && 'PushManager' in window;
  const permission = notificationApiSupported ? Notification.permission : 'unsupported';
  const isSecureContext = typeof window !== 'undefined' ? window.isSecureContext : false;

  return {
    notificationApiSupported,
    serviceWorkerSupported,
    pushSupported,
    permission,
    isSecureContext,
    localDevNote:
      'Desktop notifications work on http://localhost and https://. Mobile Web Push requires HTTPS (e.g., via a reverse proxy or deployed domain) and an active service worker.',
  };
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register('/sw.js');
  } catch {
    return null;
  }
}

export async function requestAndSubscribeNotifications(): Promise<{
  permission: NotificationPermission | 'unsupported';
  pushSubscribed: boolean;
  message: string;
}> {
  if (!('Notification' in window)) {
    return { permission: 'unsupported', pushSubscribed: false, message: 'Browser does not support Notifications API.' };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      permission,
      pushSubscribed: false,
      message: 'Notification permission was not granted. Enable notifications in your browser site settings.',
    };
  }

  const reg = await registerServiceWorker();
  if (!reg || !('PushManager' in window)) {
    return {
      permission,
      pushSubscribed: false,
      message: 'Desktop notifications enabled (Web Push unavailable in this browser).',
    };
  }

  try {
    const vapid = await api.get<{ public_key: string; supported: boolean }>('/notifications/vapid-public-key');
    if (!vapid.supported || !vapid.public_key) {
      return {
        permission,
        pushSubscribed: false,
        message: 'Desktop notifications enabled. VAPID keys are not configured for remote push.',
      };
    }

    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapid.public_key) as unknown as BufferSource,
      });
    }

    const raw = sub.toJSON();
    if (raw.endpoint && raw.keys) {
      await api.post('/notifications/subscribe', {
        endpoint: raw.endpoint,
        keys: raw.keys,
        device_label: navigator.platform || 'Desktop Browser',
      });
      return {
        permission,
        pushSubscribed: true,
        message: 'Desktop notifications & Web Push subscription active!',
      };
    }
  } catch {
    return {
      permission,
      pushSubscribed: false,
      message: 'Desktop notifications enabled. Background Web Push requires HTTPS or supported push service.',
    };
  }

  return { permission, pushSubscribed: false, message: 'Desktop notifications enabled.' };
}

export function showBrowserNotification(title: string, body: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    new Notification(title, {
      body,
      icon: '/icon.svg',
    });
  } catch {
    // fallback silently if browser blocks direct constructor (e.g. mobile requires SW)
  }
}
