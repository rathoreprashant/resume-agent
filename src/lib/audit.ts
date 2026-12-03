import { Env } from '../types';
import { generateId } from './crypto';

export async function writeAuditLog(
  env: Env,
  userId: string | null,
  action: string,
  resourceType: string,
  resourceId: string | null = null,
  metadata: Record<string, unknown> = {}
): Promise<void> {
  try {
    await env.DB.prepare(
      `INSERT INTO audit_logs (id, user_id, action, resource_type, resource_id, metadata_json)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
      .bind(generateId(), userId, action, resourceType, resourceId, JSON.stringify(metadata))
      .run();
  } catch (err) {
    console.error('Audit log error:', err);
  }
}
