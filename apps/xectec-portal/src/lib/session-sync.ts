"use client";

type CleanupFn = () => void;
type SessionBroadcastType = "LOGOUT" | "SESSION_EXPIRED" | "ACTIVITY";

interface SessionBroadcastPayload {
  type: SessionBroadcastType;
  senderId: string;
  ts: number;
}

const CHANNEL_NAME = "xectec_portal_session_sync";
const STORAGE_KEY = "__xectec_portal_session_event__";
const SENDER_ID =
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `tab-${Math.random().toString(36).slice(2)}`;

const cleanupRegistry = new Map<string, CleanupFn>();

/**
 * Register a store/cache cleanup callback invoked on logout or session expiry.
 * Prevents circular imports between auth store, query client, and feature stores.
 */
export function registerSessionCleanup(key: string, fn: CleanupFn): () => void {
  cleanupRegistry.set(key, fn);
  return () => {
    cleanupRegistry.delete(key);
  };
}

export function runAllSessionCleanups(): void {
  for (const fn of cleanupRegistry.values()) {
    try {
      fn();
    } catch {
      // Never block logout on a single cleanup failure
    }
  }
}

export function broadcastSessionEvent(type: SessionBroadcastType): void {
  if (typeof window === "undefined") return;
  const payload: SessionBroadcastPayload = {
    type,
    senderId: SENDER_ID,
    ts: Date.now(),
  };

  try {
    if ("BroadcastChannel" in window) {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    // Fall through to storage fallback
  }

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore restricted storage contexts
  }
}

export function subscribeSessionEvents(
  onEvent: (type: SessionBroadcastType) => void
): () => void {
  if (typeof window === "undefined") return () => {};
  const seen = new Set<string>();

  const handlePayload = (payload: SessionBroadcastPayload | null) => {
    if (!payload || payload.senderId === SENDER_ID) return;
    const dedupeKey = `${payload.senderId}:${payload.type}:${payload.ts}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    if (seen.size > 50) seen.clear();
    onEvent(payload.type);
  };

  let channel: BroadcastChannel | null = null;
  try {
    if ("BroadcastChannel" in window) {
      channel = new BroadcastChannel(CHANNEL_NAME);
      channel.onmessage = (event: MessageEvent<SessionBroadcastPayload>) => {
        handlePayload(event.data);
      };
    }
  } catch {
    channel = null;
  }

  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY || !event.newValue) return;
    try {
      handlePayload(JSON.parse(event.newValue) as SessionBroadcastPayload);
    } catch {
      // Ignore malformed payload
    }
  };
  window.addEventListener("storage", onStorage);

  return () => {
    window.removeEventListener("storage", onStorage);
    channel?.close();
  };
}
