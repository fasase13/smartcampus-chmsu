"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  RotateCcw,
  ShieldCheck,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  ROLE_LABELS,
  SLA_PRESETS,
  STORAGE_BUCKETS,
} from "@/lib/constants";
import {
  getAllDestinationOfficesForCampus,
  getDestinationOfficesForCampus,
} from "@/lib/chmsuDirectory";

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

function formatRecipientOption(r) {
  const roleLabel = ROLE_LABELS[r.role] ?? r.role?.replace("_", " ") ?? "Staff";
  const detail = r.office || r.department;
  return detail
    ? `${r.full_name} — ${roleLabel} (${detail})`
    : `${r.full_name} — ${roleLabel}`;
}

export default function RmoVerifyDocumentModal({
  doc,
  campus,
  allCampuses = [],
  initialReturnMode = false,
  onVerified,
  onReturned,
  onClose,
}) {
  const campusMap = useMemo(
    () => Object.fromEntries(allCampuses.map((c) => [c.id, c])),
    [allCampuses]
  );

  const [destCampusId, setDestCampusId] = useState(
    doc?.destination_campus_id || doc?.current_campus_id || campus?.id || ""
  );
  const [destOffice, setDestOffice] = useState(
    doc?.destination_office || doc?.current_office || ""
  );
  const [recipientId, setRecipientId] = useState(
    doc?.requested_recipient_id || doc?.current_holder_id || ""
  );
  const [slaDays, setSlaDays] = useState(2);
  const [returnMode, setReturnMode] = useState(Boolean(initialReturnMode));
  const [returnRemarks, setReturnRemarks] = useState("");

  const [eligibleRecipients, setEligibleRecipients] = useState([]);
  const [loadingRecipients, setLoadingRecipients] = useState(false);
  const [downloadingFile, setDownloadingFile] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const reqIdRef = useRef(0);

  const destCampusSlug =
    campusMap[destCampusId]?.slug ?? campus?.slug ?? "talisay";

  const officeGroups = useMemo(
    () => getDestinationOfficesForCampus(destCampusSlug),
    [destCampusSlug]
  );

  const validOffices = useMemo(
    () => new Set(getAllDestinationOfficesForCampus(destCampusSlug)),
    [destCampusSlug]
  );

  const fetchRecipients = useCallback(
    async (cId, officeName) => {
      const cleanOffice = String(officeName ?? "").trim();
      const reqId = ++reqIdRef.current;
      if (!cId || !cleanOffice) {
        setEligibleRecipients([]);
        setLoadingRecipients(false);
        return;
      }
      setLoadingRecipients(true);
      try {
        const supabase = createClient();
        const { data, error } = await supabase.rpc(
          "get_eligible_document_recipients",
          {
            p_campus_id: cId,
            p_destination_office: cleanOffice,
          }
        );
        if (reqIdRef.current !== reqId) return;
        if (error) {
          setEligibleRecipients([]);
        } else {
          const list = Array.isArray(data)
            ? data.filter((r) => r.id !== doc?.created_by)
            : [];
          setEligibleRecipients(list);
        }
      } finally {
        if (reqIdRef.current === reqId) {
          setLoadingRecipients(false);
        }
      }
    },
    [doc?.created_by]
  );

  useEffect(() => {
    const cId = doc?.destination_campus_id || doc?.current_campus_id;
    const cleanOffice = (doc?.destination_office || doc?.current_office || "").trim();
    if (!cId || !cleanOffice) return;

    let cancelled = false;
    const supabase = createClient();
    supabase
      .rpc("get_eligible_document_recipients", {
        p_campus_id: cId,
        p_destination_office: cleanOffice,
      })
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          setEligibleRecipients([]);
        } else {
          const list = Array.isArray(data)
            ? data.filter((r) => r.id !== doc?.created_by)
            : [];
          setEligibleRecipients(list);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    doc?.destination_campus_id,
    doc?.current_campus_id,
    doc?.destination_office,
    doc?.current_office,
    doc?.created_by,
  ]);

  if (!doc) return null;

  async function handleDownloadAttachment() {
    if (!doc.file_path) return;
    setDownloadingFile(true);
    setErrorMsg("");
    try {
      const supabase = createClient();
      const { data, error } = await supabase.storage
        .from(STORAGE_BUCKETS.DOCUMENT_FILES)
        .createSignedUrl(doc.file_path, 300);
      if (error || !data?.signedUrl) {
        setErrorMsg(
          error?.message || "Unable to generate signed download link."
        );
        return;
      }
      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    } finally {
      setDownloadingFile(false);
    }
  }

  async function handleVerifyAndDispatch() {
    setErrorMsg("");
    const parsedDays = Math.round(Number(slaDays));
    if (!Number.isFinite(parsedDays) || parsedDays < 1 || parsedDays > 90) {
      setErrorMsg("SLA Target must be between 1 and 90 days.");
      return;
    }
    const cleanOffice = destOffice.trim();
    if (!cleanOffice || !validOffices.has(cleanOffice)) {
      setErrorMsg("Please select a valid Destination Office.");
      return;
    }

    setSubmitting(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.rpc(
        "verify_and_dispatch_document",
        {
          p_document_id: doc.id,
          p_sla_days: parsedDays,
          p_destination_campus_id: destCampusId || doc.current_campus_id,
          p_destination_office: cleanOffice,
          p_recipient_id: recipientId || null,
        }
      );

      if (error) {
        setErrorMsg(error.message);
        return;
      }

      if (onVerified) {
        await onVerified(data?.document ?? doc);
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleReturnToSender() {
    setErrorMsg("");
    const cleanRemarks = returnRemarks.trim();
    if (!cleanRemarks) {
      setErrorMsg(
        "Please provide clear remarks explaining what needs to be corrected."
      );
      return;
    }

    setSubmitting(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("return_intake_document", {
        p_document_id: doc.id,
        p_remarks: cleanRemarks,
      });

      if (error) {
        setErrorMsg(error.message);
        return;
      }

      if (onReturned) {
        await onReturned(data?.document ?? doc);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Verify RMO Intake Submission"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-chmsu-border bg-white shadow-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between bg-chmsu-forest px-5 py-4 text-white">
          <div>
            <p className="font-mono text-xs font-bold text-chmsu-gold">
              {doc.tracking_code} &bull; Pending RMO Verification
            </p>
            <h3 className="mt-0.5 text-base font-bold">{doc.title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close review modal"
            className="cursor-pointer rounded-lg p-1.5 text-white/80 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Submitted Metadata */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-chmsu-border bg-chmsu-canvas p-4 text-xs sm:grid-cols-2">
            <div>
              <p className="font-semibold uppercase tracking-wide text-slate-500">
                Submitted By
              </p>
              <p className="mt-0.5 font-bold text-slate-900">
                {doc.sender_name}
              </p>
              <p className="text-slate-600">{doc.sender_office || "—"}</p>
            </div>
            <div>
              <p className="font-semibold uppercase tracking-wide text-slate-500">
                Document Type &amp; Priority
              </p>
              <p className="mt-0.5 font-bold text-slate-900">
                {doc.document_type}
              </p>
              <p className="capitalize text-slate-600">
                Priority: {doc.priority} &bull; Submitted{" "}
                {formatDateTime(doc.created_at)}
              </p>
            </div>
            {doc.description && (
              <div className="sm:col-span-2">
                <p className="font-semibold uppercase tracking-wide text-slate-500">
                  Description / Routing Notes
                </p>
                <p className="mt-0.5 text-slate-700">{doc.description}</p>
              </div>
            )}
            <div className="sm:col-span-2">
              <p className="font-semibold uppercase tracking-wide text-slate-500">
                Attached File
              </p>
              {doc.file_path ? (
                <div className="mt-1 flex items-center justify-between gap-2 rounded-lg border border-chmsu-border bg-white px-3 py-2">
                  <span className="truncate font-medium text-slate-800">
                    {doc.file_name || "Attached Document"}
                  </span>
                  <button
                    type="button"
                    disabled={downloadingFile}
                    onClick={handleDownloadAttachment}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-chmsu-navy px-3 py-1.5 text-xs font-semibold text-white hover:bg-chmsu-forest disabled:opacity-60"
                  >
                    {downloadingFile ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    Download File
                  </button>
                </div>
              ) : (
                <p className="mt-0.5 text-slate-500">No file attached.</p>
              )}
            </div>
          </div>

          {/* RMO Dispatch Confirmation & SLA Target */}
          <div className="space-y-3 rounded-xl border border-chmsu-border bg-white p-4">
            <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-chmsu-forest">
              <ShieldCheck className="h-4 w-4 text-chmsu-green" />
              Confirm Routing &amp; Assign Official SLA Target
            </h4>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-600">
                  Destination Campus
                </label>
                <select
                  value={destCampusId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setDestCampusId(nextId);
                    setDestOffice("");
                    setRecipientId("");
                    setEligibleRecipients([]);
                  }}
                  className="mt-1 w-full rounded-xl border border-chmsu-border bg-white px-3 py-2 text-xs font-semibold text-slate-800"
                >
                  {allCampuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      CHMSU {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600">
                  Destination Office *
                </label>
                <select
                  value={destOffice}
                  onChange={(e) => {
                    const nextOffice = e.target.value;
                    setDestOffice(nextOffice);
                    setRecipientId("");
                    fetchRecipients(destCampusId, nextOffice);
                  }}
                  className="mt-1 w-full rounded-xl border border-chmsu-border bg-white px-3 py-2 text-xs text-slate-900"
                >
                  <option value="">Select destination office...</option>
                  {officeGroups.map((group) => (
                    <optgroup key={group.label} label={group.label}>
                      {group.options.map((office) => (
                        <option key={office} value={office}>
                          {office}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                <span>Assign Recipient (Optional)</span>
                {loadingRecipients && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-chmsu-green" />
                )}
              </label>
              <select
                value={recipientId}
                disabled={loadingRecipients}
                onChange={(e) => setRecipientId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-chmsu-border bg-white px-3 py-2 text-xs text-slate-800 disabled:opacity-70"
              >
                <option value="">Unassigned (Office Queue)</option>
                {eligibleRecipients.map((r) => (
                  <option key={r.id} value={r.id}>
                    {formatRecipientOption(r)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600">
                Official SLA Target (Days) *
              </label>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {SLA_PRESETS.map((preset) => (
                  <button
                    key={preset.days}
                    type="button"
                    onClick={() => setSlaDays(preset.days)}
                    className={`cursor-pointer rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                      Number(slaDays) === preset.days
                        ? "bg-chmsu-navy text-white"
                        : "border border-chmsu-border bg-chmsu-canvas text-slate-700 hover:border-chmsu-navy"
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  max={90}
                  step={1}
                  value={slaDays}
                  onChange={(e) => setSlaDays(e.target.value)}
                  aria-label="Custom SLA days"
                  className="w-20 rounded-lg border border-chmsu-border bg-white px-2.5 py-1.5 text-xs font-semibold tabular-nums text-slate-900 outline-none focus:border-chmsu-green"
                />
                <span className="text-[11px] text-slate-500">
                  (1&ndash;90 days)
                </span>
              </div>
            </div>
          </div>

          {/* Return to Sender Remarks Panel */}
          {returnMode && (
            <div className="space-y-2 rounded-xl border border-red-200 bg-red-50/70 p-4">
              <label
                htmlFor="rmo_return_remarks"
                className="block text-xs font-bold uppercase tracking-wide text-red-900"
              >
                Return Remarks (Required) *
              </label>
              <textarea
                id="rmo_return_remarks"
                rows={3}
                value={returnRemarks}
                onChange={(e) => setReturnRemarks(e.target.value)}
                placeholder="Explain clearly what the submitter needs to fix before RMO can verify and dispatch..."
                className="w-full rounded-xl border border-red-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-red-500"
              />
            </div>
          )}
        </div>

        {/* Fixed Footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-chmsu-border bg-white px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="cursor-pointer rounded-lg border border-chmsu-border px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60"
          >
            Close
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {returnMode ? (
              <>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setReturnMode(false);
                    setErrorMsg("");
                  }}
                  className="cursor-pointer rounded-lg border border-chmsu-border bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel Return
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleReturnToSender}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-red-700 disabled:opacity-60"
                >
                  {submitting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" />
                  )}
                  Confirm Return to Sender
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setReturnMode(true);
                    setErrorMsg("");
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-xs font-bold text-red-800 transition hover:bg-red-100 disabled:opacity-60"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Return to Sender
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleVerifyAndDispatch}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#143D29] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#0f2e1f] disabled:opacity-60"
                >
                  {submitting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  Verify &amp; Dispatch
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
