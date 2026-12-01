import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = process.cwd();
const DOCS_DIR = path.join(ROOT, "docs");
const OUTPUT_PDF = path.join(DOCS_DIR, "SmartCampus_CHMSU_Teammate_QA_Guide.pdf");
const TEMP_HTML = path.join(DOCS_DIR, "_tmp_teammate_qa_guide.html");
const LOGO_PATH = path.join(ROOT, "public", "images", "chmsu-logo.jpg");

fs.mkdirSync(DOCS_DIR, { recursive: true });

let logoDataUri = "";
if (fs.existsSync(LOGO_PATH)) {
  const b64 = fs.readFileSync(LOGO_PATH).toString("base64");
  logoDataUri = `data:image/jpeg;base64,${b64}`;
}

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<title>SmartCampus CHMSU — Teammate System Verification &amp; QA Checklist Guide</title>
<style>
  @page {
    size: A4 portrait;
    margin: 18mm 15mm 17mm 15mm;
    @top-left {
      content: "SmartCampus CHMSU — Teammate QA Verification Guide";
      font-family: "Segoe UI", Inter, -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 8pt;
      font-weight: 600;
      color: #475569;
      border-bottom: 0.75pt solid #CBD5E1;
      padding-bottom: 4pt;
      white-space: nowrap;
    }
    @top-right {
      content: "Carlos Hilado Memorial State University";
      font-family: "Segoe UI", Inter, -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 8pt;
      color: #64748B;
      border-bottom: 0.75pt solid #CBD5E1;
      padding-bottom: 4pt;
      white-space: nowrap;
    }
    @bottom-left {
      content: "Ground-Truth Codebase QA Checklist • Commit 4bfa8c7 (main)";
      font-family: "Segoe UI", Inter, -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 7.5pt;
      color: #64748B;
      border-top: 0.75pt solid #E2E8F0;
      padding-top: 4pt;
      white-space: nowrap;
    }
    @bottom-right {
      content: "Page " counter(page) " of " counter(pages);
      font-family: "Segoe UI", Inter, -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 8pt;
      font-weight: 600;
      color: #143D29;
      border-top: 0.75pt solid #E2E8F0;
      padding-top: 4pt;
      white-space: nowrap;
    }
  }

  @page :first {
    margin: 0;
    @top-left { content: none; border: none; }
    @top-right { content: none; border: none; }
    @bottom-left { content: none; border: none; }
    @bottom-right { content: none; border: none; }
  }

  * {
    box-sizing: border-box;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }

  html, body {
    margin: 0;
    padding: 0;
    font-family: "Segoe UI", Inter, -apple-system, BlinkMacSystemFont, Roboto, sans-serif;
    font-size: 9pt;
    line-height: 1.48;
    color: #1E293B;
    background: #FFFFFF;
  }

  /* Cover Page */
  .cover-page {
    position: relative;
    width: 210mm;
    height: 297mm;
    background: #FFFFFF;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    overflow: hidden;
    page-break-after: always;
  }

  .cover-top-band {
    background: #143D29;
    color: #FFFFFF;
    padding: 17mm 18mm 14mm 18mm;
    border-bottom: 5pt solid #D97706;
  }

  .cover-brand-row {
    display: flex;
    align-items: center;
    gap: 14pt;
    margin-bottom: 18pt;
  }

  .cover-logo {
    width: 56pt;
    height: 56pt;
    border-radius: 50%;
    background: #FFFFFF;
    padding: 3pt;
    object-fit: contain;
    border: 2pt solid #F59E0B;
  }

  .cover-univ {
    font-size: 9.5pt;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: #FACC15;
    margin: 0 0 3pt 0;
  }

  .cover-platform {
    font-size: 13pt;
    font-weight: 700;
    color: #FFFFFF;
    margin: 0;
  }

  .cover-kicker {
    display: inline-block;
    background: rgba(245, 158, 11, 0.18);
    border: 1pt solid #F59E0B;
    color: #FDE68A;
    font-size: 8.5pt;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    padding: 4pt 10pt;
    border-radius: 6px;
    margin-bottom: 14pt;
  }

  .cover-title {
    font-size: 26pt;
    font-weight: 800;
    line-height: 1.15;
    letter-spacing: -0.02em;
    margin: 0 0 12pt 0;
    color: #FFFFFF;
  }

  .cover-subtitle {
    font-size: 11pt;
    line-height: 1.5;
    color: #E2E8F0;
    margin: 0;
    max-width: 158mm;
  }

  .cover-body {
    padding: 12mm 18mm;
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }

  .cover-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10pt;
  }

  .cover-card {
    border: 1pt solid #E2E8F0;
    border-left: 3.5pt solid #143D29;
    border-radius: 6px;
    padding: 10pt 12pt;
    background: #F8FAFC;
  }

  .cover-card.gold {
    border-left-color: #D97706;
  }

  .cover-card-label {
    font-size: 7.5pt;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: #64748B;
    margin: 0 0 3pt 0;
  }

  .cover-card-value {
    font-size: 10pt;
    font-weight: 700;
    color: #0F172A;
    margin: 0 0 2pt 0;
  }

  .cover-card-sub {
    font-size: 8.2pt;
    color: #475569;
    margin: 0;
  }

  .cover-campuses {
    margin-top: 12pt;
    border: 1pt solid #E2E8F0;
    border-radius: 6px;
    padding: 11pt 13pt;
    background: #FFFFFF;
  }

  .cover-campuses h3 {
    font-size: 8.2pt;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: #143D29;
    margin: 0 0 8pt 0;
  }

  .campus-chips {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 7pt;
  }

  .campus-chip {
    background: #F0FDF4;
    border: 1pt solid #BBF7D0;
    border-radius: 6px;
    padding: 7pt 8pt;
  }

  .campus-chip-code {
    font-size: 7.5pt;
    font-weight: 800;
    color: #166534;
    font-family: Consolas, monospace;
  }

  .campus-chip-name {
    font-size: 8.6pt;
    font-weight: 700;
    color: #0F172A;
    margin-top: 2pt;
  }

  .campus-chip-slug {
    font-size: 7.5pt;
    color: #475569;
    font-family: Consolas, monospace;
    margin-top: 2pt;
  }

  .cover-toc {
    margin-top: 12pt;
    border: 1pt solid #E2E8F0;
    border-radius: 6px;
    padding: 11pt 13pt;
    background: #F8FAFC;
  }

  .cover-toc h3 {
    font-size: 8.2pt;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: #143D29;
    margin: 0 0 7pt 0;
  }

  .toc-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 5pt 14pt;
    font-size: 8.4pt;
    color: #334155;
  }

  .cover-footer {
    background: #F1F5F9;
    border-top: 1pt solid #CBD5E1;
    padding: 10pt 18mm;
    display: flex;
    justify-content: space-between;
    font-size: 8pt;
    color: #475569;
  }

  /* Content Pages */
  .section-block {
    margin-bottom: 14pt;
  }

  .page-break {
    page-break-before: always;
  }

  h1.sec-title {
    font-size: 13.5pt;
    font-weight: 800;
    color: #143D29;
    border-bottom: 2pt solid #143D29;
    padding-bottom: 4pt;
    margin: 0 0 8pt 0;
    letter-spacing: -0.01em;
  }

  h2.sub-title {
    font-size: 10.5pt;
    font-weight: 700;
    color: #0F172A;
    background: #F1F5F9;
    border-left: 3.5pt solid #143D29;
    padding: 5pt 8pt;
    border-radius: 0 6px 6px 0;
    margin: 11pt 0 7pt 0;
    page-break-after: avoid;
  }

  p.lead {
    font-size: 8.8pt;
    color: #475569;
    margin: 0 0 8pt 0;
  }

  code {
    font-family: Consolas, "Courier New", monospace;
    font-size: 8.1pt;
    background: #F1F5F9;
    border: 0.5pt solid #E2E8F0;
    border-radius: 4px;
    padding: 0.5pt 3.5pt;
    color: #0F172A;
  }

  .callout {
    border: 1pt solid #BBF7D0;
    border-left: 3.5pt solid #143D29;
    background: #F0FDF4;
    border-radius: 6px;
    padding: 8pt 10pt;
    margin: 8pt 0;
    page-break-inside: avoid;
  }

  .callout.gold {
    border-color: #FDE68A;
    border-left-color: #D97706;
    background: #FFFBEB;
  }

  .callout-title {
    font-size: 8.5pt;
    font-weight: 700;
    color: #143D29;
    margin: 0 0 3pt 0;
  }

  .callout.gold .callout-title {
    color: #92400E;
  }

  /* Checklist Cards */
  ul.checklist {
    list-style: none;
    margin: 0 0 8pt 0;
    padding: 0;
  }

  ul.checklist li {
    position: relative;
    padding: 5pt 8pt 5pt 22pt;
    margin-bottom: 4.5pt;
    border: 0.75pt solid #E2E8F0;
    border-radius: 6px;
    background: #FFFFFF;
    page-break-inside: avoid;
  }

  ul.checklist li::before {
    content: "";
    position: absolute;
    left: 7pt;
    top: 6.5pt;
    width: 9.5pt;
    height: 9.5pt;
    border: 1.2pt solid #143D29;
    border-radius: 2.5px;
    background: #FFFFFF;
  }

  .chk-title {
    font-weight: 700;
    color: #0F172A;
  }

  .arrow {
    color: #D97706;
    font-weight: 800;
    padding: 0 2pt;
  }

  .sub-bullets {
    margin: 3.5pt 0 0 12pt;
    padding: 0;
    list-style: disc;
    font-size: 8.4pt;
    color: #334155;
  }

  .sub-bullets li {
    border: none;
    padding: 1pt 0;
    margin: 0;
    background: transparent;
  }

  .sub-bullets li::before {
    display: none;
  }

  /* Tables */
  table {
    width: 100%;
    border-collapse: collapse;
    margin: 6pt 0 10pt 0;
    font-size: 8.3pt;
  }

  thead {
    display: table-header-group;
  }

  tr {
    page-break-inside: avoid;
  }

  th {
    background: #143D29;
    color: #FFFFFF;
    text-align: left;
    font-weight: 700;
    padding: 5.5pt 7pt;
    border: 0.75pt solid #143D29;
  }

  td {
    padding: 5.5pt 7pt;
    border: 0.75pt solid #CBD5E1;
    vertical-align: top;
  }

  tbody tr:nth-child(even) {
    background: #F8FAFC;
  }

  .pass-box {
    display: inline-block;
    width: 10pt;
    height: 10pt;
    border: 1.2pt solid #143D29;
    border-radius: 2.5px;
  }

  .bug-template {
    border: 1pt solid #CBD5E1;
    border-left: 3.5pt solid #D97706;
    border-radius: 6px;
    background: #F8FAFC;
    padding: 9pt 11pt;
    font-family: Consolas, "Courier New", monospace;
    font-size: 8.2pt;
    line-height: 1.55;
    color: #0F172A;
    white-space: pre-wrap;
    page-break-inside: avoid;
  }
