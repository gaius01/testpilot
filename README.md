# TestPilot – Test Case Management and Execution Tool

TestPilot is a lightweight QA tool for organising test cases, running them, recording results, tracking defects and producing test reports. Sign in to keep your projects in a real database (Supabase, with per-user security rules), or try the demo with no account.

It is a portfolio project. It shows a complete QA workflow (**test design → execution → defect reporting → regression/retest → reporting**) in a small, maintainable codebase with its own automated tests.

**Live app: https://testpilot-two-liard.vercel.app/** (mirror: https://gaius01.github.io/testpilot/): create an account to save your work, or choose *Try the demo* to explore a sample project without signing up (demo changes stay in your browser).

[![Test and deploy](https://github.com/gaius01/testpilot/actions/workflows/deploy.yml/badge.svg)](https://github.com/gaius01/testpilot/actions/workflows/deploy.yml) ![React](https://img.shields.io/badge/React-18-blue) ![TypeScript](https://img.shields.io/badge/TypeScript-strict-blue) ![Tests](https://img.shields.io/badge/tests-145%20passing-brightgreen)

---

## Features

| Area | What you can do |
|---|---|
| **Project picker** | After signing in you land on a full-screen picker with a tile for every project (its stage, case and open-bug counts, QA engineer) and an **Add project** tile. Click the **✈ TestPilot** logo in the sidebar to come back to it (home). |
| **Requirements (PRDs)** | Keep each feature's PRD in its project, with a link to its ticket (Jira, Trello, Confluence…). Paste it or load it from a .txt, .md, .html or Word (.docx) file. Add test cases for a PRD any way you like: **write** them, **upload** a file, or (optionally) **generate** them with DeepSeek. Every case can be linked to its PRD, and each PRD lists its cases. |
| **Projects** | Create, edit and delete test projects with descriptions and the **QA engineer** responsible (required; shown on every report and used as the default tester). Organise test cases by module/feature. See case counts per project and per module. |
| **Test cases** | Create, view, edit, duplicate and delete test cases. Fields: Test Case ID, Module, Feature, Test Scenario, Preconditions, Test Steps, Test Data, Expected Result, Priority, Test Type, Status. Search and filter the list. Suggest the next free ID. |
| **Import & AI** | Create test cases from a CSV, Excel or JSON file, or paste the reply from an AI tool (ChatGPT, Claude, Gemini…). A built-in prompt and CSV template tell the AI exactly what to produce. A preview shows every row, flags problems, lets you remove rows, and imports into the current project or a brand-new one. Imported cases are ordinary test cases you can edit. |
| **Environments** | Each project moves through an ordered list of environments (default **Dev → UAT → Production**, editable). Results are recorded in the current environment. **Move to UAT / Production** is enabled only when every in-scope case has passed there and no defect is open; the next environment gets the same test cases, each *Not executed*; its runs and bugs are its own, and earlier results and bugs stay with the environment they happened in. Each move records who, when and a note. |
| **Execution** | Execute a test case beside its read-only definition. Record Actual Result, status (**Passed / Failed / Blocked**), tester notes, execution date, tester and an evidence attachment. Edit or delete individual runs. Every run is kept as history. |
| **Defects** | After a failure, raise a defect pre-filled from the test case and the failed run. Fields: Bug ID, title, description, module, preconditions, steps to reproduce, expected/actual result, severity, priority, environment, evidence, status. Link defects to test cases. Filter by module, severity, priority and status. Open a styled **bug report** for one defect or every filtered defect, save it as PDF (one report per page) or download it as HTML to share. |
| **Dashboard** | Total, Passed, Failed, Blocked and Not Executed counts, execution progress, pass rate, defects raised and severity breakdown, plus a per-module table. Filter by module, priority, test type and execution status. |
| **Reports** | Export test cases to Excel. Export execution results to Excel (Summary, Execution Results, Execution History and Defects sheets). Preview or download a readable HTML report, view execution history and copy a plain-text summary. |
| **Accounts and data** | Email sign-up with confirmation, sign-in and password reset. Each account has a private workspace saved to the database as you work, and evidence files go to private file storage (up to 10 MB). Download a JSON backup, restore from a backup, or load the sample data. |

## Getting started

Requirements: **Node.js 20+** (developed on Node 22).

```bash
npm install
npm run dev          # start the app at http://localhost:5173
```

Without Supabase settings the app runs in **browser-only mode** (data in `localStorage`, no sign-in). To use a Supabase backend, create `.env.local`:

```bash
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<publishable / anon key>   # public key; never the service_role/secret key
```

and apply the schema with the Supabase CLI: `npx supabase link --project-ref <ref>` then `npx supabase db push`. The migration in `supabase/migrations/` creates the tables, constraints, row level security policies and the private `evidence` storage bucket.

**AI generation (optional).** Generating test cases with DeepSeek runs through the Supabase Edge Function in `supabase/functions/deepseek/`, which keeps each user's DeepSeek key on the server: deploy it with `npx supabase functions deploy deepseek`. Without it, everything else works, and you can still write or upload test cases.

On first launch the app loads a realistic sample project (see below) so every screen has data to explore. Use **Reports → Data backup → Reset to sample data** to restore it at any time.

| Script | Purpose |
|---|---|
| `npm run dev` | Start the development server |
| `npm test` | Run the automated test suite once (Vitest) |
| `npm run test:watch` | Run the tests in watch mode |
| `npm run typecheck` | Type-check the whole project in strict mode |
| `npm run build` | Type-check and build a production bundle to `dist/` |
| `npm run preview` | Serve the production build |
| `npm run samples` | Regenerate the sample exports in `samples/` |

Every push to `main` runs the typecheck, the test suite and the build in GitHub Actions, then deploys to GitHub Pages only if they all pass.

## Sample project and deliverables

The built-in sample is **ShopEase Web Store – Release 2.4**, an e-commerce release tested over two cycles: an initial run on 1–5 Dec, then a regression/retest cycle on 10–15 Dec after fixes were deployed.

- **25 test cases** across 6 modules: Authentication, Product Search, Shopping Cart, Checkout, Payments API and User Profile. They cover Functional, Regression, Smoke, Integration, Negative, API and UI testing, including a security check and a deprecated case.
- **26 executions**, including retests where the result changes. For example, TC-CART-002 failed and then passed after its bug was fixed, while TC-CHK-001 failed again on the retest.
- **7 defects** at every severity, in statuses from New to Closed. They include one exploratory defect with no linked test case.

Pre-generated outputs are in [`samples/`](samples/):

| File | Contents |
|---|---|
| `ShopEase_test-cases.xlsx` | Test case export |
| `ShopEase_execution-results.xlsx` | Summary, results, history and defects workbook |
| `ShopEase_execution-report.html` | HTML test execution report (open in any browser) |
| `ShopEase_execution-summary.txt` | Plain-text summary for status emails |
| `testpilot-sample-backup.json` | Full data set; can be restored via **Reports → Restore from backup** |

## Importing test cases (and generating them with AI)

**Test Cases → Import from file / AI**, or *Import test cases* when creating a project.

1. Click **Copy AI prompt**, paste it into your AI tool and add your requirements, user story or PRD at the end.
2. Paste the AI's reply into the import box (code fences and surrounding text are ignored), or upload a `.csv`, `.xlsx` or `.json` file. A TestPilot test case export can be imported back as is.
3. Check the preview, choose the current project or a new one, and import.

| Column | Required | Notes |
|---|---|---|
| Test Case ID | no | Generated (e.g. `TC-LOGIN-003`) when blank. Must be unique in the project. |
| Module, Feature, Test Scenario, Test Steps, Expected Result | yes | A missing Feature falls back to the Module. |
| Preconditions, Test Data | no | |
| Priority | no | Critical, High, Medium, Low (also P1–P4). Default Medium. |
| Test Type | no | Functional, Regression, Smoke, Integration, Negative, API, UI. Default Functional. |
| Status | no | Draft, Ready, Deprecated. Default Ready. |

Headings are matched loosely (`Steps`, `Expected`, `Title`, `ID` work too), steps given as a JSON list are numbered, and unknown values fall back to the default with a note in the preview. The import is all-or-nothing: rows with problems are skipped before anything is saved. The rules live in [`src/domain/importCases.ts`](src/domain/importCases.ts).

## Environments and moving a release

- The sidebar and the Overview's **Release pipeline** show where the project is, e.g. Dev ✓ → **UAT** → Production.
- New runs are always recorded in the current environment. **Viewing results from** in the sidebar switches the Overview, Test Cases, Execution and Reports (including the Excel and HTML exports) to an earlier environment, e.g. to see exactly what happened in Dev after moving to UAT. Looking back is read-only, and a banner shows the dates the project spent there. Every run history also shows its environment, the Defects page shows the bugs found in the viewed environment (or *All environments*), and the Activity log filters by *During* (what happened while the project was in each environment).
- **Move to the next environment** is blocked until, in the current environment, every non-deprecated test case's latest run is **Passed**, and no defect found in that environment is open (anything other than Closed or Rejected). The panel lists exactly what is blocking.
- **Bugs belong to the environment they were found in.** Only the test cases carry over to the next environment; Dev bugs don't follow the project into UAT, and UAT starts with no bugs. Bug tags on test cases and run panels show only the viewed environment's bugs.
- Retesting: open a defect and click **Retest** (only while the project is in the environment the bug was found in). The result is recorded as a run of the linked case in the current environment; *Passed* closes the defect and *Failed* reopens it. A **remark signed with the retester's name is required**. Closed defects whose case then passed are tagged *Fixed & retested*, and the case shows *Bug fixed*. The Execution page also offers to close *Fixed* / *Ready for Retest* defects when their case passes.
- Moving is a sign-off: it requires **Moved by** (the developer who deployed it), **Approved by** (the QA engineer, pre-filled) and a **sign-off summary** (pre-filled with what passed and which bugs were fixed).
- **Timeline:** the Release pipeline shows, for each environment, when the project entered and left it (date and time), how long it spent there, who moved and approved it, and the sign-off summary. Past moves can't be edited or undone; the database rejects any attempt to rewrite them.
- Remarks: any defect can carry extra named remarks (e.g. an approval). They appear on the bug report.
- Ticket links: a defect can link to its Jira, Trello, Linear or GitHub ticket. The link opens from the defect list, the defect and the bug report (Jira keys and GitHub issue numbers are shown as labels). Only http(s) links are accepted.
- **Production is not a test environment.** Moving to the last environment *releases* the project: the sidebar, every page and the reports show *Released to Production* with the date, who moved and approved it, and the sign-off summary. No new runs, retests or production defects are recorded after that; the dashboard and reports keep showing the last tested environment's results.
- Environments already reached can be renamed but not removed; later ones can be added, removed or reordered in **Edit project**. At least two are needed: one or more to test in, then production last.

## Requirements and AI generation

**Requirements** in the sidebar lists the project's PRDs. Each PRD has a title, an optional ticket link and the requirements text. Test cases for a PRD can be written by hand, uploaded (CSV, Excel, JSON), or generated. Generating is optional, and all three link the cases to the PRD.

**Generate with DeepSeek** sends **one request** containing **only that PRD** and the rules for the output: stay strictly within the PRD's scope, cover each requirement and acceptance criterion, write no more than the number you ask for (up to 30), and use the project's modules. No other PRDs, tickets or earlier test cases are sent. You can add extra instructions that narrow the work (e.g. "only the refund flow"), and **See exactly what will be sent** shows the full request. The reply streams back as DeepSeek writes it: a progress bar, a timer and the list of test cases fill in live, and **Stop** keeps whatever is finished. When the reply is complete, generation stops and the cases open for review, where you remove any you don't want. **Next →** adds the rest (as *Draft* by default, or *Ready*) and takes you to the Overview to start testing. TestPilot numbers the cases itself, so IDs never clash.

The **DeepSeek API key** is saved on the Requirements page and stored on the server, in a table only the Edge Function can read. The app only ever shows its last four characters. Saving a key doesn't call DeepSeek: the only DeepSeek call is the generation itself. Generation needs you to be signed in; demo mode explains this.

## Activity log (read-only)

**Activity log** in the sidebar lists everything that happened, newest first, grouped by day with the time and who did it: projects created or edited, PRDs added or changed, test cases created/edited/deleted, runs recorded, defects raised, status changes, remarks, retests and environment moves, with each changed field shown as *old → new*. Defects and test cases also show their own **History**.

When signed in, entries are written by a **database trigger** with the server's time and the signed-in user's email, so the app can't skip or alter them. Nobody can edit, delete or truncate the log (only deleting the whole account removes it). In demo mode the log is kept in the browser.

## How results are calculated

These rules are applied in one place ([`src/domain/metrics.ts`](src/domain/metrics.ts)) and reused by the dashboard, the Excel exports and the HTML report, so every output shows the same numbers.

- **A case's execution status is its latest run.** "Latest" is decided by the execution date, then by the time the run was recorded. Entering an older run later does not override a newer one.
- **Not Executed** means the case has no runs. It is reported for display only and can never be recorded as a result.
- **Deprecated** test cases are excluded from execution scope and metrics. The dashboard shows how many were excluded.
- **Progress** = executed ÷ total in-scope cases.
- **Pass rate** = passed ÷ executed, so cases that haven't been run don't lower it. It is 0 when nothing has been executed, never a division error.
- Percentages are rounded to one decimal place.
- **Filters and defects:** with no filter, every project defect counts. A module-only filter counts defects raised against that module. Any test-case-level filter (priority, type, status, search) counts only defects linked to the matching test cases.

## Validation and QA rules

| Rule | Where |
|---|---|
| Required fields on test cases (ID, module, feature, scenario, steps, expected result), defects and projects. Whitespace-only input counts as empty. | `validation.ts` |
| Test Case IDs and Bug IDs are unique **within a project**, ignoring letter case and surrounding spaces (`tc-001` = `TC-001`). The same ID may exist in another project. | `validation.ts` |
| Execution status must be exactly `Passed`, `Failed` or `Blocked`. | `validation.ts` |
| Failed and Blocked runs need an Actual Result. Blocked runs need a note explaining the blocker. | `validation.ts` |
| Execution dates must be real calendar dates (2023-02-29 is rejected) and not in the future. | `validation.ts` |
| Deprecated test cases cannot be executed. | `operations.ts` |
| A defect's linked test case must belong to the same project. A linked execution must be a **Failed** run of that test case. | `operations.ts` |
| Recording a result never modifies the test case: runs are stored as separate records. | `operations.ts` |
| Deleting a test case deletes its runs but keeps its defects (unlinked). Deleting a project removes everything in it. | `operations.ts` |
| Evidence files are limited to 10 MB when signed in (private file storage) and 750 KB in demo mode (browser storage). | `validation.ts` |
| Unreadable stored data is backed up and ignored rather than crashing the app. A full browser storage produces a visible error. | `persistence.ts` |
| All user text in the HTML report is HTML-escaped (tested with script-injection payloads). | `htmlReport.ts` |

## Architecture

```
src/
  domain/              Pure TypeScript: no React, no storage
    types.ts           Data model + allowed values (priorities, types, statuses…)
    validation.ts      Field-level validation rules
    metrics.ts         Latest-run resolution, summary metrics, per-module breakdown
    filters.ts         Dashboard/list filters and defect scoping
    environments.ts    Release environments: readiness/blockers, editing the list, legacy data
    activity.ts        Activity log entries, readable descriptions, environment time frames
    report.ts          Report model shared by every export
    generation.ts      The single DeepSeek request for a PRD (PRD-only scope)
    importCases.ts     Import parsing, column matching, preview validation, AI prompt and template
    ids.ts             ID generation and suggestions (TC-CHECKOUT-004, BUG-008)
  store/
    operations.ts      Validated state transitions (save/delete project, case, run, defect)
    persistence.ts     localStorage load/save with corruption recovery (demo / browser-only mode)
    remote.ts          Supabase sync: row mapping, change diffing, evidence storage
  services/
    excelExport.ts     ExcelJS workbooks (loaded on demand)
    htmlReport.ts      Self-contained HTML report
    bugReport.ts       Styled bug report document (print to PDF / download)
    importFile.ts      Reads CSV, JSON and Excel uploads
    prdFile.ts         Reads PRD files (text, Markdown, HTML, Word)
    ai.ts              Calls the deepseek Edge Function
    supabase.ts        Supabase client (only when configured)
  data/sample.ts       ShopEase sample project
  ui/
    Root.tsx           Sign-in / sign-up / password reset, demo mode, workspace loading
    store.tsx          React context: applies operations, persists or syncs, notifications
    App.tsx            Layout, navigation, project form
    components.tsx     Form fields, modal, badges, evidence upload
    ProjectPicker.tsx  Full-screen project picker shown after sign-in
    pages/             Overview, Requirements, TestCases, Execution, Defects, Reports, Activity
tests/                 Vitest + Testing Library
scripts/               Sample output generator
supabase/migrations/   Database schema, constraints, row level security, storage bucket
supabase/functions/    deepseek: stores the DeepSeek key, makes the one generation call
```

**Design decisions**

- **Pure domain layer.** All rules live in plain functions that take data and return new data or validation errors. The UI and the tests run the same code, so the tests check real behaviour rather than a mock.
- **Runs are kept separate from test cases.** The test case is the specification and each execution is an immutable-by-default record of one run. Execution history and retest tracking come from this design without extra work.
- **One state model, two storage back ends.** The UI always works on one in-memory snapshot using the same validated operations. In demo mode the snapshot is saved to `localStorage`. When signed in, each change is compared with the last state the server confirmed, and only the changed rows are sent: deletes first, then saves with parents before children. If a save fails, the app reloads the server's data and tells the user.
- **Security in the database, not the browser.** Every row has an owner, and row level security policies limit each user to their own rows and evidence folder. The database also enforces the core QA rules (allowed statuses, unique Test Case and Bug IDs per project, Failed/Blocked runs need an actual result, Blocked runs need a reason). The browser key is the public publishable key.
- **Small dependency footprint.** The runtime dependencies are React, Supabase, ExcelJS and JSZip. ExcelJS and JSZip are code-split and load only when an export, an Excel import or a Word PRD needs them.

## Automated tests

`npm test` runs **171 tests** in 14 suites:

| Suite | Covers |
|---|---|
| `environments.test.ts` | Default and custom environments, rename/remove rules, legacy data, server columns, blockers, moving, fresh results per environment, retest-and-close |
| `prds.test.ts` | PRD validation and ticket links, linking cases, delete keeps cases, server sync order, activity entries, the generation prompt holds only the PRD, Word/HTML reading, the DeepSeek function (sign-in, key never returned, exactly one call, error messages) |
| `picker.test.tsx` | Project tiles, opening a project, adding one from the picker, returning home via the logo |
| `activity.test.ts` | Activity entries (created/updated/deleted, only changed fields), readable descriptions of runs, retests and moves, server rows, paging, time frames |
| `import.test.ts` | CSV/TSV/JSON/AI-reply parsing, loose headings, value normalising, ID generation and duplicates, all-or-nothing import, Excel export → import round trip |
| `bugReport.test.ts` | Bug report content, HTML escaping, embedded image evidence, one page per defect |
| `validation.test.ts` | Required fields, enum allow-lists, ID format and uniqueness, valid and invalid execution statuses, date rules, evidence size |
| `metrics.test.ts` | Empty projects, latest-run-wins including same-day ties, deprecated exclusion, exact sample-project figures, rounding, module totals that add up, filters and defect scoping |
| `operations.test.ts` | Create/edit/delete for every entity, cascade and unlink behaviour, history preservation, test case left untouched by execution, defect linking rules, defect pre-fill |
| `sample.test.ts` | Every sample record passes the same validation as user input; IDs are unique and links are consistent |
| `persistence.test.ts` | Round-trip, first launch, corrupt-data recovery, missing collections, full storage |
| `exports.test.ts` | Writes the Excel files and reads them back to check sheet names, **exact column headings**, row counts, status counts and specific values. HTML report status sections, empty project, escaping |
| `remote.test.ts` | Database row mapping round-trips for all sample data, change diffing (only changed rows are sent), cascade/unlink diffs, delete-then-save ordering, evidence clean-up, loading |
| `ui.test.tsx` | Requirements: add a PRD, generate → review → add linked Draft cases, write or upload cases for a PRD; dashboard figures and filters, empty states, test case validation and duplicate ID in the form, edit flow, execution status validation, Failed run → raise linked defect workflow, defect filters, reports page |

## Scope

This is deliberately a focused QA tool: each account is a private, single-tester workspace. It has simple email sign-in, but no team collaboration, roles or billing.
