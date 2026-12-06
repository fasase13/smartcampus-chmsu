"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Clock,
  FileText,
  FolderOpen,
  Globe,
  LayoutDashboard,
  Loader2,
  MapPin,
  Megaphone,
  Plus,
  Radio,
  Save,
  UserCheck,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useSupabaseRealtime } from "@/hooks/useSupabaseRealtime";
import {
  AVAILABILITY_STATUSES,
  DOCUMENT_STATUS_META,
  ROLE_LABELS,
  getAvailabilityMeta,
} from "@/lib/constants";
import PrivacyTermsGate from "@/components/PrivacyTermsGate";
import PortalSidebar, {
  SidebarToggleButton,
  usePortalSidebarState,
} from "@/components/PortalSidebar";
import DocumentRegisterPanel from "@/components/DocumentRegisterPanel";
import MyDocumentsClient from "@/components/MyDocumentsClient";
import AnnouncementsAvailabilityPanel from "@/components/AnnouncementsAvailabilityPanel";
import PersonalRecordsPanel from "@/components/PersonalRecordsPanel";
import LiveNotificationBell from "@/components/LiveNotificationBell";
import HeaderAccountMenu from "@/components/HeaderAccountMenu";
import UserProfileView from "@/components/UserProfileView";

function isProcessed(status) {
  return (
    status === "completed" || status === "processed" || status === "archived"
  );
}

function isUnverified(status) {
  return (
    status === "pending_rmo_verification" || status === "returned_by_rmo"
  );
}

