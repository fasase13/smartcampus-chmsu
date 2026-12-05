# SmartCampus CHMSU

**Multi-Campus Interactive Information Kiosk, Student Portal, and QR-Based Document Tracking System** for **Carlos Hilado Memorial State University (CHMSU)**.

SmartCampus CHMSU unifies operations across all **4 CHMSU campuses** — **Talisay (Main)** (`talisay`), **Alijis** (`alijis`), **Binalbagan** (`binalbagan`), and **Fortune Towne** (`fortune-towne`) — with tiered Records Management Office (RMO) verification, QR-based document tracking, real-time announcements, exclusive faculty live availability, and touch-friendly public lobby kiosks.

---

## Tech Stack & UI Standards

- **Frontend:** Next.js `16.4.6` (App Router, React `19.3`, JavaScript), Tailwind CSS `4`, `lucide-react`, `qrcode.react`, `@yudiel/react-qr-scanner`
- **Backend:** Supabase Cloud (`@supabase/supabase-js`, `@supabase/ssr`) — PostgreSQL, Auth (Email/OTP, Password, Google OAuth), Realtime (`postgres_changes`), Private Storage Buckets (`document-files`, `id-verifications`, `avatars`), Row-Level Security (RLS), RPCs & Triggers
- **Design System:** CHMSU Forest Green (`#143D29`) unified collapsible sidebar (`SmartCampus CHMSU`), crisp rectangular (`rounded-md` / `rounded-lg`) UI controls with **zero oval/pill (`rounded-full`) text badges**, mobile-responsive portals, full-screen `F11` kiosk mode, and live zero-refresh synchronization via [`useSupabaseRealtime`](src/hooks/useSupabaseRealtime.js)

---

## Active User Roles, Routes & Navigation

SmartCampus CHMSU operates with **6 active user roles** plus the **Public Campus Kiosk**:

| Role (`profiles.role`) | Display Label | Login URL | Portal Route | Campus Scope | Navigation Modules |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `superadmin` | System Admin | `/sys-admin` | `/superadmin` | All 4 Campuses | `Dashboard`, `Platform Users`, `Registrations`, `Announcements` (University-Wide + All Campuses), `System Settings`, `Records` (`User Records` & `Document Records`), `Reports` (`System Logs` & `Document Logs`) |
| `campus_admin` | Campus Admin | `/campus-admin` | `/[campus]/admin` | Assigned Campus | `Dashboard`, `Platform Users`, `Registrations`, `Announcements` (University-Wide + Campus), `Records` (Campus `User Records` & `Document Records`), `Reports` (Campus `System Logs` & `Document Logs`) |
| `rmo` | Records Management Officer (**Two Tiers**) | `/` | `/[campus]/rmo` | **Central RMO** (Talisay Main: all 4 campuses + all cross-campus transactions) vs. **Campus RMO** (Alijis, Fortune Towne, Binalbagan: same-campus only) | `Dashboard`, `Document Verification`, `My Documents` (integrated `+ Register Document`), `Track Document` (`Document Alerts` & `QR Document Tracker`), `Announcements` (University-Wide + Campus), `Records`, `Reports` (`Bottleneck Reports` & `Document Logs`) |
| `faculty` | Faculty | `/` | `/[campus]/faculty` | Assigned Campus | `Dashboard`, `My Documents` (integrated `+ Register Document`), `Announcements` (University-Wide + Campus), `Availability Status` (exclusive Live Availability Control), `Records` (Processed Records) |
| `staff` | Administrative Staff | `/` | `/[campus]/staff` | Assigned Campus | `Dashboard`, `My Documents` (integrated `+ Register Document`), `Announcements` (University-Wide + Campus), `Records` (Processed Records) |
| `student` | Student | `/` | `/[campus]/student` | Assigned Campus | `Announcements` (University-Wide + Campus), `Instructors` (live Faculty Availability) |
| *(Public Viewer)* | Public Campus Kiosk | *(No Login)* | `/[campus]/kiosk` | Selected Campus | `Announcements`, `University Calendar & Events`, `Instructor Availability` |

> **Campus Slugs:** Replace `[campus]` with `talisay`, `alijis`, `binalbagan`, or `fortune-towne`.  
> **Profile Access:** Every authenticated portal includes **My Profile** (accessible from the sidebar profile card and top-right account menu) with circular avatar management and native Supabase 6-digit OTP password reset.

---

## Core Workflows

### 1. Tiered RMO Verification & Cross-Campus Routing
- Every operational user profile (`profiles.campus_id`) and document (`documents.campus_id`, `origin_campus_id`, `destination_campus_id`, `is_cross_campus`) is tagged with its owning campus.
- **Same-Campus Transactions (`origin_campus_id = destination_campus_id`):** Routed to the origin campus's **Campus RMO** (or **Central RMO** for Talisay-to-Talisay submissions).
- **Cross-Campus Transactions (`origin_campus_id <> destination_campus_id`):** Automatically routed to, verified by, and monitored by **Central RMO (Talisay Main)**.
- **Pre-Verification Holding State:** Faculty and Staff submissions enter `Pending RMO Verification` (visible to the author under `My Documents → Pending Verification` and to authorized RMO under `Document Verification`) with no SLA countdown, inactive QR slip, and **zero premature notifications** to requested recipients until RMO reviews attachments, sets the official SLA Target (`1–90` days), and clicks **`Verify & Dispatch`** (activating the SLA timer, opening `QrSlipModal`, and notifying the recipient and author) — or **`Return to Sender`** with remarks for correction and resubmission.

