# SmartCampus CHMSU — Teammate System Verification Guide & QA Checklist

> **Platform:** SmartCampus CHMSU — Multi-Campus Interactive Information Kiosk, Student Portal & QR-Based Document Tracking System  
> **University:** Carlos Hilado Memorial State University (**Talisay (Main)**, **Alijis**, **Binalbagan**, **Fortune Towne**)  
> **Codebase Baseline:** Branch `main` (`93fc58f`) &bull; Next.js 16 (App Router) + Supabase Cloud + Tailwind CSS  
> **Printable Edition:** `docs/SmartCampus_CHMSU_Teammate_QA_Guide.pdf`

---

## 1. Quick Start & Testing Environment Setup

### 1.1 Pre-Flight Commands
Run these commands in PowerShell from the repository root before starting QA:

```powershell
git pull origin main
npm install
npm run dev
```

If you encounter stale Turbopack/Next.js build artifacts after pulling major route or component changes, clear `.next` and restart:

```powershell
Remove-Item -Recurse -Force .next
npm run dev
```

- [ ] **Git Sync:** `git log -1 --oneline` matches `93fc58f` (or newer) on `main`.
- [ ] **Environment Config:** Local `.env.local` is configured with `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` pointing to the shared Supabase project *(never commit or share secret keys or real account passwords)*.
- [ ] **Dev Server Health:** `http://localhost:3000` loads cleanly with zero uncaught console errors or React hydration warnings.

### 1.2 Recommended Multi-Window Testing Setup (Supabase Realtime)
To verify live **Supabase Realtime** (`useSupabaseRealtime`) updates without manual refreshes:
- **Window A (Normal Browser):** Sign in as **Sender / Faculty / Staff** (e.g., Fortune Towne Staff) or **Campus / System Admin**.
- **Window B (Incognito / Second Browser Profile):** Sign in as **RMO** (Campus RMO or Central RMO), **Receiving Faculty/Staff**, or open **Student Portal** / **Public Campus Kiosk** (`/[campus]/kiosk`).

### 1.3 Active Roles, Entry URLs & Campus Scope

| Role (`profiles.role`) | Tier / Label | Login Entry | Portal Route | Campus Scope |
| :--- | :--- | :--- | :--- | :--- |
| `superadmin` | System Admin | `/sys-admin` | `/superadmin` | All 4 Campuses (University-Wide) |
| `campus_admin` | Campus Admin | `/campus-admin` | `/[campus]/admin` | Assigned Campus Only |
| `rmo` (`rmo_scope = 'central'`) | Central RMO | `/login/talisay` | `/talisay/rmo` | Talisay Same-Campus + All Cross-Campus Docs + 4-Campus Oversight |
| `rmo` (`rmo_scope = 'campus'`) | Campus RMO | `/login/[campus]` | `/[campus]/rmo` | Assigned Campus Same-Campus Docs & Local Oversight |
| `faculty` | Faculty | `/login/[campus]` | `/[campus]/faculty` | Assigned Campus + Live Kiosk Availability |
| `staff` | Staff | `/login/[campus]` | `/[campus]/staff` | Assigned Campus (Document Workflow & Announcements) |
| `student` | Student | `/login/[campus]` | `/[campus]/student` | Assigned Campus (Announcements & Instructors) |
| *Public (Logged Out)* | Public Campus Kiosk | *None required* | `/[campus]/kiosk` | Selected Campus (`talisay`, `alijis`, `binalbagan`, `fortune-towne`) |

---

## 2. Global UI, Navigation & Design System Checklist

### 2.1 Exact Sidebar Navigation Menus & Top Profile Card
Verify across all authenticated portals that **zero labels truncate**, **zero numeric count badges appear next to `Dashboard`**, and the top clickable **User Profile Card** displays the user's **profile picture (or initials avatar) directly beside their Full Name and Email**:

