"use client";

import { QRCodeSVG } from "qrcode.react";
import { Printer, X, Copy, Check } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

const emptySubscribe = () => () => {};

function formatDate(isoString) {
  if (!isoString) return "—";
  return new Intl.DateTimeFormat("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(isoString));
}

function findInitialDestinationRoute(doc) {
  const rawRoutes = Array.isArray(doc?.document_routes)
    ? doc.document_routes
    : [];
  if (rawRoutes.length === 0) return null;

  const sorted = [...rawRoutes].sort((a, b) => {
    const ta = a?.created_at ? new Date(a.created_at).getTime() : 0;
    const tb = b?.created_at ? new Date(b.created_at).getTime() : 0;
    return ta - tb;
  });

  const senderOffice = (doc?.sender_office || "").trim().toLowerCase();
  const preferredActions = new Set([
    "dispatched",
    "verified",
    "registered",
    "forwarded",
  ]);

  // Prefer initial dispatch/verified/registered route pointing away from sender_office
  const preferred = sorted.find((r) => {
    const toOffice = (r?.to_office || "").trim();
    return (
      preferredActions.has(r?.action) &&
      toOffice &&
      toOffice.toLowerCase() !== senderOffice
    );
  });
  if (preferred) return preferred;

  // Fallback: any route with a destination office different from sender_office
  return (
    sorted.find((r) => {
      const toOffice = (r?.to_office || "").trim();
      return toOffice && toOffice.toLowerCase() !== senderOffice;
    }) || null
  );
}

export default function QrSlipModal({ doc, campusMap = {}, onClose }) {
  const [copied, setCopied] = useState(false);
  const isClient = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  // Allow closing with the Escape key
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

  // Clean up printing-qr-slip body class after print or unmount
  useEffect(() => {
    if (!doc) return;
    function handleAfterPrint() {
      document.body.classList.remove("printing-qr-slip");
    }
    window.addEventListener("afterprint", handleAfterPrint);
    return () => {
      window.removeEventListener("afterprint", handleAfterPrint);
      document.body.classList.remove("printing-qr-slip");
    };
  }, [doc]);

  if (!doc) return null;

  const initialDestRoute = findInitialDestinationRoute(doc);

  // ORIGIN always comes from the document's origin campus & sender office
  const originName =
    campusMap?.[doc?.origin_campus_id]?.name ??
    doc?.origin_campus?.name ??
    "CHMSU";
  const originOffice = doc?.sender_office || doc?.sender_name || "—";

  // DESTINATION prioritizes true target destination_campus_id / destination_office
  // so returned/completed documents never overwrite DESTINATION with the sender's office
  const destinationName =
    campusMap?.[doc?.destination_campus_id]?.name ??
    doc?.destination_campus?.name ??
    campusMap?.[initialDestRoute?.campus_id]?.name ??
    campusMap?.[doc?.current_campus_id]?.name ??
    doc?.current_campus?.name ??
    "CHMSU";

  const destinationOffice =
    doc?.destination_office?.trim() ||
    initialDestRoute?.to_office?.trim() ||
    doc?.current_office?.trim() ||
    "—";

  async function handleCopyCode() {
    try {
      await navigator.clipboard.writeText(doc.tracking_code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in non-focused window
    }
  }

  function handlePrint() {
    document.body.classList.add("printing-qr-slip");
    window.print();
  }

  const slipContent = (
    <div className="qr-slip-sheet bg-white">
      {/* Header with CHMSU Seal */}
      <div className="flex items-center justify-between gap-3 border-b-2 border-chmsu-forest pb-4">
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/chmsu-logo.jpg"
            alt="CHMSU Seal"
            width={48}
            height={48}
            className="h-12 w-12 shrink-0 object-contain"
          />
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-chmsu-green">
              Carlos Hilado Memorial State University
            </p>
            <h2 className="text-base font-bold text-chmsu-forest">
              Official Document Routing Slip
            </h2>
            <p className="text-xs text-slate-500">
              Records Management Office (RMO)
            </p>
          </div>
        </div>
        <span
          className={`rounded-md border px-2.5 py-1 text-xs font-bold uppercase ${
            doc.priority === "urgent"
              ? "border-orange-300 bg-orange-100 text-orange-900"
              : doc.priority === "confidential"
                ? "border-purple-300 bg-purple-100 text-purple-900"
                : "border-slate-300 bg-slate-100 text-slate-800"
          }`}
        >
          {doc.priority}
        </span>
      </div>

      {/* QR Code & Tracking Code */}
      <div className="my-5 flex flex-col items-center justify-center rounded-xl border border-slate-300 bg-white p-4">
        <div className="bg-white p-2">
          <QRCodeSVG
            value={doc.qr_token}
            size={180}
            level="Q"
            includeMargin={true}
          />
        </div>
        <p className="mt-2 font-mono text-lg font-bold tracking-wider text-chmsu-forest">
          {doc.tracking_code}
        </p>
        <p className="mt-0.5 text-center text-[11px] text-slate-500">
          Scan with SmartCampus QR Document Tracker or enter Tracking Code
          manually
        </p>
      </div>

      {/* Document Metadata Grid */}
      <dl className="grid grid-cols-2 gap-3 text-xs">
        <div className="col-span-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <dt className="font-semibold uppercase tracking-wide text-slate-500">
            Document Title
          </dt>
          <dd className="mt-0.5 text-sm font-bold text-slate-900">
            {doc.title}
          </dd>
        </div>

        <div className="rounded-lg border border-slate-200 p-2.5">
          <dt className="font-semibold uppercase tracking-wide text-slate-500">
            Document Type
          </dt>
          <dd className="mt-0.5 font-semibold text-slate-900">
            {doc.document_type}
          </dd>
        </div>

        <div className="rounded-lg border border-slate-200 p-2.5">
          <dt className="font-semibold uppercase tracking-wide text-slate-500">
            SLA Deadline
          </dt>
          <dd className="mt-0.5 font-semibold text-chmsu-flame tabular-nums">
            {formatDate(doc.due_at)}
          </dd>
        </div>

        <div className="rounded-lg border border-slate-200 p-2.5">
          <dt className="font-semibold uppercase tracking-wide text-slate-500">
            Origin
          </dt>
          <dd className="mt-0.5 font-semibold text-slate-900">
            CHMSU {originName}
          </dd>
          <dd className="text-[11px] text-slate-600">{originOffice}</dd>
        </div>

        <div className="rounded-lg border border-slate-200 p-2.5">
          <dt className="font-semibold uppercase tracking-wide text-slate-500">
            Destination
          </dt>
          <dd className="mt-0.5 font-semibold text-chmsu-navy">
            CHMSU {destinationName}
          </dd>
          <dd className="text-[11px] text-slate-600">{destinationOffice}</dd>
        </div>
      </dl>

      <p className="mt-4 border-t border-slate-200 pt-2.5 text-center text-[10px] text-slate-500">
        RA 10173 Notice: QR code encodes an opaque system token only. Attach
        this slip securely to the physical document folder.
      </p>
    </div>
  );

  return (
    <>
      {/* Screen Modal Overlay (hidden during print) */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Printable QR Routing Slip"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose?.();
        }}
        className="no-print print:hidden fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
      >
        <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-chmsu-border bg-white shadow-xl">
          {/* Sticky Modal Toolbar */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-chmsu-border bg-chmsu-canvas px-5 py-3">
            <p className="text-sm font-bold text-chmsu-forest">
              Printable QR Routing Slip
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-chmsu-border bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:border-chmsu-green"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy ID
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-chmsu-forest px-3 py-1.5 text-xs font-semibold text-white hover:bg-chmsu-green"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Slip
              </button>
              <button
                type="button"
                onClick={() => onClose?.()}
                aria-label="Close modal"
                title="Close (Esc)"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-chmsu-border bg-white text-slate-600 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Scrollable Routing Slip Preview */}
          <div className="overflow-y-auto p-6">{slipContent}</div>

          {/* Sticky Footer Actions */}
          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-chmsu-border bg-chmsu-canvas px-5 py-3">
            <button
              type="button"
              onClick={() => onClose?.()}
              className="cursor-pointer rounded-lg border border-chmsu-border bg-white px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-chmsu-forest px-4 py-1.5 text-xs font-semibold text-white hover:bg-chmsu-green"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Slip
            </button>
          </div>
        </div>
      </div>

      {/* Dedicated Print-Only Portal mounted directly on document.body */}
      {isClient &&
        createPortal(
          <div id="qr-slip-print-root" className="hidden print:block">
            <div className="rounded-xl border border-slate-400 bg-white p-6">
              {slipContent}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