</style>
</head>
<body>

<!-- COVER PAGE -->
<div class="cover-page">
  <div class="cover-top-band">
    <div class="cover-brand-row">
      ${logoDataUri ? `<img class="cover-logo" src="${logoDataUri}" alt="CHMSU Seal" />` : ""}
      <div>
        <p class="cover-univ">Carlos Hilado Memorial State University</p>
        <p class="cover-platform">SmartCampus CHMSU</p>
      </div>
    </div>
    <div class="cover-kicker">Teammate System Verification &amp; QA Checklist Guide</div>
    <h1 class="cover-title">End-to-End QA &amp; Verification Handbook</h1>
    <p class="cover-subtitle">
      Actionable role-by-role verification checklist, RMO pre-verification document workflow test plan,
      security boundary tests, and UI/UX audit criteria verified directly against the live codebase.
    </p>
  </div>

  <div class="cover-body">
    <div>
      <div class="cover-grid">
        <div class="cover-card">
          <p class="cover-card-label">Codebase Baseline</p>
          <p class="cover-card-value">Branch: main (4bfa8c7)</p>
          <p class="cover-card-sub">Next.js 16 App Router + Supabase Cloud + Tailwind CSS</p>
        </div>
        <div class="cover-card gold">
          <p class="cover-card-label">Scope of Verification</p>
          <p class="cover-card-value">7 User Roles + Public Kiosk</p>
          <p class="cover-card-sub">Auth, Registration, Portals, RMO Workflow, RLS &amp; UI Audit</p>
        </div>
      </div>

      <div class="cover-campuses">
        <h3>Supported CHMSU Campuses</h3>
        <div class="campus-chips">
          <div class="campus-chip">
            <div class="campus-chip-code">TAL</div>
            <div class="campus-chip-name">Talisay (Main)</div>
            <div class="campus-chip-slug">/talisay</div>
          </div>
          <div class="campus-chip">
            <div class="campus-chip-code">ALJ</div>
            <div class="campus-chip-name">Alijis</div>
            <div class="campus-chip-slug">/alijis</div>
          </div>
          <div class="campus-chip">
            <div class="campus-chip-code">BIN</div>
            <div class="campus-chip-name">Binalbagan</div>
            <div class="campus-chip-slug">/binalbagan</div>
          </div>
          <div class="campus-chip">
            <div class="campus-chip-code">FTW</div>
            <div class="campus-chip-name">Fortune Towne</div>
            <div class="campus-chip-slug">/fortune-towne</div>
          </div>
        </div>
      </div>

      <div class="cover-toc">
        <h3>Guide Contents</h3>
        <div class="toc-grid">
          <div><strong>Section 1:</strong> Pre-Flight Local Setup Check</div>
          <div><strong>Section 2.4:</strong> Campus Admin Portal</div>
          <div><strong>Section 2.1:</strong> Registration &amp; ID Verification</div>
          <div><strong>Section 2.5:</strong> End-to-End Document Workflow</div>
          <div><strong>Section 2.2:</strong> Auth, Profile &amp; Security</div>
          <div><strong>Section 2.6:</strong> Availability, Student &amp; Kiosk</div>
          <div><strong>Section 2.3:</strong> System Admin Portal</div>
          <div><strong>Sections 3–5:</strong> Security Tests, UI Audit &amp; Bug Form</div>
        </div>
      </div>
    </div>

    <div class="callout gold">
      <p class="callout-title">How to Use This Guide</p>
      <p style="margin:0; font-size:8.3pt; color:#78350F;">
        Print this PDF for tabletop QA or check off items interactively in <code>docs/TEAMMATE_SYSTEM_CHECK_GUIDE.md</code>.
        Every URL, tab name, button label, and database rule below is verified against the active <code>src/</code> and <code>supabase/</code> codebase.
      </p>
    </div>
  </div>

  <div class="cover-footer">
    <span>SmartCampus CHMSU Development Team</span>
    <span>Ground-Truth Codebase Edition</span>
  </div>
