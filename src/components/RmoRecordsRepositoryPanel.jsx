"use client";

import { useCallback, useMemo, useState } from "react";
import {
  Archive,
  Eye,
  FileText,
  Search,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useSupabaseRealtime } from "@/hooks/useSupabaseRealtime";
import {
  DOCUMENT_STATUS_META,
  DOCUMENT_TYPES,
  STORAGE_BUCKETS,
} from "@/lib/constants";
import { resolveDocumentRecipientName } from "@/lib/documentRecipient";
import DocumentRecordModal from "@/components/DocumentRecordModal";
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
                    textClass: "text-slate-700 font-semibold",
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
                      <td className="px-4 py-3 align-top whitespace-nowrap text-xs">
                        <span className={statusMeta.textClass}>
                          {statusMeta.label}
                        </span>
                        {overdue && (
                          <span className="ml-1.5 font-semibold text-red-600">
                            &bull; Overdue
                          </span>
                        )}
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
        <DocumentRecordModal
          doc={liveSelectedDoc}
          campusMap={campusMap}
          routes={selectedRoutes}
          loadingRoutes={loadingRoutes}
          downloadingFile={downloadingFile}
          onDownloadAttachment={handleDownloadAttachment}
          onOpenQrSlip={(d) => setQrSlipDoc(d)}
          onClose={() => setSelectedDoc(null)}
        />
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