- [ ] **Student (`/[campus]/student`):** `Announcements`, `Instructors`
- [ ] **Staff (`/[campus]/staff`):** `Dashboard`, `My Documents`, `Announcements`, `Records`
- [ ] **Faculty (`/[campus]/faculty`):** `Dashboard`, `My Documents`, `Announcements`, `Availability Status`, `Records`
- [ ] **RMO (`/[campus]/rmo`):** `Dashboard` *(no count badge)*, `Document Verification`, `My Documents`, `Track Document`, `Announcements`, `Records`, `Reports`
- [ ] **Campus Admin (`/[campus]/admin`):** `Dashboard`, `Platform Users`, `Registrations`, `Announcements`, `Records`, `Reports`
- [ ] **System Admin (`/superadmin`):** `Dashboard`, `Platform Users`, `Registrations`, `Announcements`, `System Settings`, `Records`, `Reports`
- [ ] **Public Kiosk (`/[campus]/kiosk`):** 3-item top navbar (`Announcements`, `University Calendar & Events`, `Instructor Availability`) with **no bottom privacy footer**.

### 2.2 Strict Plain-Text & Zero-Oval Standards
- [ ] **Zero `rounded-full` Ovals:** Confirm no text labels, status indicators, roles, categories, filter buttons, or School IDs use `rounded-full` ovals (only circular profile avatars and the CHMSU seal may be circular).
- [ ] **Plain-Text Statuses, Roles & School IDs:** In `Platform Users`, `User Details` modal, `Registrations`, `Records` (`User Records` & `Document Records`), and `Document Alerts`, statuses render in crisp left-aligned semantic text color only (e.g., emerald for `Active`/`Completed`, amber for `Pending`, red for `Delayed`/`Deactivated`/`Rejected`) with **zero background fill, border, or box**.
- [ ] **Sidebar Collapse Toggle:** Every authenticated portal displays **SmartCampus CHMSU** branding and a clean bordered collapse toggle button.

### 2.3 Strict Route Isolation (`staff` vs. `faculty` & Campus Boundaries)
- [ ] **Staff Isolation:** Logged in as `staff`, portal resolves strictly to `/[campus]/staff`. Manually visiting `/[campus]/faculty` redirects immediately to `/[campus]/staff`.
- [ ] **Faculty Isolation:** Logged in as `faculty`, portal resolves strictly to `/[campus]/faculty`. Manually visiting `/[campus]/staff` redirects immediately to `/[campus]/faculty`.
- [ ] **Cross-Campus Guard:** Visiting another campus's portal URL as a campus-bound user (e.g., Fortune Towne `campus_admin` visiting `/alijis/admin`) redirects back to the user's assigned campus.
- [ ] **Role Escalation Guard:** `student`, `staff`, or `faculty` visiting `/superadmin` or `/[campus]/admin` redirects immediately to their default portal.

---

## 3. Step-by-Step Functional Test Scenarios & Checklists

### Test 1 — Account Registration, Cascading Dropdowns & Approval Flow
- **Steps:**
  1. Open `/register` and create a **Student** account → proceed to `/register/complete`. Confirm **College / Department → Program** cascades by selected campus.
  2. Repeat for a **Staff**, **Faculty**, or **RMO** account → confirm **Office Category → Office** cascades by selected campus (no College/Program fields).
  3. Upload **Front & Back School ID** photos (JPG/PNG/WebP ≤ 5 MB) and submit → verify redirect to `/pending-approval`.
  4. Sign in as **Campus Admin** or **System Admin** → open **Registrations**. Verify the 6 columns in exact order: `School ID`, `Full Name` *(bold name + Office/Dept underneath)*, `Campus`, `Role`, `Submitted`, `Action`.
  5. Click **View ID & Details** → verify **Role** and **School ID** render as crisp plain text (no boxed/oval pills), Front & Back ID photos zoom on click, and test **Return**, **Reject**, and **Activate Account**.