</div>

<!-- SECTION 1 + ROLE ROUTE TABLE -->
<div class="section-block">
  <h1 class="sec-title">Section 1: Pre-Flight Local Setup Check (5-Minute Sanity Check)</h1>
  <p class="lead">Verify your local environment after pulling the latest updates from <code>main</code> before testing any portal.</p>

  <ul class="checklist">
    <li><span class="chk-title">Sync Git with <code>main</code></span> <span class="arrow">&rarr;</span> Run <code>git pull origin main</code> and <code>git log -1 --oneline</code> <span class="arrow">&rarr;</span> Confirm local <code>HEAD</code> matches <code>4bfa8c7</code> (or newer).</li>
    <li><span class="chk-title">Verify <code>.env.local</code> Keys</span> <span class="arrow">&rarr;</span> Confirm <code>NEXT_PUBLIC_SUPABASE_URL</code>, <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>, and <code>SUPABASE_SERVICE_ROLE_KEY</code> point to the shared Supabase Cloud project. <em>Do not re-run SQL migrations already applied to Supabase Cloud.</em></li>
    <li><span class="chk-title">Install Dependencies</span> <span class="arrow">&rarr;</span> Run <code>npm install</code> <span class="arrow">&rarr;</span> Completes cleanly with zero fatal errors.</li>
    <li><span class="chk-title">Lint &amp; Production Build</span> <span class="arrow">&rarr;</span> Run <code>npm run lint</code> and <code>npm run build</code> <span class="arrow">&rarr;</span> Both exit with code <code>0</code> (zero lint or bundler errors).</li>
    <li><span class="chk-title">Start Dev Server &amp; Console Check</span> <span class="arrow">&rarr;</span> Run <code>npm run dev</code>, open <code>http://localhost:3000</code> with DevTools Console open <span class="arrow">&rarr;</span> Zero uncaught runtime errors or hydration warnings.</li>
  </ul>

  <h2 class="sub-title">Role &amp; Portal Entry Quick Reference</h2>
  <table>
    <thead>
      <tr>
        <th style="width:20%;">Role</th>
        <th style="width:28%;">Display Label</th>
        <th style="width:22%;">Login Entry</th>
        <th style="width:30%;">Default Portal Route</th>
      </tr>
    </thead>
    <tbody>
      <tr><td><code>superadmin</code></td><td>Superadmin</td><td><code>/sys-admin</code></td><td><code>/superadmin</code></td></tr>
      <tr><td><code>campus_admin</code></td><td>Campus Admin</td><td><code>/campus-admin</code></td><td><code>/[campus]/admin</code></td></tr>
      <tr><td><code>management</code></td><td>Institutional Management</td><td><code>/login/[campus]</code></td><td><code>/management</code></td></tr>
      <tr><td><code>rmo</code></td><td>Records Management Officer</td><td><code>/login/[campus]</code></td><td><code>/[campus]/rmo</code></td></tr>
      <tr><td><code>faculty</code></td><td>Faculty</td><td><code>/login/[campus]</code></td><td><code>/[campus]/faculty</code></td></tr>
      <tr><td><code>staff</code></td><td>Staff</td><td><code>/login/[campus]</code></td><td><code>/[campus]/office</code> or <code>/[campus]/faculty</code></td></tr>
      <tr><td><code>student</code></td><td>Student</td><td><code>/login/[campus]</code></td><td><code>/[campus]/student</code></td></tr>
      <tr><td><em>Public (Logged Out)</em></td><td>Public Campus Kiosk</td><td><em>None required</em></td><td><code>/[campus]/kiosk</code></td></tr>
    </tbody>
  </table>
