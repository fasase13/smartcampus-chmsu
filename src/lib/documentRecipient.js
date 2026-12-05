/**
 * Resolves the actual recipient's full name for a document across all Records views
 * (Personal Records, RMO Records Repository, Campus/System Admin Records),
 * excluding the original sender (`doc.created_by`) and verifying RMO officers
 * where possible.
 *
 * Priority chain:
 * 1. Explicit destination recipient (`requested_recipient_id` / `requested_recipient.full_name`),
 *    when present and not the original sender.
 * 2. `current_holder_id` / `current_holder.full_name`, when present and not the original sender.
 * 3. From `document_routes` for that document (either passed in or embedded on `doc.document_routes`):
 *    a. `to_user.full_name` on initial registration/dispatch/forward where `to_user_id !== doc.created_by`.
 *    b. `actor.full_name` on `received` / `forwarded` / `returned` where `acted_by !== doc.created_by`
 *       and `actor.role !== "rmo"`.
 *    c. Fallback: `actor.full_name` on `received` / `forwarded` / `returned` where `acted_by !== doc.created_by`.
 * 4. Fallback label (`"Office Queue"` for tables or `"Office Queue (Unassigned)"` for modals).
 */
export function resolveDocumentRecipientName(
  doc,
  explicitRoutes = null,
  fallback = "Office Queue"
) {
  if (!doc) return fallback;

  const senderId = doc.created_by || null;

  // 1. Explicit destination recipient (requested_recipient)
  const requestedName = doc.requested_recipient?.full_name?.trim();
  if (
    requestedName &&
    (!doc.requested_recipient_id || doc.requested_recipient_id !== senderId)
  ) {
    return requestedName;
  }

  // 2. Current holder (if not the original sender)
  const holderName = doc.current_holder?.full_name?.trim();
  if (
    holderName &&
    doc.current_holder_id &&
    doc.current_holder_id !== senderId
  ) {
    return holderName;
  }

  // 3. Inspect document_routes (passed explicitly or embedded on doc)
  const rawRoutes = Array.isArray(explicitRoutes)
    ? explicitRoutes
    : Array.isArray(doc.document_routes)
      ? doc.document_routes
      : [];

  if (rawRoutes.length > 0) {
    // Sort chronologically ascending so initial dispatch/receive order is deterministic
    const routes = [...rawRoutes].sort((a, b) => {
      const ta = a?.created_at ? new Date(a.created_at).getTime() : 0;
      const tb = b?.created_at ? new Date(b.created_at).getTime() : 0;
      return ta - tb;
    });

    // 3a. Named to_user on registered / dispatched / forwarded (not the sender)
    for (const r of routes) {
      if (
        r?.to_user_id &&
        r.to_user_id !== senderId &&
        r?.to_user?.full_name?.trim()
      ) {
        return r.to_user.full_name.trim();
      }
    }

    // 3b. Non-RMO actor who actually received, forwarded, or returned the document (not the sender)
    const handoffActions = new Set(["received", "forwarded", "returned"]);
    for (const r of routes) {
      if (
        handoffActions.has(r?.action) &&
        r?.acted_by &&
        r.acted_by !== senderId &&
        r?.actor?.role !== "rmo" &&
        r?.actor?.full_name?.trim()
      ) {
        return r.actor.full_name.trim();
      }
    }

    // 3c. Any non-sender actor who received, forwarded, or returned the document
    for (const r of routes) {
      if (
        handoffActions.has(r?.action) &&
        r?.acted_by &&
        r.acted_by !== senderId &&
        r?.actor?.full_name?.trim()
      ) {
        return r.actor.full_name.trim();
      }
    }
  }

  // 4. Truly unassigned Office Queue
  return fallback;
}
