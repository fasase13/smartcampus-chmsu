export const CAMPUSES = [
  {
    code: "TAL",
    slug: "talisay",
    name: "Talisay (Main)",
    isMain: true,
    address: "Mabini St., Talisay City, Negros Occidental 6115",
  },
  {
    code: "ALJ",
    slug: "alijis",
    name: "Alijis",
    isMain: false,
    address: "Brgy. Alijis, Bacolod City, Negros Occidental 6100",
  },
  {
    code: "BIN",
    slug: "binalbagan",
    name: "Binalbagan",
    isMain: false,
    address: "Brgy. Enclaro, Binalbagan, Negros Occidental 6107",
  },
  {
    code: "FTW",
    slug: "fortune-towne",
    name: "Fortune Towne",
    isMain: false,
    address: "Fortune Towne, Brgy. Estefania, Bacolod City, Negros Occidental 6100",
  },
];

export const CAMPUS_SLUGS = CAMPUSES.map((c) => c.slug);

export function getCampusBySlug(slug) {
  return CAMPUSES.find((c) => c.slug === slug) ?? null;
}

export const ROLES = {
  SUPERADMIN: "superadmin",
  CAMPUS_ADMIN: "campus_admin",
  RMO: "rmo",
  FACULTY: "faculty",
  STAFF: "staff",
  STUDENT: "student",
};

export const RMO_SCOPES = {
  CENTRAL: "central_rmo",
  CAMPUS: "campus_rmo",
};

export const RMO_SCOPE_LABELS = {
  [RMO_SCOPES.CENTRAL]: "Central RMO",
  [RMO_SCOPES.CAMPUS]: "Campus RMO",
};

export function getRmoTierInfo(profile, campus) {
  if (!profile || profile.role !== ROLES.RMO) {
    return { scope: null, label: null, isCentral: false };
  }
  const explicit = profile.rmo_scope;
  const isMainCampus = Boolean(
    campus?.is_main ||
      campus?.slug === "talisay" ||
      profile.campuses?.is_main ||
      profile.campuses?.slug === "talisay"
  );
  const scope =
    explicit === RMO_SCOPES.CENTRAL || explicit === RMO_SCOPES.CAMPUS
      ? explicit
      : isMainCampus
        ? RMO_SCOPES.CENTRAL
        : RMO_SCOPES.CAMPUS;
  const isCentral = scope === RMO_SCOPES.CENTRAL;
  return {
    scope,
    label: isCentral ? "Central RMO" : "Campus RMO",
    isCentral,
  };
}

export const ALL_ROLES = Object.values(ROLES);

export const ADMIN_PORTAL_ROLES = [ROLES.SUPERADMIN, ROLES.CAMPUS_ADMIN];

export const SELF_REGISTER_ROLES = [
  ROLES.STUDENT,
  ROLES.FACULTY,
  ROLES.STAFF,
  ROLES.RMO,
];

export const CAMPUS_ADMIN_ASSIGNABLE_ROLES = [
  ROLES.STUDENT,
  ROLES.FACULTY,
  ROLES.STAFF,
  ROLES.RMO,
];

export const CROSS_CAMPUS_ROLES = [ROLES.SUPERADMIN];

export const ROLE_LABELS = {
  [ROLES.SUPERADMIN]: "Superadmin",
  [ROLES.CAMPUS_ADMIN]: "Campus Admin",
  [ROLES.RMO]: "Records Management Officer",
  [ROLES.FACULTY]: "Faculty",
  [ROLES.STAFF]: "Staff",
  [ROLES.STUDENT]: "Student",
};

export const CAMPUS_ADMIN_TITLES = {
  talisay: "Talisay Admin",
  alijis: "Alijis Admin",
  binalbagan: "Binalbagan Admin",
  "fortune-towne": "Fortune Towne Admin",
};

export function getCampusAdminTitle(slug, fallbackName) {
  return CAMPUS_ADMIN_TITLES[slug] ?? `${fallbackName || "Campus"} Admin`;
}

/**
 * Route-level RBAC matrix for campus-scoped private portals: /[campus]/[section]
 * Public routes (/[campus]/kiosk) are handled separately.
 */
export const PORTAL_ROLE_ACCESS = {
  admin: [ROLES.CAMPUS_ADMIN],
  faculty: [ROLES.FACULTY, ROLES.SUPERADMIN],
  staff: [ROLES.STAFF, ROLES.SUPERADMIN],
  student: [ROLES.STUDENT, ROLES.SUPERADMIN],
  rmo: [ROLES.RMO, ROLES.CAMPUS_ADMIN, ROLES.SUPERADMIN],
  office: [
    ROLES.RMO,
    ROLES.FACULTY,
    ROLES.STAFF,
    ROLES.CAMPUS_ADMIN,
    ROLES.SUPERADMIN,
  ],
};

