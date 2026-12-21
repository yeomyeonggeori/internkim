# AGENTS.md

This file is for repository-specific behavior that an agent cannot infer from
the codebase. Keep it short, concrete and current.

## Core Rules

- This document describes the central plane: a company the customer signs into,
  with the agent running on a computer they bring. Mattermost is being removed.
- Prefer existing codebase patterns over new abstractions.
- Use `rg` or `rg --files` for searches.
- Use `apply_patch` for manual edits.
- In new agent worktrees, run
  `tools/sync-worktree-local-state <main-worktree-path>` from the new worktree
  before tests or deployments that need local ignored state. Read the script for
  what it links; it is short, and a list repeated here goes stale. Missing paths
  are reported as skipped, and re-running is idempotent (`kept`).
- Do not revert user or generated changes unless explicitly asked.
- Before commit, push, or deploy, check the current branch, upstream status,
  and working tree state.
- Do not include unrelated dirty changes in commits or deployments.
- Never run `git add -A`, `git add .`, or `git commit -a` inside
  `.dependency/blueclaw`. Always run `git status --short` first and `git add`
  only the exact paths you changed. Pre-existing dirt in
  `tests/integration/` or `.claude/` belongs to the user: never stage, commit,
  revert, or delete it.
- `rg` inside `.dependency/blueclaw` must exclude `.claude/` (it contains
  nested repo copies): use `rg --glob '!.claude'` or `git grep`, which only
  searches tracked files.
- If a clean checkout or worktree is used to avoid unrelated changes, report it
  and clean it up or say why it remains.
- Keep generated test artifacts, platform users, memories, and remote messages
  cleaned up after real-platform tests.
- No real person's name, address, or phone number belongs in a tracked file.
  Fixtures, seeds, and documentation use sample names
  (이샘플, 박예시, 최견본) and `example.com` addresses. Real people live in
  the database.
- New documentation is public: a page under `docs/` with its `.ko.mdx` sibling
  (`docs/web/README.md` says how one is registered), or the owning library's
  `DOCS.md`. `docs/private/` is gitignored throwaway notes; nothing tracked
  links there.

## Working on this repository

Nothing lands on `main` by direct push. Branch, run
`tools/verify`, open a pull request, merge.

`tools/verify` is the whole check. It runs, at once, the groups your diff can
break, declared atop the file. `--all` runs every group, `--only <names>` the
ones named, `--ui <areas>` the browser tests of those areas, and
`--skip <names>` leaves out a group the change cannot reach; name what you
skipped in the pull request. After you push, GitHub Actions runs only the
groups that need the local plane; a push that skipped the rest of `verify` is
a push nobody checked.

### Branch names

`<type>/<subject-in-kebab-case>` — the type is the same word the commit will
carry, and the subject says what changes, not what you did to it.

```
feat/attendance-absence-counts
fix/mattermost-recipient-resolution
docs/readme-and-conventions
refactor/connector-runtime-split
test/expensive-calendar-lifecycle
chore/prune-expensive-artifacts
ci/skip-docs-only-runs
```

Branch off `main`, rebase rather than merge when it moves under you, and
delete the branch once the pull request is merged.

`main` is checked out in one worktree and nowhere else. Every other worktree
reads it as `origin/main` after a fetch, and never checks it out: git refuses the second checkout, and the reason
it refuses is that two working trees on one branch pointer means two dirty states
and a silent winner. Wanting to see what merged is a fetch, not a checkout.

A branch that moves `.dependency/blueclaw` rebases with

```
git rebase --reapply-cherry-picks origin/main
```

A submodule bump is a one-line diff, so it has a patch identity like any other
commit. Once the same bump has been on `main` and `main` has moved off it — which
a reverted or re-made branch does — a plain rebase calls the branch's copy
"previously applied", drops it, and leaves the tree pointing at whatever `main`
holds. It says so in one hint line and reports success, and the branch now
carries a *backwards* pointer. There is no config for this: `git help --config`
lists no `rebase.reapplyCherryPicks`, so it has to be typed.
`tools/verify-blueclaw-pointer` refuses a backwards pointer, which is the
backstop, not the fix.

### Commit messages

```
<type>: <what changes, imperative, lowercase, no trailing period>

<why it changes: the problem the reader would otherwise have to reconstruct.
Wrap at 72 columns. Say what you deliberately did not do.>
```

