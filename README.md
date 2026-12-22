# Investigations

A Health & Safety investigation app that takes an incident from first report to file closure. It walks the investigator through eight stages, enforces the company's investigation standard, and produces the 15 controlled investigation forms (F1–F15) as filled-in Word documents.

Built as a **Power Apps code app** (React + TypeScript) on SharePoint lists, with Microsoft 365 sign-in.

> **Anonymised portfolio copy.** I built this for a UK medical gas engineering contractor. The company name, people, SharePoint tenant and all IDs have been replaced with fictional ones ("Harbour Medical Gases", `contoso.sharepoint.com`). The blank form templates are included with all real entries removed, and the screenshots use invented demo data (`npm run demo`).

![Home: open investigations with deadline gauges](docs/screenshots/inv_home.png)

## The problem

Incidents and near misses were reported on a SharePoint form, but the investigation itself lived in Word files and email. Deadlines for each level of event were easy to miss. Forms were filled in inconsistently, causes often had no action against them, and there was no single view of open actions for the Managing Director.

## What the app does

- **Intake from the reporting form.** New reports appear on the home screen and can be opened as an investigation in one click.
- **Event level 1–3.** The investigator ticks the indicators that apply, and the level sets who leads, the report deadline and which forms are needed.
- **Eight stages,** each with a live checklist of what's left: Respond & scope → Evidence → Statements → Analysis → Actions → Report → Feedback → Close.
- **Rules built in.** Every immediate, underlying and root cause needs evidence, every underlying and root cause needs an action, and the lead investigator must pass an independence and competence test. RIDDOR and enforcing-authority decisions are recorded with who decided and when.
- **Evidence & chain of custody,** with photo capture that reads the time a photo was taken from its EXIF data.
- **Witness statements,** visible only to the HSE Lead and that event's lead investigator.
- **Action log** across all events, with priority, owner, due dates, late flags and the hierarchy of control (eliminate → PPE) shown as a strength bar.
- **Word forms F1–F15,** generated in the browser by filling the company's own blank templates from the saved data, and filed in a per-event SharePoint folder.
- **Role-based access.** Only people on the approved leads list get in, as HSE Lead, director or lead investigator.

| An investigation | Action log |
|---|---|
| ![Event page](docs/screenshots/inv_event.png) | ![Action log](docs/screenshots/inv_actions.png) |

## How it's built

```
Microsoft 365 sign-in ─► Investigations (Power Apps code app: React 19 + TypeScript + Vite)
                              │ SharePoint + Office 365 Users connectors
                              ▼
       SharePoint "Quality" site: 15 INV_ lists + the existing Reporting form
       Incidents · Leads · People · Plan · Evidence · Custody · Statements · Timeline ·
       Analysis · Causes · Actions · Decisions · Contacts · Answers · Library
                              │
                              ▼
       Word forms filled in the browser (docx templates in src/assets/forms)
       → saved to a per-event folder in a SharePoint document library
```

- **SharePoint is the database**, with one list per part of the investigation, linked by incident ID. Existing permissions and version history keep working.
- **Checked writes.** Each save is read back and compared before the app reports success, so a dropped connection never leaves the user believing something saved when it didn't.
- **Typed data layer.** `generated/` holds typed models and services for every list, created by the Power Platform code-app tooling.
- **Demo mode.** `mock/` swaps the Power Platform SDK for fictional sample data, so the app can be run and explored without a tenant.

**Stack:** React 19, TypeScript, Vite, Tailwind CSS v4, shadcn/ui (Radix), TanStack Query, react-router, SheetJS, and `@microsoft/managed-apps` for the Power Platform connectors.

## My role

I worked with the H&S lead to turn the company's investigation procedure and its 15 paper forms into the stage-by-stage workflow, data model and rules. I then built and iterated the app with an AI app builder (Copilot in Power Apps), testing each stage against the live SharePoint lists.

## Running it

```bash
npm install
npm run demo     # runs with fictional sample data
```

`npm run dev` runs it against the real Power Platform connectors, which only work inside a Power Apps environment. The `xlsx` dependency is installed from SheetJS's own CDN (cdn.sheetjs.com), as SheetJS recommends.