- **Expected Result:** Cascading dropdowns match campus directory; Front/Back IDs load via signed URLs; returned applicants can edit and resubmit; activated accounts sign straight into their assigned portal.
- **Result:** `[ ] Pass` &nbsp;&nbsp; `[ ] Fail`

---

### Test 2 — End-to-End Tiered RMO Document Lifecycle (Same-Campus & Cross-Campus)
- **Steps:**
  1. **Submission (`My Documents → + Register Document`):** As Staff or Faculty, choose a destination campus & office. Open **`ASSIGN RECIPIENT (OPTIONAL)`** and confirm each option shows **Recipient Name ONLY** (e.g., `Angela Oñate` — zero office or role suffix; default option is `Unassigned (Office Queue)`). Submit with an optional attachment (≤ 15 MB).
  2. **Pre-Verification Hold:** Confirm the document appears in the sender's **`My Documents → Pending Verification`** and that the intended recipient receives **no premature notification**.
  3. **Tiered RMO Routing:**
     - Submit a **Same-Campus** document (e.g., Fortune Towne → Fortune Towne) → confirm it appears in **Fortune Towne Campus RMO → `Document Verification`**.
     - Submit a **Cross-Campus** document (e.g., Fortune Towne → Talisay) → confirm it appears in **Talisay Central RMO → `Document Verification`**.
  4. **Return & Resubmit / Verify & Dispatch:**
     - Click **`Return to Sender`** with remarks → confirm sender sees the remarks, edits, and resubmits cleanly.
     - Click **`Verify & Dispatch`** → set official SLA Target (days) → confirm status becomes active, SLA deadline starts, QR Routing Slip activates, and recipient receives a live notification.
  5. **Single-Receive Custody & Sender Closing:**
     - Sign in as the **Recipient** → open `My Documents → Incoming / Assigned to Me` → click **`Receive Document`** once (verify duplicate receive is blocked) → confirm ONLY **`Forward`** and **`Return`** appear.
     - Forward the signed document back to the **Original Sender**.
     - Sign in as the **Original Sender** → click **`Receive Document`** → click **`Completed`**.
  6. **Records Lock & Separation:**
     - Confirm the completed document immediately **disappears from `My Documents`** across Staff, Faculty, and RMO and **appears in `Records`**.
     - Confirm RMO **`My Documents`** has strictly 3 active tabs (`Incoming / Assigned to Me`, `In Progress`, `Sent by Me`), **no `Processed Records` tab**, and shows ONLY active documents where the RMO is sender or directly assigned recipient (never documents the RMO only verified).
     - Open **`Records`** and click **`View Record`** → confirm **`FROM (SENDER)`** shows Sender Name over Office + Campus, **`TO (RECIPIENT)`** shows the **actual Recipient Name** (not `Office Queue`) over Destination Office + Campus, and the vertical **Routing History** timeline is clean and readable.
- **Expected Result:** Full pre-verification, tiered Campus vs. Central RMO routing, single-receive custody, sender-controlled closing, and clean separation between `My Documents` (active) and `Records` (archived).
- **Result:** `[ ] Pass` &nbsp;&nbsp; `[ ] Fail`

---

### Test 3 — Printable QR Routing Slip & 1-Page Print Isolation
- **Steps:**
  1. Open **`Records`** (or `My Documents`) on a completed cross-campus document (e.g., Fortune Towne → Talisay HRMO) and click **`QR Slip`** (or `View / Print QR Slip`).
  2. Inspect **`ORIGIN`** and **`DESTINATION`** on the slip.
  3. Click **`Print Slip`** to open the browser Print Preview.