`type` is one of `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `ci`. A
scope is allowed when it disambiguates (`fix(admind): …`) and omitted when it
does not.

The subject line is a claim about the code, not a description of the work:
`fix: keep boot diagnosis usable during the crash it diagnoses` rather than
`fix: fixed the admind bug`. The body answers *why*; a commit whose body only
repeats the subject should not have one.

Run `git config commit.template .gitmessage` once to get the template.

### Prose in documents

The README and the docs are read by people deciding whether to trust this
thing. Prose that reads as machine-written costs that trust, and it drifts back
in every time someone lets a model write a paragraph. Grep for it before
committing.

- **One negative-parallel construction per 500 words.** `X, not Y` ·
  `rather than` · `not merely … but`. Keep the ones where the alternative is
  what a reader would actually assume; cut the rest. They stop registering when
  they repeat, which wastes the ones that matter.
- **Under three em dashes per 500 words.** An em dash that bolts an appositive
  onto a finished sentence should be a period.
- **No sentence praising the document's own honesty.** "worth stating plainly",
  "to be clear", "honest list". Be plain and say nothing about it.
- **No section-closing restatement.** If the last sentence of a section adds no
  fact, delete it.
- **Three or more `A X is a Y that …` in a row is a definition list.**
- **A fact stated in a table is not restated in prose.**
- **Bold whole blocks, never words inside a sentence.**
- **No implementation-status annotations.** "implemented!", "future:", "for now".
  Status rots in prose; the repository and its manifests carry it.
- **Nothing hand-restates what a generator owns.** A catalog, a schema dump, or
  an inventory of what exists is copied from its source or linked, never
  retyped, because a retyped one drifts silently.

Standing documents carry word ceilings in `tools/doc-budgets.json`,
enforced by `tools/verify-doc-budgets`. A red ceiling is fixed by moving
what belongs elsewhere, then by condensing, and only then by raising the number
with a reason in the pull request. A ceiling too low for what the document must
say is a bug in the ceiling.

Check with:

```bash
python3 - <<'EOF'
import re, pathlib
text = pathlib.Path("README.md").read_text()
words = len(text.split())
negations = len(re.findall(r", not |rather than |not merely", text))
print(f"{words} words · {negations} negations (1 per {words // max(negations, 1)}) · {text.count(chr(8212))} em dashes")
EOF
```

### Pull requests

One reviewable change per pull request. The description says what the reader
should look at and what evidence exists that it works — the test that fails
without the change, the tests run and why, the scenario, the screenshot. A pull request
that touches unrelated files should be split.

A change to a skill, a tool descriptor, or a prompt says what the model now sees
that it did not see before, and roughly what it costs: the added text itself if
it is short, otherwise its size and where it sits in the request. Prompt weight
is invisible in a diff that reads as documentation, and it is charged on every
turn forever.

Branch names, commit messages, issue titles and bodies, and pull request
titles and descriptions are written in English. Discussion in review can be in whatever
language the reviewers share; the repository's permanent record is English.

Say a thing once. Edit the existing review comment rather than adding another,
and delete the duplicates.

## Engineering Discipline (no cheating, no blind retries)

- Cheating is any change that makes a check pass without making the product
  better. All of these are cheating and are forbidden:
  - Injecting test-specific knowledge into prompts, guidance, or code paths
    (a scenario's expected date, title, or answer must never appear outside
    the scenario file).
  - Hardcoded surrender or refusal instructions in runtime prompts.
  - Keyword/regex/path filters that decide meaning, intent, or security.
    Deterministic string checks are allowed only for machine identifiers:
    exact IDs, exact handles, exact paths, wire-format grammar, and unique
    deterministic hint resolution. Fuzzy identity is never decided in code;
    it may only be proposed to the user, as the resolver ladder below does.
- When you are tempted to parse or filter model text with string matching,
  use one of these two sanctioned shapes instead — never a regex over prose:
  1. Structured output: give the model a strict closed typed schema
     (additionalProperties false, enum where finite) and read the typed
     fields. The model decides; the schema only shapes the answer.
  2. Resolver layer (the `personHint`/`fileHint`/`taskHint` pattern): the
     model supplies a natural reference it actually knows (a current title,
     a name, a path it saw), and the runtime climbs one ladder, in
     `internal/capabilityd/hint_resolution.go`:

     1. an exact identifier resolves, always;
     2. a name only one candidate answers to resolves, in any word order
        (`personname.Matches`);
     3. a name several answer to is ambiguous — ask the user which, with
        each one's address;
     4. nothing matching is approximated — ask the user whether they meant
        one of the nearest, offering "none of these" as a choice.

     Rungs 3 and 4 never resolve anything. They fail closed and say to ask,
     so a fuzzy score only ever orders a question, never settles an identity.
     Nearness is measured the way that kind of value is actually got wrong:
     a name, an email local part, or a handle by a character or two, an email
     domain by itself (everyone in a company shares one), a free-form title
     by how much of it is shared. An **identifier is never approximated** —
     an ID one character off was invented rather than mistyped.
     Describe the hint field precisely (e.g. "the exact CURRENT title,
     never a new or intended title") — weak models fill vague hint fields
     with the wrong referent.
  If neither shape fits, the decision belongs to the LLM as judgment, not to
  code.
  - Test-only branches that production never takes, weakened assertions
    without a stated reason, or reporting a failure as success.
- Never rerun a failed test unchanged. The loop is always: form a hypothesis
  from the evidence, confirm the root cause from the event ledger and logs,
  fix that cause at the layer it lives in, then rerun once as verification of
  the fix. If you cannot explain a failure, the next task is diagnosis, not
  another attempt.
- Do not silently rewrite our own artifacts at a boundary to make a
  downstream rejection disappear (e.g. pruning schema fields until a
  provider accepts the request). That is masking, not fixing. When an
  external system rejects something we generated: identify the exact
  artifact and the source that authored it, fix the source, and add a
  generation-time guard test that fails when the same inconsistency
  reappears. A boundary adapter is acceptable only for a documented
  provider constraint the source legitimately cannot express, and it must
  stay loud — a diagnostic event naming the affected artifact — never a
  silent rewrite.
- Treat every acceptance failure as a probe into how this production agent
  falls short of a strong general agent (Claude Code, Codex): ask what a
  strong agent loop would have done differently (see its own state, keep
  context across steps, recover without thrashing), turn that gap into a
  testable hypothesis, and fix the runtime — not the test — when the
  hypothesis holds.
- Division of labor: the LLM judges meaning, outcomes, wording, and recovery
  direction; deterministic code supplies facts the model cannot know
  (identity resolution, recorded effects, schema validity, permissions) and
  enforces only narrow-blast-radius guards. Wide or irreversible actions get
  deterministic gates; everything else trusts the model and verifies through
  evidence.
- Delete half-baked features whose main output is side effects. An automatic
  behavior that fires on weak signals, mutates state or messages people
  without being asked, or ships partially wired (dead flags, unowned
  fallbacks, config nothing reads) is a defect: remove it or gate it behind
  an explicit request instead of tuning it. No behavior beats a wrong
  automatic behavior. A new automatic behavior must state its trigger
  evidence, its blast radius, and how it is turned off.
- People data lives in central `member` and `team`, written in two halves.
  The account half (email, name, role, note, messenger accounts, status) is
  what the host writes through `/api/agent/member`. The organization half (job
  title, team, supervisor, phone number, hire date, employment status) is
  written only by `person_set`'s `organization_changes`, which `person_update`
  sends; admind reads it from the record. Blueclaw's `person` table is a
  read-only projection of policy.json, never an editing surface. Never add an
  organization attribute to the account write:
  `TestAccountWriteCarriesNoOrganizationFields` fails when it starts carrying
  one.
- **One source of truth, always.** Anything two places can disagree about is
  written down once. This covers value lists (emoji names, enum options,
  capability names, component sets), and equally covers rules ("a reason is
  required when a record is written by hand"), configuration a build reads from
  two files, and any inventory of what exists. A copy does not stay in step
  because someone means it to. It stays in step only while nothing changes.

  A second copy is allowed only when the first cannot be imported, and then it
  carries a test that fails when the two disagree. Three remedies, best first:

  1. **Delete the copy** and read the original.
  2. **Derive it** from the canonical source — at build time into a committed
     artifact when the consumer cannot reach that source at runtime.
  3. **Guard it** with a conformance test that reads both and fails on drift.
     For a consumer in another language, this is the only option.

  How to find them: a comment saying "kept in step with", "must match", or
  "mirrors"; the same list spelled twice; a validation in application code
  repeating one the database or the schema already performs. Merge them on
  discovery instead of extending one of them.

  The failure is always silent, which is why this is worth the trouble. A
  schema stricter than the record it fronts refuses calls the record would have
  taken. A glob added to one config and not its twin builds clean and ships
  nothing.

## Runtime Test Hygiene

- Use clearly identifiable test messages, users, and channels.
- Delete Mattermost, Slack, and Signal test messages and bot replies when the
  connector permits it; report any artifacts that remain.
- Mattermost self-hosted counts active and inactive users toward
  `TeamSettings.MaxUsersPerTeam = 50`; delete test users as well as messages.
- Do not leave test-only memories in Blueclaw. Isolate memory tests so they
  leave nothing behind.
- Keep people, policy, platform account links, and secrets intact unless the task
  explicitly asks to reset them.

## Agent Development Flow

- For Blueclaw agent-loop, prompt, skill, policy, schedule/runtime, or tool
  behavior changes, start with `./internkim dev simulate --scenario <name>`. The
  scenarios are registered in `BuiltinScenario`
  (`.dependency/blueclaw/internal/defaultharness/e2e/virtual_session.go`). Read that switch; a
  list kept anywhere else goes stale. `dev fleet run --scenario` reads a
  different registry, `localfleet.ScenarioNames()`
  (`internal/localfleet/service.go`), which its own `--help` prints.
- Use scripted virtual sessions only for deterministic runtime invariants such
  as state transitions, approval, cancellation, effects, and evidence.
- Keep default tests deterministic. Model evaluations build only with the
  `llmeval` tag, and building with it is the request to run them: a missing
  key, server or input fails and names itself, never skips. No environment
  switch stands beside the tag. Preserve live request, response, routing, tool,
  timing, and artifact evidence.
- Each gate answers one question, and naming which keeps the slow one from
  becoming a ritual nobody runs:

  | gate | question | cost |
  | --- | --- | --- |
  | `./internkim dev plane` | does Linux startup, requester memory access, messaging and the public API work | minutes |
  | `./internkim dev simulate --scenario <name>` | does the agent loop decide correctly, against a scripted model | seconds |
  | `tools/test-native-install` | does the installed company host work on Linux, messenger included, through upgrade and restore | ~15 minutes |
  | `./internkim dev fleet run --scenario workspace-ownership` | does the POSIX helper keep a requester to their own workspace on Linux | minutes |

- Anything on the company plane — a message tool, the public API, how a daemon is
  started or what it is told — goes through `./internkim dev plane` first. It runs
  the bring-up in a disposable Linux VM with the real POSIX helper and the same
  `tools/render-company-runtime` the package's prepare step runs, so a plane
  that is wired wrong fails under its filesystem and process identity rules.
  The run keeps memory facts in its isolated guest database
  and workspace, and removes them with the VM. Arguments after `dev plane` go to the
  plane's test runner, as in `./internkim dev plane -t "leaves on the messenger"`.
- The messenger path is step 12 of `tools/test-native-install`, under
  `monkeys run @test` when the answer's wording matters: a picture a person
  sends, a mention of the agent in a channel, and the agent writing to a person,
  each read where it lands on the installed host. The guest half is
  `tools/native_install_messenger.py`.

## Blueclaw Skill Size Budget

- Treat oversized `SKILL.md` files as prompt-runtime bugs, not documentation
  debt.
- Keep normal skills under 8 KB and complex artifact skills under 12 KB when
  practical.
- The hard repository gate is 15 KB and 300 lines for each bundled `SKILL.md`.
- Put long reference material in `references/`, deterministic helpers in
  `scripts/`, and reusable files in `assets/`. Do not inline them into
  `SKILL.md`.
- `SKILL.md` should describe trigger scope, workflow order, required evidence,
  and when to inspect bundled resources. It should not duplicate script logic or
  full API documentation.
- Initial LLM context must include only the selected `SKILL.md` body. Scripts,
  references, and assets are loaded or executed only when the task needs them.

## Web Test Hygiene

- `docs/testing.mdx` says what the three kinds of test are, where a new one
  goes, and when each runs. Read it before adding a test.
- Write Bun unit tests with `test`, `expect`, and `describe` from `bun:test`.
  Do not write top-level assertion scripts in `*.test.ts` files; Bun must
  report real test counts.
- Never add a `web/package.json` script or a `tools/verify` group for one
  screen. A spec's directory names its area and its file name (`-central`,
  `-fixture`, `-mocked`) names its plane.
  `tools/tests/test_verification_plan.py` fails when a test directory or a
  `tools/tests` file is run by nothing.
- Each worker running `-central` specs signs in to a company of its own,
  seeded by `supabase/seed.dev.sql` as a copy of the example company and
  named by `web/tests/ui/support/worker-company.ts`. The specs one worker
  runs share that company, so a spec that changes company state restores it
  in `afterAll`.
- Test what a person or a caller sees, never the text of the source. A test
  that reads a `.svelte` file to find a class name or a call passes when the
  screen is broken and fails when it is rewritten correctly. Reading source is
  allowed only under `web/tests/conventions/`, to hold two copies of one fact
  together or to enforce a repository rule.
- When the user asks to run a local web page for them to inspect, prefer the
  central plane: the local loop below, and hand over a real
  sign-in. A mock flag (`VITE_MOCK_TASKS=1` or `VITE_MOCK_ADMIN=1`, with an
  explicit `VITE_DEV_USER_EMAIL`) is for host-backed screens that have no
  Supabase path yet; with those, verify `/auth/session` returns
  `authenticated: true` before giving the URL.
- Unit tests must not reach the central plane. The app receives it at runtime
  from `hooks.server.ts`, never from a `VITE_*` value, so a suite that needs a
  plane builds one in the test instead of reading the environment.

- The public API is the web app. `web/src/routes/api/v1/` answers it, so a
  company that hosts the app hosts the API; there is no separate worker to
  deploy. `api.<zone>/v1` reaches the same routes through the rewrite in
  `web/src/hooks.ts`. A caller is either a signed-in session or an `ik_` token,
  resolved once by `callingMember`.
- The OpenAPI document is that API's contract, generated in
  `docs/web/app/lib/openapi.ts` and served to both the reference site and the
  docs build. Tool paths come from the catalog; the rest are written by hand,
  so `web/tests/api/public-api-route.test.ts` holds the routes and the
  document to each other. An endpoint added to one is added to the other.
- That API suite is also the smoke check. `cd web && bun run test:api` runs
  the route handlers against the local control plane, so it costs nothing: no
  model, no messenger, no host. It covers refusals, the catalog, the token
  lifecycle, and that an invocation is refused rather than answered here when
  no gateway is configured. Add a case there when an endpoint is
  added, and run it before deploying the web app.
- **The web UI reaches the record and the company's computer through that API,
  never around it.** A browser `.rpc()` or `.from(...).insert()`, a `person.*`
  bridge capability or a host admin path (`adminApiFetch`, `/agent/api/…`) is a
  second implementation of something the API answers; the two drift, and what
  only the web can do, the plugin and the agent cannot. Call `invokeTool` in
  `web/src/lib/public-api-call.ts`. Where the browser's behaviour is the better
  one, move that behaviour into the API and retire the browser copy; do not
  weaken the screen to fit a thinner tool. Two inventories in
  `web/tests/conventions/` hold what has not migrated, by file and call:
  `browser-supabase-call-sites.json` and `catalog-bypass-call-sites.json`. Each
  splits what still needs a tool from `allowed`, grouped by a reason its test
  declares. The test fails when a call appears that its file does not hold or
  names an undeclared reason, and is edited by hand when one changes. Never add
  a call site outside `allowed`.

## Central Plane (Supabase)

- **Read `docs/architecture.mdx` and `docs/what-lives-where.mdx` before shaping anything that
  spans the browser, the central plane and the customer's machine.** The shape
  is: a daemon on a company computer that stays on — any hardware, Jetson or
  Mac Studio or a laptop — and users on *other* networks
  reach the company's messenger through Supabase Realtime and the Supabase
  database, never by connecting to that machine. The relay is that
  daemon; it depends on nothing else in the bundle, so it starts first and
  survives the agent being down. Self-hosting from source is the destination,
  so per-company settings stay at four.
- `supabase config push` sends the **whole** `config.toml`: any setting the file
  does not name is reset to the CLI default. Before pushing, move anything that
  was only ever set in the dashboard into the file, or pushing one change quietly
  reverts the rest. There is no dry run. The push output is a unified diff where
  `-` is the live state and `+` is what you are sending; read it before trusting
  a green exit.
- The company web app runs on Supabase, not on the company's host. `supabase/migrations`
  is the schema of record and `docs/record/schema.mdx` explains it. Never edit an
  applied migration; add the next one.
- Local loop, in order, under the lock below: `supabase db reset` (schema
  plus fixtures), `supabase test db` (pgTAP), `cd web && bun run dev`. The reset
  alone gives a company you can sign into — `member1@example.com` /
  `seed-password`. The messenger needs a company computer as well:
  `web/scripts/local-company-computer.sh bun run dev` runs the dev server beside
  a local Buzz relay and chatd that answer the browser on `GATEWAY_URL`, with
  sample conversations among the seeded people of `example-co`.
- One machine has one local stack, so anything using it, dev servers too, runs
  under `tools/with-local-plane <command>`. It queues a second worktree behind
  the first, starts the stack, and stops it after fifteen idle minutes.
  `tools/verify`'s stack groups, `test:api`, `test:ui`, `./internkim dev plane`
  and `dev fleet run` already do.
- `supabase/seed.dev.sql` is the only place local fixtures live, wired through
  `[db.seed]` in `config.toml`. Do not write a second seeding script; a reset
  wipes anything the file does not carry.
- Run `supabase test db` after every schema change, and add a case for the
  invariant you just introduced. It is the only thing that catches a function
  body left pointing at a renamed column: SQL function bodies resolve at call
  time, so `alter ... rename` inside the same migration that created the
  function silently breaks it.
- A migration that creates tables must also grant them. `anon`,
  `authenticated` and `service_role` get no privileges by default on a fresh or
  self-hosted database — see `20260803000016_api_grants.sql`. RLS is the
  boundary; grants are what let the API reach the table at all.
- A migration that drops a reference it cannot carry, like a storage object,
  ships a `web/scripts/` mover with `--dry-run`, and its pull request counts the
  production rows touched. #2274 assumed test data and unlinked sixteen
  real originals.
- Row level security is the access boundary. Read on someone's behalf with
  their own token (`asMember`); the service key is only for what security
  cannot reach, and it never leaves a server route.
- Passkeys are Supabase's own (`auth.registerPasskey`, `auth.signInWithPasskey`).
  A WebAuthn relying party is one domain: `rp_id` must match the registrable
  domain of every origin it serves, so a passkey registered on `pages.dev`
  cannot work on `example.test`.

## SaaS Web Deployment (Cloudflare Pages)

- Which Supabase project the app talks to is decided at **runtime**, injected by
  `hooks.server.ts` into the `#central-plane` element, not baked in by `VITE_*`.
  One build therefore serves every company's Supabase project. Keep it
  that way, and reach the values through `$env/dynamic/private`.
