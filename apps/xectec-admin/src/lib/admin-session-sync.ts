"use client";

type CleanupFn = () => void;
type AdminSessionEvent = "LOGOUT" | "SESSION_EXPIRED";

const CHANNEL_NAME = "xectec_admin_session_sync";
const STORAGE_KEY = "__xectec_admin_session_event__";
const SENDER_ID =
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `adm-${Math.random().toString(36).slice(2)}`;

const cleanups = new Map<string, CleanupFn>();

export function registerAdminCleanup(key: string, fn: CleanupFn): () => void {
  cleanups.set(key, fn);
  return () => {
    cleanups.delete(key);
  };
}

export function runAdminCleanups(): void {
  for (const fn of cleanups.values()) {
    try {
      fn();
    } catch {
      // ignore
    }
  }
}

export function broadcastAdminSessionEvent(type: AdminSessionEvent): void {
  if (typeof window === "undefined") return;
  const payload = { type, senderId: SENDER_ID, ts: Date.now() };
  try {
    if ("BroadcastChannel" in window) {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    // ignore
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function subscribeAdminSessionEvents(
  onEvent: (type: AdminSessionEvent) => void
): () => void {
  if (typeof window === "undefined") return () => {};
  const seen = new Set<string>();

  const handle = (data: { type?: AdminSessionEvent; senderId?: string; ts?: number } | null) => {
    if (!data?.type || data.senderId === SENDER_ID) return;
    const key = `${data.senderId}:${data.type}:${data.ts}`;
    if (seen.has(key)) return;
    seen.add(key);
    onEvent(data.type);
  };

  let ch: BroadcastChannel | null = null;
  try {
    if ("BroadcastChannel" in window) {
      ch = new BroadcastChannel(CHANNEL_NAME);
      ch.onmessage = (e) => handle(e.data);
    }
  } catch {
    ch = null;
  }

  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY || !e.newValue) return;
    try {
      handle(JSON.parse(e.newValue));
    } catch {
      // ignore
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener("storage", onStorage);
    ch?.close();
  };
}
