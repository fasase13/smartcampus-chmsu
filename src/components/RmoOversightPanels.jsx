"use client";

import { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRightLeft,
  BarChart3,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  Loader2,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  DOCUMENT_PRIORITIES,
  DOCUMENT_STATUS_META,
  ROUTE_ACTION_LABELS,
  STORAGE_BUCKETS,
  formatSlaDays,
} from "@/lib/constants";
import {
  formatAuditActionLabel,
  getAuditLogCategory,
} from "@/lib/auditLogFormat";
import ManagementQrTrackerPanel from "@/components/ManagementQrTrackerPanel";

const AUDIT_PAGE_SIZE = 25;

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

function isPreVerification(status) {
  return (
    status === "pending_rmo_verification" || status === "returned_by_rmo"
  );
}

function isCompletedStatus(status) {
  return (
    status === "completed" || status === "processed" || status === "archived"
  );
}

function isDocOverdue(doc) {
  if (!doc || isCompletedStatus(doc.status) || isPreVerification(doc.status)) {
    return false;
  }
  if (doc.is_delayed) return true;
  return Boolean(doc.due_at && new Date(doc.due_at) < new Date());
}

function escapeCsvCell(value) {
  const str = String(value ?? "");
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsvFile(filename, headers, rows) {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) => row.map(escapeCsvCell).join(",")),
  ];
  const blob = new Blob([lines.join("\r\n")], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function RmoOverviewTab({
  campus,
  allCampuses = [],
  documents = [],
  isCentralRmo = false,
  selectedCampusFilter,
  onCampusFilterChange,
  runningSla,
  slaFeedback,
  onRunSlaCheck,
  onOpenAlerts,
  onOpenPending,
  pendingCount = 0,
}) {
  const campusMap = useMemo(
    () => Object.fromEntries(allCampuses.map((c) => [c.id, c])),
    [allCampuses]
  );

  const scopedDispatchedDocs = useMemo(() => {
    const dispatched = documents.filter((d) => !isPreVerification(d.status));
    if (!isCentralRmo) {
      return dispatched.filter(
        (d) =>
          (d.campus_id || d.origin_campus_id) === campus?.id ||
          d.current_campus_id === campus?.id
      );
    }
    if (!selectedCampusFilter || selectedCampusFilter === "all") {
      return dispatched;
    }
    return dispatched.filter(
      (d) =>
        (d.campus_id || d.origin_campus_id) === selectedCampusFilter ||
        d.current_campus_id === selectedCampusFilter
    );
  }, [campus?.id, documents, isCentralRmo, selectedCampusFilter]);

  const kpis = useMemo(() => {
    const total = scopedDispatchedDocs.length;
    const completed = scopedDispatchedDocs.filter((d) =>
      isCompletedStatus(d.status)
    ).length;
    const active = total - completed;
    const overdue = scopedDispatchedDocs.filter((d) => isDocOverdue(d)).length;
    const crossCampusTransit = scopedDispatchedDocs.filter(
      (d) =>
        !isCompletedStatus(d.status) &&
        (d.is_cross_campus ||
          (d.origin_campus_id &&
            (d.destination_campus_id || d.current_campus_id) &&
            d.origin_campus_id !==
              (d.destination_campus_id || d.current_campus_id)))
    ).length;
    const onTimeRate =
      total > 0 ? Math.round(((total - overdue) / total) * 100) : 100;
    return { total, active, overdue, crossCampusTransit, onTimeRate };
  }, [scopedDispatchedDocs]);

  const overdueDocs = useMemo(
    () =>
      scopedDispatchedDocs
        .filter((d) => isDocOverdue(d))
        .sort(
          (a, b) =>
            new Date(a.due_at || a.created_at).getTime() -
            new Date(b.due_at || b.created_at).getTime()
        )
        .slice(0, 10),
    [scopedDispatchedDocs]
  );

  return (
    <div className="space-y-5">
      {/* Header + Campus Filter (Central RMO only) + Run SLA Delay Check */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-chmsu-forest">
            <ShieldAlert className="h-6 w-6 text-chmsu-green" />
            Dashboard
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            {isCentralRmo
              ? "University-wide document routing oversight and SLA delay monitoring across all 4 CHMSU campuses."
              : `Live document routing KPIs and SLA delay alerts scoped to CHMSU ${campus?.name ?? "CHMSU"}.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isCentralRmo && (
            <select
              aria-label="Filter by campus"
              value={selectedCampusFilter}
              onChange={(e) => onCampusFilterChange(e.target.value)}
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

          <button
            type="button"
            disabled={runningSla}
            onClick={onRunSlaCheck}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#143D29] px-3.5 py-2 text-xs font-bold text-white transition hover:bg-[#0f2e1f] disabled:opacity-60"
          >
            {runningSla ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Run SLA Delay Check
          </button>
        </div>
      </div>

      {slaFeedback && (
        <div
          role="status"
          className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-xs font-semibold ${
            slaFeedback.type === "error"
              ? "border-red-200 bg-red-50 text-red-800"
              : slaFeedback.type === "warning"
                ? "border-amber-200 bg-amber-50 text-amber-900"
                : "border-emerald-200 bg-emerald-50 text-emerald-900"
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{slaFeedback.message}</span>
        </div>
      )}

      {/* 5 Live KPI Cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-2xl border border-chmsu-border bg-white p-4">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            Total Documents
          </p>
          <p className="mt-1.5 text-2xl font-extrabold text-chmsu-forest tabular-nums">
            {kpis.total}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Dispatched &amp; archived
          </p>
        </div>

        <div className="rounded-2xl border border-chmsu-border bg-white p-4">
          <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            Active in Routing
          </p>
          <p className="mt-1.5 text-2xl font-extrabold text-chmsu-navy tabular-nums">
            {kpis.active}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {pendingCount} pending verification
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenAlerts}
          className="cursor-pointer rounded-2xl border border-red-200 bg-red-50/60 p-4 text-left transition hover:border-red-300"
        >
          <p className="text-[11px] font-bold uppercase tracking-wide text-red-700">
            Overdue SLA Alerts
          </p>
          <p className="mt-1.5 text-2xl font-extrabold text-[#DC2626] tabular-nums">
            {kpis.overdue}
          </p>
          <p className="mt-1 text-xs font-medium text-red-700">
            View Document Alerts &rarr;
          </p>
        </button>

        <div className="rounded-2xl border border-chmsu-border bg-white p-4">
          <p className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-slate-500">
            <ArrowRightLeft className="h-3.5 w-3.5 text-chmsu-green" />
            Cross-Campus Transit
          </p>
          <p className="mt-1.5 text-2xl font-extrabold text-amber-700 tabular-nums">
            {kpis.crossCampusTransit}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Inter-campus active routing
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4">
          <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-800">
            On-Time SLA Rate
          </p>
          <p className="mt-1.5 text-2xl font-extrabold text-emerald-800 tabular-nums">
            {kpis.onTimeRate}%
          </p>
          <p className="mt-1 text-xs text-emerald-700">
            Within assigned target
          </p>
        </div>
      </div>

      {/* Pending Verification Quick Callout */}
      {pendingCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-3.5">
          <div className="flex items-center gap-2.5 text-xs text-amber-950">
            <Clock className="h-4 w-4 shrink-0 text-amber-700" />
            <span>
              <strong>{pendingCount}</strong> intake submission
              {pendingCount === 1 ? "" : "s"} awaiting RMO verification and SLA
              assignment.
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenPending}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#143D29] px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-[#0f2e1f]"
          >
            Open Document Verification
          </button>
        </div>
      )}

      {/* Active SLA Delay Alerts Table */}
      <section className="overflow-hidden rounded-2xl border border-chmsu-border bg-white">
        <div className="flex items-center justify-between border-b border-chmsu-border bg-chmsu-canvas px-4 py-3">
          <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-700">
            <AlertTriangle className="h-4 w-4 text-[#DC2626]" />
            Active SLA Delay Alerts ({overdueDocs.length})
          </h2>
          <button
            type="button"
            onClick={onOpenAlerts}
            className="cursor-pointer text-xs font-semibold text-chmsu-green hover:underline"
          >
            Open Full Alerts &amp; Tracker &rarr;
          </button>
        </div>

        {overdueDocs.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No overdue documents in this scope. All active documents are within
            SLA targets.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-chmsu-border bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Tracking Code</th>
                  <th className="px-4 py-2.5">Title</th>
                  <th className="px-4 py-2.5">Origin &rarr; Current</th>
                  <th className="px-4 py-2.5">Current Office</th>
                  <th className="px-4 py-2.5">SLA Deadline</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-chmsu-border">
                {overdueDocs.map((doc) => (
                  <tr key={doc.id} className="hover:bg-red-50/30">
                    <td className="px-4 py-2.5 font-mono font-bold text-[#DC2626]">
                      {doc.tracking_code}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">
                      {doc.title}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {campusMap[doc.origin_campus_id]?.name ?? "?"} &rarr;{" "}
                      {campusMap[doc.current_campus_id]?.name ?? "?"}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-slate-800">
                      {doc.current_office}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-[#DC2626] tabular-nums">
                      {formatDateTime(doc.due_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export function RmoAlertsAndTrackerTab({
  campus,
  allCampuses = [],
  documents = [],
  isCentralRmo = false,
  selectedCampusFilter,
  onCampusFilterChange,
}) {
  const [subTab, setSubTab] = useState("alerts");
  const [searchQuery, setSearchQuery] = useState("");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [inspectDoc, setInspectDoc] = useState(null);
  const [inspectRoutes, setInspectRoutes] = useState([]);
  const [loadingRoutes, setLoadingRoutes] = useState(false);
  const [downloadingId, setDownloadingId] = useState(null);

  const campusMap = useMemo(
    () => Object.fromEntries(allCampuses.map((c) => [c.id, c])),
    [allCampuses]
  );

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return documents
      .filter((d) => {
        if (isPreVerification(d.status)) return false;
        if (!isCentralRmo) {
          const belongs =
            (d.campus_id || d.origin_campus_id) === campus?.id ||
            d.current_campus_id === campus?.id;
          if (!belongs) return false;
        } else if (
          selectedCampusFilter &&
          selectedCampusFilter !== "all" &&
          (d.campus_id || d.origin_campus_id) !== selectedCampusFilter &&
          d.current_campus_id !== selectedCampusFilter
        ) {
          return false;
        }
        if (overdueOnly && !isDocOverdue(d)) return false;
        if (!q) return true;
        return (
          d.tracking_code?.toLowerCase().includes(q) ||
          d.title?.toLowerCase().includes(q) ||
          d.current_office?.toLowerCase().includes(q) ||
          d.sender_name?.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const ao = isDocOverdue(a) ? 1 : 0;
        const bo = isDocOverdue(b) ? 1 : 0;
        if (ao !== bo) return bo - ao;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      });
  }, [
    campus?.id,
    documents,
    isCentralRmo,
    overdueOnly,
    searchQuery,
    selectedCampusFilter,
  ]);

  async function openInspect(doc) {
    setInspectDoc(doc);
    setLoadingRoutes(true);
    try {
      const supabase = createClient();
      const { data } = await supabase
        .from("document_routes")
        .select(
          "id, campus_id, from_office, to_office, action, remarks, created_at, actor:acted_by(full_name, role)"
        )
        .eq("document_id", doc.id)
        .order("created_at", { ascending: true });
      setInspectRoutes(data ?? []);
    } finally {
      setLoadingRoutes(false);
    }
  }

  async function handleDownload(doc) {
    if (!doc?.file_path) return;
    setDownloadingId(doc.id);
    try {
      const supabase = createClient();
      const { data } = await supabase.storage
        .from(STORAGE_BUCKETS.DOCUMENT_FILES)
        .createSignedUrl(doc.file_path, 300);
      if (data?.signedUrl) {
        window.open(data.signedUrl, "_blank", "noopener,noreferrer");
      }
    } finally {
      setDownloadingId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-chmsu-forest">
            <AlertTriangle className="h-6 w-6 text-chmsu-green" />
            Track Document
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Inspect active &amp; overdue document alerts, view read-only custody
            trails, or scan and look up CHMSU QR routing slips.
          </p>
        </div>

        {isCentralRmo && (
          <select
            aria-label="Filter alerts by campus"
            value={selectedCampusFilter}
            onChange={(e) => onCampusFilterChange(e.target.value)}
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
      </div>

      {/* Crisp Rectangular Sub-Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: "alerts", label: "Document Alerts" },
          { id: "qr", label: "QR Document Tracker" },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={`cursor-pointer rounded-lg px-4 py-2 text-xs font-bold transition ${
              subTab === tab.id
                ? "bg-[#143D29] text-white"
                : "border border-chmsu-border bg-white text-slate-700 hover:border-chmsu-green"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Sub-Tab: QR Document Tracker */}
      {subTab === "qr" && (
        <ManagementQrTrackerPanel
          campusMap={campusMap}
          campusName={isCentralRmo ? "All CHMSU Campuses" : campus?.name || ""}
        />
      )}

      {/* Sub-Tab: Searchable Document Alerts Table */}
      {subTab === "alerts" && (
      <section className="overflow-hidden rounded-2xl border border-chmsu-border bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-chmsu-border bg-chmsu-canvas px-4 py-3">
          <div className="relative min-w-[240px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tracking code, title, office, or sender..."
              className="w-full rounded-lg border border-chmsu-border bg-white py-1.5 pl-9 pr-3 text-xs text-slate-900 outline-none focus:border-chmsu-green"
            />
          </div>

          <button
            type="button"
            onClick={() => setOverdueOnly((v) => !v)}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
              overdueOnly
                ? "border-[#DC2626] bg-[#DC2626] text-white"
                : "border-chmsu-border bg-white text-slate-700 hover:border-red-300"
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            Overdue Only
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-chmsu-border bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Tracking Code</th>
                <th className="px-4 py-2.5">Document</th>
                <th className="px-4 py-2.5">Route</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Deadline</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-chmsu-border">
              {filteredDocs.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-slate-500"
                  >
                    No matching documents found.
                  </td>
                </tr>
              ) : (
                filteredDocs.slice(0, 60).map((doc) => {
                  const statusMeta = DOCUMENT_STATUS_META[doc.status] ?? {
                    label: doc.status,
                    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
                  };
                  const overdue = isDocOverdue(doc);
                  return (
                    <tr key={doc.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono font-bold text-chmsu-green">
                        {doc.tracking_code}
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="font-semibold text-slate-900">
                          {doc.title}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {doc.document_type} &bull; {doc.sender_name}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">
                        <p className="font-semibold">
                          {campusMap[doc.origin_campus_id]?.name ?? "?"} &rarr;{" "}
                          {campusMap[doc.current_campus_id]?.name ?? "?"}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {doc.current_office}
                        </p>
                      </td>
                      <td className="px-4 py-2.5">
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
                      <td className="px-4 py-2.5 tabular-nums text-slate-600">
                        {formatDateTime(doc.due_at)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {doc.file_path && (
                            <button
                              type="button"
                              disabled={downloadingId === doc.id}
                              onClick={() => handleDownload(doc)}
                              className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-chmsu-border bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-chmsu-green"
                            >
                              <Download className="h-3 w-3" />
                              File
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openInspect(doc)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-chmsu-forest px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-chmsu-green"
                          >
                            <Eye className="h-3 w-3" />
                            Trail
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
      )}

      {/* Read-Only Custody Trail Modal */}
      {inspectDoc && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInspectDoc(null);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
        >
          <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-chmsu-border bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-chmsu-border bg-chmsu-canvas px-5 py-3.5">
              <div>
                <p className="font-mono text-xs font-bold text-chmsu-green">
                  {inspectDoc.tracking_code}
                </p>
                <h3 className="text-sm font-bold text-chmsu-forest">
                  {inspectDoc.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setInspectDoc(null)}
                aria-label="Close"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-y-auto p-5 text-xs">
              {loadingRoutes ? (
                <div className="flex items-center justify-center py-8 text-slate-500">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Loading custody trail...
                </div>
              ) : inspectRoutes.length === 0 ? (
                <p className="text-center text-slate-500">
                  No custody route entries recorded yet.
                </p>
              ) : (
                <ol className="space-y-3 border-l-2 border-chmsu-border pl-4">
                  {inspectRoutes.map((r) => (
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
      )}
    </div>
  );
}

export function RmoReportsAndLogsTab({
  campus,
  allCampuses = [],
  documents = [],
  auditLogs = [],
  isCentralRmo = false,
  selectedCampusFilter,
  onCampusFilterChange,
}) {
  const [reportSubTab, setReportSubTab] = useState("bottlenecks");
  const [datePreset, setDatePreset] = useState("all");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const [logSearch, setLogSearch] = useState("");
  const [logPage, setLogPage] = useState(1);

  const campusMap = useMemo(
    () => Object.fromEntries(allCampuses.map((c) => [c.id, c])),
    [allCampuses]
  );

  const [nowMs] = useState(() => Date.now());

  const reportDocs = useMemo(() => {
    const base = documents.filter((d) => {
      if (isPreVerification(d.status)) return false;
      if (!isCentralRmo) {
        return (
          (d.campus_id || d.origin_campus_id) === campus?.id ||
          d.current_campus_id === campus?.id
        );
      }
      if (selectedCampusFilter && selectedCampusFilter !== "all") {
        return (
          (d.campus_id || d.origin_campus_id) === selectedCampusFilter ||
          d.current_campus_id === selectedCampusFilter
        );
      }
      return true;
    });

    if (datePreset === "all") return base;
    if (datePreset === "custom") {
      const startMs = customStart ? new Date(customStart).getTime() : 0;
      const endMs = customEnd
        ? new Date(customEnd).getTime() + 86399999
        : Infinity;
      return base.filter((d) => {
        const ts = new Date(d.created_at).getTime();
        return ts >= startMs && ts <= endMs;
      });
    }
    const days = Number(datePreset) || 30;
    const cutoff = nowMs - days * 86400000;
    return base.filter((d) => new Date(d.created_at).getTime() >= cutoff);
  }, [
    campus?.id,
    customEnd,
    customStart,
    datePreset,
    documents,
    isCentralRmo,
    nowMs,
    selectedCampusFilter,
  ]);

  const officeBottlenecks = useMemo(() => {
    const map = new Map();
    for (const d of reportDocs) {
      const key = `${d.current_office || "Unassigned"} (${campusMap[d.current_campus_id]?.code ?? "?"})`;
      const entry = map.get(key) ?? {
        office: key,
        total: 0,
        active: 0,
        overdue: 0,
        totalHours: 0,
      };
      entry.total += 1;
      if (!isCompletedStatus(d.status)) entry.active += 1;
      if (isDocOverdue(d)) entry.overdue += 1;
      const endMs = d.completed_at
        ? new Date(d.completed_at).getTime()
        : nowMs;
      const startMs = new Date(d.created_at).getTime();
      entry.totalHours += Math.max(0, (endMs - startMs) / 3600000);
      map.set(key, entry);
    }
    return Array.from(map.values())
      .map((item) => ({
        ...item,
        avgDays:
          item.total > 0
            ? Math.round((item.totalHours / item.total / 24) * 10) / 10
            : 0,
      }))
      .sort((a, b) => b.overdue - a.overdue || b.active - a.active);
  }, [campusMap, nowMs, reportDocs]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (!isCentralRmo && log.campus_id !== campus?.id) return false;
      if (
        isCentralRmo &&
        selectedCampusFilter &&
        selectedCampusFilter !== "all" &&
        log.campus_id !== selectedCampusFilter
      ) {
        return false;
      }
      if (!q) return true;
      const label = formatAuditActionLabel(log.action).toLowerCase();
      const actor = String(log.actor?.full_name ?? "").toLowerCase();
      const code = String(log.metadata?.tracking_code ?? "").toLowerCase();
      return label.includes(q) || actor.includes(q) || code.includes(q);
    });
  }, [auditLogs, campus?.id, isCentralRmo, logSearch, selectedCampusFilter]);

  const totalLogPages = Math.max(
    1,
    Math.ceil(filteredLogs.length / AUDIT_PAGE_SIZE)
  );
  const safePage = Math.min(logPage, totalLogPages);
  const pagedLogs = filteredLogs.slice(
    (safePage - 1) * AUDIT_PAGE_SIZE,
    safePage * AUDIT_PAGE_SIZE
  );

  function handleExportBottlenecksCsv() {
    downloadCsvFile(
      `chmsu-rmo-bottlenecks-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Office", "Total Docs", "Active", "Overdue", "Avg Turnaround (Days)"],
      officeBottlenecks.map((o) => [
        o.office,
        o.total,
        o.active,
        o.overdue,
        o.avgDays,
      ])
    );
  }

  function handleExportLogsCsv() {
    downloadCsvFile(
      `chmsu-rmo-document-logs-${new Date().toISOString().slice(0, 10)}.csv`,
      ["Timestamp", "Actor", "Action", "Tracking Code"],
      filteredLogs.map((l) => [
        formatDateTime(l.created_at),
        l.actor?.full_name || "System",
        formatAuditActionLabel(l.action),
        l.metadata?.tracking_code || "",
      ])
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-chmsu-forest">
            <BarChart3 className="h-6 w-6 text-chmsu-green" />
            Reports
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Office holding times, CSV/printable exports, and immutable Document
            Logs ({isCentralRmo ? "All 4 Campuses" : `CHMSU ${campus?.name}`}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isCentralRmo && (
            <select
              aria-label="Filter reports by campus"
              value={selectedCampusFilter}
              onChange={(e) => {
                onCampusFilterChange(e.target.value);
                setLogPage(1);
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
          <button
            type="button"
            onClick={handleExportBottlenecksCsv}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-chmsu-border bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:border-chmsu-green"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="no-print inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#143D29] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0f2e1f]"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Report
          </button>
        </div>
      </div>

      {/* Crisp Rectangular Sub-Tabs */}
      <div className="no-print flex flex-wrap gap-2">
        {[
          { id: "bottlenecks", label: "Bottleneck Reports" },
          { id: "logs", label: "Document Logs" },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setReportSubTab(tab.id)}
            className={`cursor-pointer rounded-lg px-4 py-2 text-xs font-bold transition ${
              reportSubTab === tab.id
                ? "bg-[#143D29] text-white"
                : "border border-chmsu-border bg-white text-slate-700 hover:border-chmsu-green"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Sub-Tab: Bottleneck Reports */}
      {reportSubTab === "bottlenecks" && (
        <>
      {/* Date Range Filters */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-chmsu-border bg-white p-3.5 text-xs">
        {[
          { id: "all", label: "All Time" },
          { id: "7", label: "Last 7 Days" },
          { id: "30", label: "Last 30 Days" },
          { id: "90", label: "Last 90 Days" },
          { id: "custom", label: "Custom" },
        ].map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setDatePreset(p.id)}
            className={`cursor-pointer rounded-lg px-3 py-1.5 font-semibold transition ${
              datePreset === p.id
                ? "bg-chmsu-forest text-white"
                : "border border-chmsu-border bg-chmsu-canvas text-slate-700 hover:border-chmsu-green"
            }`}
          >
            {p.label}
          </button>
        ))}

        {datePreset === "custom" && (
          <div className="flex flex-wrap items-center gap-2 pl-2">
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="rounded-lg border border-chmsu-border px-2.5 py-1 text-xs"
            />
            <span className="text-slate-400">to</span>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="rounded-lg border border-chmsu-border px-2.5 py-1 text-xs"
            />
          </div>
        )}
      </div>

      {/* Office Bottlenecks Table */}
      <section className="overflow-hidden rounded-2xl border border-chmsu-border bg-white">
        <div className="border-b border-chmsu-border bg-chmsu-canvas px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-600">
          Office Workload &amp; Holding Times ({officeBottlenecks.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-chmsu-border bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Office</th>
                <th className="px-4 py-2.5">Total Docs</th>
                <th className="px-4 py-2.5">Active</th>
                <th className="px-4 py-2.5">Overdue</th>
                <th className="px-4 py-2.5">Avg Holding Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-chmsu-border">
              {officeBottlenecks.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-8 text-center text-slate-500"
                  >
                    No dispatched documents in this date range.
                  </td>
                </tr>
              ) : (
                officeBottlenecks.map((row) => (
                  <tr key={row.office} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-semibold text-slate-900">
                      {row.office}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums">{row.total}</td>
                    <td className="px-4 py-2.5 tabular-nums">{row.active}</td>
                    <td className="px-4 py-2.5 font-bold text-[#DC2626] tabular-nums">
                      {row.overdue}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-slate-700">
                      {formatSlaDays(row.avgDays)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
        </>
      )}

      {/* Sub-Tab: Document Logs (25 rows/page) */}
      {reportSubTab === "logs" && (
      <section className="overflow-hidden rounded-2xl border border-chmsu-border bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-chmsu-border bg-chmsu-canvas px-4 py-3">
          <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-700">
            <Activity className="h-4 w-4 text-chmsu-green" />
            Document Logs ({filteredLogs.length})
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={logSearch}
                onChange={(e) => {
                  setLogSearch(e.target.value);
                  setLogPage(1);
                }}
                placeholder="Filter logs..."
                className="rounded-lg border border-chmsu-border bg-white py-1 pl-8 pr-2.5 text-xs outline-none focus:border-chmsu-green"
              />
            </div>
            <button
              type="button"
              onClick={handleExportLogsCsv}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-chmsu-border bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-chmsu-green"
            >
              <FileText className="h-3.5 w-3.5" />
              Export Logs CSV
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-chmsu-border bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Timestamp</th>
                <th className="px-4 py-2.5">Actor</th>
                <th className="px-4 py-2.5">Action Performed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-chmsu-border">
              {pagedLogs.length === 0 ? (
                <tr>
                  <td
                    colSpan={3}
                    className="px-4 py-8 text-center text-slate-500"
                  >
                    No document audit logs recorded yet.
                  </td>
                </tr>
              ) : (
                pagedLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 whitespace-nowrap tabular-nums text-slate-600">
                      {formatDateTime(log.created_at)}
                    </td>
                    <td className="px-4 py-2.5">
                      <p className="font-semibold text-slate-900">
                        {log.actor?.full_name || "System"}
                      </p>
                      {log.actor?.email && (
                        <p className="text-[11px] text-slate-500">
                          {log.actor.email}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <p className="font-medium text-slate-800">
                        {formatAuditActionLabel(log.action)}
                        {log.metadata?.tracking_code
                          ? ` — ${log.metadata.tracking_code}`
                          : ""}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {getAuditLogCategory(log).label}
                      </p>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {totalLogPages > 1 && (
          <div className="flex items-center justify-between border-t border-chmsu-border bg-chmsu-canvas px-4 py-2.5 text-xs">
            <span className="text-slate-600 tabular-nums">
              Page {safePage} of {totalLogPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setLogPage((p) => Math.max(1, p - 1))}
                className="cursor-pointer rounded-lg border border-chmsu-border bg-white px-3 py-1 font-semibold text-slate-700 disabled:opacity-50"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={safePage >= totalLogPages}
                onClick={() =>
                  setLogPage((p) => Math.min(totalLogPages, p + 1))
                }
                className="cursor-pointer rounded-lg border border-chmsu-border bg-white px-3 py-1 font-semibold text-slate-700 disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>
      )}
    </div>
  );
}