- Custom domains always serve the **production** deployment; preview builds only
  ever answer on `*.pages.dev`. A hostname cannot point at a preview.
- `web/scripts/deploy-pages.ts` deploys a preview unless `--production` is
  passed. Keep that default.
- Everyone signs in at one address, the zone itself. Every other hostname on the
  zone answers `308` to it, so a hostname is a way in rather than a place. The exception is any path under `/api/`, which is answered where it
  landed because a cross-origin redirect drops the caller's bearer token.
- The `internkim` Pages project serves all of them. Never deploy to it from a
  branch that does not contain `origin/main`; that replaces what every company
  signs in at with a stale build, and the deploy reports success.
- Pages custom domains do not accept wildcards, so a hostname is attached
  explicitly with `web/scripts/pages-domains.ts`. Creating a company attaches
  none: a company's address is its path, `<zone>/<slug>`.
- Attaching a hostname writes its DNS too: `--attach` upserts a proxied CNAME at
  `<project>.pages.dev` in whichever zone hosts it. Moving a hostname between two
  Pages projects is therefore a detach and then an attach; `--detach` leaves the
  record alone so the address keeps resolving until the attach repoints it.

## Web UI Components

- When the user asks to use a shadcn-svelte component, install it with the
  shadcn-svelte CLI, for example `cd web && bunx shadcn-svelte@latest add
  <component> --yes`. Do not hand-roll the component wrapper unless the CLI
  cannot install it; if installation fails because of sandbox tempdir or network
  restrictions, rerun the same CLI command with approval.