</div>

<!-- SECTION 2: ROLE-BY-ROLE CHECKLISTS -->
<div class="section-block page-break">
  <h1 class="sec-title">Section 2: Role-by-Role Functional Test Checklists</h1>
  <p class="lead">Execute each check in order: <strong>Action to Perform &rarr; Exact Expected Result</strong>.</p>

  <h2 class="sub-title">2.1 Registration, ID Upload &amp; Verification Flow (/register, /register/complete, /pending-approval)</h2>
  <ul class="checklist">
    <li><span class="chk-title">Student Registration (College &rarr; Program)</span> <span class="arrow">&rarr;</span> Register as <strong>Student</strong> on <code>/register</code> &rarr; <code>/register/complete</code> <span class="arrow">&rarr;</span> Verify cascading <strong>College / Department</strong> &rarr; <strong>Program</strong> lists match the campus; confirm <strong>Job Title</strong> and <strong>"Do you have a class to teach?"</strong> are completely absent; upload Front &amp; Back School IDs (&le; 5 MB).</li>
    <li><span class="chk-title">Faculty / Staff / RMO Registration (Office Category &rarr; Office)</span> <span class="arrow">&rarr;</span> Register as <code>faculty</code>, <code>staff</code>, or <code>rmo</code> <span class="arrow">&rarr;</span> Confirm cascading <strong>Office Category</strong> &rarr; <strong>Office</strong> dropdowns appear (zero College/Department dropdown) and ID uploads succeed.</li>
    <li><span class="chk-title">Pending Status Badge Accuracy</span> <span class="arrow">&rarr;</span> View the new applicant in Admin <strong>Platform Users</strong> / <strong>Campus Users</strong> <span class="arrow">&rarr;</span> Confirm amber <strong>Pending</strong> (<code>rounded-md</code>) badge appears — <strong>NOT</strong> <code>Deactivated</code>.</li>
    <li><span class="chk-title">Return for Correction &amp; Resubmit</span> <span class="arrow">&rarr;</span> Admin clicks <strong>Review</strong> &rarr; <strong>Return for Correction</strong> with flagged fields &amp; remarks <span class="arrow">&rarr;</span> Applicant signs in, redirects from <code>/pending-approval</code> to <code>/register/complete</code>, sees remarks, edits, and resubmits cleanly.</li>
    <li><span class="chk-title">Approve Registration</span> <span class="arrow">&rarr;</span> Admin clicks <strong>Approve</strong> <span class="arrow">&rarr;</span> Account switches to <strong>Active</strong> and next sign-in routes straight to the user's portal.</li>
  </ul>

  <h2 class="sub-title">2.2 Authentication, Profile &amp; Security (My Profile across all roles)</h2>
  <ul class="checklist">
    <li><span class="chk-title">Login &amp; Logout Audit Logging</span> <span class="arrow">&rarr;</span> Sign in and sign out across portals <span class="arrow">&rarr;</span> Confirm <strong>Signed In</strong> and <strong>Signed Out</strong> events appear with actor name, email, and timestamp in System/Campus Reports.</li>
    <li><span class="chk-title">Profile Avatar Upload, Replace &amp; Remove</span> <span class="arrow">&rarr;</span> In <strong>My Profile</strong>, upload a circular profile photo (JPG/PNG/WebP &le; 5 MB), replace it with a second photo, then click <strong>Remove photo</strong> <span class="arrow">&rarr;</span> Sidebar &amp; profile avatar sync live and persist across reloads.</li>
    <li><span class="chk-title">6-Digit Reauthentication OTP Password Change</span> <span class="arrow">&rarr;</span> Click password-change trigger in <strong>My Profile</strong>, enter emailed <strong>6-Digit OTP Code</strong> + new password <span class="arrow">&rarr;</span> Password updates cleanly with 60-second resend cooldown.</li>
  </ul>

  <h2 class="sub-title">2.3 System Admin Portal (/sys-admin &rarr; /superadmin)</h2>
  <ul class="checklist">
    <li><span class="chk-title">Dashboard Layout &amp; Interactivity</span> <span class="arrow">&rarr;</span> Confirm <strong>no Export CSV button</strong> and <strong>no System Status card</strong>; click all <strong>5 KPI cards</strong> (<code>Total Users</code>, <code>Active Accounts</code>, <code>Pending Registrations</code>, <code>Inactive Accounts</code>, <code>Announcements</code>), clickable <strong>Campus User Distribution</strong> donut + 2&times;2 legend, clickable <strong>Accounts by Role</strong> bars, and 4 simplified <strong>Campus Overview</strong> cards (<code>CHMSU [Campus]</code>).</li>
    <li><span class="chk-title">Platform Users &amp; View Details Modal</span> <span class="arrow">&rarr;</span> Test filters (<code>Active</code>, <code>Pending</code>, <code>Deactivated</code>); click <strong>View Details</strong> <span class="arrow">&rarr;</span> Confirm <strong>Profile Picture</strong> + clickable <strong>Front &amp; Back School ID</strong> photos load cleanly via signed URLs.</li>
    <li><span class="chk-title">Pending Registrations Plain-Text Role</span> <span class="arrow">&rarr;</span> Open <strong>Pending Registrations</strong> <span class="arrow">&rarr;</span> Confirm <strong>REQUESTED ROLE</strong> is strictly left-aligned plain text (zero oval/badge background or border).</li>
    <li><span class="chk-title">Announcements Composer &amp; Categories</span> <span class="arrow">&rarr;</span> Open <strong>Announcements</strong> <span class="arrow">&rarr;</span> Confirm <strong>Publish New Announcement</strong> is collapsed behind <strong>+ New Announcement</strong>, Published Announcements are immediately visible, optional 15 MB attachment works, and <code>Calendar</code> category is absent.</li>
    <li><span class="chk-title">Reports Log Isolation</span> <span class="arrow">&rarr;</span> Open <strong>Reports</strong> <span class="arrow">&rarr;</span> <strong>System Logs</strong> shows 4 columns (<code>Timestamp</code>, <code>Actor / User</code> with email, plain-text <code>Log Category</code>, readable <code>Action Performed</code> — zero document logs, zero <code>[object Object]</code>); <strong>Document Logs</strong> shows 3 isolated columns.</li>
  </ul>

  <h2 class="sub-title">2.4 Campus Admin Portal (/campus-admin &rarr; /[campus]/admin)</h2>
  <ul class="checklist">
    <li><span class="chk-title">Strict 5-Tab Sidebar</span> <span class="arrow">&rarr;</span> Confirm sidebar has strictly 5 tabs: <code>Dashboard</code>, <code>Campus Users</code>, <code>Campus Registrations</code>, <code>Campus Announcements</code>, <code>Campus Reports</code> — zero document features.</li>
    <li><span class="chk-title">Campus Users &rarr; View Details</span> <span class="arrow">&rarr;</span> Click <strong>View Details</strong> on campus users <span class="arrow">&rarr;</span> Profile Picture + Front/Back School ID photos load cleanly for assigned campus users only.</li>
    <li><span class="chk-title">Strict Campus Reports Scope</span> <span class="arrow">&rarr;</span> Open <strong>Campus Reports</strong> <span class="arrow">&rarr;</span> Shows <strong>ONLY</strong> logs from assigned campus; <code>superadmin</code> actions, other Campus Admins' actions, and document/SLA logs are completely excluded.</li>
  </ul>
