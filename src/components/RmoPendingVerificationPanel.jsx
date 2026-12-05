"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Loader2,
  RotateCcw,
  Search,
  ShieldCheck,
  UserCheck,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useSupabaseRealtime } from "@/hooks/useSupabaseRealtime";
import {
  DOCUMENT_PRIORITIES,
  DOCUMENT_STATUS_META,
  STORAGE_BUCKETS,
} from "@/lib/constants";
import RmoVerifyDocumentModal from "@/components/RmoVerifyDocumentModal";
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

function formatFileSize(bytes) {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isCrossCampusDoc(doc) {
  if (!doc) return false;
  if (typeof doc.is_cross_campus === "boolean") return doc.is_cross_campus;
  const destId = doc.destination_campus_id || doc.current_campus_id;
  return Boolean(doc.origin_campus_id && destId && doc.origin_campus_id !== destId);
}

export default function RmoPendingVerificationPanel({
  campus,
  allCampuses = [],
  initialDocuments = [],
  isCentralRmo = false,
  onDocumentsChanged = null,
}) {
  const [documents, setDocuments] = useState(initialDocuments);
  const [searchQuery, setSearchQuery] = useState("");
  const [campusFilter, setCampusFilter] = useState("all");
  const [selectedDocId, setSelectedDocId] = useState(null);
  const [downloadingFile, setDownloadingFile] = useState(false);
  const [verifyModalState, setVerifyModalState] = useState(null);
  const [qrSlipDoc, setQrSlipDoc] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [recipientNames, setRecipientNames] = useState({});

  const campusMap = useMemo(
    () => Object.fromEntries(allCampuses.map((c) => [c.id, c])),
    [allCampuses]
  );

  const campusId = campus?.id;

  const refreshDocuments = useCallback(async () => {
    const supabase = createClient();
    const { data } = await supabase
      .from("documents")
      .select(
        "id, tracking_code, qr_token, campus_id, origin_campus_id, current_campus_id, destination_campus_id, is_cross_campus, title, description, document_type, priority, status, sender_name, sender_office, current_office, destination_office, current_holder_id, requested_recipient_id, created_by, file_path, file_name, file_mime_type, file_size_bytes, sla_hours, due_at, is_delayed, delayed_at, completed_at, rmo_remarks, created_at, updated_at"
      )
      .order("created_at", { ascending: false })
      .limit(150);

    if (data) {
      setDocuments(data);
      if (onDocumentsChanged) onDocumentsChanged(data);
    }
  }, [onDocumentsChanged]);

  // Live Supabase Realtime subscription for new/updated submissions & routes
  useSupabaseRealtime({
    channelName: `rmo-pending-verification-${campus?.slug || "campus"}`,
    tables: ["documents", "document_routes"],
    onEvent: () => {
      refreshDocuments();
    },
  });

  const pendingDocs = useMemo(
    () =>
      documents.filter((d) => {
        if (d.status !== "pending_rmo_verification") return false;
        if (isCentralRmo) {
          if (campusFilter && campusFilter !== "all") {
            return (
              (d.campus_id || d.origin_campus_id) === campusFilter ||
              (d.destination_campus_id || d.current_campus_id) === campusFilter
            );
          }
          return true;
        }
        return (
          (d.campus_id || d.origin_campus_id) === campusId &&
          !isCrossCampusDoc(d)
        );
      }),
    [campusFilter, campusId, documents, isCentralRmo]
  );

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return pendingDocs;
    return pendingDocs.filter((doc) => {
      const destOffice = doc.destination_office || doc.current_office || "";
      const destCampusName =
        campusMap[doc.destination_campus_id || doc.current_campus_id]?.name ||
        "";
      return (
        doc.tracking_code?.toLowerCase().includes(q) ||
        doc.title?.toLowerCase().includes(q) ||
        doc.sender_name?.toLowerCase().includes(q) ||
        doc.sender_office?.toLowerCase().includes(q) ||
        destOffice.toLowerCase().includes(q) ||
        destCampusName.toLowerCase().includes(q)
      );
    });
  }, [campusMap, pendingDocs, searchQuery]);

  const activeDoc = useMemo(() => {
    if (!selectedDocId) return filteredDocs[0] ?? null;
    return (
      filteredDocs.find((d) => d.id === selectedDocId) ??
      filteredDocs[0] ??
      null
    );
  }, [filteredDocs, selectedDocId]);

  const requestedRecipientId =
    activeDoc?.requested_recipient_id || activeDoc?.current_holder_id || null;

  useEffect(() => {
    if (!requestedRecipientId || recipientNames[requestedRecipientId]) return;
    let cancelled = false;
    const supabase = createClient();
    supabase
      .from("profiles")
      .select("id, full_name, office_location, department")
      .eq("id", requestedRecipientId)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled || !data) return;
        setRecipientNames((prev) => ({
          ...prev,
          [data.id]: data.full_name,
        }));
      });
    return () => {
      cancelled = true;
    };
  }, [recipientNames, requestedRecipientId]);

  async function handleSignedDownload(doc) {
    if (!doc?.file_path) return;
    setDownloadingFile(true);
    setFeedback(null);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.storage
        .from(STORAGE_BUCKETS.DOCUMENT_FILES)
        .createSignedUrl(doc.file_path, 300);

      if (error || !data?.signedUrl) {
        setFeedback({
          type: "error",
          message:
            error?.message ||
            "Unable to generate secure download link for this attachment.",
        });
        return;
      }

      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    } finally {
      setDownloadingFile(false);
    }
  }

  const activePriorityMeta = activeDoc
    ? DOCUMENT_PRIORITIES.find((p) => p.value === activeDoc.priority) ??
      DOCUMENT_PRIORITIES[0]
    : null;

  const activeStatusMeta = DOCUMENT_STATUS_META.pending_rmo_verification;
  const activeDestCampusId =
    activeDoc?.destination_campus_id || activeDoc?.current_campus_id;
  const activeDestOffice =
    activeDoc?.destination_office || activeDoc?.current_office || "—";

  return (
    <div className="space-y-5">
      {/* Standalone Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-chmsu-forest">
            <ShieldCheck className="h-6 w-6 text-chmsu-green" />
            Document Verification
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            {isCentralRmo
              ? "Review, set SLA targets, and verify all same-campus (Talisay) and cross-campus Faculty & Staff submissions across all 4 CHMSU campuses."
              : `Review, set SLA targets, and verify same-campus Faculty & Staff document submissions from CHMSU ${campus?.name ?? "CHMSU"} before dispatch.`}
          </p>
        </div>

        <span className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-900 tabular-nums">
          <Clock className="h-4 w-4 text-amber-700" />
          {pendingDocs.length} Awaiting RMO Review
        </span>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            feedback.type === "error"
              ? "border-red-200 bg-red-50 text-red-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-900"
          }`}
        >
          <div className="flex items-center gap-2.5">
            {feedback.type === "error" ? (
              <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss"
            className="rounded-md p-1 hover:bg-black/5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Search Bar + Optional Central RMO Campus Filter */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-chmsu-border bg-white p-4">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search pending submissions by tracking code, title, sender, or requested destination office..."
            className="w-full rounded-xl border border-chmsu-border bg-chmsu-canvas py-2 pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-chmsu-green focus:bg-white"
          />
        </div>
        {isCentralRmo && (
          <select
            aria-label="Filter pending verification by campus"
            value={campusFilter}
            onChange={(e) => setCampusFilter(e.target.value)}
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

      {/* Split Workspace: Pending Queue List + Inspection Panel */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Queue List */}
        <section className="overflow-hidden rounded-2xl border border-chmsu-border bg-white xl:col-span-5">
          <div className="border-b border-chmsu-border bg-chmsu-canvas px-4 py-3 text-xs font-bold uppercase tracking-wide text-slate-600">
            Verification Queue ({filteredDocs.length})
          </div>

          {filteredDocs.length === 0 ? (
            <div className="p-8 text-center">
              <ShieldCheck className="mx-auto h-9 w-9 text-emerald-500/70" />
              <p className="mt-2 text-sm font-semibold text-slate-800">
                Verification Queue Clear
              </p>
              <p className="mt-1 text-xs text-slate-500">
                There are no pending Faculty or Staff submissions awaiting RMO
                review right now.
              </p>
            </div>
          ) : (
            <div className="max-h-[640px] divide-y divide-chmsu-border overflow-y-auto">
              {filteredDocs.map((doc) => {
                const priorityMeta =
                  DOCUMENT_PRIORITIES.find((p) => p.value === doc.priority) ??
                  DOCUMENT_PRIORITIES[0];
                const isSelected = activeDoc?.id === doc.id;
                const destOffice =
                  doc.destination_office || doc.current_office || "—";
                const destCampusName =
                  campusMap[doc.destination_campus_id || doc.current_campus_id]
                    ?.name ?? "CHMSU";

                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => {
                      setSelectedDocId(doc.id);
                      setFeedback(null);
                    }}
                    className={`block w-full cursor-pointer px-4 py-3.5 text-left transition hover:bg-slate-50 ${
                      isSelected ? "bg-emerald-50/70" : "bg-white"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-xs font-bold text-chmsu-green">
                        {doc.tracking_code}
                      </span>
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${activeStatusMeta.badgeClass}`}
                      >
                        {activeStatusMeta.label}
                      </span>
                      <span
                        className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${priorityMeta.badgeClass}`}
                      >
                        {priorityMeta.label}
                      </span>
                      <span
                        className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                          isCrossCampusDoc(doc)
                            ? "border-indigo-300 bg-indigo-50 text-indigo-800"
                            : "border-emerald-200 bg-emerald-50 text-emerald-800"
                        }`}
                      >
                        {isCrossCampusDoc(doc) ? "Cross-Campus" : "Same-Campus"}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-sm font-bold text-slate-900">
                      {doc.title}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-slate-500">
                      From{" "}
                      <span className="font-semibold text-slate-700">
                        {doc.sender_name}
                      </span>{" "}
                      &rarr;{" "}
                      <span className="font-semibold text-chmsu-navy">
                        {destOffice}
                      </span>{" "}
                      ({destCampusName})
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400 tabular-nums">
                      Submitted {formatDateTime(doc.created_at)}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Right: Inspection & Action Panel */}
        <section className="rounded-2xl border border-chmsu-border bg-white p-5 xl:col-span-7">
          {!activeDoc ? (
            <div className="flex h-full min-h-80 flex-col items-center justify-center rounded-xl border border-dashed border-chmsu-border p-8 text-center">
              <FileText className="h-10 w-10 text-slate-300" />
              <h2 className="mt-3 text-base font-bold text-slate-800">
                No Submission Selected
              </h2>
              <p className="mt-1 max-w-sm text-sm text-slate-500">
                Select a pending submission on the left to inspect its details,
                download the attached file, set an SLA target, and verify or
                return it.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Pending Status Banner */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
                <div className="flex items-start gap-2.5">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <div>
                    <p className="font-bold">
                      Awaiting RMO Verification (QR Slip &amp; SLA Inactive)
                    </p>
                    <p className="mt-0.5 text-amber-900">
                      Held at CHMSU {campus?.name ?? "CHMSU"} Records Management
                      Office. Recipients are not notified until you verify and
                      dispatch this document.
                    </p>
                  </div>
                </div>
              </div>

              {/* Document Header */}
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-chmsu-border pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-chmsu-green">
                      {activeDoc.tracking_code}
                    </span>
                    {activePriorityMeta && (
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${activePriorityMeta.badgeClass}`}
                      >
                        {activePriorityMeta.label}
                      </span>
                    )}
                  </div>
                  <h2 className="mt-1 text-lg font-bold text-chmsu-forest">
                    {activeDoc.title}
                  </h2>
                  <p className="text-xs text-slate-500">
                    {activeDoc.document_type} &bull; Submitted{" "}
                    <span className="tabular-nums">
                      {formatDateTime(activeDoc.created_at)}
                    </span>
                  </p>
                  {activeDoc.description && (
                    <p className="mt-2 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">
                      {activeDoc.description}
                    </p>
                  )}
                </div>

                <span
                  className={`rounded-md border px-3 py-1 text-xs font-bold ${activeStatusMeta.badgeClass}`}
                >
                  {activeStatusMeta.label}
                </span>
              </div>

              {/* Metadata Grid */}
              <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
                <div className="rounded-xl bg-chmsu-canvas p-3">
                  <p className="font-semibold uppercase text-slate-500">
                    Submitted By
                  </p>
                  <p className="mt-0.5 font-bold text-slate-900">
                    {activeDoc.sender_name}
                  </p>
                  <p className="text-slate-600">
                    {activeDoc.sender_office || "Campus Office"}
                  </p>
                </div>

                <div className="rounded-xl bg-chmsu-canvas p-3">
                  <p className="flex items-center gap-1 font-semibold uppercase text-slate-500">
                    <Building2 className="h-3.5 w-3.5 text-chmsu-green" />
                    Requested Destination
                  </p>
                  <p className="mt-0.5 font-bold text-chmsu-navy">
                    CHMSU {campusMap[activeDestCampusId]?.name ?? "CHMSU"}
                  </p>
                  <p className="text-slate-700">{activeDestOffice}</p>
                </div>

                <div className="rounded-xl bg-chmsu-canvas p-3">
                  <p className="flex items-center gap-1 font-semibold uppercase text-slate-500">
                    <UserCheck className="h-3.5 w-3.5 text-chmsu-green" />
                    Requested Recipient
                  </p>
                  <p className="mt-0.5 font-bold text-slate-900">
                    {requestedRecipientId
                      ? recipientNames[requestedRecipientId] ||
                        "Assigned Recipient"
                      : "Any authorized office staff"}
                  </p>
                  <p className="text-slate-500">
                    Can be adjusted during verification
                  </p>
                </div>
              </div>

              {/* Attachment Card */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-chmsu-border bg-chmsu-canvas/60 px-4 py-3 text-xs">
                <div className="flex min-w-0 items-center gap-2.5">
                  <FileText className="h-4 w-4 shrink-0 text-chmsu-green" />
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900">
                      {activeDoc.file_name || "No digital attachment uploaded"}
                    </p>
                    {activeDoc.file_size_bytes ? (
                      <p className="text-slate-500">
                        {formatFileSize(activeDoc.file_size_bytes)} &bull;
                        5-minute signed download link
                      </p>
                    ) : null}
                  </div>
                </div>
                {activeDoc.file_path && (
                  <button
                    type="button"
                    onClick={() => handleSignedDownload(activeDoc)}
                    disabled={downloadingFile}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-chmsu-border bg-white px-3 py-1.5 font-semibold text-chmsu-forest transition hover:border-chmsu-green disabled:opacity-60"
                  >
                    {downloadingFile ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5 text-chmsu-green" />
                    )}
                    Download Attachment
                  </button>
                )}
              </div>

              {/* Primary RMO Verification Actions */}
              <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-chmsu-border pt-4">
                <button
                  type="button"
                  onClick={() =>
                    setVerifyModalState({ doc: activeDoc, returnMode: true })
                  }
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-red-300 bg-white px-4 py-2 text-xs font-bold text-red-700 transition hover:bg-red-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Return to Sender
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setVerifyModalState({ doc: activeDoc, returnMode: false })
                  }
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#143D29] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#0f2e1f]"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Verify &amp; Dispatch
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* RMO Verification Modal (SLA Target, Destination/Recipient, Verify & Dispatch, Return to Sender) */}
      {verifyModalState?.doc && (
        <RmoVerifyDocumentModal
          doc={verifyModalState.doc}
          campus={campus}
          allCampuses={allCampuses}
          initialReturnMode={verifyModalState.returnMode}
          onVerified={async (dispatchedDoc) => {
            setVerifyModalState(null);
            await refreshDocuments();
            setQrSlipDoc(dispatchedDoc);
            setFeedback({
              type: "success",
              message: `${dispatchedDoc.tracking_code} verified & dispatched! Recipient notified and QR Routing Slip is now active.`,
            });
          }}
          onReturned={async (returnedDoc) => {
            setVerifyModalState(null);
            await refreshDocuments();
            setFeedback({
              type: "success",
              message: `${returnedDoc.tracking_code} returned to sender with remarks.`,
            });
          }}
          onClose={() => setVerifyModalState(null)}
        />
      )}

      {/* Active Printable QR Slip Modal (opens immediately upon RMO Verify & Dispatch) */}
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