- `web/src/app.css` must keep the CLI's setup block verbatim: the eight
  `@custom-variant` declarations (`data-open`, `data-closed`, `data-checked`,
  `data-unchecked`, `data-disabled`, `data-active`, `data-horizontal`,
  `data-vertical`), `@utility no-scrollbar`, and the accordion keyframes.
  Registry components style their states through those variants while bits-ui
  emits `data-state="..."`, so a missing declaration silently disables every
  active/open/checked style with no error anywhere. `bun test
  tests/conventions/components/shadcn-setup.test.ts` guards this; when the CLI
  adds a variant, copy the canonical block instead of writing a shorter one by hand.
  Read it from the CLI package itself (`npm pack shadcn-svelte@<version>`, then
  `package/dist/tailwind.css`) rather than reconstructing it.
- When a registry component looks wrong, first prove where the difference is:
  rerun `add <component> --overwrite` and read `git status`. An empty diff means
  the vendored file matches the registry and the problem is the call site or the
  missing setup above. Revert any unrelated components the CLI overwrites in the
  same run.
- Do not restyle a registry component from the call site. Overriding its base
  classes (pill shapes, `after:` underlines, colors, `:global()` blocks in a
  route) is how the app ends up with five tab bars that share no styling. Use
  the component's own variant props, or a different component: a page's top
  switcher is `ViewTabs`, `underline-tabs` switches inside its content.
