"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Loader2,
  Send,
  Upload,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  ALLOWED_DOCUMENT_MIME_TYPES,
  DOCUMENT_PRIORITIES,
  DOCUMENT_TYPES,
  MAX_DOCUMENT_FILE_BYTES,
  ROLE_LABELS,
  STORAGE_BUCKETS,
} from "@/lib/constants";
import {
  getAllDestinationOfficesForCampus,
  getDestinationOfficesForCampus,
} from "@/lib/chmsuDirectory";

function sanitizeFileName(name) {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
}

function formatRecipientOption(r) {
  const roleLabel = ROLE_LABELS[r.role] ?? r.role?.replace("_", " ") ?? "Staff";
  const detail = r.office || r.department;
  return detail
    ? `${r.full_name} — ${roleLabel} (${detail})`
    : `${r.full_name} — ${roleLabel}`;
}

export default function ResubmitIntakeModal({
  doc,
  profile,
  campus,
  allCampuses = [],
  onResubmitted,
  onClose,
}) {
  const campusMap = useMemo(
    () => Object.fromEntries(allCampuses.map((c) => [c.id, c])),
    [allCampuses]
  );

  const [title, setTitle] = useState(doc?.title || "");
  const [documentType, setDocumentType] = useState(
    doc?.document_type || DOCUMENT_TYPES[0]
  );
  const [priority, setPriority] = useState(doc?.priority || "routine");
  const [description, setDescription] = useState(doc?.description || "");
  const [destCampusId, setDestCampusId] = useState(
    doc?.destination_campus_id || doc?.current_campus_id || campus?.id || ""
  );
  const [destOffice, setDestOffice] = useState(
    doc?.destination_office || doc?.current_office || ""
  );
  const [recipientId, setRecipientId] = useState(
    doc?.requested_recipient_id || doc?.current_holder_id || ""
  );
  const [attachedFile, setAttachedFile] = useState(null);

  const [eligibleRecipients, setEligibleRecipients] = useState([]);
  const [loadingRecipients, setLoadingRecipients] = useState(false);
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
            ? data.filter((r) => r.id !== profile?.id)
            : [];
          setEligibleRecipients(list);
        }
      } finally {
        if (reqIdRef.current === reqId) {
          setLoadingRecipients(false);
        }
      }
    },
    [profile?.id]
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
            ? data.filter((r) => r.id !== profile?.id)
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
    profile?.id,
  ]);

  if (!doc) return null;

  function handleFileChange(e) {
    const file = e.target.files?.[0] ?? null;
    if (!file) {
      setAttachedFile(null);
      return;
    }
    if (file.size > MAX_DOCUMENT_FILE_BYTES) {
      setErrorMsg("File exceeds the 15 MB maximum upload limit.");
      e.target.value = "";
      return;
    }
    if (!ALLOWED_DOCUMENT_MIME_TYPES.includes(file.type)) {
      setErrorMsg(
        "Unsupported file format. Please upload PDF, Word, Excel, or image files."
      );
      e.target.value = "";
      return;
    }
    setErrorMsg("");
    setAttachedFile(file);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setErrorMsg("");

    const cleanTitle = title.trim();
    const cleanOffice = destOffice.trim();
    if (cleanTitle.length < 3) {
      setErrorMsg("Document title must be at least 3 characters.");
      return;
    }
    if (!cleanOffice || !validOffices.has(cleanOffice)) {
      setErrorMsg("Please select a valid Destination Office.");
      return;
    }
    if (recipientId && recipientId === profile?.id) {
      setErrorMsg("You cannot assign yourself as the document recipient.");
      return;
    }

    setSubmitting(true);
    try {
      const supabase = createClient();
      let filePath = null;
      let fileName = null;
      let fileMime = null;
      let fileSize = null;

      if (attachedFile) {
        const originSlug =
          campusMap[doc.origin_campus_id]?.slug ?? campus?.slug ?? "talisay";
        const safeName = sanitizeFileName(attachedFile.name);
        const storagePath = `${originSlug}/${doc.id}/${safeName}`;
        const { error: uploadError } = await supabase.storage
          .from(STORAGE_BUCKETS.DOCUMENT_FILES)
          .upload(storagePath, attachedFile, {
            contentType: attachedFile.type,
            upsert: true,
          });
        if (uploadError) {
          setErrorMsg(`File upload failed: ${uploadError.message}`);
          return;
        }
        filePath = storagePath;
        fileName = attachedFile.name;
        fileMime = attachedFile.type;
        fileSize = attachedFile.size;
      }

      const { data, error } = await supabase.rpc("resubmit_intake_document", {
        p_document_id: doc.id,
        p_title: cleanTitle,
        p_document_type: documentType,
        p_priority: priority,
        p_description: description.trim() || null,
        p_destination_campus_id: destCampusId || doc.current_campus_id,
        p_destination_office: cleanOffice,
        p_recipient_id: recipientId || null,
        p_file_path: filePath,
        p_file_name: fileName,
        p_file_mime_type: fileMime,
        p_file_size_bytes: fileSize,
      });

      if (error) {
        setErrorMsg(error.message);
        return;
      }

      if (onResubmitted) {
        await onResubmitted(data?.document ?? doc);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Edit & Resubmit Document"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-chmsu-border bg-white shadow-2xl">
        <div className="flex shrink-0 items-center justify-between bg-amber-700 px-5 py-4 text-white">
          <div>
            <p className="font-mono text-xs font-bold text-amber-100">
              {doc.tracking_code} &bull; Returned by RMO
            </p>
            <h3 className="mt-0.5 text-base font-bold">
              Edit &amp; Resubmit Document
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close resubmit modal"
            className="cursor-pointer rounded-lg p-1.5 text-white/80 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex flex-1 flex-col overflow-hidden"
        >
          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            {doc.rmo_remarks && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900">
                <p className="font-bold">RMO Return Remarks:</p>
                <p className="mt-0.5">{doc.rmo_remarks}</p>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Document Title / Subject *
              </label>
              <input
                type="text"
                required
                minLength={3}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="mt-1 w-full rounded-xl border border-chmsu-border bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-chmsu-green"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Document Type *
                </label>
                <select
                  value={documentType}
                  onChange={(e) => setDocumentType(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-chmsu-border bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-chmsu-green"
                >
                  {DOCUMENT_TYPES.map((dt) => (
                    <option key={dt} value={dt}>
                      {dt}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Priority *
                </label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-chmsu-border bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-chmsu-green"
                >
                  {DOCUMENT_PRIORITIES.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Description / Summary (Optional)
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1 w-full rounded-xl border border-chmsu-border bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-chmsu-green"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Destination Campus *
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
                <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Destination Office *
                </label>
                <select
                  required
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
              <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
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
              <label className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
                Replace Attachment (Optional, max 15 MB)
              </label>
              <label className="mt-1 flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-chmsu-border bg-chmsu-canvas px-3 py-2 text-xs font-medium text-slate-700 transition hover:border-chmsu-green hover:bg-white">
                <Upload className="h-4 w-4 shrink-0 text-chmsu-green" />
                <span className="truncate">
                  {attachedFile
                    ? attachedFile.name
                    : doc.file_name
                      ? `Current: ${doc.file_name} (click to replace)`
                      : "Choose file to upload..."}
                </span>
                <input
                  type="file"
                  accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.webp"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-chmsu-border bg-white px-5 py-3.5">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="cursor-pointer rounded-lg border border-chmsu-border px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#143D29] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#0f2e1f] disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              Resubmit for RMO Verification
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
