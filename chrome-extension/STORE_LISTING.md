# Chrome Web Store listing — copy to paste into the Developer Dashboard

Reference only — not used by the extension itself. Not for deployment.

## Name

Comes from `manifest.json` (`"name"`): currently **Hilsa: The AI Agent That Applies to Jobs for You** (the toolbar tooltip, `action.default_title`, is just "Hilsa"). The privacy policy (section 04) calls it "Hilsa by TailorCV" to match. If the name changes, change both.

## Short description (≤132 characters)

Autofill job applications from your profile, tailor your resume and cover letter to each job. You review and press Submit.

## Full description

Plain text: the store keeps line breaks but renders no Markdown, so the bullets are "•" characters. Paste everything inside the block.

```
Hilsa is an AI agent that applies to jobs for you. Open a job, start Hilsa, and it clicks Apply, follows the application to the company's careers site, fills in every page from your profile, and attaches a resume tailored to that job. It stops at the final review — you check everything and press Submit yourself.

Made by TailorCV. Works with your free TailorCV account.


🚀 WHAT HILSA DOES

• Applies for you, page by page
Start Hilsa on a job posting and it moves the application forward on its own: from the job board to the employer's site, through each step of the form, up to the final review page. It pauses whenever it needs you — a password, a verification code, or a question your profile doesn't answer — and carries on when you're done.

• Fills application forms in seconds
Workday, Greenhouse, Lever, Ashby, iCIMS, SmartRecruiters, Workable, Jobvite, BambooHR, Taleo, SAP SuccessFactors and Oracle forms are filled from your TailorCV profile: contact details, work history, education, links, preferences and screening questions. Your resume and cover letter are attached to the upload fields.

• Learns your answers
Answer a new question once and Hilsa can reuse it on your next application, so you never type the same answer twice. You can review and delete saved answers on your profile page.

• Tailors your resume to every job
Most companies filter resumes with Applicant Tracking Systems (ATS) before a recruiter reads them, and one resume sent everywhere gets filtered out. Hilsa rewrites your resume for the job you're viewing: it matches the job description's wording, brings your most relevant experience forward and sharpens your bullet points, then generates a clean, ATS-friendly PDF. It only uses skills your resume actually shows — it never invents experience.

• Writes cover letters
A cover letter written for the job and company you're viewing, ready to attach or download.

• Shows your skill match
See which of the job's required skills your resume covers, and which it doesn't, before you apply.

• Keeps every version
Each tailored resume is saved to your TailorCV account with the job it was written for, so you always know which resume you sent where.


💼 HOW TO START

1. Install Hilsa and log in — or sign up free, including "Continue with Google".
2. Set up your profile once at thetailorcv.com/onboarding: upload your resume and most of it fills in for you, then check the rest. Takes about 5 minutes.
3. Open a job on LinkedIn, Indeed, Naukri, Glassdoor, ZipRecruiter, Monster, Dice, Wellfound or SimplyHired, and open the Hilsa panel.
4. Start the agent — or tailor your resume, write a cover letter, or click "Autofill this page" on an application form.


🔒 YOUR DATA AND YOUR CONTROL

• Hilsa never presses Submit. You review every application and submit it yourself.
• Salary, work authorization, date of birth and voluntary self-identification answers are filled only from what you entered in your profile. They are never guessed and never sent to an AI model.
• Hilsa never fills, reads or stores passwords or verification codes on employer sites. When a page asks for one, it stops and you enter it.
• It runs only on job sites and job pages, and its agent works only in the tab it is driving. It does not read your LinkedIn profile, messages or feed, or any other site you visit — no email, social media, chat or shopping.
• Your data is used only to run these features and is never sold.

Full details: thetailorcv.com/privacy


👤 ACCOUNT

A TailorCV account is required. Free accounts include a limited number of tailored resumes and autofills; TailorCV Pro removes those limits.


Hilsa is an independent product by TailorCV and is not affiliated with or endorsed by LinkedIn, Indeed, Workday or any other job site or employer named here.
```

## Category

Productivity (or: Just for fun → not applicable; "Productivity" is the closest fit — "Social & Communication" is not appropriate since it doesn't interact with LinkedIn's social features)

## Privacy policy URL

https://thetailorcv.com/privacy

(Section 04, "Chrome Extension: Hilsa by TailorCV", covers this extension specifically.)

## Privacy practices tab — copy each field in order

This is exactly the set of fields the dashboard is currently blocking on. Copy each block below into the matching field, then hit "Save Draft."

### Single purpose description

```
Help the user apply to the job posting open in their browser, using their TailorCV account: tailor their resume and cover letter to it, and fill in its application form (the user always presses Submit themselves).
```

### activeTab justification

```
activeTab lets the user open the panel on any job page outside the declared job sites by clicking the toolbar icon: the panel is injected into that one tab, for that visit only. It is not used to read or modify any other tab.
```

