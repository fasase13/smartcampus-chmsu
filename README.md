# SmartCampus CHMSU

**Multi-Campus Interactive Information Kiosk, Student Portal, and QR-Based Document Tracking System** for **Carlos Hilado Memorial State University (CHMSU)**.

SmartCampus CHMSU unifies operations across all **4 CHMSU campuses** — **Talisay (Main)** (`talisay`), **Alijis** (`alijis`), **Binalbagan** (`binalbagan`), and **Fortune Towne** (`fortune-towne`) — around five core pillars:

- **QR-Based Document Tracking with RMO Pre-Verification & Single-Receive Custody** — Two-stage intake and verification, printable QR routing slips, 1–90 day SLA deadlines, strict single-receive custody handoffs, and permanent RMO record finalization.
- **Campus Announcements & Attachments** — Campus-scoped and university-wide advisories (`General`, `Academic`, `Emergency`, `Event`) with optional 15 MB attachments and real-time sync.
- **Faculty Live Availability** — Real-time instructor status updates (`Available`, `In Class`, `In Meeting`, `On Leave`, `Offline`) exclusively for `faculty`, synced live to the Student Instructor Locator and Public Lobby Kiosk.
- **Public Lobby Kiosk** — Login-free, full-screen (`F11`) touch-friendly campus display compliant with **RA 10173 (Data Privacy Act of 2012)**.
- **Role-Based Governance & Audit Reporting** — Strictly enforced PostgreSQL Row-Level Security (RLS), isolated System/Campus/Document audit logs, and dedicated admin verification workflows.

---

## Tech Stack

- **Frontend:** Next.js `16.4.6` (App Router, React `19.3`, JavaScript), Tailwind CSS `4`, `lucide-react`, `qrcode.react`, `@yudiel/react-qr-scanner`
- **Backend & Database:** Supabase Cloud (`@supabase/supabase-js`, `@supabase/ssr`) — PostgreSQL, Auth (Email/OTP, Password, Google OAuth), Realtime (`postgres_changes`), Private Storage Buckets (`document-files`, `id-verifications`, `avatars`), Row-Level Security (RLS), PostgreSQL RPCs & Triggers
- **Styling & UI Standard:** CHMSU Forest Green (`#143D29`) unified collapsible sidebar (`SmartCampus CHMSU`), crisp rectangular (`rounded-md` / `rounded-lg`) status badges and buttons (zero oval/pill text badges), mobile-responsive portals, and full-screen `F11` kiosk display

---

## User Roles & Portal Routes

| Role (`profiles.role`) | Display Label | Login URL | Default Portal Route | Campus Scope | Core Responsibilities |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `superadmin` | Superadmin (System Admin) | `/sys-admin` | `/superadmin` | All 4 Campuses | University-wide dashboard, platform user management, pending registration review (with Profile & Front/Back School ID viewer), university announcements, Maintenance Mode, and isolated **System Logs** & **Document Logs**. |
| `campus_admin` | Campus Admin | `/campus-admin` | `/[campus]/admin` | Assigned Campus Only | Strict 5-tab portal (`Dashboard`, `Campus Users`, `Campus Registrations`, `Campus Announcements`, `Campus Reports`) with zero document features; strictly campus-isolated non-document logs. |
| `management` | Institutional Management | `/` (or `/login/[campus]`) | `/management` | Assigned Campus Only | Strictly **read-only** executive oversight across 6 tabs: `Overview & Delay Alerts`, `Document Alerts`, `QR Document Tracker`, `Bottlenecks & Reports`, `Document Logs`, and `My Profile`, plus `Run SLA Delay Check`. |
| `rmo` | Records Management Officer | `/` (or `/login/[campus]`) | `/[campus]/rmo` | Assigned Campus (+ Inter-Campus Dispatch) | Direct document registration & dispatch, standalone **`Pending Verification`** queue (review attachments, assign 1–90 day SLA, `Verify & Dispatch` or `Return to Sender`), custody routing in `My Documents`, exclusive **`Mark as Processed`** finalization, and campus announcements. |
| `faculty` | Faculty | `/` (or `/login/[campus]`) | `/[campus]/faculty` & `/[campus]/office` | Assigned Campus | Submit documents for RMO verification, track pending/returned submissions, receive/forward/return dispatched documents, manage campus announcements, and exclusive **Live Availability Control** (visible on Student Instructor Locator & Public Kiosk). |
| `staff` | Administrative Staff | `/` (or `/login/[campus]`) | `/[campus]/faculty` & `/[campus]/office` | Assigned Campus | Same document intake, custody tracking (`Receive`, `Forward`, `Return`), and announcement access as Faculty — **without** Live Availability Control. |
| `student` | Student | `/` (or `/login/[campus]`) | `/[campus]/student` | Assigned Campus | View campus & university announcements (with attachments), search live **Instructor Locator** (`faculty` only), and manage **My Profile**. Zero access to private document tracking APIs. |
| *(Public Viewer)* | Public Campus Kiosk | *(No login required)* | `/[campus]/kiosk` | Selected Campus | Full-screen lobby display showing live clock, Realtime sync indicator, public/kiosk-enabled announcements, and opt-in live `faculty` availability with zero private document or student PII exposure. |

