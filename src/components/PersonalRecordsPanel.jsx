"use client";

import { useCallback, useMemo, useState } from "react";
import {
  Archive,
  Clock,
  Download,
  Eye,
  FileText,
  Loader2,
  Lock,
  QrCode,
  Search,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useSupabaseRealtime } from "@/hooks/useSupabaseRealtime";
import {
  DOCUMENT_PRIORITIES,
  ROUTE_ACTION_LABELS,
  STORAGE_BUCKETS,
} from "@/lib/constants";
import { resolveDocumentRecipientName } from "@/lib/documentRecipient";
import QrSlipModal from "@/components/QrSlipModal";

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

function isProcessedStatus(status) {
  return (
    status === "completed" || status === "processed" || status === "archived"
  );
}

/**
 * Searchable Processed / Completed Records archive for Staff and Faculty users.
 */
export default function PersonalRecordsPanel({
  profile,
  campus,
  allCampuses = [],
  initialDocuments = [],
  onDocumentsChanged = null,
}) {
  const [documents, setDocuments] = useState(initialDocuments);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedDoc, setSelectedDoc] = useState(null);
  const [routes, setRoutes] = useState([]);
  const [loadingRoutes, setLoadingRoutes] = useState(false);
  const [downloadingFile, setDownloadingFile] = useState(false);
  const [qrSlipDoc, setQrSlipDoc] = useState(null);

  const campusMap = useMemo(
    () => Object.fromEntries(allCampuses.map((c) => [c.id, c])),
    [allCampuses]
  );

  const refreshDocuments = useCallback(async () => {
    const supabase = createClient();
    const { data } = await supabase
      .from("documents")
      .select(
        "id, tracking_code, qr_token, campus_id, origin_campus_id, current_campus_id, destination_campus_id, is_cross_campus, title, description, document_type, priority, status, sender_name, sender_office, current_office, destination_office, current_holder_id, requested_recipient_id, created_by, file_path, file_name, file_mime_type, file_size_bytes, sla_hours, due_at, is_delayed, delayed_at, completed_at, rmo_remarks, created_at, updated_at, requested_recipient:requested_recipient_id(full_name), current_holder:current_holder_id(full_name), document_routes(campus_id, to_office, action, to_user_id, acted_by, created_at, to_user:to_user_id(full_name, role), actor:acted_by(full_name, role))"
      )
      .order("updated_at", { ascending: false })
      .limit(200);

    if (data) {
      setDocuments(data);
      if (onDocumentsChanged) onDocumentsChanged(data);
    }
  }, [onDocumentsChanged]);

  const loadRoutes = useCallback(async (docId) => {
    if (!docId) return;
    setLoadingRoutes(true);
    try {
      const supabase = createClient();
      const { data } = await supabase
        .from("document_routes")
        .select(
          "id, campus_id, from_office, to_office, to_user_id, acted_by, action, remarks, created_at, to_user:to_user_id(full_name, role), actor:acted_by(full_name, role)"
        )
        .eq("document_id", docId)
        .order("created_at", { ascending: true });
      setRoutes(data ?? []);
    } finally {
      setLoadingRoutes(false);
    }
  }, []);

  useSupabaseRealtime({
    channelName: `personal-records-${campus?.slug || "campus"}-${profile?.id || "user"}`,
    tables: ["documents", "document_routes"],
    onEvent: () => {
      refreshDocuments();
      if (selectedDoc?.id) {
        loadRoutes(selectedDoc.id);
      }
    },
  });

  const processedDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((doc) => {
      if (!isProcessedStatus(doc.status) && !doc.completed_at) return false;
      if (!q) return true;
      const resolvedRecipient = resolveDocumentRecipientName(doc, null, "");
      return (
        doc.tracking_code?.toLowerCase().includes(q) ||
        doc.title?.toLowerCase().includes(q) ||
        doc.document_type?.toLowerCase().includes(q) ||
        doc.sender_name?.toLowerCase().includes(q) ||
        resolvedRecipient.toLowerCase().includes(q) ||
        doc.destination_office?.toLowerCase().includes(q) ||
        doc.current_office?.toLowerCase().includes(q)
      );
    });
  }, [documents, searchQuery]);

  async function handleInspect(doc) {
    setSelectedDoc(doc);
    setRoutes([]);
    await loadRoutes(doc.id);
  }

  async function handleDownload(doc) {
    if (!doc?.file_path) return;
    setDownloadingFile(true);
    try {
      const supabase = createClient();
      const { data } = await supabase.storage
        .from(STORAGE_BUCKETS.DOCUMENT_FILES)
        .createSignedUrl(doc.file_path, 300);
      if (data?.signedUrl) {
        window.open(data.signedUrl, "_blank", "noopener,noreferrer");
      }
    } finally {
      setDownloadingFile(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-chmsu-forest">
            <Archive className="h-6 w-6 text-chmsu-green" />
            Records
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Searchable archive of your completed and processed documents with QR
            slips, attachments, and full routing history.
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-900 tabular-nums">
          <Lock className="h-3.5 w-3.5" />
          {processedDocs.length} Completed Record
          {processedDocs.length === 1 ? "" : "s"}
        </span>
      </div>

      {/* Search Bar */}
      <div className="rounded-2xl border border-chmsu-border bg-white p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search completed records by tracking code, title, type, sender, or office..."
            className="w-full rounded-lg border border-chmsu-border bg-chmsu-canvas py-2 pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-chmsu-green focus:bg-white"
          />
        </div>
      </div>

      {/* Processed Records Table */}
      <section className="overflow-hidden rounded-2xl border border-chmsu-border bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] text-left text-xs">
            <thead className="border-b border-chmsu-border bg-chmsu-canvas text-[11px] font-bold uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-4 py-3 text-left">Tracking Code</th>
                <th className="px-4 py-3 text-left">Document</th>
                <th className="px-4 py-3 text-left">From (Sender)</th>
                <th className="px-4 py-3 text-left">To (Recipient)</th>
                <th className="px-4 py-3 text-left">Status</th>
                <th className="px-4 py-3 text-left">Completed At</th>
                <th className="px-4 py-3 text-left">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-chmsu-border">
              {processedDocs.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-10 text-center text-sm text-slate-500"
                  >
                    No completed or processed records found yet.
                  </td>
                </tr>
              ) : (
                processedDocs.map((doc) => {
                  const destCampusId =
                    doc.destination_campus_id || doc.current_campus_id;
                  const originCampusName =
                    campusMap[doc.origin_campus_id]?.name ?? "";
                  const destCampusName = campusMap[destCampusId]?.name ?? "";
                  const isCross =
                    doc.is_cross_campus ||
                    (doc.origin_campus_id &&
                      destCampusId &&
                      doc.origin_campus_id !== destCampusId);
                  const recipientName = resolveDocumentRecipientName(
                    doc,
                    null,
                    "Office Queue"
                  );
                  const destOffice =
                    doc.destination_office || doc.current_office || "—";

                  return (
                    <tr key={doc.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 align-top font-mono font-bold text-chmsu-green">
                        {doc.tracking_code}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="font-semibold text-slate-900">
                          {doc.title}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {doc.document_type}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="font-semibold text-slate-900">
                          {doc.sender_name || "Unknown Sender"}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {doc.sender_office || "Campus Office"}
                          {isCross && originCampusName
                            ? ` • CHMSU ${originCampusName}`
                            : ""}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="font-semibold text-slate-900">
                          {recipientName}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {destOffice}
                          {destCampusName ? ` • CHMSU ${destCampusName}` : ""}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <span className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-900">
                          <Lock className="h-2.5 w-2.5" />
                          Completed
                        </span>
                      </td>
                      <td className="px-4 py-3 align-top whitespace-nowrap tabular-nums text-slate-600">
                        {formatDateTime(doc.completed_at || doc.updated_at)}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleInspect(doc)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-chmsu-border bg-white px-2.5 py-1.5 text-[11px] font-semibold text-chmsu-forest hover:border-chmsu-green"
                          >
                            <Eye className="h-3.5 w-3.5 text-chmsu-green" />
                            View Record
                          </button>
                          <button
                            type="button"
                            onClick={() => setQrSlipDoc(doc)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#143D29] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0f2e1f]"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                            QR Slip
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Record Inspection Modal */}
      {selectedDoc && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedDoc(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
        >
          <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-chmsu-border bg-white shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-chmsu-border bg-chmsu-canvas px-5 py-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-chmsu-green">
                    {selectedDoc.tracking_code}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-900">
                    <Lock className="h-2.5 w-2.5" />
                    Completed &mdash; Locked
                  </span>
                </div>
                <h2 className="mt-1 text-base font-bold text-chmsu-forest">
                  {selectedDoc.title}
                </h2>
                <p className="text-xs text-slate-500">
                  {selectedDoc.document_type} &bull;{" "}
                  {(
                    DOCUMENT_PRIORITIES.find(
                      (p) => p.value === selectedDoc.priority
                    ) ?? DOCUMENT_PRIORITIES[0]
                  ).label}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDoc(null)}
                aria-label="Close"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-5 text-xs">
              {selectedDoc.description && (
                <p className="rounded-xl bg-slate-50 p-3 text-slate-700">
                  {selectedDoc.description}
                </p>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl bg-chmsu-canvas p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    From (Sender)
                  </p>
                  <p className="mt-1 font-bold text-slate-900">
                    {selectedDoc.sender_name || "Unknown Sender"}
                  </p>
                  <p className="text-slate-700">
                    {selectedDoc.sender_office || "Campus Office"}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    CHMSU{" "}
                    {campusMap[selectedDoc.origin_campus_id]?.name ?? "CHMSU"}
                  </p>
                </div>

                <div className="rounded-xl bg-chmsu-canvas p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    To (Recipient)
                  </p>
                  <p className="mt-1 font-bold text-slate-900">
                    {resolveDocumentRecipientName(
                      selectedDoc,
                      routes.length > 0 ? routes : null,
                      "Office Queue (Unassigned)"
                    )}
                  </p>
                  <p className="text-slate-700">
                    {selectedDoc.destination_office ||
                      selectedDoc.current_office ||
                      "—"}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    CHMSU{" "}
                    {campusMap[
                      selectedDoc.destination_campus_id ||
                        selectedDoc.current_campus_id
                    ]?.name ?? "CHMSU"}
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-chmsu-canvas p-3">
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  Dates
                </p>
                <div className="mt-1 flex flex-wrap gap-x-6 gap-y-1">
                  <p className="flex items-center gap-1 font-semibold text-slate-800 tabular-nums">
                    <Clock className="h-3.5 w-3.5 text-slate-400" />
                    Created: {formatDateTime(selectedDoc.created_at)}
                  </p>
                  <p className="font-semibold text-emerald-800 tabular-nums">
                    Completed:{" "}
                    {formatDateTime(
                      selectedDoc.completed_at || selectedDoc.updated_at
                    )}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selectedDoc.file_path && (
                  <button
                    type="button"
                    disabled={downloadingFile}
                    onClick={() => handleDownload(selectedDoc)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-chmsu-border bg-white px-3.5 py-2 font-semibold text-chmsu-forest hover:border-chmsu-green disabled:opacity-60"
                  >
                    {downloadingFile ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5 text-chmsu-green" />
                    )}
                    Download Attachment
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setQrSlipDoc(selectedDoc)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#143D29] px-3.5 py-2 font-bold text-white hover:bg-[#0f2e1f]"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  View / Print QR Slip
                </button>
              </div>

              <div className="border-t border-chmsu-border pt-4">
                <h3 className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-600">
                  <FileText className="h-3.5 w-3.5 text-chmsu-green" />
                  Routing History
                </h3>
                {loadingRoutes ? (
                  <div className="flex items-center justify-center py-6 text-slate-500">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Loading history...
                  </div>
                ) : routes.length === 0 ? (
                  <p className="text-center text-slate-500">
                    No routing entries recorded.
                  </p>
                ) : (
                  <ol className="space-y-3 border-l-2 border-chmsu-border pl-4">
                    {routes.map((r) => (
                      <li key={r.id} className="relative">
                        <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-chmsu-green" />
                        <p className="font-bold text-slate-900">
                          {ROUTE_ACTION_LABELS[r.action] ?? r.action}
                        </p>
                        <p className="text-slate-600">
                          {r.from_office || "Origin"} &rarr; {r.to_office}
                        </p>
                        {r.remarks && (
                          <p className="mt-0.5 text-slate-700">{r.remarks}</p>
                        )}
                        <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                          {r.actor?.full_name || "System"} &bull;{" "}
                          {formatDateTime(r.created_at)}
                        </p>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {qrSlipDoc && (
        <QrSlipModal
          doc={qrSlipDoc}
          campusMap={campusMap}
          onClose={() => setQrSlipDoc(null)}
        />
      )}
    </div>
  );
}