</div>

<!-- SECTION 2.5 + 2.6 -->
<div class="section-block page-break">
  <h2 class="sub-title" style="margin-top:0;">2.5 End-to-End Document Workflow (Faculty / Staff &harr; RMO &harr; Institutional Management)</h2>
  <ul class="checklist">
    <li>
      <span class="chk-title">Stage 1 — Faculty / Staff Intake (<code>/[campus]/faculty</code>)</span> <span class="arrow">&rarr;</span> Submit a document with locked Sender Name/Office, cascading Destination Campus/Office, eligible recipient (confirm self-assignment is blocked), and optional 15 MB file <span class="arrow">&rarr;</span> SLA input is hidden, status becomes <strong>Pending RMO Verification</strong> (<code>due_at = null</code>, no SLA timer, no active QR slip).
    </li>
    <li>
      <span class="chk-title">Stage 2 — RMO Return &amp; Resubmit (<code>/[campus]/rmo</code>)</span> <span class="arrow">&rarr;</span> RMO opens <strong>Pending Verification</strong> &rarr; clicks <strong>Return to Sender</strong> with required remarks <span class="arrow">&rarr;</span> Faculty/Staff sees red <strong>Returned by RMO</strong> badge + remarks in <strong>Sent by Me</strong> &rarr; clicks <strong>Edit &amp; Resubmit</strong> &rarr; returns to RMO's queue.
    </li>
    <li>
      <span class="chk-title">Stage 3 — RMO Verify &amp; Dispatch (<code>/[campus]/rmo</code>)</span> <span class="arrow">&rarr;</span> RMO reviews attachment (5-min signed URL), sets official <strong>SLA Target</strong> (<code>1–90</code> days), clicks <strong>Verify &amp; Dispatch</strong> <span class="arrow">&rarr;</span> Status becomes <strong>Registered</strong>, SLA timer starts, and <strong>QrSlipModal</strong> opens immediately.
    </li>
    <li>
      <span class="chk-title">Stage 4 — Single-Receive Custody &amp; Forward (<code>/[campus]/faculty</code> or <code>/[campus]/office</code>)</span> <span class="arrow">&rarr;</span> Receiving Faculty/Staff clicks <strong>Receive Document</strong> once (duplicate receive blocked) <span class="arrow">&rarr;</span> Confirm ONLY <strong>Forward</strong> and <strong>Return</strong> appear (<strong>Mark as Processed</strong> is hidden/blocked for Faculty &amp; Staff) <span class="arrow">&rarr;</span> Forward signed copy back to Campus RMO.
    </li>
    <li>
      <span class="chk-title">Stage 5 — RMO Finalization (<code>/[campus]/rmo</code>)</span> <span class="arrow">&rarr;</span> RMO receives returned copy once &rarr; clicks <strong>Mark as Processed</strong> <span class="arrow">&rarr;</span> Document locks permanently (no edits/forwards) and original submitter receives a real-time <strong>ready-for-pickup</strong> notification.
    </li>
    <li>
      <span class="chk-title">Stage 6 — Institutional Management Oversight (<code>/management</code>)</span> <span class="arrow">&rarr;</span> Confirm all 6 tabs (<code>Overview &amp; Delay Alerts</code>, <code>Document Alerts</code>, <code>QR Document Tracker</code>, <code>Bottlenecks &amp; Reports</code>, <code>Document Logs</code>, <code>My Profile</code>) are strictly <strong>read-only</strong> and campus-scoped:
      <ul class="sub-bullets">
        <li><code>pending_rmo_verification</code> and <code>returned_by_rmo</code> docs are excluded from active routing &amp; overdue SLA KPIs.</li>
        <li>Looking up an unverified tracking code in <strong>QR Document Tracker</strong> displays <strong>Pending RMO Verification (QR Slip Inactive)</strong> with zero overdue warnings.</li>
        <li>Clicking <strong>Run SLA Delay Check</strong> executes cleanly without error.</li>
      </ul>
    </li>
  </ul>

  <h2 class="sub-title">2.6 Faculty Live Availability, Student Portal &amp; Public Kiosk</h2>
  <ul class="checklist">
    <li><span class="chk-title">Faculty vs. Staff/RMO Availability Gate</span> <span class="arrow">&rarr;</span> Sign in as <code>faculty</code> &rarr; <strong>Live Availability Control</strong> is visible and updates sync live; sign in as <code>staff</code> and <code>rmo</code> &rarr; <strong>Live Availability Control</strong> is completely hidden and neither appears in Instructor Locator or Kiosk.</li>
    <li><span class="chk-title">Student Portal (<code>/[campus]/student</code>)</span> <span class="arrow">&rarr;</span> Confirm <strong>Announcements</strong> (with attachments), <strong>Instructor Locator</strong> (strictly active <code>faculty</code> only), and <strong>My Profile</strong> work cleanly; confirm students have zero document tracking UI and cannot query <code>/api/documents/lookup</code> (HTTP 403).</li>
    <li><span class="chk-title">Public Campus Kiosk (<code>/[campus]/kiosk</code> — Incognito)</span> <span class="arrow">&rarr;</span> Open logged out in an Incognito window <span class="arrow">&rarr;</span> Public/kiosk announcements, live clock, and live Faculty availability display with zero private student or document data exposed.</li>
  </ul>