- Fix an inconsistency between two registry components in the vendored file, not
  at each call site — for example `command-item` lacking the muted-icon rule
  that `command-link-item` has.

## Pinned programs

Pinned programs follow upstream. `tools/outdated-host-programs` lists the
outdated ones, a weekly routine opens a pull request for each, and the tool's
header says what a new release must pass before it is taken.

## Deploying

- A company host is upgraded by its package. `./internkim release host
  --channel testing`, run on an Apple-silicon Mac, builds the Linux packages,
  the Homebrew bottle and the browser station the desktop app bundles, and
  publishes them as a GitHub Release;
  `--channel stable --version <tag>` promotes one and gives the Homebrew tap
  its formula. It refuses a dirty tree, a commit `main` lacks, or a submodule
  checkout off the recorded pointer. A host takes it by running the install
  line again.
- A release is `MAJOR.MINOR.PATCH`, counted from the highest `vX.Y.Z` tag on
  `origin/main`: PATCH raised, or MINOR or MAJOR when a person passes
  `--minor` or `--major` to `tools/ship-host --release` (`--bump` to
  `release host`). Nobody types a number, and only a release makes a tag.
- Releases before `v0.0.1` were tagged `vYYYY.MM.DD.HHMMSS`, which sorts above
  any `MAJOR.MINOR.PATCH`, so every package carries the epoch `1:` (`1:0.0.1`)
  and the tag a person reads stays `v0.0.1`. Homebrew carries the epoch as
  `version_scheme 1`. `internal/hostversion` holds the grammar, the parsing
  and the comparison; shell and Python ask it through
  `./internkim release version`; `install.sh` and the TypeScript tag schema,
  which cannot, are tested against its fixtures.
