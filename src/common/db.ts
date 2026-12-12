import type { Database } from "bun:sqlite";

/** BEGIN IMMEDIATE; callback harus sinkron dan tanpa I/O jaringan/berkas. */
export function immediate<T>(db: Database, fn: () => T): T {
  return db.transaction(fn).immediate();
}

export function recordEvent(
  db: Database,
  e: {
    bookingId: string;
    type: string;
    from: string | null;
    to: string;
    actorId: string | null;
    paymentId?: string | null;
    reason?: string | null;
    requestId: string;
    now: number;
  },
) {
  db.query(
    `INSERT INTO booking_events (id, booking_id, event_type, from_status, to_status, actor_id, payment_id, reason, request_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(crypto.randomUUID(), e.bookingId, e.type, e.from, e.to, e.actorId, e.paymentId ?? null, e.reason ?? null, e.requestId, e.now);
}

export function audit(
  db: Database,
  a: {
    actorId: string;
    action: string;
    targetType: string;
    targetId: string;
    before?: Record<string, unknown> | null;
    after?: Record<string, unknown> | null;
    requestId: string;
    now: number;
  },
) {
  db.query(
    `INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, before_json, after_json, request_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    crypto.randomUUID(), a.actorId, a.action, a.targetType, a.targetId,
    a.before ? JSON.stringify(a.before) : null, a.after ? JSON.stringify(a.after) : null, a.requestId, a.now,
  );
}
