import { EmailNotificationLog, OrderRecord } from '../types';

export interface RealtimeOrderMessage {
  type: 'ws:connected' | 'order:created' | 'order:updated';
  order?: OrderRecord;
  emailLog?: EmailNotificationLog | null;
  timestamp: string;
}

export function triggerBrowserPushNotification(title: string, body: string) {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission === 'granted') {
    try {
      new Notification(title, {
        body,
        tag: title,
      });
    } catch {
      // Ignore environments restricting Notification constructor
    }
  }
}

export async function requestBrowserPushPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

export function connectOrderSocket(
  onMessage: (msg: RealtimeOrderMessage) => void,
  onConnectionChange?: (connected: boolean) => void
): () => void {
  let ws: WebSocket | null = null;
  let closedByUser = false;
  let reconnectTimer: number | undefined;
  let retryMs = 1000;

  const connect = () => {
    if (closedByUser) return;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;
    ws = new WebSocket(url);

    ws.onopen = () => {
      retryMs = 1000;
      onConnectionChange?.(true);
      ws?.send(JSON.stringify({ type: 'subscribe', orderIds: [], role: 'customer' }));
    };

    ws.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(String(evt.data)) as RealtimeOrderMessage;
        onMessage(parsed);
      } catch {
        // Ignore non-JSON frames
      }
    };

    ws.onclose = () => {
      onConnectionChange?.(false);
      if (!closedByUser) {
        reconnectTimer = window.setTimeout(() => {
          retryMs = Math.min(retryMs * 1.5, 10000);
          connect();
        }, retryMs);
      }
    };

    ws.onerror = () => {
      ws?.close();
    };
  };

  connect();

  return () => {
    closedByUser = true;
    if (reconnectTimer) window.clearTimeout(reconnectTimer);
    ws?.close();
  };
}