</div>

<!-- SECTIONS 3, 4, 5 -->
<div class="section-block page-break">
  <h1 class="sec-title">Section 3: Negative &amp; Security Edge-Case Checks (What MUST Be Blocked)</h1>
  <table>
    <thead>
      <tr>
        <th style="width:5%;">#</th>
        <th style="width:42%;">Negative / Security Test</th>
        <th style="width:45%;">Expected Blocked Behavior</th>
        <th style="width:8%; text-align:center;">Pass</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td>1</td>
        <td><strong>Cross-Campus URL Tampering:</strong> Talisay <code>campus_admin</code> visits <code>/alijis/admin</code> (or Talisay <code>rmo</code> visits <code>/alijis/rmo</code>).</td>
        <td>Redirects back to user's own campus with <code>?error=campus_restricted</code>.</td>
        <td style="text-align:center;"><span class="pass-box"></span></td>
      </tr>
      <tr>
        <td>2</td>
        <td><strong>Route Escalation:</strong> <code>faculty</code>, <code>staff</code>, or <code>student</code> visits <code>/superadmin</code> or <code>/management</code>.</td>
        <td>Redirects immediately to user's default portal with <code>?error=unauthorized</code>.</td>
        <td style="text-align:center;"><span class="pass-box"></span></td>
      </tr>
      <tr>
        <td>3</td>
        <td><strong>Non-RMO Finalization:</strong> <code>faculty</code> or <code>staff</code> attempts to mark a document <code>completed</code>.</td>
        <td><strong>Mark as Processed</strong> hidden in UI and blocked by PostgreSQL trigger <code>enforce_single_receive_custody_flow</code>.</td>
        <td style="text-align:center;"><span class="pass-box"></span></td>
      </tr>
      <tr>
        <td>4</td>
        <td><strong>Self-Assignment:</strong> Sender attempts to assign themselves as recipient.</td>
        <td>Excluded from <code>get_eligible_document_recipients</code> and blocked by DB validation.</td>
        <td style="text-align:center;"><span class="pass-box"></span></td>
      </tr>
      <tr>
        <td>5</td>
        <td><strong>Duplicate Receive Click:</strong> Holder clicks <strong>Receive Document</strong> twice on the same handoff.</td>
        <td>Locked after first receive; DB trigger rejects duplicate receive on same custody step.</td>
        <td style="text-align:center;"><span class="pass-box"></span></td>
      </tr>
      <tr>
        <td>6</td>
        <td><strong>Custody on Unverified Doc:</strong> Attempt to receive/forward a <code>pending_rmo_verification</code> doc.</td>
        <td>Blocked in UI and DB trigger until RMO runs <code>verify_and_dispatch_document</code>.</td>
        <td style="text-align:center;"><span class="pass-box"></span></td>
      </tr>
      <tr>
        <td>7</td>
        <td><strong>Student Lookup API Call:</strong> Logged-in <code>student</code> calls <code>POST /api/documents/lookup</code>.</td>
        <td>API returns HTTP <code>403</code> (unauthorized).</td>
        <td style="text-align:center;"><span class="pass-box"></span></td>
      </tr>
      <tr>
        <td>8</td>
        <td><strong>Kiosk Data Privacy (RA 10173):</strong> Inspect <code>/[campus]/kiosk</code> while logged out.</td>
        <td>Only public announcements &amp; <code>public_faculty_availability</code> returned; zero private PII or docs leak.</td>
        <td style="text-align:center;"><span class="pass-box"></span></td>
      </tr>
    </tbody>
  </table>

  <h1 class="sec-title" style="margin-top:14pt;">Section 4: Global UI/UX Standards Audit</h1>
  <ul class="checklist">
    <li><span class="chk-title">Zero Oval/Pill Badges (<code>rounded-full</code>) on Text or Buttons</span> <span class="arrow">&rarr;</span> Confirm no role labels, status badges, category tags, or buttons use <code>rounded-full</code> (allowed ONLY on circular profile avatars, CHMSU seal, and tiny 10px legend/timeline dots).</li>
    <li><span class="chk-title">Standardized Sidebar Branding &amp; Collapse Toggle</span> <span class="arrow">&rarr;</span> Every portal sidebar displays <strong>SmartCampus CHMSU</strong> and a rounded-square bordered outline around the 3-line sidebar collapse toggle.</li>
    <li><span class="chk-title">Left-Aligned Tables &amp; Clean Formatting</span> <span class="arrow">&rarr;</span> Table headers align left with cell content; roles &amp; log categories render as plain text; zero <code>[object Object]</code> or raw JSON strings appear anywhere.</li>
  </ul>

  <h1 class="sec-title" style="margin-top:14pt;">Section 5: Issue Reporting Template for Teammate</h1>
  <div class="bug-template">### Bug Report — SmartCampus CHMSU QA
- Role / Account Used: (e.g., Faculty — Talisay / email)
- URL / Tab: (e.g., /talisay/faculty -&gt; My Documents)
- Checklist Item Failed: (e.g., Section 2.5 — Stage 2 Return &amp; Resubmit)
- Steps to Reproduce:
  1.
  2.
  3.
- Expected Result:
- Actual Result:
- Console / Network Error Screenshot or Log:</div>
</div>

</body>
</html>`;

fs.writeFileSync(TEMP_HTML, html, "utf8");

const chromeCandidates = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
];

const browserPath = chromeCandidates.find((p) => fs.existsSync(p));
if (!browserPath) {
  throw new Error("No headless Chromium/Chrome/Edge executable found.");
}

const fileUrl = `file:///${TEMP_HTML.replace(/\\/g, "/")}`;

execFileSync(
  browserPath,
  [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    "--print-to-pdf-no-header",
    `--print-to-pdf=${OUTPUT_PDF}`,
    fileUrl,
  ],
  { stdio: "inherit" }
);

fs.unlinkSync(TEMP_HTML);

const stats = fs.statSync(OUTPUT_PDF);
console.log(`Generated: ${OUTPUT_PDF} (${(stats.size / 1024).toFixed(1)} KB)`);