### cookies justification

```
The cookies permission is used only to read TailorCV's own CSRF-protection cookie (set by thetailorcv.com) so the extension can make authenticated requests to the user's TailorCV account, the same way the website itself does. It is not used to read or modify cookies belonging to LinkedIn or any other site.
```

### downloads justification

```
The downloads permission is used to save the resume or cover letter PDF that TailorCV generates for the job the user is viewing to the user's computer, via Chrome's download API, when the user asks for it. It is not used for any other file operations.
```

### Host permission justification (required: job boards, application systems, thetailorcv.com)

```
The required host access is a fixed list of job sites: job boards (LinkedIn, Indeed, Naukri, Glassdoor, ZipRecruiter, Monster, SimplyHired, Dice, Wellfound) and the applicant-tracking systems employers host their application forms on (Greenhouse, Lever, Ashby, Workday, SmartRecruiters, Workable, iCIMS, Jobvite, BambooHR, Taleo, SAP SuccessFactors, Oracle Recruiting Cloud). On those sites the extension reads the job posting the user has open (title, company, description) to tailor their resume, and fills the application form the user asks it to fill. It does not read or change anything else on those sites (profiles, messages, feeds).

Host access to thetailorcv.com is required to communicate with TailorCV's own servers: authenticating the user, reading their saved resume and application profile, and generating tailored documents. This is the same backend the public website uses.
```

### Optional host permission justification (<all_urls>, requested at runtime, never at install)

```
Requested only when the user starts the apply agent for the first time (or turns on "Run on every company careers site" in the account menu), from an extension page that explains it, and only granted if the user clicks Allow in Chrome's own prompt.

Why it is needed: from a job board, an application moves to the hiring company's own careers site, and from there to its applicant-tracking system. Every company uses a different domain, so no fixed list can cover them.

How it is limited in code: with it granted, the extension's scripts are loaded only (1) in the single tab the apply agent is driving, page by page as the application moves, and (2) on pages whose address marks them as job pages (containing job, career, apply, vacancy, opening, position, posting, recruit or talent). They are never loaded on any other site, even with the permission granted. The user can take it back at any time from the account menu or chrome://extensions, and the extension then stops loading anywhere outside the fixed list.
```

### webNavigation justification

```
Used to follow the user's own application across tabs and pages: when the posting's Apply opens the company's site in a new tab, the apply agent continues in that tab; when an application page changes its address without reloading, the panel updates. Navigation details are used only for the tab where the extension is running and are never stored or sent anywhere.
```

### storage justification

```
Stores the user's preferences, a copy of their TailorCV application profile used to fill forms, and, for the duration of a browser session, the apply agent's progress in the tab it is driving (so it survives page changes). Nothing is synced or shared.
```

### Remote code use justification

```
This extension does not use remote code. All JavaScript executed by the extension (background service worker and content script) is bundled directly in the extension package and reviewed as part of this submission. The extension only performs data fetches (JSON API responses and a generated PDF) to its own backend at thetailorcv.com — it never downloads or executes remote script code, and contains no eval(), Function() constructor calls, or remotely-sourced <script> tags.
```

### scripting justification

```
The scripting permission injects only the extension's own bundled files — never remote or generated code — in three cases: (1) the user clicks the toolbar icon on a page outside the job sites declared in the manifest, and the panel is injected into that one tab under activeTab; (2) the apply agent the user started reaches a company careers page outside the declared list, and the panel is injected into that one tab so the agent can continue (only once the user has granted the optional host permission); (3) with that optional permission granted, the same bundled scripts are registered to load on pages whose address marks them as job pages, and unregistered as soon as the permission is removed.
```

### Data usage certification

Check the box certifying compliance with the Developer Program Policies — the disclosures above (and the `/privacy` page section 04) are what that certification is based on: the extension runs only on job sites, job pages and the tab its apply agent is driving; reads job-posting text, the application forms the user asks it to fill and TailorCV's own cookie; sends login/job data only to TailorCV's own servers over HTTPS, and doesn't sell or share data with third parties.

## Assets checklist (you provide — this is the other blocker in the error list)

- [ ] **At least 1 screenshot or video** — required, this is the "Store Listing" tab, not Privacy practices. Easiest path: open a real LinkedIn job posting, click the toolbar icon so the sidebar panel is visible and showing a real state (e.g. the "Tailor & Download Resume" button with a job's title/company filled in), then take a screenshot and crop it to **1280×800** or **640×400** (Chrome Web Store only accepts those two exact sizes). Any OS screenshot tool works (Win+Shift+S on Windows), just resize/crop afterward if needed.
- [ ] Small promo tile, 440×280 — `chrome-extension/promo-tile.png` already generated, upload as-is or swap for a polished version.
- [ ] Store icon — already covered by `icons/icon128.png`, no action needed.
