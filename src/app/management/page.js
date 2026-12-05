import { redirect } from "next/navigation";
import { getAuthenticatedProfile } from "@/lib/supabase/server";
import { ROLES, getDefaultRouteForRole } from "@/lib/constants";

export const dynamic = "force-dynamic";

/**
 * Retired standalone /management portal.
 * Institutional Management has been merged into the unified tiered RMO portal (/[campus]/rmo).
 */
export default async function RetiredManagementRedirectPage() {
  const { user, profile } = await getAuthenticatedProfile();

  if (!user) {
    redirect("/");
  }

  if (!profile) {
    redirect("/?error=account_inactive");
  }

  if (!profile.is_active || profile.approval_status !== "approved") {
    redirect("/pending-approval");
  }

  const userCampusSlug = profile.campuses?.slug ?? "talisay";
  if (profile.role === ROLES.RMO || profile.role === "management") {
    redirect(`/${userCampusSlug}/rmo`);
  }

  redirect(getDefaultRouteForRole(profile.role, userCampusSlug));
}