- Our own host takes `origin/main` with `tools/ship-host --host-only`. Its
  version is the latest release and the commits since it, `0.0.2+3`
  (`1:0.0.2+3` in the package), which sorts above `0.0.2` and below `0.0.3`.
  It tags nothing and publishes nothing. It builds the host's one package
  here, copies it to the host, keeps it beside the last two, installs it and
  watches `blueclaw` for two minutes, putting the host back on the version it
  ran when that fails. It is the everyday deploy; a release builds eight packages.
- `tools/ship-host --release` takes `origin/main` to stable and onto our own
  host in one command. It cuts the testing release, then waits for that
  tag's `rigs.yml` run on GitHub Actions, finding it or dispatching it; no rig
  runs on this Mac. A red run stops the release with its URL and failed log;
  a person reads it before anything reruns it. It then installs the
  release on our host by its tag, watches `blueclaw` for two minutes, and only then promotes it. A failure on the host
  puts the host back on the release it ran and leaves the failed one on
  testing; stable never moved. If the failed release migrated the database,
  the release the host ran may not start, and ship-host says so. `--plan`
  prints the tag and the steps; `--skip-host` stops after the rigs, before our
  host and stable.
- The web app is deployed as "SaaS Web Deployment" above says.
- Migrations and the web app deploy before a host; `ship-host` refuses while
  `intern.kim` predates `web/src/routes/api/agent` or `supabase/migrations`.
