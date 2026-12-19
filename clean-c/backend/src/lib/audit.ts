import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';

export interface AuditParams {
  actorUserId?: string | null;
  actorRole?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  fieldChanged?: string | null;
  previousValue?: unknown;
  newValue?: unknown;
  reason?: string | null;
  ipAddress?: string | null;
}

/**
 * Writes an audit row. Pass `tx` when the audit entry must commit atomically
 * with the change it describes.
 */
export async function recordAuditLog(params: AuditParams, tx?: Prisma.TransactionClient) {
  const client = tx ?? prisma;
  return client.auditLog.create({
    data: {
      actorUserId: params.actorUserId ?? null,
      actorRole: params.actorRole ?? null,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      fieldChanged: params.fieldChanged ?? null,
      previousValue:
        params.previousValue !== undefined ? JSON.stringify(params.previousValue) : null,
      newValue: params.newValue !== undefined ? JSON.stringify(params.newValue) : null,
      reason: params.reason ?? null,
      ipAddress: params.ipAddress ?? null,
    },
  });
}
