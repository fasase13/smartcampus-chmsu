"use client";

import { useMemo, useState } from "react";
import {
  Archive,
  Clock,
  Download,
  Eye,
  FileText,
  Loader2,
  QrCode,
  Search,
  Users,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  DOCUMENT_PRIORITIES,
  DOCUMENT_STATUS_META,
  ROLE_LABELS,
  ROUTE_ACTION_LABELS,
  STORAGE_BUCKETS,
  getUserAccountStatus,
} from "@/lib/constants";
import { resolveDocumentRecipientName } from "@/lib/documentRecipient";
import QrSlipModal from "@/components/QrSlipModal";
import UserDetailsModal from "@/components/UserDetailsModal";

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

function isUnverifiedStatus(status) {
  return (
    status === "pending_rmo_verification" || status === "returned_by_rmo"
  );
}

/**
 * Reusable Records Repository for Campus Admin (locked to campus) & System Admin (all 4 campuses).
 * Provides two crisp rectangular sub-tabs:
 *   1. User Records
 *   2. Document Records (read-only inspection with attachment download, QR slip, and routing history)
 */
export default function AdminRecordsPanel({
  campus = null,
  allCampuses = [],
  users = [],
  documents = [],
  isSuperadmin = false,
}) {
  const [subTab, setSubTab] = useState("users");
  const [searchQuery, setSearchQuery] = useState("");
  const [campusFilter, setCampusFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);

  const [selectedUser, setSelectedUser] = useState(null);
  const [selectedDoc, setSelectedDoc] = useState(null);
  const [routes, setRoutes] = useState([]);
  const [loadingRoutes, setLoadingRoutes] = useState(false);
  const [downloadingFile, setDownloadingFile] = useState(false);
  const [qrSlipDoc, setQrSlipDoc] = useState(null);

  const campusMap = useMemo(
    () => Object.fromEntries(allCampuses.map((c) => [c.id, c])),
    [allCampuses]
  );

  const campusId = campus?.id;

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (!isSuperadmin && campusId && u.campus_id !== campusId) {
        return false;
      }
      if (isSuperadmin && campusFilter !== "all" && u.campus_id !== campusFilter) {
        return false;
      }
      if (statusFilter !== "all") {
        const st = getUserAccountStatus(u).key;
        if (statusFilter !== st) return false;
      }
      if (!q) return true;
      return (
        u.full_name?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q) ||
        u.employee_or_student_id?.toLowerCase().includes(q) ||
        u.department?.toLowerCase().includes(q) ||
        u.office_location?.toLowerCase().includes(q)
      );
    });
  }, [campusId, campusFilter, isSuperadmin, searchQuery, statusFilter, users]);

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents.filter((d) => {
      const owningCampusId = d.campus_id || d.origin_campus_id;
      if (
        !isSuperadmin &&
        campusId &&
        owningCampusId !== campusId &&
        d.current_campus_id !== campusId
      ) {
        return false;
      }
      if (
        isSuperadmin &&
        campusFilter !== "all" &&
        owningCampusId !== campusFilter &&
        d.current_campus_id !== campusFilter
      ) {
        return false;
      }
      if (statusFilter !== "all" && d.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const resolvedRecipient = resolveDocumentRecipientName(d, null, "");
      return (
        d.tracking_code?.toLowerCase().includes(q) ||
        d.title?.toLowerCase().includes(q) ||
        d.sender_name?.toLowerCase().includes(q) ||
        resolvedRecipient.toLowerCase().includes(q) ||
        d.current_office?.toLowerCase().includes(q) ||
        d.destination_office?.toLowerCase().includes(q)
      );
    });
  }, [
    campusId,
    campusFilter,
    documents,
    isSuperadmin,
    searchQuery,
    statusFilter,
  ]);

  const activeList = subTab === "users" ? filteredUsers : filteredDocs;
  const totalPages = Math.max(1, Math.ceil(activeList.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedList = activeList.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE
  );

  async function handleOpenDoc(doc) {
    setSelectedDoc(doc);
    setRoutes([]);
    setLoadingRoutes(true);
    try {
      const supabase = createClient();
      const { data } = await supabase
        .from("document_routes")
        .select(
          "id, campus_id, from_office, to_office, to_user_id, acted_by, action, remarks, created_at, to_user:to_user_id(full_name, role), actor:acted_by(full_name, role)"
        )
        .eq("document_id", doc.id)
        .order("created_at", { ascending: true });
      setRoutes(data ?? []);
    } finally {
      setLoadingRoutes(false);
    }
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
            {isSuperadmin
              ? "University-wide user verification archive and read-only document repository across all 4 CHMSU campuses."
              : `Campus user records and read-only document repository strictly scoped to CHMSU ${campus?.name ?? "CHMSU"}.`}
          </p>
        </div>
      </div>

      {/* Crisp Rectangular Sub-Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          {
            id: "users",
            label: "User Records",
            count: filteredUsers.length,
            icon: Users,
          },
          {
            id: "documents",
            label: "Document Records",
            count: filteredDocs.length,
            icon: FileText,
          },
        ].map((tab) => {
          const active = subTab === tab.id;
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSubTab(tab.id);
                setStatusFilter("all");
                setPage(1);
              }}
              className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-xs font-bold transition ${
                active
                  ? "bg-[#143D29] text-white"
                  : "border border-chmsu-border bg-white text-slate-700 hover:border-chmsu-green"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
              <span
                className={`rounded-md px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                  active
                    ? "bg-white/20 text-white"
                    : "bg-slate-100 text-slate-700"
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-chmsu-border bg-white p-4">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(1);
            }}
            placeholder={
              subTab === "users"
                ? "Search user name, email, ID number, department, or office..."
                : "Search tracking code, title, sender, or office..."
            }
            className="w-full rounded-lg border border-chmsu-border bg-chmsu-canvas py-2 pl-9 pr-3 text-xs text-slate-900 outline-none focus:border-chmsu-green focus:bg-white"
          />
        </div>

        {isSuperadmin && (
          <select
            aria-label="Filter records by campus"
            value={campusFilter}
            onChange={(e) => {
              setCampusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-chmsu-border bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-chmsu-green"
          >
            <option value="all">All Campuses (4)</option>
            {allCampuses.map((c) => (
              <option key={c.id} value={c.id}>
                CHMSU {c.name}
              </option>
            ))}
          </select>
        )}

        {subTab === "users" ? (
          <select
            aria-label="Filter user records by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-chmsu-border bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-chmsu-green"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="pending">Pending</option>
            <option value="deactivated">Deactivated</option>
            <option value="rejected">Rejected</option>
          </select>
        ) : (
          <select
            aria-label="Filter document records by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-chmsu-border bg-white px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-chmsu-green"
          >
            <option value="all">All Statuses</option>
            <option value="pending_rmo_verification">
              Pending RMO Verification
            </option>
            <option value="registered">Registered</option>
            <option value="in_transit">In Transit</option>
            <option value="received">Received</option>
            <option value="delayed">Delayed</option>
            <option value="completed">Completed</option>
          </select>
        )}
      </div>

      {/* Table */}
      <section className="overflow-hidden rounded-2xl border border-chmsu-border bg-white">
        <div className="overflow-x-auto">
          {subTab === "users" ? (
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead className="border-b border-chmsu-border bg-chmsu-canvas text-[11px] font-bold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-left">User</th>
                  <th className="px-4 py-3 text-left">Role</th>
                  {isSuperadmin && (
                    <th className="px-4 py-3 text-left">Campus</th>
                  )}
                  <th className="px-4 py-3 text-left">ID Number</th>
                  <th className="px-4 py-3 text-left">Status</th>
                  <th className="px-4 py-3 text-left">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-chmsu-border">
                {pagedList.length === 0 ? (
                  <tr>
                    <td
                      colSpan={isSuperadmin ? 6 : 5}
                      className="px-4 py-10 text-center text-sm text-slate-500"
                    >
                      No user records match your filters.
                    </td>
                  </tr>
                ) : (
                  pagedList.map((u) => {
                    const status = getUserAccountStatus(u);
                    return (
                      <tr key={u.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900">
                            {u.full_name || "Unnamed User"}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {u.email}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-left font-medium text-slate-700">
                          {ROLE_LABELS[u.role] ?? u.role}
                        </td>
                        {isSuperadmin && (
                          <td className="px-4 py-3 text-slate-700">
                            {campusMap[u.campus_id]?.name ?? "University-Wide"}
                          </td>
                        )}
                        <td className="px-4 py-3 font-mono text-slate-700">
                          {u.employee_or_student_id || "—"}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${status.badgeClass}`}
                          >
                            {status.label}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => setSelectedUser(u)}
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-chmsu-border bg-white px-3 py-1.5 text-[11px] font-semibold text-chmsu-forest hover:border-chmsu-green"
                          >
                            <Eye className="h-3.5 w-3.5 text-chmsu-green" />
                            View Details
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full min-w-[840px] text-left text-xs">
              <thead className="border-b border-chmsu-border bg-chmsu-canvas text-[11px] font-bold uppercase tracking-wide text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-left">Tracking Code</th>
                  <th className="px-4 py-3 text-left">Document</th>
                  <th className="px-4 py-3 text-left">From (Sender)</th>
                  <th className="px-4 py-3 text-left">To (Recipient)</th>
                  <th className="px-4 py-3 text-left">Status</th>
                  <th className="px-4 py-3 text-left">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-chmsu-border">
                {pagedList.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-10 text-center text-sm text-slate-500"
                    >
                      No document records match your filters.
                    </td>
                  </tr>
                ) : (
                  pagedList.map((doc) => {
                    const meta = DOCUMENT_STATUS_META[doc.status] ?? {
                      label: doc.status,
                      badgeClass:
                        "bg-slate-100 text-slate-700 border-slate-200",
                    };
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
                          <span
                            className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 align-top">
                          <button
                            type="button"
                            onClick={() => handleOpenDoc(doc)}
                            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-chmsu-border bg-white px-3 py-1.5 text-[11px] font-semibold text-chmsu-forest hover:border-chmsu-green"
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
          )}
        </div>

        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-chmsu-border bg-chmsu-canvas px-4 py-3 text-xs">
            <span className="text-slate-600 tabular-nums">
              Page {safePage} of {totalPages} ({activeList.length} records)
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

      {/* User Details Modal */}
      {selectedUser && (
        <UserDetailsModal
          user={selectedUser}
          campusName={
            campusMap[selectedUser.campus_id]?.name ||
            campus?.name ||
            "University-Wide"
          }
          onClose={() => setSelectedUser(null)}
        />
      )}

      {/* Document Record Detail Modal */}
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
                <p className="font-mono text-xs font-bold text-chmsu-green">
                  {selectedDoc.tracking_code}
                </p>
                <h2 className="mt-0.5 text-base font-bold text-chmsu-forest">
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
                  <p className="font-semibold text-slate-700 tabular-nums">
                    {selectedDoc.completed_at
                      ? `Completed: ${formatDateTime(selectedDoc.completed_at)}`
                      : `SLA Due: ${formatDateTime(selectedDoc.due_at)}`}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selectedDoc.file_path && (
                  <button
                    type="button"
                    disabled={downloadingFile}
                    onClick={() => handleDownloadAttachment(selectedDoc)}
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

                {!isUnverifiedStatus(selectedDoc.status) && (
                  <button
                    type="button"
                    onClick={() => setQrSlipDoc(selectedDoc)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#143D29] px-3.5 py-2 font-bold text-white hover:bg-[#0f2e1f]"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    View / Print QR Slip
                  </button>
                )}
              </div>

              <div className="border-t border-chmsu-border pt-4">
                <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-slate-600">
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
