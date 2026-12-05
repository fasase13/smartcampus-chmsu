"use client";

import { useCallback, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArrowLeft,
  BarChart3,
  FolderOpen,
  LayoutDashboard,
  Megaphone,
  Plus,
  QrCode,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { useSupabaseRealtime } from "@/hooks/useSupabaseRealtime";
import { ROLE_LABELS, ROLES, getRmoTierInfo } from "@/lib/constants";
import PrivacyTermsGate from "@/components/PrivacyTermsGate";
import PortalSidebar, {
  SidebarToggleButton,
  usePortalSidebarState,
} from "@/components/PortalSidebar";
import DocumentRegisterPanel from "@/components/DocumentRegisterPanel";
import RmoPendingVerificationPanel from "@/components/RmoPendingVerificationPanel";
import RmoRecordsRepositoryPanel from "@/components/RmoRecordsRepositoryPanel";
import MyDocumentsClient from "@/components/MyDocumentsClient";
import LiveNotificationBell from "@/components/LiveNotificationBell";
import HeaderAccountMenu from "@/components/HeaderAccountMenu";
import AnnouncementsAvailabilityPanel from "@/components/AnnouncementsAvailabilityPanel";
import UserProfileView from "@/components/UserProfileView";
import {
  RmoAlertsAndTrackerTab,
  RmoOverviewTab,
  RmoReportsAndLogsTab,
} from "@/components/RmoOversightPanels";

function isCrossCampusDoc(doc) {
  if (!doc) return false;
  if (typeof doc.is_cross_campus === "boolean") return doc.is_cross_campus;
  const destId = doc.destination_campus_id || doc.current_campus_id;
  return Boolean(
    doc.origin_campus_id && destId && doc.origin_campus_id !== destId
  );
}

export default function RmoPortalClient({
  profile,
  campus,
  initialTab = "dashboard",
  initialOpenRegister = false,
  allCampuses = [],
  initialDocuments = [],
  initialAnnouncements = [],
  initialAuditLogs = [],
}) {
  const router = useRouter();
  const rmoTier = getRmoTierInfo(profile, campus);
  const isCentralRmo =
    rmoTier.isCentral || profile?.role === ROLES.SUPERADMIN;
  const tierLabel =
    rmoTier.label || ROLE_LABELS[profile?.role] || profile?.role || "RMO";

  const [activeTab, setActiveTab] = useState(initialTab);
  const [showRegisterDoc, setShowRegisterDoc] = useState(
    Boolean(initialOpenRegister)
  );
  const [signingOut, setSigningOut] = useState(false);
  const [documents, setDocuments] = useState(initialDocuments);
  const [auditLogs, setAuditLogs] = useState(initialAuditLogs);
  const [selectedCampusFilter, setSelectedCampusFilter] = useState("all");
  const [runningSla, setRunningSla] = useState(false);
  const [slaFeedback, setSlaFeedback] = useState(null);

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

  async function handleSignOut() {
    setSigningOut(true);
    try {
      const supabase = createClient();
      try {
        await supabase.rpc("log_auth_activity", {
          p_event: "sign_out",
          p_portal: "rmo",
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
        `campus_id.eq.${campusId},origin_campus_id.eq.${campusId},current_campus_id.eq.${campusId}`
      );
    }

    const { data } = await query;
    if (data) setDocuments(data);
  }, [campusId, isCentralRmo]);

  const refreshAuditLogs = useCallback(async () => {
    const supabase = createClient();
    let query = supabase
      .from("audit_logs")
      .select(
        "id, campus_id, actor_id, actor_role, action, entity_type, entity_id, metadata, created_at, actor:actor_id(full_name, email)"
      )
      .or(
        "entity_type.in.(document,document_route,documents,document_routes),action.ilike.document%,action.ilike.%sla%"
      )
      .order("created_at", { ascending: false })
      .limit(400);

    if (!isCentralRmo && campusId) {
      query = query.eq("campus_id", campusId);
    }

    const { data } = await query;
    if (data) setAuditLogs(data);
  }, [campusId, isCentralRmo]);

  // Keep KPIs, Document Verification badge, Alerts & Document Logs live across all tabs
  useSupabaseRealtime({
    channelName: `rmo-portal-docs-${campus?.slug || "campus"}-${profile?.id || "rmo"}`,
    tables: ["documents", "document_routes", "audit_logs"],
    onEvent: (payload) => {
      if (!payload || payload.eventType === "FOCUS_SYNC") {
        refreshDocuments();
        refreshAuditLogs();
        return;
      }
      if (payload.table === "audit_logs") {
        refreshAuditLogs();
      } else {
        refreshDocuments();
        refreshAuditLogs();
      }
    },
  });

  const handleRunSlaCheck = useCallback(async () => {
    setRunningSla(true);
    setSlaFeedback(null);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("run_sla_delay_check");
      if (error) {
        setSlaFeedback({
          type: "error",
          message: error.message || "Unable to run SLA delay check.",
        });
        return;
      }
      const flagged = Number(data?.flagged_count ?? 0);
      await Promise.all([refreshDocuments(), refreshAuditLogs()]);
      setSlaFeedback({
        type: flagged > 0 ? "warning" : "success",
        message:
          flagged > 0
            ? `SLA Delay Check flagged ${flagged} newly overdue document${flagged === 1 ? "" : "s"}.`
            : "SLA Delay Check completed — no newly overdue documents found.",
      });
    } finally {
      setRunningSla(false);
    }
  }, [refreshAuditLogs, refreshDocuments]);

  const pendingVerificationCount = useMemo(
    () =>
      documents.filter((d) => {
        if (d.status !== "pending_rmo_verification") return false;
        if (isCentralRmo) return true;
        return (
          (d.campus_id || d.origin_campus_id) === campusId &&
          !isCrossCampusDoc(d)
        );
      }).length,
    [campusId, documents, isCentralRmo]
  );

  // Strictly 7 concise, non-truncated sidebar navigation items (no badge beside Dashboard)
  const navItems = [
    {
      id: "dashboard",
      label: "Dashboard",
      icon: LayoutDashboard,
    },
    {
      id: "verification",
      label: "Document Verification",
      icon: ShieldCheck,
      badge: pendingVerificationCount,
    },
    {
      id: "documents",
      label: "My Documents",
      icon: FolderOpen,
    },
    {
      id: "track",
      label: "Track Document",
      icon: QrCode,
    },
    {
      id: "announcements",
      label: "Announcements",
      icon: Megaphone,
    },
    {
      id: "records",
      label: "Records",
      icon: Archive,
    },
    {
      id: "reports",
      label: "Reports",
      icon: BarChart3,
    },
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
        roleBadge={tierLabel}
        roleIcon={UserCheck}
        onSignOut={handleSignOut}
        signingOut={signingOut}
        collapsed={collapsed}
        onToggleCollapse={toggleSidebar}
        mobileOpen={mobileOpen}
        onCloseMobile={closeMobile}
        ariaLabel="RMO Portal Navigation"
      />

      {/* Main Column */}
      <div
        className={`flex min-h-screen min-w-0 flex-1 flex-col transition-all duration-200 print:pl-0 ${
          collapsed ? "lg:pl-20" : "lg:pl-64"
        }`}
      >
        {/* Sticky Top Header Bar */}
        <header className="no-print sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-chmsu-border bg-white px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <SidebarToggleButton onClick={toggleSidebar} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-sm font-bold text-chmsu-forest">
                  CHMSU {campus.name}
                </span>
                <span
                  className={`hidden items-center rounded-md border px-2.5 py-0.5 text-xs font-semibold sm:inline-flex ${
                    isCentralRmo
                      ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                      : "border-chmsu-forest/15 bg-chmsu-forest/10 text-chmsu-forest"
                  }`}
                >
                  {tierLabel}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <LiveNotificationBell
              userId={profile?.id}
              onNavigate={(item) => {
                if (item.type === "announcement")
                  handleSelectTab("announcements");
                else if (
                  item.title?.startsWith("Pending RMO Verification") ||
                  item.title?.startsWith("Pending Cross-Campus RMO Verification")
                )
                  handleSelectTab("verification");
                else if (item.type === "delay_alert")
                  handleSelectTab("track");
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

        {/* Page Body */}
        <main className="w-full flex-1 px-4 py-5 sm:px-6">
          {/* 1. DASHBOARD */}
          {activeTab === "dashboard" && (
            <RmoOverviewTab
              campus={campus}
              allCampuses={allCampuses}
              documents={documents}
              isCentralRmo={isCentralRmo}
              selectedCampusFilter={selectedCampusFilter}
              onCampusFilterChange={setSelectedCampusFilter}
              runningSla={runningSla}
              slaFeedback={slaFeedback}
              onRunSlaCheck={handleRunSlaCheck}
              onOpenAlerts={() => handleSelectTab("track")}
              onOpenPending={() => handleSelectTab("verification")}
              pendingCount={pendingVerificationCount}
            />
          )}

          {/* 2. DOCUMENT VERIFICATION */}
          {activeTab === "verification" && (
            <RmoPendingVerificationPanel
              campus={campus}
              allCampuses={allCampuses}
              initialDocuments={documents}
              isCentralRmo={isCentralRmo}
              onDocumentsChanged={setDocuments}
            />
          )}

          {/* 3. MY DOCUMENTS (with integrated + Register Document toggle) */}
          {activeTab === "documents" &&
            (showRegisterDoc ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setShowRegisterDoc(false)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-chmsu-border bg-white px-3.5 py-2 text-xs font-semibold text-chmsu-forest transition hover:border-chmsu-green hover:bg-chmsu-canvas"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Back to My Documents
                  </button>
                </div>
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
                key="rmo-my-documents"
                profile={profile}
                campus={campus}
                allCampuses={allCampuses}
                initialDocuments={documents}
                initialBucket="incoming"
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

          {/* 4. TRACK DOCUMENT (Document Alerts + QR Document Tracker sub-tabs) */}
          {activeTab === "track" && (
            <RmoAlertsAndTrackerTab
              campus={campus}
              allCampuses={allCampuses}
              documents={documents}
              isCentralRmo={isCentralRmo}
              selectedCampusFilter={selectedCampusFilter}
              onCampusFilterChange={setSelectedCampusFilter}
            />
          )}

          {/* 5. ANNOUNCEMENTS (All University-Wide + Campus Announcements + My Published) */}
          {activeTab === "announcements" && (
            <AnnouncementsAvailabilityPanel
              profile={profile}
              campus={campus}
              allCampuses={allCampuses}
              isCentralRmo={isCentralRmo}
              showAllAnnouncementsTab
              initialAnnouncements={initialAnnouncements}
            />
          )}

          {/* 6. RECORDS REPOSITORY */}
          {activeTab === "records" && (
            <RmoRecordsRepositoryPanel
              campus={campus}
              allCampuses={allCampuses}
              initialDocuments={documents}
              isCentralRmo={isCentralRmo}
              onDocumentsChanged={setDocuments}
            />
          )}

          {/* 7. REPORTS (Bottleneck Reports + Document Logs sub-tabs) */}
          {activeTab === "reports" && (
            <RmoReportsAndLogsTab
              campus={campus}
              allCampuses={allCampuses}
              documents={documents}
              auditLogs={auditLogs}
              isCentralRmo={isCentralRmo}
              selectedCampusFilter={selectedCampusFilter}
              onCampusFilterChange={setSelectedCampusFilter}
            />
          )}

          {/* MY PROFILE (accessible from sidebar user card & header account menu) */}
          {activeTab === "profile" && (
            <UserProfileView profile={profile} campus={campus} />
          )}
        </main>
      </div>
    </div>
  );
}