### 2. Single-Receive Custody & Sender Closing
- **Single-Receive Handoff:** Each receiving office clicks **`Receive Document`** once per handoff (enforced by PostgreSQL trigger `enforce_single_receive_custody_flow`), unlocking **`Forward`** (including a quick *"Forward Signed Document Back to Original Sender"* helper) and **`Return`** (remarks required). Non-originator receiving offices cannot prematurely close someone else's document.
- **Sender-Controlled Completion:** Once the receiving office signs and forwards the document back to the original sender, the original sender clicks **`Receive Document`** → **`Completed`** to permanently close and lock the transaction (logging `document.completed_by_sender` and notifying RMO).

### 3. Real-Time Synchronization & Security
- **Live Supabase Realtime:** Powered by [`useSupabaseRealtime`](src/hooks/useSupabaseRealtime.js) (`postgres_changes` + `300ms` debouncing + automatic tab-focus/visibility re-sync) backed by [`supabase/enable_realtime_publication.sql`](supabase/enable_realtime_publication.sql) (`REPLICA IDENTITY FULL`) across notification bells (`LiveNotificationBell`), document queues, verification queues, records repositories, announcements, faculty availability, registrations, and audit logs.
- **Registration & Identity Verification:** 3-step self-registration (`/register` → `/register/complete` → `/pending-approval`) using the verified 4-campus CHMSU directory ([`src/lib/chmsuDirectory.js`](src/lib/chmsuDirectory.js) — Colleges/Programs for Students; Office Categories/Offices for Faculty, Staff, and RMO) with mandatory Front & Back School ID upload (`id-verifications` private bucket) and Admin Approve / Return-for-Correction / Reject workflow.
- **Security & RLS:** Strict PostgreSQL RLS enforces campus isolation, tiered Central RMO vs. Campus RMO visibility, University-Wide (`campus_id IS NULL`) + campus announcement reads across all roles and public kiosks, and native 6-digit Reauthentication OTP password changes in **My Profile**.

---

## Project Structure

```text
smartcampus-chmsu/
├── public/                              # Static assets (CHMSU seal, campus imagery)
├── scripts/                             # Utility & PDF documentation scripts
│   ├── generate_process_guide_pdf.mjs
│   ├── generate_teammate_qa_pdf.mjs
│   └── seed-management-accounts.mjs
├── src/
│   ├── app/                             # Next.js App Router pages & API route handlers
│   │   ├── [campus]/                    # Campus portals: admin, faculty, staff, rmo, student, kiosk
│   │   ├── api/                         # Auth (forgot-password, login-id) & QR document lookup
│   │   ├── auth/callback/               # Supabase OAuth / email callback handler
│   │   ├── campus-admin/                # Campus Admin login entry
│   │   ├── login/[campus]/              # Campus login portal
│   │   ├── maintenance/                 # Platform maintenance page
│   │   ├── pending-approval/            # Real-time registration verification wait screen
│   │   ├── register/                    # 3-step registration & /register/complete
│   │   ├── superadmin/                  # System Admin dashboard & governance portal
│   │   └── sys-admin/                   # System Admin login entry
│   ├── components/                      # Portal clients, oversight/records panels, modals, sidebar, kiosk
│   ├── hooks/
│   │   ├── useSupabaseRealtime.js       # Reusable debounced Supabase Realtime + focus re-sync hook
│   │   └── useUnreadAnnouncements.js    # Per-user unread announcement badge tracker
│   └── lib/
│       ├── announcementAttachments.js   # Signed URL & upload helpers for announcement files
│       ├── auditLogFormat.js            # Human-readable audit log formatter
│       ├── avatarSync.js                # Live cross-component profile avatar sync
│       ├── chmsuDirectory.js            # Verified 4-campus Colleges/Programs & Office Categories/Offices
│       ├── constants.js                 # Campuses, 6 active roles, RMO tiers, RBAC matrix, SLA presets
│       └── supabase/                    # Browser client, server client, and session middleware
└── supabase/                            # Base schema, seeds, and idempotent SQL migrations
    ├── schema.sql
    ├── seed.sql
    ├── rmo_verification_finalization_workflow.sql
    ├── fix_rmo_verification_routing_notifications.sql
    ├── fix_documents_insert_rls.sql
    ├── enable_realtime_publication.sql
    ├── merge_management_into_rmo_tiered_workflow.sql
    └── update_portal_records_announcements_rls.sql
```

---

## Local Setup

### Prerequisites
- **Node.js** `20+` and **npm** `10+`
- Access to the shared **Supabase Cloud** project credentials

### 1. Environment Variables (`.env.local`)
Create a `.env.local` file in the repository root with the required variable names (never commit `.env.local` or real keys):

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
# Optional: required only when running local admin seeding scripts
SUPABASE_SERVICE_ROLE_KEY=
```

> **Shared Supabase Cloud Note:** SQL migrations in `supabase/` are applied centrally to the shared Supabase Cloud database. Teammates pulling updates from `main` do not need to re-run already-applied migrations locally.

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