- A green `systemctl` is not a working agent: look for a task run newer than
  the upgrade.
- Our own company host is a level 4 host (`docs/self-hosting.mdx`).
  `./internkim @host ssh` reaches it through its Cloudflare Access
  application with the service token in the `@host` vault profile;
  `-- <command>` runs one command, and `--sudo` runs it as root.

## Blueclaw Terminal Permission Boundary

- Treat Blueclaw policy plus Linux user/group/POSIX permissions as the runtime
  boundary for terminal access.
- Do not make `bwrap` a required v1 boundary; it may be optional narrowing later.
- Project people to `bc_person_<shortID>` users, circles to
  `bc_circle_<circleID>` groups, shared access to `bc_shared`, and service
  internals to `blueclaw`.
- Keep Linux identity names lowercase, limited to `[a-z0-9_-]`, and
  collision-resistant when normalization is lossy or truncated.
- Run raw terminal, terminal sessions, user-authored tools, dependency install
  scripts, and package lifecycle scripts as the requester or task actor's
  unprivileged UID/GID/supplementary groups.
- Admin requesters still use the task actor's least-privilege raw-terminal
  identity. Keep admin-only access and task-scoped grants behind built-in tools.
- Keep `/workspace/.blueclaw/*` service-owned and inaccessible to normal task
  users. Treat `/workspace/private/people/<personID>`,
  `/workspace/circles/<circleID>`, and `/workspace/shared/*` permissions as the
  final workspace access boundary. A circle's directory holds its memory: the
  service writes it and the circle's group only reads it.
- Keep workspace `.protected/` directories service-owned and non-writable by
  task users. Agents may read files there, but all changes must go through the
  owning service API; do not provide delete operations for protected sources of truth.
