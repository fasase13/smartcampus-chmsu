"use client";

import { useEffect } from "react";
import {
  ArrowRight,
  Clock,
  Download,
  FileText,
  Loader2,
  QrCode,
  X,
} from "lucide-react";
import {
  DOCUMENT_PRIORITIES,
  DOCUMENT_STATUS_META,
  ROUTE_ACTION_LABELS,
} from "@/lib/constants";
import { resolveDocumentRecipientName } from "@/lib/documentRecipient";

function formatDateTime(isoString) {
  if (!isoString) return "—";
  return new Intl.DateTimeFormat("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(isoString));
}

function isUnverifiedStatus(status) {
  return (
    status === "pending_rmo_verification" || status === "returned_by_rmo"
  );
}

/**
 * Clean, readable Document Record Inspection Modal shared across
 * System Admin, Campus Admin, and RMO Records views.
 */
export default function DocumentRecordModal({
  doc,
  campusMap = {},
  routes = [],
  loadingRoutes = false,
  downloadingFile = false,
  onDownloadAttachment,
  onOpenQrSlip,
  onClose,
}) {
  useEffect(() => {
    if (!doc) return;
    function handleKeyDown(e) {
      if (e.key === "Escape") {
        onClose?.();
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [doc, onClose]);

  if (!doc) return null;

  const statusMeta = DOCUMENT_STATUS_META[doc.status] ?? {
    label: doc.status || "Unknown",
    textClass: "text-slate-700 font-semibold",
  };
  const priorityLabel = (
    DOCUMENT_PRIORITIES.find((p) => p.value === doc.priority) ??
    DOCUMENT_PRIORITIES[0]
  ).label;

  const originCampusName = campusMap[doc.origin_campus_id]?.name ?? "";
  const destCampusId = doc.destination_campus_id || doc.current_campus_id;
  const destCampusName = campusMap[destCampusId]?.name ?? "";
  const destOffice = doc.destination_office || doc.current_office || "—";
  const recipientName = resolveDocumentRecipientName(
    doc,
    routes.length > 0 ? routes : null,
    "Office Queue (Unassigned)"
  );

  const canShowQrSlip = !isUnverifiedStatus(doc.status);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Document Record Details"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-chmsu-border bg-white shadow-xl">
        {/* Clean Structured Header */}
        <div className="flex items-start justify-between gap-4 border-b border-chmsu-border bg-chmsu-canvas px-6 py-4">
          <div className="min-w-0">
            <p className="font-mono text-xs font-bold tracking-wide text-chmsu-green">
              {doc.tracking_code}
            </p>
            <h2 className="mt-1 text-lg font-bold leading-snug text-chmsu-forest">
              {doc.title}
            </h2>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600">
              <span className="font-medium text-slate-700">
                {doc.document_type}
              </span>
              <span className="text-slate-300">&bull;</span>
              <span className="font-medium text-slate-700">{priorityLabel}</span>
              <span className="text-slate-300">&bull;</span>
              <span className={statusMeta.textClass}>{statusMeta.label}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close record modal"
            className="shrink-0 cursor-pointer rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5 text-xs">
          {/* 2-Column Overview Cards: FROM (SENDER) & TO (RECIPIENT) */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-chmsu-border bg-chmsu-canvas/70 p-4">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                From (Sender)
              </p>
              <p className="mt-1.5 text-sm font-bold text-slate-900">
                {doc.sender_name || "Unknown Sender"}
              </p>
              <p className="mt-0.5 text-xs font-medium text-slate-700">
                {doc.sender_office || "Campus Office"}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {originCampusName ? `CHMSU ${originCampusName}` : "CHMSU"}
              </p>
            </div>

            <div className="rounded-xl border border-chmsu-border bg-chmsu-canvas/70 p-4">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                To (Recipient)
              </p>
              <p className="mt-1.5 text-sm font-bold text-slate-900">
                {recipientName}
              </p>
              <p className="mt-0.5 text-xs font-medium text-slate-700">
                {destOffice}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {destCampusName ? `CHMSU ${destCampusName}` : "CHMSU"}
              </p>
            </div>
          </div>

          {/* Timeline & Metadata Strip */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-chmsu-border bg-white p-4 sm:grid-cols-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Date Created
              </p>
              <p className="mt-1 flex items-center gap-1.5 font-semibold text-slate-800 tabular-nums">
                <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                {formatDateTime(doc.created_at)}
              </p>
            </div>

            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                SLA Deadline
              </p>
              <p className="mt-1 font-semibold text-slate-800 tabular-nums">
                {doc.due_at
                  ? formatDateTime(doc.due_at)
                  : "Pending verification"}
              </p>
            </div>

            <div>
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                {doc.completed_at ? "Completed At" : "Current Status"}
              </p>
              <p className="mt-1 tabular-nums">
                {doc.completed_at ? (
                  <span className="font-semibold text-emerald-700">
                    {formatDateTime(doc.completed_at)}
                  </span>
                ) : (
                  <span className={statusMeta.textClass}>
                    {statusMeta.label}
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* Description / Subject Notes (if present) */}
          {doc.description && (
            <div className="rounded-xl border border-chmsu-border bg-slate-50/80 p-4">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                Description / Subject Notes
              </p>
              <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-slate-700">
                {doc.description}
              </p>
            </div>
          )}

          {/* Quick Actions Row */}
          {(doc.file_path || canShowQrSlip) && (
            <div className="flex flex-wrap items-center gap-2.5 border-y border-chmsu-border py-3.5">
              {doc.file_path && onDownloadAttachment && (
                <button
                  type="button"
                  disabled={downloadingFile}
                  onClick={() => onDownloadAttachment(doc)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-chmsu-border bg-white px-3.5 py-2 text-xs font-semibold text-chmsu-forest transition hover:border-chmsu-green disabled:opacity-60"
                >
                  {downloadingFile ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5 text-chmsu-green" />
                  )}
                  Download Attachment
                  {doc.file_name ? ` (${doc.file_name})` : ""}
                </button>
              )}

              {canShowQrSlip && onOpenQrSlip && (
                <button
                  type="button"
                  onClick={() => onOpenQrSlip(doc)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#143D29] px-3.5 py-2 text-xs font-bold text-white transition hover:bg-[#0f2e1f]"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  View / Print QR Slip
                </button>
              )}
            </div>
          )}

          {/* Readable Routing History Timeline */}
          <div>
            <h3 className="mb-3.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600">
              <FileText className="h-3.5 w-3.5 text-chmsu-green" />
              Routing History
            </h3>

            {loadingRoutes ? (
              <div className="flex items-center justify-center rounded-xl border border-chmsu-border bg-slate-50/70 py-8 text-slate-500">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-chmsu-green" />
                Loading routing history...
              </div>
            ) : routes.length === 0 ? (
              <p className="rounded-xl border border-dashed border-chmsu-border bg-slate-50 p-5 text-center text-slate-500">
                No routing entries recorded yet.
              </p>
            ) : (
              <ol className="ml-1.5 space-y-4 border-l-2 border-slate-200 pl-5">
                {routes.map((r) => (
                  <li key={r.id} className="relative">
                    <span
                      aria-hidden="true"
                      className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-xs border-2 border-white bg-chmsu-green ring-1 ring-slate-200"
                    />
                    <div className="rounded-xl border border-chmsu-border bg-white p-3.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="text-xs font-bold text-slate-900">
                          {ROUTE_ACTION_LABELS[r.action] ?? r.action}
                        </p>
                        <time className="text-[11px] font-medium text-slate-500 tabular-nums">
                          {formatDateTime(r.created_at)}
                        </time>
                      </div>

                      <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs font-medium text-slate-700">
                        <span>{r.from_office || "Origin"}</span>
                        <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" />
                        <span>{r.to_office || "—"}</span>
                      </p>

                      {r.remarks && (
                        <p className="mt-2 rounded-md bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-700">
                          {r.remarks}
                        </p>
                      )}

                      <p className="mt-2 text-[11px] text-slate-500">
                        Action by:{" "}
                        <span className="font-semibold text-slate-700">
                          {r.action === "delay_flagged"
                            ? "System"
                            : r.actor?.full_name || "Authorized User"}
                        </span>
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
