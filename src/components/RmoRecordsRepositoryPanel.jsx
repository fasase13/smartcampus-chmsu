"use client";

import { useCallback, useMemo, useState } from "react";
import {
  Archive,
  Clock,
  Download,
  Eye,
  FileText,
  Loader2,
  QrCode,
  Search,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useSupabaseRealtime } from "@/hooks/useSupabaseRealtime";
import {
  DOCUMENT_PRIORITIES,
  DOCUMENT_STATUS_META,
  DOCUMENT_TYPES,
  ROUTE_ACTION_LABELS,
  STORAGE_BUCKETS,
} from "@/lib/constants";
import { resolveDocumentRecipientName } from "@/lib/documentRecipient";
import QrSlipModal from "@/components/QrSlipModal";

const PAGE_SIZE = 25;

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

function isCrossCampusDoc(doc) {
  if (!doc) return false;
  if (typeof doc.is_cross_campus === "boolean") return doc.is_cross_campus;
  const destId = doc.destination_campus_id || doc.current_campus_id;
  return Boolean(
    doc.origin_campus_id && destId && doc.origin_campus_id !== destId
  );
}

function isCompletedStatus(status) {
  return (
    status === "completed" || status === "processed" || status === "archived"
  );
}

function isUnverifiedStatus(status) {
  return (
    status === "pending_rmo_verification" || status === "returned_by_rmo"
  );
}

function isDocOverdue(doc) {
  if (!doc || isCompletedStatus(doc.status) || isUnverifiedStatus(doc.status)) {
    return false;
  }
  if (doc.is_delayed) return true;
  return Boolean(doc.due_at && new Date(doc.due_at) < new Date());
}

