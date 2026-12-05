import { notFound, redirect } from "next/navigation";
import { getAuthenticatedProfile } from "@/lib/supabase/server";
import {
  CROSS_CAMPUS_ROLES,
  PORTAL_ROLE_ACCESS,
  getDefaultRouteForRole,
  getRmoTierInfo,
} from "@/lib/constants";
import RmoPortalClient from "@/components/RmoPortalClient";

export const dynamic = "force-dynamic";

const VALID_RMO_TABS = new Set([
  "dashboard",
  "verification",
  "documents",
  "track",
  "announcements",
  "records",
  "reports",
  "profile",
]);

export default async function RmoPortalPage({ params, searchParams }) {
  const { campus: campusSlug } = await params;
  const resolvedSearchParams = await searchParams;
  const rawTab = String(resolvedSearchParams?.tab ?? "").toLowerCase();
  const initialOpenRegister =
    rawTab === "intake" || rawTab === "register" || rawTab === "send";
  const initialTab = VALID_RMO_TABS.has(rawTab)
    ? rawTab
    : rawTab === "overview"
      ? "dashboard"
      : rawTab === "pending_verification"
        ? "verification"
        : rawTab === "intake" ||
            rawTab === "register" ||
            rawTab === "send" ||
            rawTab === "queue"
          ? "documents"
          : rawTab === "alerts" ||
              rawTab === "tracker" ||
              rawTab === "alerts_tracker"
            ? "track"
            : rawTab === "manage_announcements"
              ? "announcements"
              : rawTab === "analytics" || rawTab === "audit"
                ? "reports"
                : "dashboard";

  const { supabase, user, profile } = await getAuthenticatedProfile();

  if (!user) {
    redirect(`/?next=/${campusSlug}/rmo`);
  }

  if (!profile) {
    redirect("/?error=account_inactive");
  }

  if (!profile.is_active || profile.approval_status !== "approved") {
    redirect("/pending-approval");
  }

  if (!PORTAL_ROLE_ACCESS.rmo.includes(profile.role)) {
    const userCampusSlug = profile.campuses?.slug ?? "talisay";
    redirect(
      `${getDefaultRouteForRole(profile.role, userCampusSlug)}?error=unauthorized`
    );
  }

  const { data: campus, error: campusError } = await supabase
    .from("campuses")
    .select("id, code, slug, name, address, is_main")
    .eq("slug", campusSlug)
    .eq("is_active", true)
    .single();

  if (campusError || !campus) {
    notFound();
  }

  if (
    !CROSS_CAMPUS_ROLES.includes(profile.role) &&
    profile.campus_id !== campus.id
  ) {
    const userCampusSlug = profile.campuses?.slug ?? "talisay";
    redirect(
      `${getDefaultRouteForRole(profile.role, userCampusSlug)}?error=campus_restricted`
    );
  }

  const rmoTier = getRmoTierInfo(profile, campus);
  const isCentralRmo =
    rmoTier.isCentral || profile.role === "superadmin";

  let docsQuery = supabase
    .from("documents")
    .select(
      "id, tracking_code, qr_token, campus_id, origin_campus_id, current_campus_id, destination_campus_id, is_cross_campus, title, description, document_type, priority, status, sender_name, sender_office, current_office, destination_office, current_holder_id, requested_recipient_id, created_by, file_path, file_name, file_mime_type, file_size_bytes, sla_hours, due_at, is_delayed, delayed_at, completed_at, rmo_remarks, created_at, updated_at, requested_recipient:requested_recipient_id(full_name), current_holder:current_holder_id(full_name), document_routes(campus_id, to_office, action, to_user_id, acted_by, created_at, to_user:to_user_id(full_name, role), actor:acted_by(full_name, role))"
    )
    .order("created_at", { ascending: false })
    .limit(500);

  if (!isCentralRmo) {
    docsQuery = docsQuery.or(
      `campus_id.eq.${campus.id},origin_campus_id.eq.${campus.id},current_campus_id.eq.${campus.id}`
    );
  }

  let logsQuery = supabase
    .from("audit_logs")
    .select(
      "id, campus_id, actor_id, actor_role, action, entity_type, entity_id, metadata, created_at, actor:actor_id(full_name, email)"
    )
    .or(
      "entity_type.in.(document,document_route,documents,document_routes),action.ilike.document%,action.ilike.%sla%"
    )
    .order("created_at", { ascending: false })
    .limit(400);

  if (!isCentralRmo) {
    logsQuery = logsQuery.eq("campus_id", campus.id);
  }

  let announcementsQuery = supabase
    .from("announcements")
    .select(
      "id, campus_id, author_id, title, body, category, priority, is_public, is_pinned, event_start_at, event_end_at, published_at, expires_at, is_active, created_at, attachment_url, attachment_path, attachment_name, attachment_type, attachment_size, author:author_id(full_name)"
    )
    .order("is_pinned", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(150);

  if (!isCentralRmo) {
    announcementsQuery = announcementsQuery.or(
      `campus_id.eq.${campus.id},campus_id.is.null`
    );
  }

  const [allCampusesRes, documentsRes, announcementsRes, auditLogsRes] =
    await Promise.all([
      supabase
        .from("campuses")
        .select("id, code, slug, name, is_main")
        .eq("is_active", true)
        .order("is_main", { ascending: false })
        .order("name", { ascending: true }),
      docsQuery,
      announcementsQuery,
      logsQuery,
    ]);

  return (
    <RmoPortalClient
      profile={profile}
      campus={campus}
      initialTab={initialTab}
      initialOpenRegister={initialOpenRegister}
      allCampuses={allCampusesRes.data ?? []}
      initialDocuments={documentsRes.data ?? []}
      initialAnnouncements={announcementsRes.data ?? []}
      initialAuditLogs={auditLogsRes.data ?? []}
    />
  );
}