> **Campus Slugs:** Replace `[campus]` with `talisay`, `alijis`, `binalbagan`, or `fortune-towne`.

---

## Core System Workflows & Features

### 1. Account Registration & Admin Verification
- **3-Step Self-Registration (`/register` → `/register/complete` → `/pending-approval`):** Email OTP verification followed by profile completion and mandatory **Front & Back School ID** image upload (JPG/PNG/WebP, ≤ 5 MB, stored in private `id-verifications` bucket).
- **Verified 4-Campus CHMSU Directory ([`src/lib/chmsuDirectory.js`](src/lib/chmsuDirectory.js)):**
  - **Students** select cascading **College / Department → Program** strictly from verified campus offerings.
  - **Faculty, Staff, and RMO** select cascading **Office Category → Office** strictly from verified campus offices.
- **Pending Account Lifecycle:** Newly registered accounts display an amber **`Pending`** badge (not `Deactivated`) in Admin user tables until reviewed. Admins can **Approve**, **Return for Correction** (flagging specific fields with remarks that route the applicant back to `/register/complete`), or **Reject**.

### 2. Two-Stage RMO Document Workflow & Single-Receive Custody
- **Stage 1 — Faculty / Staff Intake (`Pending RMO Verification`):**
  - Faculty and Staff submit intake requests with locked Sender Name/Office, cascading Destination Campus/Office, eligible recipient (self-assignment blocked), and optional attachment (≤ 15 MB).
  - Submissions enter **`pending_rmo_verification`** held at the origin campus's `Records Management Office` (`due_at = null`, no SLA countdown, QR slip inactive, and **zero premature notifications** to the requested recipient).
  - Authors track their unverified and returned submissions under **`My Documents → Pending Verification`**; Campus RMO manages incoming submissions in the standalone **`Pending Verification`** sidebar view (`/[campus]/rmo?tab=pending_verification`).
- **Stage 2 — RMO Verification, SLA Assignment & Dispatch:**
  - RMO inspects the attachment via a 5-minute signed URL, optionally adjusts destination/recipient, sets the official **SLA Target** (`1–90` days), and clicks **`Verify & Dispatch`** (transitions to active routing, starts SLA timer, opens printable `QrSlipModal`, and notifies both the assigned recipient and original author) — or clicks **`Return to Sender`** with required remarks so the author can **Edit & Resubmit**.
- **Stage 3 — Database-Enforced Single-Receive Custody & RMO Finalization:**
  - Each office clicks **`Receive Document`** once per handoff (duplicate receives are blocked by PostgreSQL trigger `enforce_single_receive_custody_flow`), unlocking **`Forward`** (including a quick *"Route Signed Copy to Campus RMO"* helper) and **`Return`** (remarks required).
  - **`Mark as Processed`** is strictly restricted to active **`rmo`** users in both UI and PostgreSQL triggers, permanently locking the record and automatically dispatching a real-time **ready-for-pickup** notification to the original author.

### 3. Real-Time Synchronization
- Powered by the reusable [`useSupabaseRealtime`](src/hooks/useSupabaseRealtime.js) hook (`postgres_changes` + 300 ms debouncing + automatic tab-focus/visibility re-sync) backed by [`supabase/enable_realtime_publication.sql`](supabase/enable_realtime_publication.sql) (`REPLICA IDENTITY FULL` on `notifications`, `documents`, `document_routes`, `announcements`, `profiles`, `audit_logs`, and `system_settings`).
- Live updates work without page reloads across `LiveNotificationBell` (with `rounded-lg` corner toast alerts), `MyDocumentsClient`, `RmoPendingVerificationPanel`, `AnnouncementsAvailabilityPanel`, `StudentPortalClient`, `KioskDisplay`, `ManagementPortalClient`, `SuperadminPortalClient`, `CampusAdminPortalClient`, and `PendingApprovalClient`.

### 4. Security, Profile & Audit Reporting
- **My Profile:** Circular profile avatar upload/replace/remove (`avatars` storage bucket with live sidebar sync) and in-portal password change verified by native Supabase **6-Digit Reauthentication OTP**.
- **Universal Auth & Audit Logging:** Sign-in and sign-out events are recorded across all 7 roles. System Admin **Reports** cleanly isolates **System Logs** (4 columns, zero document logs) from **Document Logs** (3 columns); Campus Admin **Campus Reports** strictly scopes to non-document, non-superadmin events from the admin's assigned campus.
- **RA 10173 Privacy & RLS:** Private document files and school ID photos load exclusively via time-limited signed URLs; `/api/documents/lookup` strictly denies `student` accounts (`403`) and indicates inactive QR slips for unverified documents.