export default function RmoRecordsRepositoryPanel({
  campus,
  allCampuses = [],
  initialDocuments = [],
  isCentralRmo = false,
  onDocumentsChanged = null,
}) {
  const [documents, setDocuments] = useState(initialDocuments);
  const [searchQuery, setSearchQuery] = useState("");
  const [campusFilter, setCampusFilter] = useState("all");
  const [scopeFilter, setScopeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [page, setPage] = useState(1);

  const [selectedDoc, setSelectedDoc] = useState(null);
  const [selectedRoutes, setSelectedRoutes] = useState([]);
  const [loadingRoutes, setLoadingRoutes] = useState(false);
  const [downloadingFile, setDownloadingFile] = useState(false);
  const [qrSlipDoc, setQrSlipDoc] = useState(null);

  const campusMap = useMemo(
    () => Object.fromEntries(allCampuses.map((c) => [c.id, c])),
    [allCampuses]
  );

  const campusId = campus?.id;

  const refreshDocuments = useCallback(async () => {
    const supabase = createClient();
    let query = supabase
      .from("documents")
      .select(
        "id, tracking_code, qr_token, campus_id, origin_campus_id, current_campus_id, destination_campus_id, is_cross_campus, title, description, document_type, priority, status, sender_name, sender_office, current_office, destination_office, current_holder_id, requested_recipient_id, created_by, file_path, file_name, file_mime_type, file_size_bytes, sla_hours, due_at, is_delayed, delayed_at, completed_at, rmo_remarks, created_at, updated_at, requested_recipient:requested_recipient_id(full_name), current_holder:current_holder_id(full_name), document_routes(campus_id, to_office, action, to_user_id, acted_by, created_at, to_user:to_user_id(full_name, role), actor:acted_by(full_name, role))"
      )
      .order("created_at", { ascending: false })
      .limit(500);

    if (!isCentralRmo && campusId) {
      query = query.or(
        `campus_id.eq.${campusId},origin_campus_id.eq.${campusId}`
      );
    }

    const { data } = await query;
    if (data) {
      setDocuments(data);
      if (onDocumentsChanged) onDocumentsChanged(data);
    }
  }, [campusId, isCentralRmo, onDocumentsChanged]);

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
      setSelectedRoutes(data ?? []);
    } finally {
      setLoadingRoutes(false);
    }
  }, []);

  useSupabaseRealtime({
    channelName: `rmo-records-repo-${campus?.slug || "campus"}-${isCentralRmo ? "central" : "local"}`,
    tables: ["documents", "document_routes"],
    onEvent: () => {
      refreshDocuments();
      if (selectedDoc?.id) {
        loadRoutes(selectedDoc.id);
      }
    },
  });

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((doc) => {
      const owningCampusId = doc.campus_id || doc.origin_campus_id;

      // Strict tiered campus scope
      if (!isCentralRmo && owningCampusId !== campusId) {
        return false;
      }

      if (
        isCentralRmo &&
        campusFilter !== "all" &&
        owningCampusId !== campusFilter &&
        (doc.destination_campus_id || doc.current_campus_id) !== campusFilter
      ) {
        return false;
      }

      if (isCentralRmo && scopeFilter !== "all") {
        const cross = isCrossCampusDoc(doc);
        if (scopeFilter === "cross" && !cross) return false;
        if (scopeFilter === "same" && cross) return false;
      }

      if (typeFilter !== "all" && doc.document_type !== typeFilter) {
        return false;
      }

      if (statusFilter !== "all") {
        if (
          statusFilter === "pending" &&
          doc.status !== "pending_rmo_verification"
        ) {
          return false;
        }
        if (
          statusFilter === "active" &&
          (isCompletedStatus(doc.status) || isUnverifiedStatus(doc.status))
        ) {
          return false;
        }
        if (statusFilter === "overdue" && !isDocOverdue(doc)) {
          return false;
        }
        if (
          statusFilter === "returned" &&
          doc.status !== "returned_by_rmo" &&
          doc.status !== "action_required"
        ) {
          return false;
        }
        if (statusFilter === "completed" && !isCompletedStatus(doc.status)) {
          return false;
        }
      }

      if (!q) return true;
      const destOffice = doc.destination_office || doc.current_office || "";
      const resolvedRecipient = resolveDocumentRecipientName(doc, null, "");
      return (
        doc.tracking_code?.toLowerCase().includes(q) ||
        doc.title?.toLowerCase().includes(q) ||
        doc.sender_name?.toLowerCase().includes(q) ||
        doc.sender_office?.toLowerCase().includes(q) ||
        resolvedRecipient.toLowerCase().includes(q) ||
        doc.current_office?.toLowerCase().includes(q) ||
        destOffice.toLowerCase().includes(q)
      );
    });
  }, [
    campusFilter,
    campusId,
    documents,
    isCentralRmo,
    scopeFilter,
    searchQuery,
    statusFilter,
    typeFilter,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredDocs.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedDocs = filteredDocs.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  async function handleOpenRecord(doc) {
    setSelectedDoc(doc);
    setSelectedRoutes([]);
    await loadRoutes(doc.id);
  }

  async function handleDownloadAttachment(doc) {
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

  const liveSelectedDoc = selectedDoc
    ? documents.find((d) => d.id === selectedDoc.id) ?? selectedDoc
    : null;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-chmsu-forest">
            <Archive className="h-6 w-6 text-chmsu-green" />
            Records
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            {isCentralRmo
              ? "Centralized university document repository across all 4 CHMSU campuses."
              : `Centralized document repository scoped strictly to CHMSU ${campus?.name ?? "CHMSU"}.`}
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-lg border border-chmsu-border bg-white px-3.5 py-2 text-xs font-bold text-chmsu-forest tabular-nums">
          <FileText className="h-4 w-4 text-chmsu-green" />
          {filteredDocs.length} Record{filteredDocs.length === 1 ? "" : "s"}
        </span>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-chmsu-border bg-white p-4 md:grid-cols-12">
        <div
          className={`relative ${
            isCentralRmo ? "md:col-span-4" : "md:col-span-6"
          }`}
        >
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search tracking code, title, sender, or office..."
            className="w-full rounded-lg border border-chmsu-border bg-chmsu-canvas py-2 pl-9 pr-3 text-xs text-slate-900 outline-none focus:border-chmsu-green focus:bg-white"
          />
        </div>

        {isCentralRmo && (
          <>
            <div className="md:col-span-2">
              <select
                aria-label="Filter records by campus"
                value={campusFilter}
                onChange={(e) => {
                  setCampusFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full rounded-lg border border-chmsu-border bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-chmsu-green"
              >
                <option value="all">All Campuses</option>
                {allCampuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <select
                aria-label="Filter records by transaction scope"
                value={scopeFilter}
                onChange={(e) => {
                  setScopeFilter(e.target.value);
                  setPage(1);
                }}
                className="w-full rounded-lg border border-chmsu-border bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-chmsu-green"
              >
                <option value="all">All Scopes</option>
                <option value="cross">Cross-Campus</option>
                <option value="same">Same-Campus</option>
              </select>
            </div>
          </>
        )}

        <div className={isCentralRmo ? "md:col-span-2" : "md:col-span-3"}>
          <select
            aria-label="Filter records by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-lg border border-chmsu-border bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-chmsu-green"
          >
            <option value="all">All Statuses</option>
            <option value="pending">Pending Verification</option>
            <option value="active">In Routing / Active</option>
            <option value="overdue">Overdue</option>
            <option value="returned">Returned</option>
            <option value="completed">Completed / Processed</option>
          </select>
        </div>

        <div className={isCentralRmo ? "md:col-span-2" : "md:col-span-3"}>
          <select
            aria-label="Filter records by document type"
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-lg border border-chmsu-border bg-white px-2.5 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-chmsu-green"
          >
            <option value="all">All Document Types</option>
            {DOCUMENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Repository Table */}
      <section className="overflow-hidden rounded-2xl border border-chmsu-border bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead className="border-b border-chmsu-border bg-chmsu-canvas text-[11px] font-bold uppercase tracking-wide text-slate-600">
              <tr>
                <th className="px-4 py-3 text-left">Tracking Code</th>
                <th className="px-4 py-3 text-left">Document Title &amp; Type</th>
                <th className="px-4 py-3 text-left">From (Sender)</th>
                <th className="px-4 py-3 text-left">To (Recipient)</th>
                <th className="px-4 py-3 text-left">Status</th>
                <th className="px-4 py-3 text-left">Date Created</th>
                <th className="px-4 py-3 text-left">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-chmsu-border">
              {pagedDocs.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-10 text-center text-sm text-slate-500"
                  >
                    No document records match your current filters.
                  </td>
                </tr>
              ) : (
                pagedDocs.map((doc) => {
                  const statusMeta = DOCUMENT_STATUS_META[doc.status] ?? {
                    label: doc.status,
                    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
                  };
                  const overdue = isDocOverdue(doc);
                  const cross = isCrossCampusDoc(doc);
                  const destCampusId =
                    doc.destination_campus_id || doc.current_campus_id;
                  const originCampusName =
                    campusMap[doc.origin_campus_id]?.name ?? "";
                  const destCampusName = campusMap[destCampusId]?.name ?? "";
                  const destOffice =
                    doc.destination_office || doc.current_office || "—";
                  const recipientName = resolveDocumentRecipientName(
                    doc,
                    null,
                    "Office Queue"
                  );

                  return (
                    <tr key={doc.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 align-top font-mono font-bold text-chmsu-green">
                        <div>{doc.tracking_code}</div>
                        <span
                          className={`mt-1 inline-block rounded-md border px-1.5 py-0.5 font-sans text-[10px] font-bold ${
                            cross
                              ? "border-indigo-300 bg-indigo-50 text-indigo-800"
                              : "border-emerald-200 bg-emerald-50 text-emerald-800"
                          }`}
                        >
                          {cross ? "Cross-Campus" : "Same-Campus"}
                        </span>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="font-semibold text-slate-900">
                          {doc.title}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {doc.document_type}
                        </p>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <p className="font-semibold text-slate-900">
                          {doc.sender_name || "Unknown Sender"}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {doc.sender_office || "Campus Office"}
                          {cross && originCampusName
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
                        <div className="flex flex-wrap items-center gap-1">
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${statusMeta.badgeClass}`}
                          >
                            {statusMeta.label}
                          </span>
                          {overdue && (
                            <span className="rounded-md bg-[#DC2626] px-2 py-0.5 text-[10px] font-bold text-white">
                              Overdue
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top whitespace-nowrap tabular-nums text-slate-600">
                        {formatDateTime(doc.created_at)}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <button
                          type="button"
                          onClick={() => handleOpenRecord(doc)}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-chmsu-border bg-white px-3 py-1.5 text-[11px] font-semibold text-chmsu-forest transition hover:border-chmsu-green hover:bg-chmsu-canvas"
                        >
                          <Eye className="h-3.5 w-3.5 text-chmsu-green" />
                          View Record
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-chmsu-border bg-chmsu-canvas px-4 py-3 text-xs">
            <span className="text-slate-600 tabular-nums">
              Showing {(safePage - 1) * PAGE_SIZE + 1}–
              {Math.min(safePage * PAGE_SIZE, filteredDocs.length)} of{" "}
              {filteredDocs.length} records (Page {safePage} of {totalPages})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="cursor-pointer rounded-lg border border-chmsu-border bg-white px-3 py-1.5 font-semibold text-slate-700 disabled:opacity-50"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="cursor-pointer rounded-lg border border-chmsu-border bg-white px-3 py-1.5 font-semibold text-slate-700 disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Record Detail Modal */}
      {liveSelectedDoc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Document Record Details"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedDoc(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
        >
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-chmsu-border bg-white shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-chmsu-border bg-chmsu-canvas px-5 py-4">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-bold text-chmsu-green">
                    {liveSelectedDoc.tracking_code}
                  </span>
                  <span
                    className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                      (
                        DOCUMENT_STATUS_META[liveSelectedDoc.status] ?? {
                          badgeClass:
                            "bg-slate-100 text-slate-700 border-slate-200",
                        }
                      ).badgeClass
                    }`}
                  >
                    {(
                      DOCUMENT_STATUS_META[liveSelectedDoc.status] ?? {
                        label: liveSelectedDoc.status,
                      }
                    ).label}
                  </span>
                  <span
                    className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${
                      isCrossCampusDoc(liveSelectedDoc)
                        ? "border-indigo-300 bg-indigo-50 text-indigo-800"
                        : "border-emerald-200 bg-emerald-50 text-emerald-800"
                    }`}
                  >
                    {isCrossCampusDoc(liveSelectedDoc)
                      ? "Cross-Campus"
                      : "Same-Campus"}
                  </span>
                </div>
                <h2 className="mt-1 text-base font-bold text-chmsu-forest">
                  {liveSelectedDoc.title}
                </h2>
                <p className="text-xs text-slate-500">
                  {liveSelectedDoc.document_type} &bull; Priority:{" "}
                  <span className="font-semibold capitalize text-slate-700">
                    {(
                      DOCUMENT_PRIORITIES.find(
                        (p) => p.value === liveSelectedDoc.priority
                      ) ?? DOCUMENT_PRIORITIES[0]
                    ).label}
                  </span>
                </p>
              </div>

              <button
                type="button"
                onClick={() => setSelectedDoc(null)}
                aria-label="Close record modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-5 text-xs">
              {liveSelectedDoc.description && (
                <p className="rounded-xl bg-slate-50 p-3 leading-relaxed text-slate-700">
                  {liveSelectedDoc.description}
                </p>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl bg-chmsu-canvas p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    From (Sender)
                  </p>
                  <p className="mt-1 font-bold text-slate-900">
                    {liveSelectedDoc.sender_name || "Unknown Sender"}
                  </p>
                  <p className="text-slate-700">
                    {liveSelectedDoc.sender_office || "Campus Office"}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    CHMSU{" "}
                    {campusMap[liveSelectedDoc.origin_campus_id]?.name ??
                      "CHMSU"}
                  </p>
                </div>

                <div className="rounded-xl bg-chmsu-canvas p-3">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    To (Recipient)
                  </p>
                  <p className="mt-1 font-bold text-slate-900">
                    {resolveDocumentRecipientName(
                      liveSelectedDoc,
                      selectedRoutes.length > 0 ? selectedRoutes : null,
                      "Office Queue (Unassigned)"
                    )}
                  </p>
                  <p className="text-slate-700">
                    {liveSelectedDoc.destination_office ||
                      liveSelectedDoc.current_office ||
                      "—"}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    CHMSU{" "}
                    {campusMap[
                      liveSelectedDoc.destination_campus_id ||
                        liveSelectedDoc.current_campus_id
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
                    Created: {formatDateTime(liveSelectedDoc.created_at)}
                  </p>
                  <p className="font-semibold text-slate-700 tabular-nums">
                    {liveSelectedDoc.completed_at
                      ? `Completed: ${formatDateTime(liveSelectedDoc.completed_at)}`
                      : liveSelectedDoc.due_at
                        ? `SLA Due: ${formatDateTime(liveSelectedDoc.due_at)}`
                        : "SLA inactive (unverified)"}
                  </p>
                </div>
              </div>

              {/* Action Buttons: Attachment Download + View / Print QR Slip */}
              <div className="flex flex-wrap items-center gap-2.5">
                {liveSelectedDoc.file_path && (
                  <button
                    type="button"
                    disabled={downloadingFile}
                    onClick={() => handleDownloadAttachment(liveSelectedDoc)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-chmsu-border bg-white px-3.5 py-2 font-semibold text-chmsu-forest transition hover:border-chmsu-green disabled:opacity-60"
                  >
                    {downloadingFile ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5 text-chmsu-green" />
                    )}
                    Download Attachment ({liveSelectedDoc.file_name || "File"})
                  </button>
                )}

                {!isUnverifiedStatus(liveSelectedDoc.status) && (
                  <button
                    type="button"
                    onClick={() => setQrSlipDoc(liveSelectedDoc)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#143D29] px-3.5 py-2 font-bold text-white transition hover:bg-[#0f2e1f]"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    View / Print QR Slip
                  </button>
                )}
              </div>

              {/* Chain-of-Custody / Routing History */}
              <div className="border-t border-chmsu-border pt-4">
                <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-600">
                  Chain of Custody &amp; Routing History
                </h3>
                {loadingRoutes ? (
                  <div className="flex items-center justify-center py-6 text-slate-500">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Loading custody history...
                  </div>
                ) : selectedRoutes.length === 0 ? (
                  <p className="rounded-xl bg-slate-50 p-4 text-center text-slate-500">
                    No routing handoffs recorded yet.
                  </p>
                ) : (
                  <ol className="space-y-3 border-l-2 border-chmsu-border pl-4">
                    {selectedRoutes.map((r) => (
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

      {/* Printable QR Slip Modal */}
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