export function getDefaultRouteForRole(role, campusSlug) {
  switch (role) {
    case ROLES.SUPERADMIN:
      return "/superadmin";
    case ROLES.CAMPUS_ADMIN:
      return `/${campusSlug}/admin`;
    case "management":
    case ROLES.RMO:
      return `/${campusSlug}/rmo`;
    case ROLES.STAFF:
      return `/${campusSlug}/staff`;
    case ROLES.FACULTY:
    case "dept_head":
      return `/${campusSlug}/faculty`;
    case ROLES.STUDENT:
    default:
      return `/${campusSlug}/student`;
  }
}

export const AVAILABILITY_STATUSES = [
  {
    value: "available",
    label: "Available",
    badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-200",
    dotClass: "bg-emerald-500",
  },
  {
    value: "in_class",
    label: "In Class",
    badgeClass: "bg-amber-100 text-amber-800 border-amber-200",
    dotClass: "bg-amber-500",
  },
  {
    value: "in_meeting",
    label: "In Meeting",
    badgeClass: "bg-sky-100 text-sky-800 border-sky-200",
    dotClass: "bg-sky-600",
  },
  {
    value: "on_leave",
    label: "On Leave",
    badgeClass: "bg-rose-100 text-rose-800 border-rose-200",
    dotClass: "bg-rose-500",
  },
  {
    value: "offline",
    label: "Offline",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
    dotClass: "bg-slate-400",
  },
];

export function getAvailabilityMeta(status) {
  return (
    AVAILABILITY_STATUSES.find((s) => s.value === status) ??
    AVAILABILITY_STATUSES[AVAILABILITY_STATUSES.length - 1]
  );
}

export const ANNOUNCEMENT_CATEGORIES = [
  { value: "general", label: "General" },
  { value: "academic", label: "Academic" },
  { value: "emergency", label: "Emergency" },
  { value: "event", label: "Event" },
  { value: "advisory", label: "Advisory" },
];

export function normalizeAnnouncementCategory(category) {
  return ANNOUNCEMENT_CATEGORIES.some((c) => c.value === category)
    ? category
    : "general";
}

export const ANNOUNCEMENT_PRIORITIES = [
  { value: "normal", label: "Normal", badgeClass: "bg-slate-100 text-slate-700 border-slate-200" },
  { value: "high", label: "High", badgeClass: "bg-amber-100 text-amber-900 border-amber-300" },
  { value: "urgent", label: "Urgent", badgeClass: "bg-red-100 text-red-800 border-red-300" },
];

export const DOCUMENT_STATUS_META = {
  pending_rmo_verification: {
    label: "Pending RMO Verification",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-300",
    textClass: "text-amber-600 font-semibold",
  },
  returned_by_rmo: {
    label: "Returned by RMO",
    badgeClass: "bg-red-50 text-red-800 border-red-300",
    textClass: "text-red-600 font-semibold",
  },
  registered: {
    label: "Registered",
    badgeClass: "bg-slate-100 text-slate-800 border-slate-200",
    textClass: "text-slate-700 font-semibold",
  },
  in_transit: {
    label: "In Transit",
    badgeClass: "bg-amber-100 text-amber-900 border-amber-300",
    textClass: "text-amber-600 font-semibold",
  },
  received: {
    label: "Received",
    badgeClass: "bg-sky-100 text-sky-900 border-sky-200",
    textClass: "text-sky-700 font-semibold",
  },
  in_review: {
    label: "In Review",
    badgeClass: "bg-indigo-100 text-indigo-900 border-indigo-200",
    textClass: "text-indigo-700 font-semibold",
  },
  action_required: {
    label: "Action Required",
    badgeClass: "bg-orange-100 text-orange-900 border-orange-300",
    textClass: "text-orange-600 font-semibold",
  },
  completed: {
    label: "Completed / Released",
    badgeClass: "bg-emerald-100 text-emerald-900 border-emerald-300",
    textClass: "text-emerald-700 font-semibold",
  },
  processed: {
    label: "Completed / Released",
    badgeClass: "bg-emerald-100 text-emerald-900 border-emerald-300",
    textClass: "text-emerald-700 font-semibold",
  },
  archived: {
    label: "Archived",
    badgeClass: "bg-slate-200 text-slate-700 border-slate-300",
    textClass: "text-slate-600 font-semibold",
  },
  delayed: {
    label: "Delayed",
    badgeClass: "bg-red-100 text-red-900 border-red-300",
    textClass: "text-red-600 font-semibold",
  },
};

