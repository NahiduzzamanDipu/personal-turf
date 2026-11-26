import { db, type Tx } from "./db";
import { redact } from "./redact";

export async function audit(
  actorId: string | null | undefined,
  action: string,
  entity: string,
  entityId?: string | null,
  details?: unknown,
  tx: Tx = db,
) {
  await tx.auditLog.create({
    data: {
      actorId: actorId ?? null,
      action,
      entity,
      entityId: entityId ?? null,
      details: details === undefined ? null : JSON.stringify(redact(details)),
    },
  });
}