---

## Project Structure

```text
smartcampus-chmsu/
├── docs/                                # Generated process guides & teammate QA checklists (MD + PDF)
│   ├── SmartCampus_CHMSU_System_Process_Guide.pdf
│   ├── SmartCampus_CHMSU_Teammate_QA_Guide.pdf
│   └── TEAMMATE_SYSTEM_CHECK_GUIDE.md
├── public/                              # Static assets (CHMSU seal, campus imagery)
├── scripts/                             # Utility & PDF generation scripts
│   ├── generate_process_guide_pdf.mjs
│   ├── generate_teammate_qa_pdf.mjs
│   └── seed-management-accounts.mjs
├── src/
│   ├── app/                             # Next.js App Router pages & API route handlers
│   │   ├── [campus]/                    # Campus-scoped portals (admin, faculty, kiosk, office, rmo, student)
│   │   ├── api/                         # Auth (forgot-password, login-id) & QR document lookup endpoints
│   │   ├── auth/callback/               # Supabase OAuth / email callback handler
│   │   ├── campus-admin/                # Campus Admin login entry
│   │   ├── login/[campus]/              # Campus login portal
│   │   ├── maintenance/                 # Platform maintenance page
│   │   ├── management/                  # Institutional Management read-only portal
│   │   ├── pending-approval/            # Real-time registration verification wait screen
│   │   ├── register/                    # 3-step registration & /register/complete
│   │   ├── superadmin/                  # System Admin dashboard & governance portal
│   │   └── sys-admin/                   # System Admin login entry
│   ├── components/                      # Portal clients, modals, sidebar, QR scanner/slip, notification bell
│   ├── hooks/
│   │   ├── useSupabaseRealtime.js       # Reusable debounced Supabase Realtime + focus re-sync hook
│   │   └── useUnreadAnnouncements.js    # Per-user unread announcement badge tracker
│   └── lib/
│       ├── announcementAttachments.js   # Signed URL & upload helpers for announcement files
│       ├── auditLogFormat.js            # Human-readable audit log formatter
│       ├── avatarSync.js                # Live cross-component profile avatar sync
│       ├── chmsuDirectory.js            # Verified 4-campus Colleges/Programs & Office Categories/Offices
│       ├── constants.js                 # Campuses, 7 roles, RBAC matrix, SLA presets, status metadata
│       └── supabase/                    # Browser client, server client, and session middleware helpers
└── supabase/                            # Base schema, seeds, and idempotent SQL migrations
    ├── schema.sql
    ├── seed.sql
    ├── rmo_verification_finalization_workflow.sql
    ├── fix_rmo_verification_routing_notifications.sql
    ├── fix_documents_insert_rls.sql
    └── enable_realtime_publication.sql
```

---

## Local Setup & Teammate Sync Guide

### Prerequisites
- **Node.js** `20+` and **npm** `10+`
- Access to the shared **Supabase Cloud** project credentials

### 1. Configure Environment Variables
Create a `.env.local` file in the repository root with the shared Supabase Cloud keys (never commit `.env.local` to Git):

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
# Optional: required only when running local admin seeding scripts (e.g., scripts/seed-management-accounts.mjs)
SUPABASE_SERVICE_ROLE_KEY=
```

> **Shared Supabase Cloud Note:** SQL migrations in `supabase/` are applied centrally to the shared Supabase Cloud database. Teammates pulling updates from `main` do **not** need to re-run already-applied SQL migrations locally.

### 2. Install & Run

```bash
# Install dependencies
npm install

# Start local development server (http://localhost:3000)
npm run dev

# Run ESLint verification
npm run lint

# Run production build check
npm run build
```

### 3. Windows Git Pull Tip (OneDrive / VS Code File Locks)
If you work inside a OneDrive-synced folder on Windows and encounter `.git/objects/pack` lock errors during `git pull`, disable automatic background Git GC for this repository:

```bash
git config gc.auto 0
git config maintenance.auto false
```

---

## Documentation & QA References

- **[Teammate System Verification & QA Checklist (Markdown)](docs/TEAMMATE_SYSTEM_CHECK_GUIDE.md)** — Interactive `- [ ]` checklist for VS Code and GitHub covering setup, all 7 roles, end-to-end RMO workflow, security negative tests, and UI standards.
- **[Teammate QA Verification Guide (Printable PDF)](docs/SmartCampus_CHMSU_Teammate_QA_Guide.pdf)** — CHMSU-branded A4 PDF edition of the QA checklist.
- **[Complete System Process Guide (PDF)](docs/SmartCampus_CHMSU_System_Process_Guide.pdf)** — Full operational workflow and role reference handbook.