export const ROUTE_ACTION_LABELS = {
  registered: "Document Registered",
  dispatched: "Dispatched / In Transit",
  received: "Received at Office",
  forwarded: "Forwarded to Next Office",
  returned: "Returned for Revision",
  completed: "Completed & Released",
  archived: "Archived",
  delay_flagged: "Delay Alert Flagged",
};

export const DOCUMENT_TYPES = [
  "Special Order",
  "CHED Memorandum",
  "Office Order",
  "Civil Service Memo",
  "Administrative Order",
  "Student Clearance",
  "Leave Application",
  "Academic Request",
  "Other",
];

export const DOCUMENT_PRIORITIES = [
  {
    value: "routine",
    label: "Routine",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
  },
  {
    value: "urgent",
    label: "Urgent",
    badgeClass: "bg-orange-100 text-orange-900 border-orange-300",
  },
  {
    value: "confidential",
    label: "Confidential",
    badgeClass: "bg-purple-100 text-purple-900 border-purple-300",
  },
];

export const SLA_PRESETS = [
  { label: "1 Day", days: 1, hours: 24 },
  { label: "2 Days", days: 2, hours: 48 },
  { label: "3 Days", days: 3, hours: 72 },
  { label: "5 Days", days: 5, hours: 120 },
];

export function formatSlaDays(daysValue) {
  const num = Number(daysValue);
  if (!Number.isFinite(num) || num <= 0) return "0 Days";
  const rounded = Math.round(num * 10) / 10;
  return `${rounded} ${rounded === 1 ? "Day" : "Days"}`;
}

export const MAX_DOCUMENT_FILE_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_ID_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB

export const ALLOWED_ID_PHOTO_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
];

export const ALLOWED_DOCUMENT_MIME_TYPES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
];

export const STORAGE_BUCKETS = {
  DOCUMENT_FILES: "document-files",
  ID_VERIFICATIONS: "id-verifications",
};

/**
 * Computes the normalized account status for Platform Users, Campus Users,
 * Dashboard KPIs, and UserDetailsModal so newly registering users show as
 * "Pending" rather than "Deactivated".
 */
export function getUserAccountStatus(user) {
  if (!user) {
    return {
      key: "pending",
      label: "Pending",
      badgeClass: "border border-amber-200 bg-amber-50 text-amber-700",
      textClass: "text-amber-600 font-semibold",
    };
  }

  if (user.is_active === true) {
    return {
      key: "active",
      label: "Active",
      badgeClass: "bg-emerald-100 text-emerald-800",
      textClass: "text-emerald-700 font-semibold",
    };
  }

  const regStatus = String(
    user.approval_status ?? user.registration_status ?? ""
  )
    .trim()
    .toLowerCase();

  if (regStatus === "rejected") {
    return {
      key: "rejected",
      label: "Rejected",
      badgeClass: "border border-rose-200 bg-rose-50 text-rose-700",
      textClass: "text-red-600 font-semibold",
    };
  }

  if (regStatus === "approved") {
    return {
      key: "deactivated",
      label: "Deactivated",
      badgeClass: "bg-red-100 text-red-800",
      textClass: "text-red-600 font-semibold",
    };
  }

  return {
    key: "pending",
    label: "Pending",
    badgeClass: "border border-amber-200 bg-amber-50 text-amber-700",
    textClass: "text-amber-600 font-semibold",
  };
}

/**
 * Resolves the clean Office / Department label for any user row or registration:
 * - staff / faculty / rmo: prioritizes office_location (falls back to department, or RMO default)
 * - student: prioritizes department / college (falls back to program_or_course)
 * - campus_admin / superadmin: Campus Administration / System Administration
 */
export function formatUserOfficeOrDepartment(user, useRequestedRole = false) {
  if (!user) return "—";
  const effectiveRole = useRequestedRole
    ? user.requested_role || user.role
    : user.role || user.requested_role;

  const office = String(user.office_location ?? "").trim();
  const dept = String(user.department ?? "").trim();
  const program = String(user.program_or_course ?? "").trim();

  if (effectiveRole === ROLES.SUPERADMIN) {
    return office || dept || "System Administration";
  }
  if (effectiveRole === ROLES.CAMPUS_ADMIN) {
    return office || dept || "Campus Administration";
  }
  if (effectiveRole === ROLES.STUDENT) {
    return dept || program || "—";
  }
  if (effectiveRole === ROLES.RMO) {
    return office || dept || "Records Management Office";
  }
  // staff, faculty, or other operational roles
  return office || dept || "—";
}