- Use `/workspace/shared/cache/dependencies` only for package caches. Never
  place private/source files there.
- The workspace shares nothing beyond the requester. A conversation, direct or
  group, works in the requester's home, and a file anyone else should read,
  inside the company or outside it, goes to the data room.
- There is no executable allow or deny list for the terminal: POSIX user, group,
  and file permissions are the execution boundary, so a system-modification
  command simply fails at execution for an unprivileged actor.
- No path-string access filters anywhere: do not block file or directory
  access by matching path strings (denied prefixes, workspace-root escapes,
  protected-file name checks). Ownership and mode bits are the only access
  boundary; a path outside the workspace resolves as-is and POSIX decides.
  Product invariants (for example a deck's layout rules) are enforced by
  outcome gates such as validation before delivery, never by write blocks.
  Service-side reads made on a person's behalf must impersonate that person
  through the POSIX actor rather than consulting a Go-side ACL model; any
  remaining Go-side access pre-check is a migration leftover slated for
  removal, not a pattern to extend.
- Agreed direction for file tools: route them through the shell as the
  requester (the same helper-exec primitive as shell) so tilde,
  globs, and relative paths carry native POSIX semantics and the Go path
  resolver, the access pre-checks, and every virtual path vocabulary
  disappear together. Mechanical argument quoting is serialization, not a
  filter; mapping exit codes and stderr to failure kinds is diagnostics,
  not an access decision. Do not extend the Go resolver — shrink it.
- Built-in tools that read through grants must not leave privileged source files
  in raw-terminal-visible paths.

## Blueclaw LLM-First Runtime Policy

- User-facing answers, failure explanations, approval wording, and recovery
  direction must go through the LLM.
- Keep LLM tool schemas shallow and provider-portable. Prefer simple scalar
  fields and string arrays over repeated nested objects unless the extra
  structure is required for runtime correctness. When native tool calling uses a
  forced tool-call mode, treat schema depth and total parameter complexity as a
  budget, not just function count. Preserving `required` on tool input schemas
  is provider-safe on the native tool path (verified live per model by
  `internal/llmbackend/openrouter_required_strip_live_test.go`); treat
  required-stripping as a size/complexity choice, not a compatibility
  requirement. Provider-portable means the least common denominator across
  native tool-call backends: string-only enums (Gemini drops properties
  with numeric enums and then 400s on the orphaned `required`), no `const`,
  no `$ref`, no exotic `format` values in input schemas. Enumerated
  numeric values go in the description; the runtime validates the actual
  value deterministically.
- Deterministic runtime code may validate, normalize, enforce schemas,
  orchestrate retries, and record diagnostics, but must not compose fallback
  sentences for users.
- Exact control acknowledgements for slash commands, such as stop/stop-all, may
  use deterministic system responses; do not expand that exception to task
  judgment, failure explanation, recovery direction, or confirmation wording.
- When a failure requires judgment, request structured output first, then use it
  as input to an LLM-generated user reply.
- For real task failures, do not fully suppress the user reply. Try local LLM
  failure wording first, then send a compact raw error summary if no LLM path can
  produce a usable notice.
- When writing instructions for a weak-tier LLM role (judge, router,
  classifier), always pair every must-check rule with an explicit
  must-not-invent rule ("do not add requirements the instruction does not
  state; wording, formatting, and list placement are not failures"). A lone
  must-check makes weak models over-reject with invented criteria; a lone
  lenient prompt makes them under-check stated values.
- Facts the runtime already knows (recorded effects, created record IDs,
  resolved dates) must be surfaced to the model as deterministic context, not
  re-asked from the model. The model decides; the runtime informs.
- Once the deterministic completion gate has passed and a completion reply
  exists, terminal persistence and delivery must not depend on the live
  request context: a task whose work is done and recorded must never end
  undelivered because a late validation call ran out of budget.
- Full suppression is only for intentionally ignored control/runtime cases such
  as duplicate delivery, cancelled task output, or self/bot messages.

## Browser Automation

Browser automation is an interactive fallback, not the default web research
path. Prefer search/fetch tools for ordinary public lookup. Use `agent-browser`
only when the user needs visible browser operation, page interaction, page
state, screenshots, or when search/fetch fails.

Run `agent-browser --help` for syntax. Core flow: `agent-browser open <url>`,
`agent-browser snapshot -i`, interact with refs such as `@e1`, then snapshot
again.

## Code style

Full names, no abbreviations, small functions with guard clauses, no comment
the code could say; in TypeScript no `any`, `as` or `!`. Tool names follow
`docs/tools/index.mdx`, enforced by `tools/verify-tool-naming`.