function formatDate(isoString) {
  if (!isoString) return "—";
  return new Intl.DateTimeFormat("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(isoString));
}

export default function FacultyPortalClient({
  profile,
  campus,
  initialTab = "dashboard",
  initialOpenRegister = false,
  initialAnnouncements = [],
  allCampuses = [],
  initialDocuments = [],
}) {
  const router = useRouter();
  const roleLabel = ROLE_LABELS[profile?.role] ?? "Faculty";

  const [activeTab, setActiveTab] = useState(initialTab);
  const [showRegisterDoc, setShowRegisterDoc] = useState(
    Boolean(initialOpenRegister)
  );
  const [signingOut, setSigningOut] = useState(false);
  const [documents, setDocuments] = useState(initialDocuments);
  const [announcements, setAnnouncements] = useState(initialAnnouncements);

  // Exclusive Faculty Live Availability state
  const [availabilityStatus, setAvailabilityStatus] = useState(
    profile.availability_status ?? "offline"
  );
  const verifiedOfficeLocation =
    profile.office_location || profile.department || "—";
  const [availabilityNote, setAvailabilityNote] = useState(
    profile.availability_note ?? ""
  );
  const [showOnKiosk, setShowOnKiosk] = useState(
    Boolean(profile.show_on_kiosk)
  );
  const [savingAvailability, setSavingAvailability] = useState(false);
  const [availFeedback, setAvailFeedback] = useState(null);

  const { collapsed, mobileOpen, toggleSidebar, closeMobile } =
    usePortalSidebarState();

  function handleSelectTab(nextTab) {
    setActiveTab(nextTab);
    if (nextTab !== "documents") {
      setShowRegisterDoc(false);
    }
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", nextTab);
      window.history.replaceState(null, "", url.toString());
    }
  }

  function handleOpenRegisterDocument() {
    setActiveTab("documents");
    setShowRegisterDoc(true);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", "send");
      window.history.replaceState(null, "", url.toString());
    }
  }

  async function handleSignOut() {
    setSigningOut(true);
    try {
      const supabase = createClient();
      try {
        await supabase.rpc("log_auth_activity", {
          p_event: "sign_out",
          p_portal: "faculty",
        });
      } catch {
        // Best-effort auth activity logging
      }
      await supabase.auth.signOut();
      router.push("/");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  const refreshDocuments = useCallback(async () => {
    const supabase = createClient();
    const { data } = await supabase
      .from("documents")
      .select(
        "id, tracking_code, qr_token, campus_id, origin_campus_id, current_campus_id, destination_campus_id, is_cross_campus, title, description, document_type, priority, status, sender_name, sender_office, current_office, destination_office, current_holder_id, requested_recipient_id, created_by, file_path, file_name, file_mime_type, file_size_bytes, sla_hours, due_at, is_delayed, delayed_at, completed_at, rmo_remarks, created_at, updated_at, requested_recipient:requested_recipient_id(full_name), current_holder:current_holder_id(full_name), document_routes(campus_id, to_office, action, to_user_id, acted_by, created_at, to_user:to_user_id(full_name, role), actor:acted_by(full_name, role))"
      )
      .order("updated_at", { ascending: false })
      .limit(150);
    if (data) setDocuments(data);
  }, []);

  const refreshAnnouncements = useCallback(async () => {
    const supabase = createClient();
    const { data } = await supabase
      .from("announcements")
      .select(
        "id, campus_id, author_id, title, body, category, priority, is_public, is_pinned, event_start_at, event_end_at, published_at, expires_at, is_active, created_at, attachment_url, attachment_path, attachment_name, attachment_type, attachment_size, author:author_id(full_name)"
      )
      .or(`campus_id.eq.${campus.id},campus_id.is.null`)
      .order("is_pinned", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(120);
    if (data) setAnnouncements(data);
  }, [campus.id]);

  useSupabaseRealtime({
    channelName: `faculty-portal-${campus.slug}-${profile.id}`,
    tables: ["documents", "document_routes", "announcements"],
    onEvent: (payload) => {
      if (!payload || payload.eventType === "FOCUS_SYNC") {
        refreshDocuments();
        refreshAnnouncements();
        return;
      }
      if (payload.table === "announcements") {
        refreshAnnouncements();
      } else {
        refreshDocuments();
      }
    },
  });

  async function updateAvailability(overrides = {}) {
    setSavingAvailability(true);
    setAvailFeedback(null);

    const nextStatus = overrides.availability_status ?? availabilityStatus;
    const nextNote = (
      overrides.availability_note !== undefined
        ? overrides.availability_note
        : availabilityNote
    ).trim();
    const nextKiosk =
      overrides.show_on_kiosk !== undefined
        ? overrides.show_on_kiosk
        : showOnKiosk;

    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("profiles")
        .update({
          availability_status: nextStatus,
          availability_note: nextNote || null,
          show_on_kiosk: nextKiosk,
          availability_updated_at: new Date().toISOString(),
        })
        .eq("id", profile.id);

      if (error) {
        setAvailFeedback({ type: "error", message: error.message });
        return;
      }

      setAvailabilityStatus(nextStatus);
      setAvailabilityNote(nextNote);
      setShowOnKiosk(nextKiosk);

      await supabase.from("audit_logs").insert({
        campus_id: campus.id,
        actor_id: profile.id,
        actor_role: profile.role,
        action: "profile.availability_updated",
        entity_type: "profile",
        entity_id: profile.id,
        metadata: {
          availability_status: nextStatus,
          show_on_kiosk: nextKiosk,
        },
      });

      setAvailFeedback({
        type: "success",
        message: `Live availability updated to "${getAvailabilityMeta(nextStatus).label}" — synced to Student Instructors & Public Kiosk.`,
      });
    } finally {
      setSavingAvailability(false);
    }
  }

  const stats = useMemo(() => {
    const pending = documents.filter(
      (d) => d.created_by === profile.id && isUnverified(d.status)
    ).length;
    const incoming = documents.filter(
      (d) =>
        !isProcessed(d.status) &&
        !isUnverified(d.status) &&
        ["registered", "in_transit", "action_required"].includes(d.status) &&
        (d.current_holder_id === profile.id ||
          (d.current_holder_id === null && d.current_campus_id === campus.id))
    ).length;
    const inProgress = documents.filter(
      (d) =>
        !isProcessed(d.status) &&
        !isUnverified(d.status) &&
        ["received", "in_review", "delayed"].includes(d.status) &&
        d.current_holder_id === profile.id
    ).length;
    const sent = documents.filter((d) => d.created_by === profile.id).length;
    const processed = documents.filter((d) => isProcessed(d.status)).length;
    return { pending, incoming, inProgress, sent, processed };
  }, [campus.id, documents, profile.id]);

  const recentActiveDocs = useMemo(
    () => documents.filter((d) => !isProcessed(d.status)).slice(0, 6),
    [documents]
  );

  const latestAnnouncements = useMemo(
    () => announcements.filter((a) => a.is_active).slice(0, 5),
    [announcements]
  );

  const currentStatusMeta = getAvailabilityMeta(availabilityStatus);

  // Strictly 5 Faculty sidebar items in exact order
  const navItems = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { id: "documents", label: "My Documents", icon: FolderOpen },
    { id: "announcements", label: "Announcements", icon: Megaphone },
    { id: "availability", label: "Availability Status", icon: Radio },
    { id: "records", label: "Records", icon: Archive },
  ];

  return (
    <div className="min-h-dvh flex flex-col bg-chmsu-canvas text-slate-900 lg:flex-row">
      <PrivacyTermsGate profile={profile} />

      <PortalSidebar
        title="SmartCampus CHMSU"
        subtitle={`CHMSU ${campus.name}`}
        navItems={navItems}
        activeId={activeTab}
        onSelect={handleSelectTab}
        profile={profile}
        roleBadge={roleLabel}
        roleIcon={UserCheck}
        onSignOut={handleSignOut}
        signingOut={signingOut}
        collapsed={collapsed}
        onToggleCollapse={toggleSidebar}
        mobileOpen={mobileOpen}
        onCloseMobile={closeMobile}
        ariaLabel="Faculty Portal Navigation"
      />

      <div
        className={`flex min-h-screen min-w-0 flex-1 flex-col transition-all duration-200 print:pl-0 ${collapsed ? "lg:pl-20" : "lg:pl-64"
          }`}
      >
        <header className="no-print sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-chmsu-border bg-white px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <SidebarToggleButton onClick={toggleSidebar} />
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-sm font-bold text-chmsu-forest">
                CHMSU {campus.name}
              </span>
              <span className="hidden items-center rounded-md border border-chmsu-forest/15 bg-chmsu-forest/10 px-2.5 py-0.5 text-xs font-semibold text-chmsu-forest sm:inline-flex">
                {roleLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <LiveNotificationBell
              userId={profile?.id}
              onNavigate={(item) => {
                if (item.type === "announcement")
                  handleSelectTab("announcements");
                else handleSelectTab("documents");
              }}
            />
            <HeaderAccountMenu
              userId={profile?.id}
              avatarUrl={profile?.avatar_url}
              fullName={profile?.full_name}
              onOpenProfile={() => handleSelectTab("profile")}
              onSignOut={handleSignOut}
              signingOut={signingOut}
            />
          </div>
        </header>

        <main className="w-full flex-1 px-4 py-5 sm:px-6">
          {/* 1. DASHBOARD */}
          {activeTab === "dashboard" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-chmsu-forest">
                    <LayoutDashboard className="h-6 w-6 text-chmsu-green" />
                    Dashboard
                  </h1>
                  <p className="mt-0.5 text-sm text-slate-600">
                    Welcome back, {profile.full_name}. Manage your live
                    availability, documents, and campus notices.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleOpenRegisterDocument}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#143D29] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#0f2e1f]"
                >
                  <Plus className="h-4 w-4" />
                  Register Document
                </button>
              </div>

              {/* Current Live Availability Quick Card */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-chmsu-border bg-white p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <span
                    className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-bold ${currentStatusMeta.badgeClass}`}
                  >
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${currentStatusMeta.dotClass}`}
                    />
                    Live Status: {currentStatusMeta.label}
                  </span>
                  <span className="text-xs text-slate-600">
                    {verifiedOfficeLocation !== "—"
                      ? verifiedOfficeLocation
                      : "No room/office set"}
                    {availabilityNote ? ` • ${availabilityNote}` : ""}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleSelectTab("availability")}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-chmsu-border bg-chmsu-canvas px-3.5 py-2 text-xs font-semibold text-chmsu-forest transition hover:border-chmsu-green"
                >
                  <Radio className="h-3.5 w-3.5 text-chmsu-green" />
                  Update Availability Status
                </button>
              </div>

              {/* 5 Summary Cards */}
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-5">
                {[
                  {
                    label: "Pending Verification",
                    value: stats.pending,
                    action: () => handleSelectTab("documents"),
                    accent: "text-amber-700",
                  },
                  {
                    label: "Incoming / Assigned",
                    value: stats.incoming,
                    action: () => handleSelectTab("documents"),
                    accent: "text-chmsu-navy",
                  },
                  {
                    label: "In Progress",
                    value: stats.inProgress,
                    action: () => handleSelectTab("documents"),
                    accent: "text-sky-700",
                  },
                  {
                    label: "Sent by Me",
                    value: stats.sent,
                    action: () => handleSelectTab("documents"),
                    accent: "text-chmsu-forest",
                  },
                  {
                    label: "Processed Records",
                    value: stats.processed,
                    action: () => handleSelectTab("records"),
                    accent: "text-emerald-700",
                  },
                ].map((card) => (
                  <button
                    key={card.label}
                    type="button"
                    onClick={card.action}
                    className="cursor-pointer rounded-2xl border border-chmsu-border bg-white p-4 text-left transition hover:border-chmsu-green"
                  >
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      {card.label}
                    </p>
                    <p
                      className={`mt-1.5 text-2xl font-extrabold tabular-nums ${card.accent}`}
                    >
                      {card.value}
                    </p>
                  </button>
                ))}
              </div>

              {/* Recent Active Documents + Latest Announcements */}
              <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
                <section className="overflow-hidden rounded-2xl border border-chmsu-border bg-white xl:col-span-7">
                  <div className="flex items-center justify-between border-b border-chmsu-border bg-chmsu-canvas px-4 py-3">
                    <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700">
                      <FileText className="h-4 w-4 text-chmsu-green" />
                      Recent Active Documents
                    </h2>
                    <button
                      type="button"
                      onClick={() => handleSelectTab("documents")}
                      className="cursor-pointer text-xs font-semibold text-chmsu-green hover:underline"
                    >
                      View All &rarr;
                    </button>
                  </div>
                  {recentActiveDocs.length === 0 ? (
                    <div className="p-8 text-center text-sm text-slate-500">
                      No active documents right now.
                    </div>
                  ) : (
                    <div className="divide-y divide-chmsu-border">
                      {recentActiveDocs.map((doc) => {
                        const meta = DOCUMENT_STATUS_META[doc.status] ?? {
                          label: doc.status,
                          badgeClass:
                            "bg-slate-100 text-slate-700 border-slate-200",
                        };
                        return (
                          <div
                            key={doc.id}
                            className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="font-mono font-bold text-chmsu-green">
                                {doc.tracking_code}
                              </p>
                              <p className="truncate font-semibold text-slate-900">
                                {doc.title}
                              </p>
                              <p className="text-[11px] text-slate-500">
                                {doc.destination_office || doc.current_office}
                              </p>
                            </div>
                            <span
                              className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${meta.badgeClass}`}
                            >
                              {meta.label}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section className="overflow-hidden rounded-2xl border border-chmsu-border bg-white xl:col-span-5">
                  <div className="flex items-center justify-between border-b border-chmsu-border bg-chmsu-canvas px-4 py-3">
                    <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700">
                      <Megaphone className="h-4 w-4 text-chmsu-green" />
                      Latest Announcements
                    </h2>
                    <button
                      type="button"
                      onClick={() => handleSelectTab("announcements")}
                      className="cursor-pointer text-xs font-semibold text-chmsu-green hover:underline"
                    >
                      View All &rarr;
                    </button>
                  </div>
                  {latestAnnouncements.length === 0 ? (
                    <div className="p-8 text-center text-sm text-slate-500">
                      No active announcements right now.
                    </div>
                  ) : (
                    <div className="divide-y divide-chmsu-border">
                      {latestAnnouncements.map((item) => (
                        <div key={item.id} className="px-4 py-3 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold ${item.campus_id
                                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                : "border-indigo-200 bg-indigo-50 text-indigo-800"
                                }`}
                            >
                              {item.campus_id ? (
                                <Building2 className="h-3 w-3" />
                              ) : (
                                <Globe className="h-3 w-3" />
                              )}
                              {item.campus_id
                                ? `CHMSU ${campus.name}`
                                : "University-Wide"}
                            </span>
                            <span className="flex items-center gap-1 text-[11px] text-slate-400 tabular-nums">
                              <Clock className="h-3 w-3" />
                              {formatDate(item.published_at || item.created_at)}
                            </span>
                          </div>
                          <p className="mt-1 font-bold text-chmsu-forest">
                            {item.title}
                          </p>
                          <p className="mt-0.5 line-clamp-2 text-slate-600">
                            {item.body}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          )}

          {/* 2. MY DOCUMENTS (integrated + Register Document, active custody tabs only) */}
          {activeTab === "documents" &&
            (showRegisterDoc ? (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={() => setShowRegisterDoc(false)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-chmsu-border bg-white px-3.5 py-2 text-xs font-semibold text-chmsu-forest transition hover:border-chmsu-green hover:bg-chmsu-canvas"
                >
                  <ArrowLeft className="h-4 w-4" />
                  Back to My Documents
                </button>
                <DocumentRegisterPanel
                  profile={profile}
                  campus={campus}
                  allCampuses={allCampuses}
                  onDocumentRegistered={refreshDocuments}
                  showPageHeader
                />
              </div>
            ) : (
              <MyDocumentsClient
                key="faculty-my-documents"
                profile={profile}
                campus={campus}
                allCampuses={allCampuses}
                initialDocuments={documents}
                initialBucket="incoming"
                hideProcessedTab
                onDocumentsChanged={setDocuments}
                headerAction={
                  <button
                    type="button"
                    onClick={() => setShowRegisterDoc(true)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#143D29] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#0f2e1f]"
                  >
                    <Plus className="h-4 w-4" />
                    Register Document
                  </button>
                }
              />
            ))}

          {/* 3. ANNOUNCEMENTS (All University-Wide + Campus + My Published) */}
          {activeTab === "announcements" && (
            <AnnouncementsAvailabilityPanel
              profile={profile}
              campus={campus}
              allCampuses={allCampuses}
              showAllAnnouncementsTab
              hideAvailabilityControl
              initialAnnouncements={announcements}
            />
          )}

          {/* 4. AVAILABILITY STATUS (Exclusive Faculty Live Availability Control) */}
          {activeTab === "availability" && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-chmsu-forest">
                    <Radio className="h-6 w-6 text-chmsu-green" />
                    Availability Status
                  </h1>
                  <p className="mt-0.5 text-sm text-slate-600">
                    Update your real-time faculty availability, office location,
                    and consultation note. Changes sync live to Student
                    Instructors and the Public Kiosk.
                  </p>
                </div>

                <span
                  className={`inline-flex items-center gap-2 rounded-md border px-3.5 py-1.5 text-xs font-bold ${currentStatusMeta.badgeClass}`}
                >
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${currentStatusMeta.dotClass}`}
                  />
                  Current: {currentStatusMeta.label}
                </span>
              </div>

              {availFeedback && (
                <div
                  role="status"
                  className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${availFeedback.type === "error"
                    ? "border-red-200 bg-red-50 text-red-800"
                    : "border-emerald-200 bg-emerald-50 text-emerald-900"
                    }`}
                >
                  <div className="flex items-center gap-2.5">
                    {availFeedback.type === "error" ? (
                      <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    )}
                    <span>{availFeedback.message}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAvailFeedback(null)}
                    aria-label="Dismiss"
                    className="rounded-md p-1 hover:bg-black/5"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              <section className="max-w-2xl rounded-2xl border border-chmsu-border bg-white p-6">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  One-Click Status Selection
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {AVAILABILITY_STATUSES.map((opt) => {
                    const selected = availabilityStatus === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={savingAvailability}
                        onClick={() =>
                          updateAvailability({ availability_status: opt.value })
                        }
                        className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3.5 py-2.5 text-left text-xs font-semibold transition ${selected
                          ? "border-[#143D29] bg-[#143D29] text-white"
                          : "border-chmsu-border bg-white text-slate-700 hover:border-chmsu-green hover:bg-chmsu-canvas"
                          }`}
                      >
                        <span
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ${opt.dotClass}`}
                        />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-5 space-y-4 border-t border-chmsu-border pt-5">
                  <div>
                    <label
                      htmlFor="faculty_avail_office"
                      className="block text-xs font-semibold uppercase tracking-wide text-slate-600"
                    >
                      Room / Office Location
                    </label>
                    <div className="relative mt-1">
                      <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        id="faculty_avail_office"
                        type="text"
                        value={verifiedOfficeLocation}
                        readOnly
                        disabled
                        className="w-full cursor-not-allowed rounded-lg border border-chmsu-border bg-slate-50 py-2 pl-9 pr-3 text-sm font-medium text-slate-600 outline-none"
                      />
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      Synced from your verified CHMSU profile. Availability
                      status is for student consultation info only and does not
                      affect document routing.
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="faculty_avail_note"
                      className="block text-xs font-semibold uppercase tracking-wide text-slate-600"
                    >
                      Consultation Hours / Status Note
                    </label>
                    <input
                      id="faculty_avail_note"
                      type="text"
                      value={availabilityNote}
                      onChange={(e) => setAvailabilityNote(e.target.value)}
                      placeholder="e.g., Consultation 1:00 PM – 3:00 PM"
                      className="mt-1 w-full rounded-lg border border-chmsu-border bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-chmsu-green"
                    />
                  </div>

                  <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={showOnKiosk}
                      onChange={(e) => setShowOnKiosk(e.target.checked)}
                      className="h-4 w-4 rounded accent-chmsu-green"
                    />
                    Display my live status on the Public Campus Kiosk
                  </label>

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      disabled={savingAvailability}
                      onClick={() => updateAvailability()}
                      className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[#143D29] px-5 py-2.5 text-xs font-bold text-white transition hover:bg-[#0f2e1f] disabled:opacity-60"
                    >
                      {savingAvailability ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Save className="h-4 w-4" />
                      )}
                      Save Availability Details
                    </button>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* 5. RECORDS (Processed / Completed Archive) */}
          {activeTab === "records" && (
            <PersonalRecordsPanel
              profile={profile}
              campus={campus}
              allCampuses={allCampuses}
              initialDocuments={documents}
              onDocumentsChanged={setDocuments}
            />
          )}

          {/* MY PROFILE */}
          {activeTab === "profile" && (
            <UserProfileView profile={profile} campus={campus} />
          )}
        </main>
      </div>
    </div>
  );
}
