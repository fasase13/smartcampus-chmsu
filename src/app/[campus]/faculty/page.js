import { notFound, redirect } from "next/navigation";
import { getAuthenticatedProfile } from "@/lib/supabase/server";
import {
  CROSS_CAMPUS_ROLES,
  PORTAL_ROLE_ACCESS,
  ROLES,
  getDefaultRouteForRole,
} from "@/lib/constants";
import FacultyPortalClient from "@/components/FacultyPortalClient";

export const dynamic = "force-dynamic";

const VALID_FACULTY_TABS = new Set([
  "dashboard",
  "documents",
  "announcements",
  "availability",
  "records",
  "profile",
]);

export default async function FacultyPortalPage({ params, searchParams }) {
  const { campus: campusSlug } = await params;
  const resolvedSearchParams = await searchParams;
  const rawTab = String(resolvedSearchParams?.tab ?? "").toLowerCase();
  const initialOpenRegister = rawTab === "send" || rawTab === "register";
  const initialTab = VALID_FACULTY_TABS.has(rawTab)
    ? rawTab
    : initialOpenRegister
      ? "documents"
      : rawTab === "campus-announcements" || rawTab === "manage"
        ? "announcements"
        : "dashboard";

  const { supabase, user, profile } = await getAuthenticatedProfile();

  if (!user) {
    redirect(`/?next=/${campusSlug}/faculty`);
  }

  if (!profile) {
    redirect("/?error=account_inactive");
  }

  if (!profile.is_active || profile.approval_status !== "approved") {
    redirect("/pending-approval");
  }

  // Strictly redirect staff visiting /faculty to their dedicated /staff portal
  if (profile.role === ROLES.STAFF) {
    const userCampusSlug = profile.campuses?.slug ?? campusSlug ?? "talisay";
    redirect(`/${userCampusSlug}/staff`);
  }

  if (!PORTAL_ROLE_ACCESS.faculty.includes(profile.role)) {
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

  const [announcementsRes, allCampusesRes, documentsRes] = await Promise.all([
    supabase
      .from("announcements")
      .select(
        "id, campus_id, author_id, title, body, category, priority, is_public, is_pinned, event_start_at, event_end_at, published_at, expires_at, is_active, created_at, attachment_url, attachment_path, attachment_name, attachment_type, attachment_size, author:author_id(full_name)"
      )
      .or(`campus_id.eq.${campus.id},campus_id.is.null`)
      .order("is_pinned", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(120),
    supabase
      .from("campuses")
      .select("id, code, slug, name, is_main")
      .eq("is_active", true)
      .order("is_main", { ascending: false })
      .order("name", { ascending: true }),
    supabase
      .from("documents")
      .select(
        "id, tracking_code, qr_token, campus_id, origin_campus_id, current_campus_id, destination_campus_id, is_cross_campus, title, description, document_type, priority, status, sender_name, sender_office, current_office, destination_office, current_holder_id, requested_recipient_id, created_by, file_path, file_name, file_mime_type, file_size_bytes, sla_hours, due_at, is_delayed, delayed_at, completed_at, rmo_remarks, created_at, updated_at, requested_recipient:requested_recipient_id(full_name), current_holder:current_holder_id(full_name), document_routes(campus_id, to_office, action, to_user_id, acted_by, created_at, to_user:to_user_id(full_name, role), actor:acted_by(full_name, role))"
      )
      .order("updated_at", { ascending: false })
      .limit(150),
  ]);

  return (
    <FacultyPortalClient
      profile={profile}
      campus={campus}
      initialTab={initialTab}
      initialOpenRegister={initialOpenRegister}
      initialAnnouncements={announcementsRes.data ?? []}
      allCampuses={allCampusesRes.data ?? []}
      initialDocuments={documentsRes.data ?? []}
    />
  );
}
