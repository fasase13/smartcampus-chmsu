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
<title>SmartCampus CHMSU — Teammate System Verification Guide &amp; QA Checklist</title>
<style>
  @page {
    size: A4 portrait;
    margin: 18mm 14mm 16mm 14mm;
    @top-left {
      content: "SmartCampus CHMSU — Teammate QA Verification Guide";
      font-family: "Segoe UI", Inter, -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 7.8pt;
      font-weight: 600;
      color: #475569;
      border-bottom: 0.75pt solid #CBD5E1;
      padding-bottom: 4pt;
      white-space: nowrap;
    }
    @top-right {
      content: "Carlos Hilado Memorial State University";
      font-family: "Segoe UI", Inter, -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 7.8pt;
      color: #64748B;
      border-bottom: 0.75pt solid #CBD5E1;
      padding-bottom: 4pt;
      white-space: nowrap;
    }
    @bottom-left {
      content: "Ground-Truth Codebase QA Checklist • Branch main (93fc58f)";
      font-family: "Segoe UI", Inter, -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 7.4pt;
      color: #64748B;
      border-top: 0.75pt solid #E2E8F0;
      padding-top: 4pt;
      white-space: nowrap;
    }
    @bottom-right {
      content: "Page " counter(page) " of " counter(pages);
      font-family: "Segoe UI", Inter, -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 7.8pt;
      font-weight: 700;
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
    font-size: 8.8pt;
    line-height: 1.46;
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
    padding: 16mm 18mm 14mm 18mm;
    border-bottom: 5pt solid #D97706;
  }

  .cover-brand-row {
    display: flex;
    align-items: center;
    gap: 13pt;
    margin-bottom: 16pt;
  }

  .cover-logo {
    width: 54pt;
    height: 54pt;
    border-radius: 50%;
    background: #FFFFFF;
    padding: 3pt;
    object-fit: contain;
    border: 2pt solid #F59E0B;
  }

  .cover-univ {
    font-size: 9pt;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: #FACC15;
    margin: 0 0 2.5pt 0;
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
    font-size: 8.2pt;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    padding: 3.5pt 9pt;
    border-radius: 5px;
    margin-bottom: 12pt;
  }

  .cover-title {
    font-size: 25pt;
    font-weight: 800;
    line-height: 1.15;
    letter-spacing: -0.02em;
    margin: 0 0 10pt 0;
    color: #FFFFFF;
  }

  .cover-subtitle {
    font-size: 10.5pt;
    line-height: 1.48;
    color: #E2E8F0;
    margin: 0;
    max-width: 162mm;
  }

  .cover-body {
    padding: 11mm 18mm;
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
    padding: 9pt 11pt;
    background: #F8FAFC;
  }

  .cover-card.gold {
    border-left-color: #D97706;
  }

  .cover-card-label {
    font-size: 7.4pt;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: #64748B;
    margin: 0 0 3pt 0;
  }

  .cover-card-value {
    font-size: 9.8pt;
    font-weight: 700;
    color: #0F172A;
    margin: 0 0 2pt 0;
  }

  .cover-card-sub {
    font-size: 8pt;
    color: #475569;
    margin: 0;
  }

  .cover-campuses,
  .cover-toc {
    margin-top: 11pt;
    border: 1pt solid #E2E8F0;
    border-radius: 6px;
    padding: 10pt 12pt;
    background: #FFFFFF;
  }

  .cover-toc {
    background: #F8FAFC;
  }

  .cover-campuses h3,
  .cover-toc h3 {
    font-size: 8pt;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: #143D29;
    margin: 0 0 7pt 0;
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
    padding: 6.5pt 8pt;
  }

  .campus-chip-code {
    font-size: 7.4pt;
    font-weight: 800;
    color: #166534;
    font-family: Consolas, monospace;
  }

  .campus-chip-name {
    font-size: 8.4pt;
    font-weight: 700;
    color: #0F172A;
    margin-top: 2pt;
  }

  .campus-chip-slug {
    font-size: 7.4pt;
    color: #475569;
    font-family: Consolas, monospace;
    margin-top: 2pt;
  }

  .toc-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4.5pt 14pt;
    font-size: 8.2pt;
    color: #334155;
  }

  .cover-footer {
    background: #F1F5F9;
    border-top: 1pt solid #CBD5E1;
    padding: 9pt 18mm;
    display: flex;
    justify-content: space-between;
    font-size: 7.8pt;
    color: #475569;
  }

  /* Content Pages */
  .section-block {
    margin-bottom: 12pt;
  }

  .page-break {
    page-break-before: always;
  }

  h1.sec-title {
    font-size: 13pt;
    font-weight: 800;
    color: #143D29;
    border-bottom: 2pt solid #143D29;
    padding-bottom: 3.5pt;
    margin: 0 0 7pt 0;
    letter-spacing: -0.01em;
    page-break-after: avoid;
  }

  h2.sub-title {
    font-size: 10pt;
    font-weight: 700;
    color: #0F172A;
    background: #F1F5F9;
    border-left: 3.5pt solid #143D29;
    padding: 4.5pt 8pt;
    border-radius: 0 5px 5px 0;
    margin: 10pt 0 6pt 0;
    page-break-after: avoid;
  }

  p.lead {
    font-size: 8.6pt;
    color: #475569;
    margin: 0 0 7pt 0;
  }

  code {
    font-family: Consolas, "Courier New", monospace;
    font-size: 7.9pt;
    background: #F1F5F9;
    border: 0.5pt solid #E2E8F0;
    border-radius: 4px;
    padding: 0.5pt 3pt;
    color: #0F172A;
  }

  .cmd-box {
    background: #0F172A;
    color: #F8FAFC;
    font-family: Consolas, "Courier New", monospace;
    font-size: 8pt;
    line-height: 1.5;
    padding: 7pt 10pt;
    border-radius: 6px;
    margin: 6pt 0 8pt 0;
    page-break-inside: avoid;
  }

  .callout {
    border: 1pt solid #BBF7D0;
    border-left: 3.5pt solid #143D29;
    background: #F0FDF4;
    border-radius: 6px;
    padding: 7.5pt 10pt;
    margin: 7pt 0;
    page-break-inside: avoid;
  }

  .callout.gold {
    border-color: #FDE68A;
    border-left-color: #D97706;
    background: #FFFBEB;
  }

  .callout-title {
    font-size: 8.3pt;
    font-weight: 700;
    color: #143D29;
    margin: 0 0 2.5pt 0;
  }

  .callout.gold .callout-title {
    color: #92400E;
  }

  /* Checklist Items */
  ul.checklist {
    list-style: none;
    margin: 0 0 7pt 0;
    padding: 0;
  }

  ul.checklist li {
    position: relative;
    padding: 4.5pt 8pt 4.5pt 21pt;
    margin-bottom: 4pt;
    border: 0.75pt solid #E2E8F0;
    border-radius: 5px;
    background: #FFFFFF;
    page-break-inside: avoid;
  }

  ul.checklist li::before {
    content: "";
    position: absolute;
    left: 6.5pt;
    top: 6pt;
    width: 9pt;
    height: 9pt;
    border: 1.2pt solid #143D29;
    border-radius: 2px;
    background: #FFFFFF;
  }

  .chk-title {
    font-weight: 700;
    color: #0F172A;
  }

  /* Test Scenario Cards */
  .test-card {
    border: 1pt solid #CBD5E1;
    border-radius: 6px;
    overflow: hidden;
    margin-bottom: 9pt;
    background: #FFFFFF;
    page-break-inside: avoid;
  }

  .test-card-header {
    background: #143D29;
    color: #FFFFFF;
    padding: 5.5pt 9pt;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8pt;
  }

  .test-card-title {
    font-size: 9.2pt;
    font-weight: 700;
    margin: 0;
  }

  .test-pf {
    display: flex;
    align-items: center;
    gap: 9pt;
    font-size: 7.8pt;
    font-weight: 700;
    color: #FDE68A;
    white-space: nowrap;
  }

  .pf-box {
    display: inline-block;
    width: 8.5pt;
    height: 8.5pt;
    border: 1.1pt solid #FDE68A;
    border-radius: 2px;
    vertical-align: -1.2pt;
    margin-right: 3pt;
  }

  .test-card-body {
    padding: 7pt 9.5pt;
  }

  .test-steps {
    margin: 0 0 6pt 14pt;
    padding: 0;
    font-size: 8.3pt;
    color: #1E293B;
  }

  .test-steps li {
    margin-bottom: 2.5pt;
  }

  .test-expected {
    background: #F0FDF4;
    border-left: 3pt solid #058A46;
    border-radius: 4px;
    padding: 5pt 8pt;
    font-size: 8.1pt;
    color: #14532D;
  }

  /* Tables */
  table {
    width: 100%;
    border-collapse: collapse;
    margin: 5pt 0 9pt 0;
    font-size: 8pt;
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
    padding: 5pt 6.5pt;
    border: 0.75pt solid #143D29;
  }

  td {
    padding: 5pt 6.5pt;
    border: 0.75pt solid #CBD5E1;
    vertical-align: top;
  }

  tbody tr:nth-child(even) {
    background: #F8FAFC;
  }

  .pass-box {
    display: inline-block;
    width: 9.5pt;
    height: 9.5pt;
    border: 1.2pt solid #143D29;
    border-radius: 2px;
    vertical-align: -1.5pt;
  }

  .issue-row td {
    height: 28pt;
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
    <div class="cover-kicker">Teammate System Verification Guide &amp; QA Checklist</div>
    <h1 class="cover-title">System Verification &amp; Printable QA Checklist</h1>
    <p class="cover-subtitle">
      End-to-end verification handbook covering all 6 active user roles, the Public Campus Kiosk,
      tiered Campus &amp; Central RMO document routing, single-page QR slip printing, Supabase Realtime sync,
      and UI/security standards verified directly against the live codebase.
    </p>
  </div>

  <div class="cover-body">
    <div>
      <div class="cover-grid">
        <div class="cover-card">
          <p class="cover-card-label">Codebase Baseline</p>
          <p class="cover-card-value">Branch: main (93fc58f)</p>
          <p class="cover-card-sub">Next.js 16 App Router + Supabase Cloud + Tailwind CSS</p>
        </div>
        <div class="cover-card gold">
          <p class="cover-card-label">Verification Scope</p>
          <p class="cover-card-value">6 Active Roles + Public Kiosk</p>
          <p class="cover-card-sub">Tiered RMO, Staff/Faculty Separation, Announcements &amp; Realtime</p>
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
        <h3>Checklist Contents</h3>
        <div class="toc-grid">
          <div><strong>Section 1:</strong> Quick Start &amp; Active Roles Table</div>
          <div><strong>Test 4:</strong> Faculty Availability &amp; Recipient Decoupling</div>
          <div><strong>Section 2:</strong> Global UI, Sidebars &amp; Route Isolation</div>
          <div><strong>Test 5:</strong> Unified Announcements &amp; Advisory Filter</div>
          <div><strong>Test 1:</strong> Registration, Cascading Forms &amp; Approval</div>
          <div><strong>Test 6:</strong> RMO Oversight, Alerts, Trail &amp; Doc Logs</div>
          <div><strong>Test 2:</strong> End-to-End Tiered RMO Document Lifecycle</div>
          <div><strong>Tests 7–8:</strong> Admin Portals, Realtime &amp; Profile Sync</div>
          <div><strong>Test 3:</strong> Printable QR Slip &amp; 1-Page Print Isolation</div>
          <div><strong>Section 4:</strong> Security Checks, QA Sign-Off &amp; Issue Log</div>
        </div>
      </div>
    </div>

    <div class="callout gold">
      <p class="callout-title">How to Use This Guide</p>
      <p style="margin:0; font-size:8.1pt; color:#78350F;">
        Print this PDF for tabletop QA or check off items interactively in <code>docs/TEAMMATE_SYSTEM_CHECK_GUIDE.md</code>.
        Every route, sidebar label, table column, and workflow rule below is verified against the active <code>src/</code> and <code>supabase/</code> codebase.
      </p>
    </div>
  </div>

  <div class="cover-footer">
    <span>SmartCampus CHMSU QA Team</span>
    <span>Ground-Truth Codebase Edition &bull; No Secrets Included</span>
  </div>
</div>

<!-- SECTION 1: QUICK START & ROLES -->
<div class="section-block">
  <h1 class="sec-title">1. Quick Start &amp; Testing Environment Setup</h1>
  <p class="lead">Run the pre-flight commands from the project root and prepare two browser windows to verify live Supabase Realtime sync.</p>

  <div class="cmd-box">git pull origin main
npm install
npm run dev
# If stale build cache appears after pulling route/component updates:
Remove-Item -Recurse -Force .next; npm run dev</div>

  <ul class="checklist">
    <li><span class="chk-title">Pre-Flight Verification:</span> Confirm <code>git log -1 --oneline</code> is on <code>93fc58f</code> (or newer), <code>.env.local</code> points to the shared Supabase project (never share secrets/passwords), and <code>http://localhost:3000</code> loads with zero console errors.</li>
    <li><span class="chk-title">Multi-Window Realtime Setup:</span> Keep <strong>Window A (Normal)</strong> signed in as Sender/Staff/Faculty/Admin and <strong>Window B (Incognito/Second Profile)</strong> signed in as RMO, Recipient, Student, or Public Kiosk to observe live <code>useSupabaseRealtime</code> updates without manual refreshes.</li>
  </ul>

  <h2 class="sub-title">Active Roles, Login URLs &amp; Campus Scope</h2>
  <table>
    <thead>
      <tr>
        <th style="width:19%;">Role</th>
        <th style="width:16%;">Tier / Label</th>
        <th style="width:17%;">Login URL</th>
        <th style="width:18%;">Portal Route</th>
        <th style="width:30%;">Campus Scope</th>
      </tr>
    </thead>
    <tbody>
      <tr><td><code>superadmin</code></td><td>System Admin</td><td><code>/sys-admin</code></td><td><code>/superadmin</code></td><td>All 4 Campuses (University-Wide)</td></tr>
      <tr><td><code>campus_admin</code></td><td>Campus Admin</td><td><code>/campus-admin</code></td><td><code>/[campus]/admin</code></td><td>Assigned Campus Only</td></tr>
      <tr><td><code>rmo</code> (<code>central</code>)</td><td>Central RMO</td><td><code>/login/talisay</code></td><td><code>/talisay/rmo</code></td><td>Talisay Same-Campus + All Cross-Campus Docs + 4-Campus Oversight</td></tr>
      <tr><td><code>rmo</code> (<code>campus</code>)</td><td>Campus RMO</td><td><code>/login/[campus]</code></td><td><code>/[campus]/rmo</code></td><td>Assigned Campus Same-Campus Docs &amp; Local Oversight</td></tr>
      <tr><td><code>faculty</code></td><td>Faculty</td><td><code>/login/[campus]</code></td><td><code>/[campus]/faculty</code></td><td>Assigned Campus + Live Kiosk Availability</td></tr>
      <tr><td><code>staff</code></td><td>Staff</td><td><code>/login/[campus]</code></td><td><code>/[campus]/staff</code></td><td>Assigned Campus (Documents &amp; Announcements)</td></tr>
      <tr><td><code>student</code></td><td>Student</td><td><code>/login/[campus]</code></td><td><code>/[campus]/student</code></td><td>Assigned Campus (Announcements &amp; Instructors)</td></tr>
      <tr><td><em>Public</em></td><td>Public Kiosk</td><td><em>None</em></td><td><code>/[campus]/kiosk</code></td><td>Selected Campus (<code>talisay</code>, <code>alijis</code>, <code>binalbagan</code>, <code>fortune-towne</code>)</td></tr>
    </tbody>
  </table>
</div>

<!-- SECTION 2: GLOBAL UI, SIDEBARS & ROUTE ISOLATION -->
<div class="section-block page-break">
  <h1 class="sec-title">2. Global UI, Navigation &amp; Design System Checklist</h1>

  <h2 class="sub-title">2.1 Exact Sidebar Navigation Menus &amp; Top Profile Card</h2>
  <p class="lead">Confirm zero truncated labels, zero numeric count badges next to <strong>Dashboard</strong>, and that the clickable top <strong>User Profile Card</strong> displays the user's <strong>profile picture / initials avatar beside their Full Name &amp; Email</strong>.</p>
  <ul class="checklist">
    <li><span class="chk-title">Student (<code>/[campus]/student</code>):</span> <code>Announcements</code>, <code>Instructors</code></li>
    <li><span class="chk-title">Staff (<code>/[campus]/staff</code>):</span> <code>Dashboard</code>, <code>My Documents</code>, <code>Announcements</code>, <code>Records</code></li>
    <li><span class="chk-title">Faculty (<code>/[campus]/faculty</code>):</span> <code>Dashboard</code>, <code>My Documents</code>, <code>Announcements</code>, <code>Availability Status</code>, <code>Records</code></li>
    <li><span class="chk-title">RMO (<code>/[campus]/rmo</code>):</span> <code>Dashboard</code> <em>(no count badge)</em>, <code>Document Verification</code>, <code>My Documents</code>, <code>Track Document</code>, <code>Announcements</code>, <code>Records</code>, <code>Reports</code></li>
    <li><span class="chk-title">Campus Admin (<code>/[campus]/admin</code>):</span> <code>Dashboard</code>, <code>Platform Users</code>, <code>Registrations</code>, <code>Announcements</code>, <code>Records</code>, <code>Reports</code></li>
    <li><span class="chk-title">System Admin (<code>/superadmin</code>):</span> <code>Dashboard</code>, <code>Platform Users</code>, <code>Registrations</code>, <code>Announcements</code>, <code>System Settings</code>, <code>Records</code>, <code>Reports</code></li>
    <li><span class="chk-title">Public Kiosk (<code>/[campus]/kiosk</code>):</span> 3-item top navbar (<code>Announcements</code>, <code>University Calendar &amp; Events</code>, <code>Instructor Availability</code>) and <strong>no bottom privacy footer</strong>.</li>
  </ul>

  <h2 class="sub-title">2.2 Strict Plain-Text &amp; Zero-Oval Standards</h2>
  <ul class="checklist">
    <li><span class="chk-title">Zero <code>rounded-full</code> Ovals on Text/Controls:</span> No status, role, category, filter button, or School ID uses oval pill shapes (only circular profile avatars and CHMSU seal).</li>
    <li><span class="chk-title">Plain-Text Status, Role &amp; School ID:</span> In <strong>Platform Users</strong>, <strong>User Details</strong>, <strong>Registrations</strong>, <strong>Records</strong>, and <strong>Document Alerts</strong>, statuses render as semantic colored plain text only (emerald/amber/red) with zero background fill or border.</li>
  </ul>

  <h2 class="sub-title">2.3 Route Isolation &amp; Role Separation</h2>
  <ul class="checklist">
    <li><span class="chk-title">Staff Route Isolation:</span> Logged in as <code>staff</code>, portal resolves strictly to <code>/[campus]/staff</code>; visiting <code>/[campus]/faculty</code> redirects to <code>/[campus]/staff</code>.</li>
    <li><span class="chk-title">Faculty Route Isolation:</span> Logged in as <code>faculty</code>, portal resolves strictly to <code>/[campus]/faculty</code>; visiting <code>/[campus]/staff</code> redirects to <code>/[campus]/faculty</code>.</li>
    <li><span class="chk-title">Campus &amp; Role Guards:</span> Cross-campus URL tampering or unauthorized visits to <code>/superadmin</code> or <code>/[campus]/admin</code> redirect cleanly back to the user's own campus portal.</li>
  </ul>
</div>

<!-- SECTION 3: TESTS 1-4 -->
<div class="section-block page-break">
  <h1 class="sec-title">3. Step-by-Step Functional Test Scenarios (Tests 1–4)</h1>

  <div class="test-card">
    <div class="test-card-header">
      <h3 class="test-card-title">Test 1 — Account Registration, Cascading Dropdowns &amp; Approval Flow</h3>
      <div class="test-pf"><span><span class="pf-box"></span>Pass</span><span><span class="pf-box"></span>Fail</span></div>
    </div>
    <div class="test-card-body">
      <ol class="test-steps">
        <li>Register via <code>/register</code> &rarr; <code>/register/complete</code>: confirm <strong>Student</strong> shows <strong>College / Department &rarr; Program</strong>; <strong>Staff / Faculty / RMO</strong> shows <strong>Office Category &rarr; Office</strong> filtered by campus.</li>
        <li>Upload Front &amp; Back School ID photos (&le; 5 MB) &rarr; verify hold screen at <code>/pending-approval</code>.</li>
        <li>As Admin, open <strong>Registrations</strong>: verify 6 columns (<code>School ID</code>, <code>Full Name</code> + Office/Dept, <code>Campus</code>, <code>Role</code>, <code>Submitted</code>, <code>Action</code>).</li>
        <li>Click <strong>View ID &amp; Details</strong>: confirm plain-text Role &amp; School ID (no ovals/boxes), zoomable Front/Back IDs, and test <strong>Return</strong>, <strong>Reject</strong>, and <strong>Activate Account</strong>.</li>
      </ol>
      <div class="test-expected"><strong>Expected:</strong> Cascading dropdowns match campus directory; returned applicants can edit &amp; resubmit; activated users route straight to their portal.</div>
    </div>
  </div>

  <div class="test-card">
    <div class="test-card-header">
      <h3 class="test-card-title">Test 2 — End-to-End Tiered RMO Document Lifecycle (Same-Campus &amp; Cross-Campus)</h3>
      <div class="test-pf"><span><span class="pf-box"></span>Pass</span><span><span class="pf-box"></span>Fail</span></div>
    </div>
    <div class="test-card-body">
      <ol class="test-steps">
        <li><strong>Submission (<code>My Documents &rarr; + Register Document</code>):</strong> Confirm <code>ASSIGN RECIPIENT (OPTIONAL)</code> lists <strong>Recipient Name ONLY</strong> (no office/role suffix; default <code>Unassigned (Office Queue)</code>). Submit with optional attachment.</li>
        <li><strong>Pre-Verification Hold:</strong> Document sits in sender's <strong>Pending Verification</strong>; recipient receives <strong>no premature notification</strong>.</li>
        <li><strong>Tiered RMO Routing:</strong> <em>Same-Campus</em> doc appears in local <strong>Campus RMO &rarr; Document Verification</strong>; <em>Cross-Campus</em> doc (e.g., Fortune Towne &rarr; Talisay) appears in <strong>Central RMO &rarr; Document Verification</strong>.</li>
        <li><strong>Verification &amp; Dispatch:</strong> Test <strong>Return to Sender</strong> (edit &amp; resubmit) and <strong>Verify &amp; Dispatch</strong> (set SLA target &rarr; activates QR slip &amp; notifies recipient).</li>
        <li><strong>Single-Receive Custody &amp; Sender Closing:</strong> Recipient clicks <strong>Receive Document</strong> once (duplicate blocked) &rarr; only <strong>Forward</strong> &amp; <strong>Return</strong> appear &rarr; forwards signed copy back to original sender &rarr; original sender clicks <strong>Receive Document</strong> &rarr; <strong>Completed</strong>.</li>
        <li><strong>Records Lock &amp; Separation:</strong> Completed doc immediately leaves <strong>My Documents</strong> and enters <strong>Records</strong>. Confirm RMO <strong>My Documents</strong> has 3 active tabs only (no <code>Processed Records</code> tab) and excludes docs RMO only verified. Confirm <strong>Records</strong> &amp; <strong>View Record</strong> show <strong>FROM (SENDER)</strong> and actual <strong>TO (RECIPIENT)</strong> name (not <code>Office Queue</code>) + readable vertical Routing History.</li>
      </ol>
      <div class="test-expected"><strong>Expected:</strong> Strict pre-verification, Campus vs. Central RMO routing, single-receive custody, sender closing, and clean active vs. archived separation.</div>
    </div>
  </div>

  <div class="test-card">
    <div class="test-card-header">
      <h3 class="test-card-title">Test 3 — Printable QR Routing Slip &amp; 1-Page Print Isolation</h3>
      <div class="test-pf"><span><span class="pf-box"></span>Pass</span><span><span class="pf-box"></span>Fail</span></div>
    </div>
    <div class="test-card-body">
      <ol class="test-steps">
        <li>Open <strong>QR Slip</strong> on a completed cross-campus document (e.g., Fortune Towne &rarr; Talisay HRMO).</li>
        <li>Verify <code>ORIGIN</code> shows origin campus/office and <code>DESTINATION</code> shows true target destination campus/office (never reverting to sender's campus after completion).</li>
        <li>Click <strong>Print Slip</strong> and inspect browser Print Preview.</li>
      </ol>
      <div class="test-expected"><strong>Expected:</strong> Print preview outputs <strong>1 clean sheet of paper</strong> containing ONLY the Official Document Routing Slip (zero background Records table, sidebar, or modal buttons).</div>
    </div>
  </div>

  <div class="test-card">
    <div class="test-card-header">
      <h3 class="test-card-title">Test 4 — Faculty Availability Status &amp; Recipient Dropdown Decoupling</h3>
      <div class="test-pf"><span><span class="pf-box"></span>Pass</span><span><span class="pf-box"></span>Fail</span></div>
    </div>
    <div class="test-card-body">
      <ol class="test-steps">
        <li>As Faculty, open <strong>Availability Status</strong> &rarr; confirm <code>ROOM / OFFICE LOCATION</code> is <strong>locked / read-only</strong> (synced from verified profile).</li>
        <li>Toggle through <code>Available</code>, <code>In Class</code>, <code>In Meeting</code>, <code>On Leave</code>, <code>Offline</code> and save &rarr; verify live sync on Student <strong>Instructors</strong> &amp; Public Kiosk <strong>Instructor Availability</strong>.</li>
        <li>Open <strong>Register Document</strong> and select the faculty member's campus &amp; office.</li>
      </ol>
      <div class="test-expected"><strong>Expected:</strong> Office location cannot be overwritten; faculty member <strong>still appears in the recipient dropdown</strong> regardless of live consultation availability status.</div>
    </div>
  </div>
</div>

<!-- SECTION 3: TESTS 5-8 -->
<div class="section-block page-break">
  <h1 class="sec-title">3. Step-by-Step Functional Test Scenarios (Tests 5–8)</h1>

  <div class="test-card">
    <div class="test-card-header">
      <h3 class="test-card-title">Test 5 — Unified Announcements Across All Portals &amp; Advisory Category</h3>
      <div class="test-pf"><span><span class="pf-box"></span>Pass</span><span><span class="pf-box"></span>Fail</span></div>
    </div>
    <div class="test-card-body">
      <ol class="test-steps">
        <li>Open <strong>Announcements</strong> across Student, Staff, Faculty, RMO, Campus Admin, System Admin, and Public Kiosk.</li>
        <li>Confirm every view has a <strong>Search announcements...</strong> input and 6 rectangular (<code>rounded-lg</code>) filter buttons in order: <code>All</code>, <code>General</code>, <code>Academic</code>, <code>Emergency</code>, <code>Event</code>, <code>Advisory</code>.</li>
        <li>Create a new announcement with category <strong>Advisory</strong> and an image or PDF attachment.</li>
        <li>Confirm <strong>University-Wide</strong> and <strong>Campus</strong> notices appear in <strong>All Announcements</strong> and attachments preview/download cleanly everywhere.</li>
      </ol>
      <div class="test-expected"><strong>Expected:</strong> Consistent search, all 6 category filters (including <code>Advisory</code>), University-Wide visibility, and working attachments across every portal and Kiosk.</div>
    </div>
  </div>

  <div class="test-card">
    <div class="test-card-header">
      <h3 class="test-card-title">Test 6 — RMO Oversight (Dashboard, Track Document &amp; Reports)</h3>
      <div class="test-pf"><span><span class="pf-box"></span>Pass</span><span><span class="pf-box"></span>Fail</span></div>
    </div>
    <div class="test-card-body">
      <ol class="test-steps">
        <li><strong>Dashboard:</strong> Check live KPI cards, Campus filter (Central RMO only), <strong>Run SLA Delay Check</strong>, and Active SLA Delay Alerts.</li>
        <li><strong>Track Document &rarr; Document Alerts:</strong> Confirm ONLY delayed/overdue active docs appear (zero completed/on-time docs, no <code>Overdue Only</code> button), plain red text status, and readable <strong>Trail</strong> modal.</li>
        <li><strong>Track Document &rarr; QR Document Tracker:</strong> Test manual Tracking Code lookup and webcam QR scanner.</li>
        <li><strong>Reports &rarr; Document Logs:</strong> Check actor names on <code>Marked as Processed</code>, <code>Completed</code>, <code>Received</code>, <code>Forwarded</code>, and <code>Verified &amp; Dispatched</code>.</li>
      </ol>
      <div class="test-expected"><strong>Expected:</strong> User-performed actions display the <strong>actual user's Full Name + Email</strong> across campuses; <strong>System</strong> appears ONLY for automated <code>SLA Delay Flagged</code> events.</div>
    </div>
  </div>

  <div class="test-card">
    <div class="test-card-header">
      <h3 class="test-card-title">Test 7 — Campus Admin &amp; System Admin Portals</h3>
      <div class="test-pf"><span><span class="pf-box"></span>Pass</span><span><span class="pf-box"></span>Fail</span></div>
    </div>
    <div class="test-card-body">
      <ol class="test-steps">
        <li><strong>Platform Users:</strong> Confirm 7 columns (<code>User</code> + School ID underneath, <code>Email</code>, <code>Office / Department</code>, <code>Role</code>, <code>Campus</code>, plain-text <code>Status</code>, <code>Manage</code>). Open <strong>View Details</strong> &rarr; confirm Campus is populated and zero ovals appear.</li>
        <li><strong>Records:</strong> Test <code>User Records</code> &amp; <code>Document Records</code> (campus-scoped for Campus Admin; 4-campus filterable for System Admin) and readable <strong>View Record</strong> modal.</li>
        <li><strong>Reports &amp; Settings:</strong> Verify <code>System Logs</code> &amp; <code>Document Logs</code>; on System Admin, toggle <strong>Maintenance Mode</strong> under <code>System Settings</code>.</li>
      </ol>
      <div class="test-expected"><strong>Expected:</strong> Clean 7-column tables, populated Campus in User Details, strict campus isolation for Campus Admin, and working Maintenance Mode.</div>
    </div>
  </div>

  <div class="test-card">
    <div class="test-card-header">
      <h3 class="test-card-title">Test 8 — Supabase Realtime &amp; Profile Management</h3>
      <div class="test-pf"><span><span class="pf-box"></span>Pass</span><span><span class="pf-box"></span>Fail</span></div>
    </div>
    <div class="test-card-body">
      <ol class="test-steps">
        <li>With two sessions side-by-side, publish an announcement, toggle faculty availability, or forward/complete a document &rarr; observe live UI &amp; <code>LiveNotificationBell</code> updates with zero page reload.</li>
        <li>Click top sidebar profile card &rarr; open <strong>My Profile</strong> &rarr; upload/replace profile avatar &rarr; confirm sidebar avatar updates immediately; verify 6-digit OTP password reset flow is accessible.</li>
      </ol>
      <div class="test-expected"><strong>Expected:</strong> Instant cross-session Realtime sync, live sidebar avatar refresh, and accessible 6-digit OTP password change flow.</div>
    </div>
  </div>
</div>

<!-- SECTION 4: SECURITY CHECKS, SIGN-OFF & ISSUE LOG -->
<div class="section-block page-break">
  <h1 class="sec-title">4. Security Edge-Case Checks, QA Sign-Off &amp; Issue Log</h1>

  <h2 class="sub-title" style="margin-top:4pt;">Quick Security &amp; Negative Checks (Must Be Blocked)</h2>
  <table>
    <thead>
      <tr>
        <th style="width:5%;">#</th>
        <th style="width:41%;">Negative / Security Check</th>
        <th style="width:46%;">Expected Blocked Behavior</th>
        <th style="width:8%; text-align:center;">Pass</th>
      </tr>
    </thead>
    <tbody>
      <tr><td>1</td><td>Logged-out visit to <code>/talisay/rmo</code>, <code>/talisay/staff</code>, or <code>/superadmin</code></td><td>Redirects to login; zero private data exposed.</td><td style="text-align:center;"><span class="pass-box"></span></td></tr>
      <tr><td>2</td><td>Logged-in <code>student</code> calls <code>POST /api/documents/lookup</code></td><td>Returns HTTP <code>403</code> Unauthorized.</td><td style="text-align:center;"><span class="pass-box"></span></td></tr>
      <tr><td>3</td><td>Sender attempts to self-assign in <code>ASSIGN RECIPIENT</code></td><td>Excluded by <code>get_eligible_document_recipients</code> RPC.</td><td style="text-align:center;"><span class="pass-box"></span></td></tr>
      <tr><td>4</td><td>Recipient clicks <strong>Receive Document</strong> twice on same handoff</td><td>Blocked in UI &amp; enforced by PostgreSQL custody trigger.</td><td style="text-align:center;"><span class="pass-box"></span></td></tr>
      <tr><td>5</td><td>Public Kiosk (<code>/[campus]/kiosk</code>) opened in Incognito</td><td>Shows public announcements &amp; opted-in faculty only; zero PII/docs.</td><td style="text-align:center;"><span class="pass-box"></span></td></tr>
    </tbody>
  </table>

  <h2 class="sub-title">Printable QA Sign-Off</h2>
  <table>
    <tbody>
      <tr>
        <td style="width:24%; font-weight:700; background:#F8FAFC;">Tester Name</td>
        <td style="width:26%;"></td>
        <td style="width:20%; font-weight:700; background:#F8FAFC;">Date Tested</td>
        <td style="width:30%;"></td>
      </tr>
      <tr>
        <td style="font-weight:700; background:#F8FAFC;">Environment</td>
        <td colspan="3"><span class="pass-box"></span> Localhost (<code>npm run dev</code>) &nbsp;&nbsp;&nbsp; <span class="pass-box"></span> Staging / Preview &nbsp;&nbsp;&nbsp; <span class="pass-box"></span> Production</td>
      </tr>
      <tr>
        <td style="font-weight:700; background:#F8FAFC;">Browser(s) Used</td>
        <td colspan="3"></td>
      </tr>
      <tr>
        <td style="font-weight:700; background:#F8FAFC;">Overall Status</td>
        <td colspan="3"><span class="pass-box"></span> <strong>PASS</strong> — Ready for Deployment &nbsp;&nbsp;&nbsp;&nbsp; <span class="pass-box"></span> <strong>NEEDS FIXES</strong> — See Issue Log Below</td>
      </tr>
    </tbody>
  </table>

  <h2 class="sub-title">Issue Log Table</h2>
  <table>
    <thead>
      <tr>
        <th style="width:7%;">#</th>
        <th style="width:15%;">Role / Portal</th>
        <th style="width:16%;">URL</th>
        <th style="width:25%;">Steps to Reproduce</th>
        <th style="width:25%;">Expected vs. Actual</th>
        <th style="width:12%;">Severity</th>
      </tr>
    </thead>
    <tbody>
      <tr class="issue-row"><td>1</td><td></td><td></td><td></td><td></td><td></td></tr>
      <tr class="issue-row"><td>2</td><td></td><td></td><td></td><td></td><td></td></tr>
      <tr class="issue-row"><td>3</td><td></td><td></td><td></td><td></td><td></td></tr>
      <tr class="issue-row"><td>4</td><td></td><td></td><td></td><td></td><td></td></tr>
      <tr class="issue-row"><td>5</td><td></td><td></td><td></td><td></td><td></td></tr>
      <tr class="issue-row"><td>6</td><td></td><td></td><td></td><td></td><td></td></tr>
    </tbody>
  </table>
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