- **Expected Result:**
  - `ORIGIN` displays the origin campus and sender office.
  - `DESTINATION` displays the true target destination campus and office (never reverting to the sender's campus/office after completion).
  - Print Preview renders **1 clean sheet of paper** containing ONLY the Official Document Routing Slip (CHMSU header, priority tag, QR code, Tracking Code, metadata, and RA 10173 notice) with **zero background Records table, sidebar, or modal buttons**.
- **Result:** `[ ] Pass` &nbsp;&nbsp; `[ ] Fail`

---

### Test 4 — Faculty Availability Status & Recipient Dropdown Decoupling
- **Steps:**
  1. Sign in as **Faculty** → open **`Availability Status`**.
  2. Inspect the **`ROOM / OFFICE LOCATION`** field → confirm it is **locked / read-only** (synced from the verified CHMSU profile) with the decoupling helper note underneath.
  3. Cycle through **`Available`**, **`In Class`**, **`In Meeting`**, **`On Leave`**, and **`Offline`**, add a consultation note, toggle **`Display my live status on the Public Campus Kiosk`**, and click **`Save Availability Details`**.
  4. Verify live status updates on **Student → `Instructors`** and **Public Kiosk → `Instructor Availability`**.
  5. In another window, open **`My Documents → + Register Document`**, select the faculty member's campus and verified office, and open **`ASSIGN RECIPIENT (OPTIONAL)`**.
- **Expected Result:** `ROOM / OFFICE LOCATION` cannot be overwritten; live status syncs to Student & Kiosk; the faculty member **remains selectable in the recipient dropdown** regardless of whether their status is `Available`, `In Class`, `In Meeting`, `On Leave`, or `Offline`.
- **Result:** `[ ] Pass` &nbsp;&nbsp; `[ ] Fail`

---

### Test 5 — Unified Announcements Across All Portals
- **Steps:**
  1. Open **`Announcements`** across **Student**, **Staff**, **Faculty**, **RMO**, **Campus Admin**, **System Admin**, and **Public Kiosk**.
  2. Confirm every view includes a **`Search announcements...`** input bar and 6 crisp rectangular (`rounded-lg`) category filter buttons in exact order: **`All`**, **`General`**, **`Academic`**, **`Emergency`**, **`Event`**, **`Advisory`**.
  3. Click **`+ New Announcement`** → confirm **`Advisory`** is selectable in the **Category** dropdown. Publish an announcement with an image or PDF attachment.
  4. Verify both **University-Wide** and **Campus** announcements appear in **`All Announcements`**, and confirm image previews (with lightbox zoom) and PDF/file download cards render cleanly across every portal.
- **Expected Result:** Search, all 6 category filters (including `Advisory`), University-Wide visibility, and attachments work identically across all portals and the Public Kiosk.
- **Result:** `[ ] Pass` &nbsp;&nbsp; `[ ] Fail`

---

### Test 6 — RMO Oversight (`Dashboard`, `Track Document`, `Reports`)
- **Steps:**
  1. **`Dashboard`:** Verify live KPI cards, Campus filter dropdown (Central RMO only), **`Run SLA Delay Check`** button, and **Active SLA Delay Alerts** table.
  2. **`Track Document → Document Alerts`:** Confirm the table lists **ONLY delayed / overdue active documents** (zero completed or on-time documents, no redundant `Overdue Only` button), renders `STATUS` as plain red text (`Delayed` / `Overdue`), and opens the readable **`Trail`** modal (Header, `FROM`/`TO` cards, vertical `Routing History`).
  3. **`Track Document → QR Document Tracker`:** Test both manual Tracking Code lookup and webcam QR scanner (verifying camera releases cleanly when closed).
  4. **`Reports → Document Logs`:** Inspect logged actions (`Document Marked as Processed`, `Document Completed`, `Document Received`, `Document Forwarded`, `Verified & Dispatched by RMO`).
- **Expected Result:** Every user-performed document action displays the **actual user's Full Name + Email** (even across campuses), while **`System`** appears **ONLY** for automated `SLA Delay Flagged` events.
- **Result:** `[ ] Pass` &nbsp;&nbsp; `[ ] Fail`

---

### Test 7 — Campus Admin & System Admin Portals
- **Steps:**
  1. **`Platform Users`:** Verify strictly 7 columns in order: `User` *(bold Full Name + muted plain-text School ID underneath)*, `Email`, `Office / Department`, `Role`, `Campus`, `Status` *(plain semantic colored text)*, `Manage` (`View Details`).
  2. **`View Details` Modal:** Open from both `Platform Users` and `Records → User Records` → confirm **Campus is properly populated** (never blank), zero oval/boxed pills on Role/Status/School ID, and Front/Back School ID photos load cleanly.
  3. **`Records`:** Test both **`User Records`** and **`Document Records`** sub-tabs (strictly campus-scoped for Campus Admin; 4-campus filterable for System Admin) and open **`View Record`** to verify the readable Document Record modal.
  4. **`Reports`:** Verify **`System Logs`** and **`Document Logs`** tabs and CSV export.
  5. **`System Settings` (System Admin only):** Toggle **Maintenance Mode** on and off and confirm non-superadmin routes show `/maintenance` while active.
- **Expected Result:** All tables, modals, campus scoping, logs, and Maintenance Mode operate cleanly with zero layout or data-leak bugs.
- **Result:** `[ ] Pass` &nbsp;&nbsp; `[ ] Fail`

---

### Test 8 — Supabase Realtime & Profile Management
- **Steps:**
  1. With two browser windows open side-by-side, perform each live action in Window A and observe Window B **without refreshing**:
     - Publish a new announcement.
     - Toggle Faculty `Availability Status`.
     - Verify, forward, or complete a document.
  2. Verify **`LiveNotificationBell`** updates in real time with unread count and clickable notification items.
  3. Click the **top sidebar User Profile Card** to open **`My Profile`**:
     - Upload or replace the profile avatar photo → confirm the **sidebar profile avatar updates immediately** without reloading.
     - Verify the **6-digit OTP password change** flow is accessible and triggers cleanly.
- **Expected Result:** Real-time changes propagate live across sessions; sidebar avatar syncs immediately; OTP password reset flow works cleanly.
- **Result:** `[ ] Pass` &nbsp;&nbsp; `[ ] Fail`

---

### Quick Security & Negative Edge-Case Checks

| # | Test Case | Expected Blocked Behavior | Pass |
| :---: | :--- | :--- | :---: |
| 1 | Logged-out user visits `/talisay/rmo`, `/talisay/staff`, or `/superadmin` | Redirected to login; zero private data exposed | `[ ]` |
| 2 | Student calls `POST /api/documents/lookup` | Returns HTTP `403` Unauthorized | `[ ]` |
| 3 | Sender tries to assign themselves in `ASSIGN RECIPIENT` | Self is excluded by `get_eligible_document_recipients` | `[ ]` |
| 4 | Recipient clicks `Receive Document` twice on same handoff | Blocked in UI and enforced by PostgreSQL trigger | `[ ]` |
| 5 | Public Kiosk (`/[campus]/kiosk`) inspected in Incognito | Only public announcements & opted-in faculty availability shown; zero PII or document data | `[ ]` |

---

## 4. Printable QA Sign-Off & Issue Log Sheet

### 4.1 QA Sign-Off

| Field | Entry |
| :--- | :--- |
| **Tester Name** | ________________________________________________ |
| **Date Tested** | ________________________________________________ |
| **Environment** | `[ ] Localhost (npm run dev)` &nbsp;&nbsp; `[ ] Staging / Vercel Preview` &nbsp;&nbsp; `[ ] Production` |
| **Browser(s) Used** | ________________________________________________ |
| **Overall QA Status** | `[ ] PASS — Ready for Deployment` &nbsp;&nbsp; `[ ] NEEDS FIXES — See Issue Log Below` |

### 4.2 Issue Log Table

| Issue # | Role / Portal | URL | Steps to Reproduce | Expected vs. Actual | Severity (`Low` / `Med` / `High` / `Blocker`) |
| :---: | :--- | :--- | :--- | :--- | :---: |
| 1 | | | | | |
| 2 | | | | | |
| 3 | | | | | |
| 4 | | | | | |
| 5 | | | | | |
