# SmartCampus CHMSU — Teammate System Verification & QA Checklist Guide

> **Ground-Truth Codebase Edition** · Verified against commit `4bfa8c7` (`main`)  
> **Scope:** All 4 CHMSU Campuses (`talisay`, `alijis`, `binalbagan`, `fortune-towne`), 7 User Roles, Public Kiosk, and Supabase Cloud Backend.

Use this interactive checklist (`- [ ]`) directly in VS Code or GitHub to verify every feature, role boundary, and UI/UX standard after pulling the latest updates.

---

## Quick Reference: Campuses, Roles & Entry Routes

| Campus | Code | URL Slug |
| :--- | :---: | :--- |
| CHMSU Talisay (Main) | `TAL` | `talisay` |
| CHMSU Alijis | `ALJ` | `alijis` |
| CHMSU Binalbagan | `BIN` | `binalbagan` |
| CHMSU Fortune Towne | `FTW` | `fortune-towne` |

| Role (`profiles.role`) | Display Label | Login Entry | Default Portal Route |
| :--- | :--- | :--- | :--- |
| `superadmin` | Superadmin | `/sys-admin` | `/superadmin` |
| `campus_admin` | Campus Admin | `/campus-admin` | `/[campus]/admin` |
| `management` | Institutional Management | `/login/[campus]` | `/management` |
| `rmo` | Records Management Officer | `/login/[campus]` | `/[campus]/rmo` |
| `faculty` | Faculty | `/login/[campus]` | `/[campus]/faculty` |
| `staff` | Staff | `/login/[campus]` | `/[campus]/office` or `/[campus]/faculty` |
| `student` | Student | `/login/[campus]` | `/[campus]/student` |
| *(Public / Logged Out)* | Public Campus Kiosk | *(No login required)* | `/[campus]/kiosk` |

---

## Section 1: Pre-Flight Local Setup Check (5-Minute Sanity Check)

Complete these checks before starting functional testing:

- [ ] **Sync Git with `main`** → Run `git pull origin main` and `git log -1 --oneline` → Confirm your local `HEAD` matches the latest `main` commit (`4bfa8c7` or newer).
- [ ] **Verify `.env.local` Configuration** → Confirm `.env.local` exists in the project root with the shared Supabase Cloud values (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`).
  > **Note:** Do **not** re-run SQL migrations in `supabase/` that have already been applied to the shared Supabase Cloud database unless explicitly instructed after a brand-new migration is added.
- [ ] **Install Dependencies** → Run `npm install` → Completes with zero fatal dependency errors.
- [ ] **Run ESLint Check** → Run `npm run lint` → Exits with code `0` (zero errors, zero warnings).
- [ ] **Run Production Build Check** → Run `npm run build` → Next.js compiles cleanly with zero TypeScript or bundler errors.
- [ ] **Start Local Dev Server** → Run `npm run dev` → Server listens on `http://localhost:3000`.
- [ ] **Browser Console Sanity Check** → Open `http://localhost:3000` in Chrome/Edge with DevTools (`F12` → Console) open → Confirm zero uncaught runtime errors, zero hydration mismatches, and zero failed asset loads.

---

## Section 2: Role-by-Role Functional Test Checklists

Format: **Action to Perform → Exact Expected Result**

### 2.1 Registration, ID Upload & Verification Flow (`/register`, `/register/complete`, `/pending-approval`)

- [ ] **Student Registration (Cascading College → Program)** → Open `/register`, select any campus (e.g., `talisay`), verify email OTP, and on `/register/complete` select **Student** → Confirm **College / Department** and **Program** cascading dropdowns show only verified programs for that campus.
- [ ] **Removed Legacy Fields Check** → On `/register/complete` across all 4 self-register roles (`Student`, `Faculty`, `Staff`, `Records Management Officer`) → Confirm the old **Job Title** dropdown and **"Do you have a class to teach?" (Yes/No)** radio controls are completely absent.
- [ ] **School ID Upload (Student)** → Upload valid **Front of School ID** and **Back of School ID** images (JPG/PNG/WebP, ≤ 5 MB) and submit → Redirects to `/pending-approval` showing pending verification status.
- [ ] **Faculty / Staff / RMO Registration (Cascading Office Category → Office)** → Register a new `faculty`, `staff`, or `rmo` account on `/register/complete` → Confirm the form displays **Office Category** → **Office** cascading dropdowns (no College/Department dropdown), and uploads Front & Back School IDs cleanly.
- [ ] **Pending Account Status Badge** → Sign in as System Admin (`/superadmin` → **Platform Users**) or Campus Admin (`/[campus]/admin` → **Campus Users**) → Confirm newly registered users display an amber **`Pending`** (`rounded-md`) status badge — **NOT** `Deactivated`.
- [ ] **Return for Correction Flow** → In **Pending Registrations** (or **Campus Registrations**), click **Review**, select **Return for Correction**, flag one or more fields with remarks, and submit → Have the applicant sign in → `/pending-approval` automatically redirects them to `/register/complete` displaying the flagged remarks; editing and resubmitting returns the registration to pending review.
- [ ] **Approve Registration Flow** → Admin clicks **Approve** in the registration review modal → User's `approval_status` becomes `approved`, `is_active` becomes `true`, status updates to **`Active`**, and signing in routes them directly to their role's default portal.

---

### 2.2 Authentication, Profile & Security (`My Profile` across all roles)

- [ ] **Login & Logout Audit Trail** → Sign in and sign out across portals → Open System Admin **Reports → System Logs** (or Campus Admin **Campus Reports** for non-superadmin campus users) → Confirm readable **`Signed In`** and **`Signed Out`** entries appear with actor name, email, and timestamp.
- [ ] **Upload Circular Profile Avatar** → Open **My Profile** in any portal, click the circular avatar upload trigger, and choose a JPG/PNG/WebP image (≤ 5 MB) → Avatar uploads to Supabase `avatars` storage, updates live in both **My Profile** and the sidebar profile badge, and persists after page refresh.
- [ ] **Replace & Remove Profile Avatar** → Upload a second image to replace the current avatar, then click **`Remove photo`** → Old file is cleaned up, avatar reverts cleanly to initials, and sidebar updates immediately.
- [ ] **Password Change via 6-Digit Reauthentication OTP** → In **My Profile**, click the password-change trigger (`Verify OTP & Change Password`), check email for the native Supabase **6-Digit OTP Code**, enter the code + new password, and submit → Password updates securely; 60-second resend cooldown works as expected.

---

### 2.3 System Admin Portal (`/sys-admin` → `/superadmin`)

- [ ] **Sidebar Navigation Check** → Sign in at `/sys-admin` → Confirm sidebar contains: `Dashboard`, `Platform Users`, `Pending Registrations`, `Announcements`, `System Maintenance`, and `Reports` (with **zero** document management/intake tabs).
- [ ] **Dashboard Cleanliness** → On **Dashboard** → Confirm there is **no `Export CSV` button** and **no `System Status` card**.
- [ ] **Interactive Dashboard KPIs & Charts** → Click each of the **5 KPI cards** (`Total Users`, `Active Accounts`, `Pending Registrations`, `Inactive Accounts`, `Announcements`), click slices/items on the **Campus User Distribution** donut chart + 2×2 legend, click bars on **Accounts by Role**, and inspect the **4 Campus Overview cards** → Each interactive element navigates/filters accurately, and each Campus Overview card cleanly shows `CHMSU [Campus]`.
- [ ] **Platform Users Filters & View Details Modal** → Open **Platform Users**, test status filters (`Active`, `Pending`, `Deactivated`), then click **View Details** on an approved or pending user → Confirm **User Details** modal renders the user's **Profile Picture** and clickable **Front & Back School ID** photos via signed URLs.
- [ ] **Pending Registrations Plain-Text Role** → Open **Pending Registrations** → Confirm the **`REQUESTED ROLE`** column renders strictly left-aligned plain text (zero oval/pill/badge background or border).
- [ ] **Announcements Composer & Categories** → Open **Announcements** → Confirm **Publish New Announcement** form is collapsed by default behind **`+ New Announcement`**, existing **Published Announcements** are immediately visible, attaching an optional file (≤ 15 MB) works, and the deprecated **`Calendar`** category is absent (only `General`, `Academic`, `Emergency`, `Event`).
- [ ] **Reports Log Isolation** → Open **Reports**:
  - **System Logs** tab → Confirm strictly **4 columns** (`Timestamp`, `Actor / User` with email, plain-text `Log Category`, and human-readable `Action Performed`), **zero document logs**, and **zero `[object Object]`** or raw JSON strings.
  - **Document Logs** tab → Confirm **3 columns** showing document audit events cleanly isolated from System Logs.

---

### 2.4 Campus Admin Portal (`/campus-admin` → `/[campus]/admin`)

- [ ] **Strict 5-Tab Sidebar** → Sign in at `/campus-admin` → Confirm sidebar has strictly **5 tabs**: `Dashboard`, `Campus Users`, `Campus Registrations`, `Campus Announcements`, and `Campus Reports` — with **zero document intake, routing, or tracking features**.
- [ ] **Campus Users → View Details** → Open **Campus Users**, verify only users from the admin's assigned campus appear, and click **View Details** → Confirm **Profile Picture** and clickable **Front & Back School ID** photos load cleanly for both active and pending campus users.
- [ ] **Campus Registrations Plain-Text Role** → Open **Campus Registrations** → Confirm **`REQUESTED ROLE`** renders left-aligned plain text with no badge/oval styling.
- [ ] **Strict Campus Reports Isolation** → Open **Campus Reports** → Confirm logs belong **strictly to the admin's assigned campus** — verify that `superadmin` actions, other Campus Admins' actions, and all document/SLA logs are completely excluded.

---

### 2.5 End-to-End Document Workflow (Faculty / Staff ↔ RMO ↔ Institutional Management)

- [ ] **Stage 1 — Faculty / Staff Intake (`/[campus]/faculty`)** → Sign in as `faculty` or `staff` → Open **Send / Register Document** → Verify:
  - Sender Name & Sender Office are locked to the user's profile.
  - Destination Campus & Destination Office cascade from the verified CHMSU directory.
  - Eligible Recipient dropdown excludes the sender (self-assignment is blocked).
  - Optional file upload accepts valid files up to **15 MB**.
  - **SLA Target selector is hidden**, info banner explains RMO verification, submitting sets status to **`Pending RMO Verification`** (`due_at = null`, no SLA timer, no `QrSlipModal` popup), and confirmation banner appears.
- [ ] **Stage 2 — RMO Return & Sender Resubmit (`/[campus]/rmo` ↔ `/[campus]/faculty`)** → Sign in as campus `rmo` → Open **Pending Verification** (verify live badge count matches queue) → Open the submitted document → Click **Return to Sender**, enter required remarks, and confirm → Switch back to the submitting Faculty/Staff (**My Documents → Sent by Me**) → Confirm red **`Returned by RMO`** badge with RMO remarks and **QR Slip** hidden → Click **Edit & Resubmit**, update details/attachment, and resubmit → Confirm document returns to RMO's **Pending Verification** queue.
- [ ] **Stage 3 — RMO Verify & Dispatch (`/[campus]/rmo`)** → RMO opens the resubmitted document in **Pending Verification** → Click attachment download (5-minute signed URL works) → Optionally adjust Destination Campus/Office/Recipient → Set official **SLA Target** (`1, 2, 3, 5 Days` preset or custom `1–90` days) → Click **Verify & Dispatch** → Confirm status transitions to **`Registered`**, SLA countdown starts, and **`QrSlipModal`** opens immediately with an active printable QR slip.
- [ ] **Stage 4 — Single-Receive Custody & Forward (`/[campus]/faculty` or `/[campus]/office`)** → Sign in as the receiving `faculty` or `staff` user → Open **My Documents** → Click **Receive Document** once (confirm status becomes **`Received`** and button cannot be triggered a second time on the same handoff) → Confirm ONLY **Forward** and **Return** custody actions appear (**`Mark as Processed`** is completely hidden/blocked for Faculty & Staff) → Use Forward (or the quick **"Route Signed Copy to Campus RMO"** helper) to route the signed document back to the Campus RMO.
- [ ] **Stage 5 — RMO Finalization & Pickup Lock (`/[campus]/rmo`)** → Sign in as Campus `rmo` → Receive the returned document once → Click **`Mark as Processed`** → Confirm:
  - Document status locks permanently as **`Completed / Released`** (no further edits, forwards, or returns allowed).
  - Original Faculty/Staff submitter receives a real-time **ready-for-pickup** notification in `LiveNotificationBell`.
- [ ] **Stage 6 — Institutional Management Oversight (`/management`)** → Sign in as `management` → Confirm all **6 tabs** (`Overview & Delay Alerts`, `Document Alerts`, `QR Document Tracker`, `Bottlenecks & Reports`, `Document Logs`, `My Profile`) are strictly **read-only** and scoped to the manager's assigned campus:
  - Unverified `pending_rmo_verification` and `returned_by_rmo` documents are excluded from active routing and overdue SLA metrics.
  - Looking up an unverified tracking code in **QR Document Tracker** displays **`Pending RMO Verification (QR Slip Inactive)`** (or **`Returned by RMO (QR Slip Inactive)`**) with **zero overdue warnings**.
  - Clicking **`Run SLA Delay Check`** executes cleanly without error.

---

### 2.6 Faculty Live Availability, Student Portal & Public Kiosk

- [ ] **Faculty Live Availability Control (`faculty` role)** → Sign in as `faculty` (`/[campus]/faculty`) → Open **Announcements & Availability** → Confirm **Live Availability Control** (`Available`, `In Class`, `In Meeting`, `On Leave`, `Offline` + note) is visible and updates sync live via Supabase Realtime.
- [ ] **Non-Faculty Availability Restriction (`staff` & `rmo` roles)** → Sign in as `staff` (`/[campus]/faculty` or `/[campus]/office`) and as `rmo` (`/[campus]/rmo`) → Confirm **Live Availability Control** is completely hidden and neither role appears in **Instructor Locator** or the Public Kiosk.
- [ ] **Student Portal (`/[campus]/student`)** → Sign in as `student` → Verify:
  - Sidebar contains **Announcements** and **Instructor Locator** (plus **My Profile** via profile badge / mobile nav).
  - **Announcements** displays active campus/university announcements with downloadable attachments.
  - **Instructor Locator** lists strictly active `faculty` members for that campus with live availability statuses.
  - Students have **zero** document tracking UI and cannot query `/api/documents/lookup` (returns HTTP `403`).
- [ ] **Public Campus Kiosk (`/[campus]/kiosk` — Logged Out)** → Open `http://localhost:3000/talisay/kiosk` (and test `alijis`, `binalbagan`, `fortune-towne`) in an **Incognito / Private** window → Confirm public/kiosk-enabled announcements, live clock, and live Faculty availability display with **zero** private student data, emails, or document records exposed.

---

## Section 3: Negative & Security Edge-Case Checks (What MUST Be Blocked)

Every test below **must fail safely** (redirect, hide control, or return an authorization error):

| # | Security / Negative Test | Expected Blocked Behavior | Pass? |
| :-: | :--- | :--- | :-: |
| 1 | **Cross-Campus URL Tampering:** Talisay `campus_admin` visits `/alijis/admin` (or Talisay `rmo` visits `/alijis/rmo`). | Server guard redirects back to user's own campus with `?error=campus_restricted`. | [ ] |
| 2 | **Admin/Management Route Escalation:** `faculty`, `staff`, or `student` visits `/superadmin` or `/management`. | Redirects immediately to user's default portal with `?error=unauthorized`. | [ ] |
| 3 | **Non-RMO Finalization Attempt:** `faculty` or `staff` attempts to mark a document as `completed` (`Mark as Processed`). | Button is hidden in UI **and** PostgreSQL trigger `enforce_single_receive_custody_flow` rejects any direct RPC/insert attempt. | [ ] |
| 4 | **Self-Assignment on Document Intake/Forward:** Sender attempts to select themselves as recipient. | Sender is excluded from `get_eligible_document_recipients` and blocked by DB validation. | [ ] |
| 5 | **Duplicate Receive Click:** Holder clicks **Receive Document** twice on the same handoff. | Action locks after first receive; DB trigger blocks duplicate `received` transitions on the same custody step. | [ ] |
| 6 | **Custody Action on Unverified Document:** Any user attempts to receive, forward, or process a `pending_rmo_verification` or `returned_by_rmo` document. | Blocked in UI and rejected by PostgreSQL trigger until RMO executes `verify_and_dispatch_document`. | [ ] |
| 7 | **Student Calling Document Lookup API:** Logged-in `student` sends `POST /api/documents/lookup` with a valid tracking code. | API returns HTTP `403` (`"Invalid document. You are not authorized to scan or view this document."`). | [ ] |
| 8 | **Public Kiosk Data Privacy (RA 10173):** Unauthenticated user inspects `/[campus]/kiosk` DOM & Network responses. | Only `is_public = true` active announcements and `public_faculty_availability` rows are returned; zero private documents, IDs, or student PII leak. | [ ] |

---

## Section 4: Global UI/UX Standards Audit

Verify these visual standards across every portal you visit:

- [ ] **Zero Oval/Pill Badges (`rounded-full`) on Text/Buttons** → Confirm no role labels, status badges, category tags, or buttons use `rounded-full` oval styling. (`rounded-full` is allowed **ONLY** on circular profile avatars, the CHMSU circular seal, and tiny 10px chart legend / timeline indicator dots.)
- [ ] **Standardized Sidebar Branding & Toggle** → Confirm every portal sidebar displays **`SmartCampus CHMSU`** as the brand title and a **rounded-square bordered outline** (`rounded-lg border border-white/25`) around the 3-line (`Menu`) sidebar collapse toggle.
- [ ] **Table Alignment & Plain-Text Formatting** → Confirm table column headers are left-aligned to match cell text, roles (`REQUESTED ROLE`, `ROLE`) and log categories render as clean plain text, and **zero `[object Object]`**, `undefined`, or raw JSON strings appear anywhere.
- [ ] **Responsive Layout Check** → Resize browser to mobile width (~390px) and desktop width (≥1280px) → Confirm no horizontal overflow, readable tables/cards, and working mobile sidebar drawer.

---

## Section 5: Issue Reporting Template for Teammate

If any checklist item fails, copy and paste this template in team chat or GitHub Issues so it can be reproduced and fixed immediately:

```markdown
### Bug Report — SmartCampus CHMSU QA
- **Role / Account Used:** (e.g., Faculty — Talisay / email)
- **URL / Tab:** (e.g., `/talisay/faculty` → `My Documents`)
- **Checklist Item Failed:** (e.g., Section 2.5 — Stage 2 Return & Resubmit)
- **Steps to Reproduce:**
  1. 
  2. 
  3. 
- **Expected Result:** 
- **Actual Result:** 
- **Console / Network Error Screenshot or Log:** (Attach screenshot or paste exact error message)
```
