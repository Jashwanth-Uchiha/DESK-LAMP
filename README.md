# Desk Lamp

A student community and support platform. It started as the single-file `legacy/study-hub_10.html`. **Milestone 1** gave it a secure foundation: real authentication, roles and deny-by-default database rules, with chat, discussion, to-dos, Pomodoro, the streak heatmap and themes rebuilt on a safe data model. **Milestone 2** adds moderation and administration: reports, a moderator queue, an append-only audit log, expiring suspensions and mutes, rate limiting, and an admin view for users and roles.

See [docs/AUDIT.md](docs/AUDIT.md) for the audit of the legacy app and the full milestone plan.

## What's in Milestone 1

| Area | Status |
|---|---|
| Firebase Auth (email + password) | Sign up, sign in, sign out, password reset, email verification (with resend), "keep me signed in" (local vs session persistence) |
| Profiles | Private `users/{uid}` (roll number: owner and admins only). Public `publicProfiles/{uid}` (display name). One account per roll number, enforced by rules. |
| Roles | `student` (default), `senior`, `counselor`, `moderator`, `admin`, stored in `/roles/{uid}`. **Only admins can write roles; enforced by rules.** The browser uses the role only to show a badge. |
| Restrictions | `moderation/suspended/{uid}` blocks posting and voting. `moderation/muted/{uid}` blocks posting. Both are enforced by rules. Moderators can't restrict moderators or admins. |
| Chat / Discussion | One record per message or post, one key per vote, server timestamps, realtime listeners instead of polling, bounded queries. Rules make records immutable; only the author or a moderator can delete. Email verification is required. |
| To-dos / streak | Private to the owner (admins can't read them either). Streak increments use a transaction. The heatmap uses the **local** day (fixes the legacy IST off-by-one). The timer runs on wall-clock time (fixes drift in background tabs). |
| Security hardening | No `innerHTML` with user data (fixes the legacy XSS). CSP and security headers on Hosting. No passwords stored by the app. No silent local-storage fallback. |
| Not yet built | academic spaces, weekly goals, ML. See the plan in `docs/AUDIT.md`. |

## What's in Milestone 2

| Area | Status |
|---|---|
| Reports | Any verified user can report a chat message or post from its ⋯ menu, with a reason. The report keeps a copy of the text as evidence. Only moderators and admins can read reports. |
| Moderation tab | Shown to moderators and admins. **Reports** queue (hide, delete, mute or suspend the author, or dismiss, each closing the report), **Suspended and muted** list with Lift, and the **Audit log**. The ⋯ menu on every item also gives moderators Hide/Unhide, Delete, Mute author and Suspend author. |
| Admin views | **Users and roles**: every account with roll number, join date, role picker and status. **Overview**: accounts, open reports, active restrictions, actions this week, accounts by role. |
| Audit log | `auditLog/{id}` is append-only: nobody, not even an admin, can edit or delete an entry. Hiding, suspending, muting and resolving a report are **refused by the rules** unless the same write creates a matching log entry. Deletes, lifts and role changes are logged by the app in the same write, but the rules can't require it (see limitations). |
| Expiring restrictions | Suspensions and mutes take an optional end time (1 hour to 30 days, or until lifted). The rules stop applying them after `until`, so nobody has to remember to lift them. |
| Rate limiting | One message, post or report per user every 5 seconds, enforced by the rules through `rateLimit/{uid}`. The app tells the user how long to wait. |
| Confirmations | Every moderator action and every delete asks for confirmation in a dialog. Hide, delete and restrictions ask for a reason, which goes into the log. |
| Review fixes | Dependencies updated (Firebase 12, Vite 8, Vitest 4, firebase-tools 15). Source maps are no longer published with the site. GitHub Actions runs the unit tests, rules tests and build on every push and pull request. |

## What's in Milestone 3: anonymous counselling

| Area | Status |
|---|---|
| Requests | In the **Support** tab, a student describes what's on their mind (and optionally a preferred time). They get a random pseudonym such as "Calm Heron 42". |
| Anonymity | The link from a conversation to the student is stored in `userData/{uid}/bookmarks/{eid}      true                                   owner only
userData/{uid}/spaces/{space}       true (followed spaces)                 owner only
userData/{uid}/goals/{YYYY-Www}/{gid}  { text, target 1–100, done ≤ target, createdAt }   owner only
userData/{uid}/subjects/{sid}       { name, total, done ≤ total, updatedAt }   owner only
userData/{uid}/settings/shareProgress  boolean                             owner only
sharedProgress/{uid}           { name, week, focus, goalsDone, goalsTotal, streak, updatedAt }   owner writes; verified users read
userData/{uid}/mentorRequests/{mentor}:{rid}  true (index)                 owner only
spaces/{space}/doubts/{did}    { uid, name, title, body, subject?, createdAt, accepted? }       space = "cse-2" | "general"
spaces/{space}/resources/{rid} { uid, name, title, url (https), kind, subject?, createdAt }
doubtAnswers/{space}/{did}/{aid}  { uid, name, text, createdAt, votes/{uid}: true }
events/{eid}                   { uid, name, kind: event|announcement, title, details?, location?, startsAt, audience, createdAt }
mentors/{uid}                  { name, subjects, space?, available, updatedAt }                senior writes own
mentorRequests/{mentor}/{rid}  { uid, name, message, createdAt, response?: { outcome, note?, at } }  mentor reads all; requester reads own
notifications/{uid}/{nid}      { kind, text, link, createdAt, read? }                          owner reads
experiences/{eid}              { uid, name, title, body, category, gradYear, tags?, status: pending|approved|rejected,
                                 createdAt, review?: { by, at, outcome, note?, logId } }
                               read only via queries: status==approved (everyone), status==* (moderators), uid==me
experienceQuestions/{eid}/{qid}  { uid, name, text, createdAt, answer?: { text, at } }  (answer: experience author only)
counselling/owners/{sid}`, which only that student can read. Counselors see the pseudonym only, unless the student presses **Share my name**. Moderators and admins can't read counselling data at all. |
| Counselors | Users with the `counselor` role see the queue, **Take request** (first come), chat with the student, and set their availability and hours, which students see. |
| Ending | Either side can end a conversation. Ended conversations are read-only. |
| Safeguarding | An always-visible **Need help right now?** panel lists 112 and Tele-MANAS (14416). Either side can flag **urgent help**, which shows the panel inside the conversation. Set `VITE_CAMPUS_HELP` to add your college's own contact. |
| Before launch | Agree a safeguarding procedure with your counselling staff: what a counselor does when a student is at risk, and who they contact. The app can't identify an anonymous student, by design. |

## What's in Milestone 4: senior experience portal

| Area | Status |
|---|---|
| Sharing | Users with the `senior` role (or admins) use **Seniors → Share your experience**: title, category (placement, internship, higher studies, campus life, exams, other), graduation year, tags and the story. |
| Approval | New experiences are **pending** and invisible to everyone but the author and moderators. Moderators approve or reject them under **Moderation → Experiences**. A rejection carries a note the author sees. Every decision is in the audit log; the rules require it. |
| Finding | Search across title, story, author, tags and year; filter by category; **Save** (bookmark) and show saved only. Bookmarks are private. |
| Questions | Anyone verified can ask a follow-up question on a published experience. Only its author can answer. Askers and moderators can delete questions. |

## What's in Milestone 5: academic community

| Area | Status |
|---|---|
| Spaces | **Community** tab. Pick a branch and year (e.g. CSE · Year 2) or General, and follow the ones you use. Branches are listed in `src/lib/community.js` (`BRANCHES`); edit them to match your college. |
| Doubts | Ask a doubt (title, subject, details). Anyone can answer and upvote answers. The asker marks one **accepted** answer, which moves to the top and shows ✓ solved in the list. Search within a space. |
| Resources | Share **links** to notes, past papers, videos and books (https only). Files aren't uploaded: Firebase Storage needs the paid Blaze plan, so use Google Drive or similar and paste the link. |
| Events and announcements | Seniors, moderators and admins post events (for everyone or one space). Moderators and admins post **announcements**, shown in a bar at the top for a week. |
| Mentorship | Seniors list what they can help with and toggle "Taking requests". Students send a request; the mentor accepts (with when and where to meet) or declines. |
| Notifications | 🔔 in the top bar: someone answered your doubt, accepted your answer, asked about or answered on your experience, or replied to a mentoring request. Click to jump to it. A notification can only be written together with the sender's own rate-limited action, so they can't be used to spam. |

## What's in Milestone 6: productivity

| Area | Status |
|---|---|
| Weekly goals | **Goals** tab. Add goals for the week with a count (e.g. "Solve DP problems × 4"), step them up or down, and browse earlier weeks. Weeks are ISO weeks (Monday to Sunday) in local time. |
| Week summary | Focus sessions this week (from the Pomodoro streak), a bar per day, goals finished, percent of goal steps done, and the current streak. |
| Learning progress | Add subjects with a number of topics or units, and tick them off. Shown as progress bars. |
| Opt-in sharing | "Share my weekly summary" publishes only your name, focus sessions, goals finished and streak to `sharedProgress/{uid}`; turning it off deletes it. Others who share appear in the **Study circle** table. Goal names and subjects stay private. |

## What's in Milestone 7: spam and duplicate flagging

Everything here **flags for a moderator**. Nothing is hidden, deleted or blocked automatically.

| Area | Status |
|---|---|
| Flag when posting | When someone sends a chat message or post, the app scores it (links, spam phrases, mostly capitals, repeated words, phone number with promotion) and compares it with the recent feed. If it looks like spam or repeats an earlier message, a flag is written in the same write as the message. The message still posts. |
| Flagged queue | **Moderation → Flagged**: score, reasons, the earlier copy for repeats, and actions: Looks fine, Hide, Delete, Mute author. Every decision is written with an audit-log entry (the rules require it). |
| Scan recent | A moderator can scan the newest 200 messages and 200 posts from their own browser. This catches anything a modified app skipped at posting time. |
| Spam model (optional) | `ml/` has a Python + scikit-learn model (TF-IDF + logistic regression) and near-duplicate detection. Run it on a database export; it writes `flags.json`, which a moderator imports with **Import model results**. See [ml/README.md](ml/README.md) for evaluation and limits. |

## Project layout

```
index.html              App shell (screens and tabs, no inline scripts or styles)
src/main.js             Boot and routing on auth state; mounts/unmounts features
src/firebase.js         Firebase init from env vars; emulator wiring
src/auth.js             Sign up/in/out, reset, verification, profile creation
src/lib/                Pure helpers: validation, errors, dates, timer, dom, config
src/features/           chat, discuss, todo, pomodoro (+ streak), theme, shared feed logic,
                        itemActions (⋯ menu), moderation (Moderation tab and admin views)
src/lib/moderation.js   Builds the multi-path writes for every moderator action (pure, unit tested)
src/lib/dialog.js       Confirmation dialog
src/styles.css          All styling, theme tokens
scripts/build-rules.mjs Generates database.rules.json (edit this, then npm run rules:build)
database.rules.json     Realtime Database security rules (the real enforcement; generated)
.github/workflows/      CI: unit tests, rules tests, build
firebase.json           Rules, Hosting (+ CSP headers), emulator ports
tests/unit/             Vitest unit tests (no emulator needed)
tests/rules/            Security-rules tests against the Database emulator
legacy/                 Original single-file app, for reference only
ml/                     Optional spam model (Python + scikit-learn); flags for human review only
docs/AUDIT.md           Audit, security findings, migration plan
```

## Requirements

* Node.js 20.19 or newer (22 recommended)
* Java 11 or newer (only for the Firebase emulators and `npm run test:rules`)
* A Firebase project (the free Spark plan is enough for Milestone 1)

## Local development (no Firebase project needed)

```bash
npm install
```

```bash
copy .env.example .env.local
```

Set `VITE_USE_EMULATORS=true` in `.env.local`. Then, in two terminals:

```bash
npm run dev:emulators
```

```bash
npm run dev
```

Open http://localhost:5173. The emulator UI at http://localhost:4000 shows users and data. In the Auth emulator, verification emails aren't sent. The link is printed in the emulator terminal; open it to verify. To make someone an admin locally, edit `roles/<uid>` to `"admin"` in the Database tab of the emulator UI.

Emulator test account used during development: `asha@college.test` / `emulator-pass-1` (roll `21CS001`). It exists only in the local Auth emulator, and emulator data is cleared every time the emulators restart.

## Tests

```bash
npm run test:unit
```

```bash
npm run test:rules
```

`npm test` runs both. The rules tests start a Database emulator with `database.rules.json`, then check authentication, authorization, impersonation, privacy, moderation, validation, the "can't wipe the chat" cases, rate limiting, reports, spam flags, the audit log and expiring restrictions.

The optional spam model has its own tests: `pip install -r ml/requirements.txt`, then `python -m unittest discover -s ml`.

### Changing the security rules

`database.rules.json` is generated. Edit `scripts/build-rules.mjs`, then run `npm run rules:build` and the rules tests. CI fails if the two are out of sync.

## Firebase setup (real project)

1. **Create or choose a project** at https://console.firebase.google.com. You can reuse `desk-lamp-974c1`, but read *Migrating from the legacy app* first.
2. **Authentication → Sign-in method:** enable **Email/Password**.
3. **Authentication → Settings:**
   * Turn on **Email enumeration protection**.
   * Under **Password policy**, require at least 8 characters to match the app.
   * Under **Authorized domains**, keep only your real domains (plus `localhost` for development).
4. **Realtime Database:** create it if it doesn't exist. **Don't** leave it in test mode; the rules deploy in step 7.
5. **Project settings → Your apps → Web app:** copy the config into `.env.local` (see `.env.example`). Set `VITE_USE_EMULATORS=false`.
6. **Google Cloud console → APIs & Services → Credentials:** restrict the browser API key to your Hosting domains (HTTP referrer restriction). Optional but recommended: enable **App Check** with reCAPTCHA Enterprise.
7. Install the CLI and deploy rules:

   ```bash
   npx firebase login
   ```

   ```bash
   npx firebase use --add
   ```

   ```bash
   npm run deploy:rules
   ```
8. **Bootstrap the first admin.** Sign up in the app. In **Authentication → Users**, copy your UID. Then in **Realtime Database → Data**, add `roles/<your-uid>` with the string value `admin`. The console bypasses security rules, so only project owners can do this. After that, admins grant roles to others in the app: Moderation → Users and roles.

### Restricting sign-up to college emails (optional)

The client hint alone is not security. To enforce it, add `&& auth.token.email.matches(/.*@yourcollege\\.edu$/)` to the chat and posts `.write` rules, next to `auth.token.email_verified === true`. Then add a test for it.

## Deployment (Firebase Hosting)

```bash
npm run deploy
```

This builds into `dist/` and deploys Hosting and the database rules.

**Upgrading the live site from Milestone 1:** deploy Hosting and the rules together with `npm run deploy`. The new rules require the rate-limit stamp that only the new app writes, so a Milestone 1 page that is still open can't post until it is reloaded. Existing data needs no migration. `firebase.json` adds a Content-Security-Policy, `X-Content-Type-Options`, `Referrer-Policy` and `Permissions-Policy` to every response. If you host somewhere else, copy those headers.

## Environment variables

| Variable | Required | Notes |
|---|---|---|
| `VITE_FIREBASE_API_KEY` | yes (unless emulators) | Web API key. It identifies the project and is not a secret. Restrict it by referrer. |
| `VITE_FIREBASE_AUTH_DOMAIN` | yes | `<project>.firebaseapp.com` |
| `VITE_FIREBASE_DATABASE_URL` | yes | RTDB URL |
| `VITE_FIREBASE_PROJECT_ID` | yes | |
| `VITE_FIREBASE_APP_ID` | optional | |
| `VITE_USE_EMULATORS` | optional | `true` connects to the local emulators |

Never commit `.env.local`, `.firebaserc` or any service-account JSON. `.gitignore` covers them.

## Data model

```
users/{uid}                    { displayName, rollNumber, createdAt }      owner + admin read
publicProfiles/{uid}           { displayName }                             signed-in read (single), not listable
rollIndex/{ROLL}               uid                                         admin read; first-claim write
roles/{uid}                    "student"|"senior"|"counselor"|"moderator"|"admin"   admin write
moderation/suspended/{uid}     { reason, by, at, until?, logId }           moderator/admin write; self read
moderation/muted/{uid}         { reason, by, at, until?, logId }
rateLimit/{uid}                server time of the last message/post/report owner write, 5 s apart
rooms/general/messages/{id}    { uid, name, text≤1000, createdAt, votes/{uid}:true, hidden? }
posts/{id}                     { uid, name, text≤4000, createdAt, votes/{uid}:true, hidden? }
  hidden = { by, at, logId }
reports/{id}                   { by, kind: chat|post, targetId, targetUid, text, reason≤500, createdAt,
                                 resolution?: { by, at, outcome: dismissed|actioned, logId } }   moderator read
autoFlags/{kind_targetId}      { kind: chat|post, targetId, targetUid, text, score 0–100, reasons, matchId?,
                                 source: author|scan|model, by, createdAt,
                                 resolution?: { by, at, outcome: dismissed|actioned, logId } }   moderator read
auditLog/{id}                  { by, at, action, target, note? }           moderator read; append-only
userData/{uid}/todos/{id}      { text≤500, done, createdAt }               owner only
userData/{uid}/streak/{YYYY-MM-DD}  integer 0–100                          owner only
userData/{uid}/counselling/{sid}    true (index of my conversations)       owner only
counselling/owners/{sid}       uid                                         that student only
counselling/sessions/{sid}     { alias, topic, preferredTime?, status: open|active|closed, createdAt,
                                 counselorUid?, counselorName?, urgent?, sharedName? }   owner + assigned counselor; counselors list
counselling/messages/{sid}/{id}  { from: student|counselor, text≤2000, createdAt }       owner + assigned counselor
counselling/availability/{uid}   { displayName, available, note?, updatedAt }           counselor writes own; verified users read
```

Known limitations, planned for later milestones:

* **`hidden` hides content in the UI only.** RTDB rules can't filter individual children, so any verified user who queries the database can still read a hidden record. To actually remove content, a moderator deletes it (the report keeps a copy for the record).
* **Some moderator actions are logged by the app, not required by the rules.** RTDB rules can't attach a log id to a delete, or to a role (stored as a plain string), so deletes, lifts, unhides and role changes rely on the app writing the log entry. A moderator using the database directly could skip it. Cloud Functions (Blaze plan) would close this.
* **Spam flags at posting time come from the poster's own app.** A modified app can skip them, which is why moderators also have Scan recent and the offline model. Flags never block a post, so a false positive costs a moderator a click, not a student their message.
* **Vote counts are computed in the browser** from the `votes` map. That's fine at class scale. At larger scale, move to Cloud Function counters.
* **Roll numbers are first-come.** Someone could register another student's roll number before they do. An admin can delete the `rollIndex` entry. A verified roster import is planned.
* **Remaining `npm audit` warnings** come from `@grpc/grpc-js`, which Firebase pulls in for Firestore on Node. Desk Lamp doesn't use Firestore and the browser bundle doesn't include it; the rest are in the firebase-tools CLI used for development only.

## Migrating from the legacy app

1. **Deploy `database.rules.json` before anything else.** The legacy database stores plain-text passwords at `user:*` keys, and its rules are almost certainly open.
2. Export the legacy data (Realtime Database → ⋮ → Export JSON) and store it somewhere private.
3. **Delete the `user:*`, `chat:messages`, `discuss:posts`, `todos:*` and `streak:*` nodes.** Tell users that their old Desk Lamp password was visible to others and should be changed anywhere they reused it.
4. Everyone creates a new account. Accounts aren't imported because the old ones carry no proof of identity. See `docs/AUDIT.md` §5.

## Manual test checklist

1. Sign up with a new email, display name and roll number. You land in the app with the "verify your email" banner, and Chat and Discussion are disabled.
2. Open the verification link (emulator terminal, or your inbox), then click **I've verified**. Chat and Discussion load.
3. Send a message, lift it, and check that it appears in Trending. Open a second browser profile as another user and confirm it updates in real time.
4. Post in Discussion and switch between Newest and Trending.
5. Add, tick and delete to-dos. Reload the page; they persist. As a second user, they're not visible.
6. Start a 25-minute focus session. To test quickly, temporarily set `data-len` to `0.1` in `index.html`. When it ends, today's heatmap cell darkens.
7. Sign up a second account with the same roll number. It should end on "Finish setting up" with an "already registered" error.
8. Sign out, then use **Forgot password?** You see the same message whether or not the email exists.
9. Untick "Keep me signed in", sign in, and close the tab. You're signed out when you reopen it.
10. As a moderator, mute a user from the ⋯ menu on one of their messages. On reload they see the banner, can't post, but can still vote.
11. As a student, report a post from its ⋯ menu. As a moderator, the Moderation tab shows a count; hide it from the report. The report closes and the Audit log shows both entries.
12. Send two chat messages quickly. The second one asks you to wait.
13. As an admin, open Users and roles and make someone a moderator. After they reload, they see the Moderation tab but not the admin views.
14. As a student, open Support and request a counselor. As a `counselor` (set the role in Users and roles), take the request and reply. The student sees the counselor's name; the counselor sees only the pseudonym until the student shares their name.
15. As a `senior`, share an experience. It shows "Waiting for approval". As a moderator, approve it under Moderation → Experiences. Students can now find it by search, save it and ask a question, which the senior answers.
16. In Community, pick CSE · Year 2 and ask a doubt. As another user, answer it. The asker gets a 🔔 notification, opens it, and accepts the answer. Add a resource with an https link (a javascript: link is refused). As a senior, add an event; as a moderator, an announcement, which appears in the top bar. As a senior, turn on "Taking requests"; as a student, request mentoring; accept it as the senior.
17. In Goals, add two goals and step them up; add a subject and tick a topic. Turn on sharing; another user sees you in the Study circle. Turn it off; you disappear.
18. Post `FREE MONEY click here www.win.xyz bit.ly/a tinyurl.com/b` in Discussion, then post the same longer message twice in Chat. As a moderator, Moderation → Flagged shows both with reasons; "Looks fine" and "Hide" each close the flag and add an audit-log entry. Scan recent finds nothing new.
