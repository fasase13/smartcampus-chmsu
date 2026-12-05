import { redirect } from "next/navigation";
import { getAuthenticatedProfile } from "@/lib/supabase/server";
import { ROLES, getDefaultRouteForRole } from "@/lib/constants";

export const dynamic = "force-dynamic";

/**
 * Legacy /[campus]/office route — redirects cleanly to each role's dedicated portal:
 * - staff   -> /[campus]/staff?tab=documents
 * - faculty -> /[campus]/faculty?tab=documents
 * - rmo     -> /[campus]/rmo?tab=documents
 */
export default async function OfficeLegacyRedirectPage({ params }) {
  const { campus: campusSlug } = await params;
  const { user, profile } = await getAuthenticatedProfile();

  if (!user) {
    redirect(`/?next=/${campusSlug}/office`);
  }

  if (!profile) {
    redirect("/?error=account_inactive");
  }

  if (!profile.is_active || profile.approval_status !== "approved") {
    redirect("/pending-approval");
  }

  const userCampusSlug = profile.campuses?.slug ?? campusSlug ?? "talisay";

  if (profile.role === ROLES.STAFF) {
    redirect(`/${userCampusSlug}/staff?tab=documents`);
  }
  if (profile.role === ROLES.FACULTY) {
    redirect(`/${userCampusSlug}/faculty?tab=documents`);
  }
  if (profile.role === ROLES.RMO) {
    redirect(`/${userCampusSlug}/rmo?tab=documents`);
  }

  redirect(getDefaultRouteForRole(profile.role, userCampusSlug));
}
