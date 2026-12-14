import type { DatabaseSync } from 'node:sqlite';
import { generateUuid } from './crypto.ts';

export function writeAuditLog(
  db: DatabaseSync,
  params: {
    userId: string | null;
    action: string;
    resourceType: string;
    resourceId?: string | null;
    metadata?: Record<string, unknown>;
    ipAddress?: string | null;
  }
): void {
  try {
    db.prepare(
      `INSERT INTO audit_logs (id, user_id, action, resource_type, resource_id, metadata_json, ip_address, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      generateUuid(),
      params.userId,
      params.action,
      params.resourceType,
      params.resourceId ?? null,
      JSON.stringify(params.metadata ?? {}),
      params.ipAddress ?? null,
      new Date().toISOString()
    );
  } catch (err) {
    console.error('[audit] Failed to write audit log:', err instanceof Error ? err.message : err);
  }
}
