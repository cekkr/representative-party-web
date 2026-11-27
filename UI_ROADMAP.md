# UI Roadmap

Citizen OS is the design reference for the Web Organization Framework. Follow its
division into an application shell, browseable collections, focused workspaces,
and task-specific forms. Use its visual hierarchy to make it obvious where to read,
where to act, and which details belong to the current record. The framework's
communication kernel remains useful with Discussion, Forum, and Notifications alone.
Optional modules add destinations and actions according to their existing gates.

**Current** means the behavior and HTML already shipped. **Target** describes work
to implement. The product roadmap owns feature sequencing, and the agent handbook
owns implementation invariants. [Product roadmap](ROADMAP.md) · [AGENTS.md](AGENTS.md)

## Reference checkout

The [pinned Citizen OS frontend](https://github.com/citizenos/citizenos-fe/tree/36e44a5c22651586b39b72d5b2a6c971b0236cb5)
lives in `thirds/citizenos-fe`. The links below point to templates and styles in
that checkout. Refresh the source references when updating the pin.

```sh
git submodule update --init -- thirds/citizenos-fe
```

Use the source to inspect element order, layout variants, component states, and
styling. Implement those patterns in the framework's SSR templates, shared view
helpers, `app.css`, and optional `app.js` enhancements. Upstream Angular, APIs,
assets, and CSS stay outside our build and runtime. Review upstream license terms
before proposing any direct reuse.

| Upstream reference | Pattern to follow |
| --- | --- |
| [App root](thirds/citizenos-fe/src/app/app.component.html), [desktop nav](thirds/citizenos-fe/src/app/core/components/nav/nav.component.html), [mobile nav](thirds/citizenos-fe/src/app/core/components/nav-mobile/nav-mobile.component.html) | One shell around changing route content. Create, personal work, discovery, and account utilities have different positions. Phone navigation emphasizes frequent destinations and separates contextual actions. |
| [Dashboard](thirds/citizenos-fe/src/app/core/components/dashboard/dashboard.component.html), [My Topics](thirds/citizenos-fe/src/app/my-topics/my-topics.component.html), [topic card](thirds/citizenos-fe/src/app/public-topics/components/topicbox/topicbox.component.html) | Short collections with headings and View all links on Home. The full list adds search and filters. Cards have a linked title, compact context, and a separate activity footer. |
| [Topic workspace](thirds/citizenos-fe/src/app/topic/topic.component.html), [topic tabs](thirds/citizenos-fe/src/app/topic/components/topic-tabs/topic-tabs.component.html), [group workspace](thirds/citizenos-fe/src/app/group/group.component.html) | Stable record context, a narrow section switcher, one active task, and separate supporting information. A group keeps its identity and visibility above its Topics and Members views. |
| [Arguments](thirds/citizenos-fe/src/app/topic/components/topic-arguments/topic-arguments.component.html), [argument card](thirds/citizenos-fe/src/app/topic/components/argument/argument.component.html), [argument form](thirds/citizenos-fe/src/app/topic/components/post-argument/post-argument.component.html) | Discussion header and filters precede typed, authored entries. Replies stay with their parent. The form asks for the kind of contribution, then subject and text. |
| [Ballot](thirds/citizenos-fe/src/app/topic/components/topic-vote-cast/topic-vote-cast.component.html), [activity](thirds/citizenos-fe/src/app/core/components/activity-feed/activity-feed.component.html) | Deadline and voting context, an editable ballot or a readback, then outcomes where available. Activity can be tied to a specific group or topic. |

## 1. Shell, navigation, and page header

**Current.** The shell has a skip link to one main landmark, a compact status
strip, and a grouped 200 px desktop rail with jump search. At 900 px and below,
the topbar shows the current location, frequent actions, and a native Menu
disclosure. The same gated navigation model feeds both layouts. Home and
Discussion have persistent page headings and contextual actions. Enhanced
navigation updates the shell and focuses the destination heading or anchor.
[Shell template](src/modules/core/templates/partials/shell.html) ·
[Navigation model](src/interfaces/http/views/navigation.js)

**Target.** Keep a single gated navigation model and give it the organization of
Citizen OS. A desktop rail starts with deployment identity and a contextual Create
entry, followed by grouped work destinations and then profile and operator utilities.
Group destinations by the work a member recognizes, with Conversation, Organization,
Civic governance, and Federation/operations where enabled. Keep Discussion, Forum,
and Notifications easy to find regardless of civic configuration. The current
destination uses a visible label and `aria-current="page"`, with keyboard jump
search as a second way to reach destinations and existing anchors.

On phones, put the deployment label, current location, and navigation disclosure
in a compact top row. Surface only the high-frequency actions that fit there,
such as Inbox and a route-specific Create link. The disclosure exposes the full
gated navigation in normal focus order. Use a labelled native disclosure or a
button with an associated region. The links remain reachable with JavaScript off.
Reuse the same account, module, and role filtering for every entry point.

The shell owns skip-to-content, one main landmark, and a compact status surface.
Retain Circle enforcement, validation/preview, handle, ledger/actor/discussion
counts, and gossip ingest. The route owns the following order inside main.

1. Optional backlink or lineage breadcrumb.
2. One `<h1>`, with scope, visibility, or lifecycle state where it changes the
   meaning of the page.
3. One primary action for the current task and viewer, then secondary actions in
   a short row or labelled disclosure. Create links jump to or open the existing
   compose form.
4. Section links or filters when needed, followed by the selected content.
   Secondary context follows content in source order.

Keep the `.page-grid`, `.page-main`, and `.page-aside` contract. The shell's
available inline width determines when the aside stacks beneath the content.
Keep the existing 700 px `shell-main` container rule and viewport fallback until
a replacement passes the same reachability checks. Use normal page scroll. A
fixed-height affordance can pin itself, and the expanded compose form scrolls
with the document. Use `minmax(0, 1fr)` for flexible columns and wrap long titles,
handles, and evidence URLs. Avoid CSS order changes that put keyboard focus in a
different sequence from the visible layout. [Current grid](src/public/app.css) ·
[Compose reachability test](tests/ui.test.js)

## 2. Home, collections, and discovery

**Current.** Home leads with its workspace heading and real conversation
previews, followed by enabled work lanes and supporting context. Circle-wide
discussion and proposal previews exclude group lanes. Discussion puts its
scope and Create action before the feed, with a native disclosure for searching
text and evidence and filtering a topic subtree. The compose form stays in the
supporting rail. Home and Discussion link to individual contributions, where
the stored lane controls access and the return link restores the search and page.
Social places follow filters above updates and shows the audience at the point of
sending. Each update's time links to `/social/feed?post=<id>`, a focused view
with a backlink, the author and audience in the heading, the parent when the
viewer can read it, and readable replies oldest-first. A reply returns to that
conversation. A direct message opens only for its two participants. Forum has searchable article rows,
a category field in the compose rail, and a focused reading view linked directly
from Home and the results. Search and page survive opening an article, replying,
and returning to the collection. [Home partials](src/modules/home/templates/partials) ·
[Discussion partials](src/modules/discussion/templates/partials) ·
[Forum templates](src/modules/forum/templates)

Focused Discussion contributions show replies oldest-first, with their own
permalinks, attribution, and evidence. The form follows the replies and returns
to the same record with the browse context intact. The group reply form explains
how replies travel if the conversation is promoted. Results show a reply count
for each visible contribution with replies.

**Target.** Follow Citizen OS's collection pattern. Home begins with a short
workspace header, then small named collections with a few real entries and a
link to the full destination. Use Conversation first and enabled group or civic
work next. Each entry has a stable link. Use a meaningful first-use action when
there is no activity. Keep diagnostics compact and below the member's work.

A full collection reads **title and scope → available create action → search,
filters and active selections → result list → pagination**. Use native GET
forms and carry the active query and group through paging, refresh, and browser
Back. Use compact filter disclosure on phones. Distinguish the empty workspace
from zero matches and offer a different recovery for each. Give cards a common
reading order with a title link, state and scope text, a short excerpt when
useful, and a footer for activity and counts.

| Collection | Layout and entry anatomy |
| --- | --- |
| Home, proposal browse, People, and group browse | A grid of summary cards when their titles and metadata fit. Use two or three columns only where the container has room, and one column on phones. Each card has one title link. Secondary actions are separate controls. |
| Discussion and Forum | Single-column feed or row list, newest thread first. Title or content preview, shared avatar and byline, date, topic, and meaningful state. Place reply/activity counts on the trailing edge when there is room. |
| Social | Single-column wall. Byline, audience and time, body and media, then item actions. Keep locked media and request/report controls adjacent to the media. Show destination beside Send. |
| Notifications and delegate work queues | One readable row per event or task. Lead with what happened or needs action, then record link, scope, time/deadline, and a text cue for unread or pending. Return to the same place after marking a row read. |

Keep filters that change collection membership near the result list. The rail
holds supporting topics, follows, or short compose controls. An expanded,
multi-section create/edit task can use the normal main flow with a return
link to its collection. Member-facing seeded pages use real Scenario A content
for every displayed count and card.

Use a list even when cards render as a grid. Each item has one title link and
an independent footer. This is the proposal variant of the collection card.

```html
<ul class="collection-grid">
  <li>
    <article class="record-card">
      <header>
        <p class="record-stage">Open for deliberation</p>
        <h2><a href="/petitions?proposal=42">Conditional intramoenia</a></h2>
        <p>Healthcare / Waiting lists</p>
      </header>
      <!-- Short description or evidence summary -->
      <footer><!-- Attributed activity and permitted counts --></footer>
    </article>
  </li>
</ul>
```

## 3. Focused workspaces

Citizen OS separates the topic's identity and context from its selected work area.
Use that hierarchy for a proposal and a group first. A workspace has a stable
header, a labelled navigation strip, a selected content area, and optional
supporting facts. At narrow widths the same sections are reachable from wrapping
links. Keep the action and facts needed to complete the selected task in its main
content. Place additional context after it or in an ordinary disclosure.

Treat navigation and lifecycle as separate data. A member may read Discussion
while the proposal is in Voting. Render the current view using a labelled
`<nav>` and `aria-current="page"` on its selected GET link. Render stage as text in
the persistent header. Use a fragment for movement within a document. Use a GET
view when switching the server-rendered workspace. Browser Back restores the
previous view and scope. Keep existing anchor links and bookmarks working.

### Proposals

**Current.** `/petitions` is a paginated collection of summary cards with an
attributed deliberation feed. A native Search and filter disclosure combines
text and evidence search with category subtree and stage filters. Results and
category options come from the selected readable lane. Its title links open
`/petitions?proposal=<id>` with Overview, Discussion, History, and Ballot
available as server-rendered sections. The links and workspace forms carry the collection search, filters, and page, and a group proposal's URL carries its current lane. The stored lane and
replication visibility gate every read before rendering or redirecting. Old
scoped URLs for moved records resolve to the current lane for authorized
readers. The collection retains each card's original `#petition-<id>` anchor.

Overview contains the proposal outline, evidence, quorum progress, and eligible
signing, revision, moderation, and promotion actions. Discussion contains
a tinted heading with Chronological and Threads links. Chronological reads
oldest-first. Threads nests replies below the parent note using the same
attributed card and permalink. Indentation stops after two levels and deeper
replies stay in the branch with a link to the immediate parent. An eligible
member can choose Reply on any note to open the shared contribution form,
which names the parent and starts with labelled stance choices. The POST
validates the parent against the proposal and the viewer’s preview visibility.
A labelled stance filter (`?stance=support|concern|question|comment`) above the
notes is a set of GET links with `aria-current`; its counts always describe the
whole deliberation, a stance with no notes is not offered, and a filtered view
with no matches links back to all notes. A rebuttal whose claim is filtered out
still names it and links to it in the unfiltered view. Each note carries a quiet
leading edge matching its labelled stance. History
links the exact frozen revision to its ballot. Ballot leads with a voting timeline
showing when voting opened or closed, the advisory vote window or binding UTC
deadline, and the delegate window. The moderator can opt into automatic closing
when freezing the revision. Ballot names the moderator after a manual close and
shows “as scheduled” when the cutoff closes voting. Group Activity also identifies
scheduled closes. The frozen text, personal choice or delegation state, and outcome
follow. Before an eligible member chooses, Ballot says what handing the ballot
to a delegate would do: the holder, the intermediate delegate on a transitive
chain, the matching category, and the delegate's window. It also says when no
delegation covers the topic, so the hand-off would abstain, and when the
delegate cannot hold a ballot in this group lane. While a proposal is in discussion, Overview leads with a discussion timeline: when
discussion opened and the constitution's discussion window with the days left, or
that the opening predates recording. Moderators see a "Past their window" panel at
the top of the `/petitions` rail. Each row links the proposal's Overview (discussion)
or Ballot (voting), says when the window ended and in which lane, and names the
next decision. The queue lists advisory windows. Scheduled ballots close without
a moderator returning to the record.
Moderation and quorum-driven
voting both record a frozen snapshot. Legacy ballots can identify that a
snapshot is unavailable. Successful writes return to the applicable record
view. Public lanes allow outsiders to browse, with membership required for
participation. A required-text error reopens the ordinary draft, revision, or
contribution form with the submitted values, an associated error summary, and
focus on the first invalid field. Drafting keeps its destination and browse
context. An eligible reply keeps its parent, reading layout, and filters on the
validation response.
[Controller](src/modules/petitions/http/petitions.js) ·
[Workspace template](src/modules/petitions/templates/petition-workspace.html) ·
[Proposal view](src/interfaces/http/views/petitionView.js)

Keep these region contracts.

| Region | Required order and contents |
| --- | --- |
| Persistent header | Back to scoped proposals → topic breadcrumb → title → Circle/group and visibility → actual stage → one eligible next action. Show a compact primary cue for quorum, open discussion, ballot status, or outcome as applicable. |
| Overview | Summary → problem, proposed action, impact, risks, and implementation → canonical evidence → quorum progress and eligible signing action → link to history. |
| Discussion | Heading and reading layout → stance filter → chronological notes or threaded replies → contribution form when allowed. |
| History | Attributed revisions and meaningful diffs → selected/frozen revision metadata → link to the corresponding evidence or ballot. |
| Ballot | Frozen text or exact revision link and deadline if set → personal ballot state and eligible action → aggregate result when permitted. |
| Details rail | Author/date, topic, group scope, provenance, and supporting links. Keep relevant ballot/delegation facts inside the Ballot view too. |

Use the existing draft, deliberation, vote, and terminal states when selecting
visible links and actions. Use a status explanation for an unavailable task
where members benefit from understanding its prerequisite. Authority to sign,
edit, moderate, freeze, or vote comes from the server's existing gates. Scenario A
should make it easy to see why a proposal moved from the first draft, through a
reply-driven revision, to the exact text put to a vote.

Illustrative SSR structure for a selected view. The shell supplies main and the
status strip. Reuse the existing opt-in key on the corresponding logical panel.

```html
<header class="workspace-heading">
  <a href="/petitions">Back to proposals</a>
  <p>Healthcare / Waiting lists</p>
  <h1>Conditional intramoenia</h1>
  <p>Circle proposal · Open for deliberation</p>
  <a href="#proposal-comment">Add a contribution</a>
</header>
<nav aria-label="Proposal sections">
  <a href="?proposal=42&amp;view=overview">Overview</a>
  <a href="?proposal=42&amp;view=discussion" aria-current="page">Discussion</a>
  <a href="?proposal=42&amp;view=history">History</a>
</nav>
<div class="page-grid">
  <div class="page-main">
    <section class="panel" id="petitions-discussion"
             aria-labelledby="proposal-discussion-title"
             data-composer-section="petitions-discussion"
             data-section-label="Proposal discussion">
      <h2 id="proposal-discussion-title">Deliberation</h2>
      <!-- Chronological notes and reply branches -->
      <form id="proposal-comment" method="post" action="/petitions/comment">
        <input type="hidden" name="petitionId" value="42">
        <!-- Stance, selected reply parent, and evidence fields -->
        <label for="comment-content">Contribution</label>
        <textarea id="comment-content" name="content" required></textarea>
        <button type="submit">Post contribution</button>
      </form>
    </section>
  </div>
  <aside class="page-aside" aria-label="Proposal details">
    <!-- Authorship, scope, and supporting links -->
  </aside>
</div>
```

### Groups

**Current.** `/groups` lists linked group summaries in branch order and a
linked category directory. Open `/groups?group=<id>` for the group heading,
parent lineage, membership, lane visibility, and an eligible join or leave action.
Overview links to readable, enabled Discussion and Proposals lanes and to child
groups. Members shows the roster to group members and eligible managers. Decisions
shows delegate elections and preferred delegates, with voting and election
management gated separately. Group admins and eligible Circle moderators can open
Settings. Group form submissions redirect to the relevant section in both HTML
flows. The source lane names the destination before a promotion is approved.
[Browse template](src/modules/groups/templates/groups.html) ·
[Workspace template](src/modules/groups/templates/group-workspace.html) ·
[Scope resolver](src/modules/groups/groupScope.js)

The directory has a GET search over name, description, and categories. A
search turns the branch tree into a flat list of matches that keep their
Branch of lineage line. Both views page 20 groups at a time with Previous and
Next links that carry the query, and zero matches offer a link back to every
group. Workspace sections, Activity filters, and group forms retain the
directory search and page. Back to results restores both. Activity pagination
and directory pagination use distinct parameters.

Decisions lists Open elections first, then Current results with the newest
closed election for each category, and folds older results for the same category
into an Earlier results disclosure. Each election is a card with a stage label,
its category, the winner, ballot count, a plain-language count method (for
example “Won on transfers after 2 rounds”), the closing date, and “You voted”
when the viewer has a ballot. A member changing their vote starts from the
ranking they already cast. A direct result link opens the Earlier results
disclosure if it contains the linked election.

Activity follows the Citizen OS activity feed for a group: one row per event,
leading with what happened and its linked record, then the record kind and a
semantic date. It lists elections opened and closed (with the winner and ballot
count, never individual ballots), lane contributions and proposals with their
discussion, voting, and closing, moves up a level, promotion requests and
declines, joins, departures, and role changes. A labelled filter of GET links
(`?kind=lanes|decisions|membership|settings`)
shows a count per family, leaves out an empty family unless it is selected, and
a filtered empty view links back to all activity. Rows page 20 at a time.
Overview previews the three newest visible rows with a View all activity link.
Membership history follows the roster gate and a departure keeps the member’s
recorded join date. Managers can filter Settings changes to review policy
values, category assignments, and manual preferred-delegate changes. New events
are saved with their records. Earlier changes without dates are omitted. Lane
events need the group’s lane gate and are
attributed to the group that held the item at the time, and an item that moved
somewhere the viewer cannot open keeps its row with the title and link withheld.
Proposal lifecycle rows reuse the stage colours on their leading edge.

Contextual promotion requests stay in the source lane. Group lineage describes
structure. Membership and authority are checked independently for each group.

### Other record pages

**Current.** `/delegates` has a People heading, a GET search above the results,
and a grid of person cards with one `@handle` title link, role, and delegation
count. The directory pages 24 people at a time with Previous and Next links
that carry the search. A search with no matches offers a way back to everyone.
An empty directory explains how members appear. `/delegates/<hash>` opens a record with
avatar, `@handle` and hash cue, role and status, bio, and one primary action:
Delegate to the member, or Edit your profile for your own record. Delegate
pre-fills the existing form at `/delegation#delegation-set`, which still
resolves and gates the target on POST. Overview, Delegations, Votes, Activity,
and Endorsements are GET views with `aria-current`. Back to results restores
the original link’s search and directory page. Activity links to recent proposals,
Discussion contributions, and replies the viewer can open. Discussion entries
show a short excerpt, their current lane and topic, and their date. Discussion
counts and recency use the same read checks. Overview previews the three latest closed group elections for
the candidate beside delegation counts. Endorsements lists every visible
result with its group, topic, outcome, and known close date. A loss names the
winner and links to the group’s result. Elections without a winner have their
own label. The records omit individual ballots and recommendations remain
advisory. The deliberation score sits in a disclosure. A Details rail carries
role, status, last activity, and endorsement counts.

`/governance` leads with its heading and a primary Propose a change action.
Unverified visitors see the verification path. Section links jump to Current
rules, Change proposals, and Decisions. Current rules are a term/value grid
with units. Each open proposal shows its byline and reason, then a table of
the current rule beside the proposed value. Each decision names proposer and
decider with a semantic date. An approved change shows its Before and After
values, and an approved or rejected decision has a coloured edge plus its
text label.

`/organization` leads with a Cases heading and a link to the labelled preview.
Each case has a stable `?case=<id>` link. Its header shows the state, voice
type, review date, attributed opening, and the optional UTC deadline entered
at promotion. The original message follows under its own heading. The
acknowledgement form records receipt and a review date. The resulting ordered
history shows elapsed time from opening and whether receipt met the deadline.
The rail queue combines text search with acknowledgement status. An overdue
case has a labelled state and due time. Acknowledging it from that filter keeps
the case open and removes its row from the overdue results. Record links,
pagination, and case forms preserve the queue context.
[People controller](src/modules/delegates/http/delegates.js) ·
[Governance controller](src/modules/governance/http/governance.js) ·
[Case view](src/modules/organization/caseView.js)

`/organization?view=preview` opens with a Back to live cases link and an
Organization workspace preview heading. A Preview label, the line
“Illustrative data — nothing here is saved”, and an Open the live case queue
action sit in that persistent header, outside the optional panels, so hiding
sections cannot make the preview look live.
The preview uses the four fictional ASL Val Sereno cases. Case and layer links
work in ordinary HTML and keep the selection in the address. The weekend
boarding case compares formal reporting with observed working flow and shows
aggregate pressure components. The protected example uses its case identity
and the protection view directs whistleblowing reports to dedicated channels.

**Target.** Give governance proposals their own focused record view when member ratification
lands. Extend the focused case workspace with the history contributed by each
layer as its lazy store arrives.

### Settings and task pages

**Current.** `/profile` follows the People record header: avatar, `@handle`,
role and Verified state, and one View your public profile action when People
is enabled. A guest sees a Profile heading and the Verify action instead of
empty forms. Fragment links reach three labelled sections: Public handle,
Provider-local fields, and Interface defaults. Each form posts to
`/profile#<section>`, so the ordinary and enhanced flows both return to the
section they changed. A confirmation is a `role="status"` line and a rejection
is a `role="alert"` summary with an id. The handle input and provider fields
reference their hint and error through `aria-describedby` and keep the typed
value. The Session rail shows the handle, role, an 8-character hash cue,
verification date, and Circle enforcement, never the full blinded hash.
[Profile controller](src/modules/profile/http/profile.js) ·
[Form feedback](src/interfaces/http/views/formFeedback.js)

The wallet handoff is a single reading column: heading, numbered steps, the
Open wallet link with its copyable fallback, then the QR. The link comes first
in source order because a phone cannot scan its own screen. The Hash-only
guarantee and Circle policy follow, then Refresh this request (same pending
session) and Start a new request. The result page reads You are verified,
offers Choose your handle first, shows only the hash cue that was stored, and
links Social only when that module is on. A failed callback explains what
happened and offers Start a new verification.
[Auth templates](src/modules/auth/templates) ·
[Recovery page](src/modules/core/templates/error.html)

`/admin` opens with a Provider administration heading, a summary naming the
Circle, and an Export audit log (JSON) link. That link is a plain link, never
`data-partial`. A grouped index follows: Setup, Modules and appearance, Policy,
Structure, Federation, Observability, and People and extensions. It links the
20 existing section anchors, which remain the Composer keys. Every admin form
posts to `/admin#<section>`, and [`adminSections.js`](src/modules/admin/adminSections.js)
maps each intent to its section. The confirmation renders in that section
instead of at the top of the page. A change that did not apply uses the warning
tone. Validation and rate-limit errors use the shared alert summary. Values
echoed into admin inputs and textareas are HTML-escaped in one pass. This
includes member-supplied provider fields, which previously reached the
attribute textarea unescaped.

Admin handlers return an explicit outcome beside the message: applied,
partially applied, or not applied. Only an applied outcome without field errors
reads as a confirmation. An anchor action missing its key, an unconfirmed merge
or split, and a skipped gossip run are warnings.

`/extensions`, governance proposals, group writes, and delegation
preferences use the same outcome vocabulary through
[`formOutcome.js`](src/interfaces/http/views/formOutcome.js). Their writes
redirect to the canonical record address and set a one-shot cookie naming a
catalog code. The page they land on renders that code's fixed message in the
tone its outcome sets, then clears it, so a reload shows nothing. A refusal
from an ordinary browser form returns to a page the member can read with a
warning that says nothing changed. A group refusal never points at Settings,
which a non-manager cannot open, and a missing group falls back to the
directory. An unknown delegate keeps the typed handle in the Delegate form.
A rejected governance proposal re-renders with the shared alert summary and
the typed title and reason. Script clients keep the structured JSON refusal.
The admin Extensions form works without JavaScript and returns to its section.

Member write routes for discussion, forum, proposals, social, organization,
and notifications are marked `browserForm` in the router. Proposal draft,
revision, and contribution routes render required-text errors in their form.
When an ordinary form gets another 4xx JSON refusal, the router turns it into a
redirect to the same-origin page the form was on, with its path and query.
The shell then renders a fixed notice directly under that page's heading,
outside any optional panel. An unmapped error reads as a generic refusal
and never shows its internal name. An enhanced submission keeps the JSON
refusal, and `app.js` puts the server's message at the top of the form as a
`role="alert"` warning, leaving everything typed in place. Enhanced forms
no longer use `alert()`. Groups and delegation follow the same split.
[Refusal router](src/interfaces/http/views/formRefusals.js)

**Target.** Add a translated wallet-not-installed hint once the verifier
reports that state. Associate refusals with their field where the server
can name it.


## 4. Participation, ballots, and activity

### Contributions and replies

Follow the Citizen OS discussion panel with a tinted heading, a short state
summary, and the list immediately below. Put the first available action in the
header as a jump link. Read discussion notes and replies oldest-first, with the
form after the notes. A note or argument has a stable id and the following order.

1. Shared avatar, `@handle`, short blinded-hash cue, and semantic
   `<time datetime="…">`. Show a small Edited link when there is an attributable
   edit history. Use deterministic `dd/mm/yyyy` display in Scenario A.
2. Labelled stance and a short heading when supplied. Use “In reply to” with
   the parent claim's title or excerpt and a link to that claim.
3. Claim text and its evidence. Keep links close to the text they support.
4. Permalink, reply action, and eligible item actions. Keep expanded replies
   with their parent in a nested list and cap visual indentation on phones.

Citizen OS uses different alignments for pro and con. Use aligned cards with a
quiet edge or tint and a visible stance label, so chronology and relationships
stay readable when the cards stack. Threads is a second reading layout for the
same notes. The stance count describes the full deliberation. If a parent is
filtered out, the reply links to it in the unfiltered layout. Use the shared actor, evidence, topic, and provenance renderers.
[Argument styling](thirds/citizenos-fe/src/assets/styles/_arguments.scss) ·
[Shared view helpers](src/interfaces/http/views/shared.js)

Use the upstream form's progression from contribution type to text. Group
existing stance choices in a labelled `<fieldset>` where appropriate, then show
the optional title, response text, and evidence fields. Reply shows the selected
parent before the stance choices. Show the destination before Submit. If a submission is
rejected, preserve safe inputs and associate the error with the field or the
form summary. Closed discussion is a readable state with a reason.

Fact-check requests have open and reviewed filters in both reading layouts.
Readers can follow an exact note link and see the latest attributed review,
its evidence, and earlier reviews in a disclosure. Members can add evidence in
a reply while discussion is open. The scope-checked Record review or Reopen
request form sits on the note, and its response focuses that note with the
original browse context. The collection shows authorized reviewers the oldest
open requests in their filtered lane, with direct links back to the notes.
[Review view](src/modules/petitions/http/factCheckView.js)

### Ballot states

Use Citizen OS's separate casting, submitted, and outcome blocks as the
presentation model. A single ballot workspace keeps the proposal title,
frozen revision, and timing context above the applicable personal state.
A separately labelled outcome block uses the existing tally and its visibility
policy. A chart may accompany exact counts and accessible labels.

| Member's state | Personal block and action |
| --- | --- |
| Voting open, eligible, no existing choice | Explain the decision and show the existing ballot choices as labelled native controls. Show when a delegation would apply. |
| Scheduled voting open | Publish the exact UTC cutoff ahead of the frozen text and explain that the delegate's window ends by the same cutoff. |
| Direct vote recorded | Read back the actual vote. Where a change is allowed, preselect the current choice in the edit form. |
| Delegated and pending | Show the named holder, matching topic and deadline if any, with the direct override available under the existing policy. Keep pending outside yes, no, and abstain. |
| Delegated and resolved | Explain the chain and resulting choice or lapse. Apply the shared ballot resolution, including the rules for an unresolvable or lapsed ballot. |
| Voting closed or member ineligible | Show the reason and the outcome or next step the viewer is allowed to see. Render read-only state without actionable ballot controls. |

Keep the signed ballot envelope, validation, and tally logic in the domain
layer. Distinguish a recommendation from a delegated ballot and a pending
delegated ballot from a counted abstention. Read back an override from the
server and give the member a link to the same record after the POST.
[Vote template reference](thirds/citizenos-fe/src/app/topic/components/topic-vote-cast/topic-vote-cast.component.html) ·
[Ballot resolution](src/modules/delegation/delegatedBallots.js)

### Activity and recovery

**Current.** Notifications uses paginated activity rows with a timestamp,
explicit unread cue, permitted proposal links, and local preferences. Mark all
read returns to the same inbox page. Proposal activity opens the appropriate
Discussion, Ballot, or Overview view through the same scope gate. A notification
can remain readable after its source becomes inaccessible. Its record
details and link are withheld. Discussion reply alerts and proposal comment,
reply, and mention alerts open the exact note. The inbox resolves the title
and lane from the current record and checks visibility of the linked note.
Proposal comment preferences cover replies, and a direct reply takes priority
when the same recipient would also receive a mention or a general comment alert.
Promotion requests and decisions on a
discussion carry the contribution id and open it through the same stored-lane
gate as a focused read. Group creation and delegate changes open the group's
Overview or Decisions. An unread row has an accent edge beside its Unread
text. Delegation queues use the same access gate and link to the exact Ballot.
Mentions, direct messages, reshares, and media view requests open the focused
Social update through the same audience gate. Each readable row leads with a
linked headline from the current source, followed by the event, unread state,
time, and available context. The context line shows the lane and topic, a
group's branch lineage, or the Social audience. New notices keep event details
in compact copy, while older ones retain their stored message. A withheld
source leaves the event as the headline.
[Activity row reference](thirds/citizenos-fe/src/app/shared/components/activity/activity.component.html) ·
[Notification controller](src/modules/notifications/http/notifications.js)

| Interaction | SSR and enhanced behavior |
| --- | --- |
| Switch views or filter | Use a real link or GET form. Keep ordinary navigation, history, and link behavior. Keep selected view, current scope, and active filters visible. On a partial swap, focus the destination heading or requested anchor. |
| Submit a change | Use a real POST form with the clicked button's name and value, including `event.submitter` in enhancement. Show progress without obscuring context and prevent repeated activation while pending. |
| Mutation succeeds | Return the canonical GET location, with permitted scope and an item anchor as applicable. Full and partial flows resolve to the same page. Keep focus at the changed record or confirmation. |
| Validation or transport failure | Keep safe entered values and explain how to recover. If the write outcome is uncertain, check the record through GET before offering a retry. Announce errors and keep them beside the relevant controls. Enhanced refusals keep input and show a form alert. Ordinary proposal forms recover missing required text at the field. Other ordinary refusals show a notice under the heading. |
| Sign-in required, forbidden, or module off | Render the applicable server gate and a safe next action. Keep permission and lane checks authoritative for reads and writes. |

Keep `data-partial` and enhanced HTML navigation scoped to HTML destinations.
Use `<button>` for mutations and disclosures, `<a href>` for destinations,
and `<details>` for optional context where it fits. Handle focus and expanded
state when a disclosure is enhanced. The accessible result should be available
with the ordinary server-rendered link or form. [Browser enhancements](src/public/app.js) ·
[Module gates](src/interfaces/http/views/moduleGate.js)

## 5. Visual system

**Current.** The shared shell and pilot pages use the revised slate and blue
tokens, a pale light canvas with white panels, stepped dark surfaces, 16 px
panel corners, and solid and outlined action treatments. Proposal stages use
the status tokens rather than the member accent: draft amber, discussion blue,
vote green, and closed neutral, on the stage pill, a top band on collection
cards, and open election cards. The pill always names the stage. The context rail
defaults to 288 px where the available width permits two columns. The existing
theme, accent, and density preferences apply to the new foundations.

Use Citizen OS's pale canvas, white working panels, slate text, and blue links
as the target for the light palette. Use the same relationships in dark mode
with a cool dark canvas, stepped surfaces, legible blue links, and restrained
borders. Work within the framework's existing accent, theme, and density
preferences. Use the existing blue preset for reference captures, and check
the default accent and other presets as part of the change.

The values below describe the pinned reference and a starting point for
implementation. Express the target using semantic tokens and verify the
rendered result in both themes.

| Element | Citizen OS source values | Framework target |
| --- | --- | --- |
| Canvas and text | Light canvas `#f1f7fc`, working surface `#fff`, inset `#f9fbfd`, slate text `#2c3b47`, rule `#e1e7ee`, link `#1168a8`. [Theme maps](thirds/citizenos-fe/src/assets/styles/_themes.scss) | Give the working panel one step of contrast against the canvas. Use the border and spacing to group information. Use a subdued inset for background facts. Blue link treatment should be distinguishable from body text and stay visible in both themes. |
| Page frame and panels | 24 px outer gutter, 16 px at tablet width. 16 px panel radius, 24 px typical inset, 16 px internal gap. [Global styles](thirds/citizenos-fe/src/styles.scss) | Start with an 8/16/24/32 px spacing rhythm. Use a 16 px panel radius, 8 px for nested cards, and 16 px narrow padding. Apply member density to chrome and spacing while preserving readable type and controls. |
| Type | Noto Sans. 14/20 px UI text, 28/32 and 24/28 px headings, 16/32 px long-form topic text. [Global styles](thirds/citizenos-fe/src/styles.scss) | Use the provider-local system stack at comparable sizes. Compact metadata remains secondary. Use roomier leading and a readable measure of about 65–75 characters for proposal and forum prose. Let headings, translated labels, and large text wrap. |
| Action hierarchy | Rounded 48/40/32 px button families, with filled, outlined, soft, and quiet treatments. Default filled action is dark slate with blue hover. [Button styles](thirds/citizenos-fe/src/assets/styles/_buttons_new.scss) · [Theme maps](thirds/citizenos-fe/src/assets/styles/_themes.scss) | Use a solid primary treatment, outlined secondary actions, and quiet text or icon utilities with accessible names. Target 44–48 px hit areas for prominent touch controls and flexible height for long labels. Keep focus visible on every variant. |
| Desktop work area | 200 px desktop nav. Topic uses a reading column capped at 872 px, a 288 px supporting rail, and 32 px between them. [Nav styles](thirds/citizenos-fe/src/app/core/components/nav/nav.component.scss) · [Topic layout](thirds/citizenos-fe/src/app/topic/topic.component.scss) | Start at 24–32 px between the reading column and a context rail around 288 px where the content container can fit it. Use 16 px between rail blocks. Keep the existing container-driven stack for narrower work areas. |
| Responsive navigation | Desktop starts at 1025 px. Phone styles apply through 560 px, with a 56 px bottom navigation variant. [Media mixins](thirds/citizenos-fe/src/assets/styles/_mixins.scss) · [Mobile nav styles](thirds/citizenos-fe/src/app/core/components/nav-mobile/nav-mobile.component.scss) | Use compact navigation and a short set of frequent destinations. Keep the section switcher in flow and labelled. The shared Menu disclosure collapses the desktop rail at 900 px. The work area still stacks by available width. Check short viewports before adopting fixed navigation. |
| Stage and stance | Discussion blue, voting green, ideation amber, follow-up pink. Topic tabs use a thin active underline. Discussion and voting use tinted heading bands. [Topic tabs](thirds/citizenos-fe/src/app/topic/components/topic-tabs/topic-tabs.component.scss) · [Argument panel](thirds/citizenos-fe/src/app/topic/components/topic-arguments/topic-arguments.component.scss) · [Ballot panel](thirds/citizenos-fe/src/app/topic/components/topic-vote-cast/topic-vote-cast.component.scss) | Map draft to a quiet neutral or amber cue, deliberation to blue, voting to green, and closed to neutral. Use coloured edges, tint, or underline with an explicit label and readable ink. Keep warning, denied, provenance, and workflow meanings distinct. |
| Summary cards | Topic cards separate a state band, title/summary area, and activity footer. Group cards lead with their identity and summary. [Topic card styles](thirds/citizenos-fe/src/app/public-topics/components/topicbox/topicbox.component.scss) · [Group card styles](thirds/citizenos-fe/src/app/my-groups/components/groupbox/groupbox.component.scss) | Adopt the repeated anatomy and allow height to follow content. Media is optional. Use a bounded title/summary preview with the full content in the linked view. Keep primary links and secondary controls in a predictable order. |

Retune the HSL semantic layer in `:root` and keep components theme-agnostic.
Use `--primary-ink` on tinted accent surfaces and the channel tokens for
alpha variants. Match the light and system-light blocks. Preserve the current
dark default and apply `data-theme`, `data-ui-accent`, and `data-ui-density` to
`<html>` on first paint. Use text or shape as well as colour for active,
selected, unread, locked, and lifecycle states. Check WCAG AA contrast with
the rendered ink and background. Retain visible focus rings, reduced-motion
support, and large-text reflow. [Theme and component CSS](src/public/app.css) ·
[Appearance vocabulary](src/interfaces/http/views/interfaceSettings.js)

## 6. Surface and template map

New views are targets. Existing paths, module gates, and stable ids are the
starting point for implementation.

| Owner | Current | Target |
| --- | --- | --- |
| [Core shell and topbar](src/modules/core/templates/partials) | Grouped desktop rail, native compact Menu, current location, skip target, and shared status. | Extend the page-heading and contextual action pattern as each surface is converted. |
| [Home](src/modules/home/templates/home.html) `/` | Persistent workspace heading, scoped conversation previews first, and supporting access and operator sections. | Refine previews into named destination collections with consistent cards and direct links to their full views. |
| [Discussion](src/modules/discussion/templates/discussion.html) `/discussion` | Scope header, searchable feed with topic-subtree filters, and focused contributions with an attributed reply list, reply permalinks, scope checks, and evidence. Reply links appear in authorized People activity and the inbox. | Recover safe values in ordinary forms and page long reply lists. |
| [Forum](src/modules/forum/templates/forum.html) `/forum` | Searchable article rows and category-aware compose rail. A [focused article](src/modules/forum/templates/forum-thread.html) shows attributed replies oldest-first with evidence and a reply form. Posting returns to the same article. | Apply the collection and reply patterns to other conversation surfaces where appropriate. |
| [Social](src/modules/social/templates/social.html) `/social/feed` | Attributed wall with permalinks, adjacent follow filters, and native compose with audience and attachment controls. A [focused update](src/modules/social/templates/social-post.html) shows its parent and replies under the source audience. | Inline recovery for ordinary forms. |
| [Proposals](src/modules/petitions/templates/petitions.html) `/petitions` | Search disclosure, category and stage filters, and stage-banded cards. Scoped Overview, Discussion, History, and Ballot. Discussion has chronological and threaded layouts, stance and fact-check status filters, note permalinks, and gated replies and reviews. Ballot leads with the voting timeline and exact UTC cutoff when scheduled. Moderators get Past their window and Open fact checks queues. Reads and writes use the stored lane. | SSR form recovery. |
| [Groups](src/modules/groups/templates/groups.html) `/groups` | Searchable, paginated branch tree and category browse; focused Overview, Members, Decisions, Activity, and gated Settings with canonical scoped lane links. Decisions separates open elections, current results per category, and earlier results. Activity lists elections, lane work, moves, requests, and roster changes. Managers can also review settings changes. Overview previews the latest visible events. Back to results keeps the search and page across sections and group writes. Every write and browser-form refusal reports an outcome-toned notice under the section links. | Apply the Activity pattern to other records as durable, gated source links become available. |
| [Delegation](src/modules/delegation/templates/delegation.html) `/delegation` | Overview, incoming and personal ballot rows with topic, holder or owner, deadline and scoped Ballot links, plus preferences, effective chains, and recommendations. Set, clear, and renew report their outcome above the panels; an unknown delegate keeps the typed handle. | Refine topic labels and place recommendations and chain explanations in supporting sections. |
| [People](src/modules/delegates/templates) `/delegates` | Search-led, paginated collection of person cards. Profile record header with one Delegate or Edit action, Overview, Delegations, Votes, Activity, and Endorsements views, and a Details rail. Overview and Endorsements show closed group election results with direct links. Back to results keeps the search and page. Activity links to recent readable proposals and Discussion conversations and replies. | Extend activity to other sources once their records have scope-aware links. |
| [Governance](src/modules/governance/templates/governance.html) `/governance` | Heading with Propose action, current-rule grid, proposals with Current rule and Proposed values, attributed decisions with Before and After values, and propose rail with an outcome notice and the shared alert summary. | A focused change record once members ratify changes. |
| [Notifications](src/modules/notifications/templates/notifications.html) `/notifications` | Paginated activity rows with linked headlines from readable sources, scope, event, time, and explicit unread state. Discussion replies and proposal comments open the exact note. Mark all read and preferences remain available. | Keep the same read checks for new alert sources. |
| [Profile](src/modules/profile/templates/profile.html) `/profile` | Identity header with one action, section links, labelled Public handle, Provider-local fields, and Interface defaults sections with inline status and field errors, and a Session rail. | Optional provider-profile sync across devices. |
| [Organization cases](src/modules/organization/templates/organization-cases.html) `/organization` | Cases heading, original message with evidence, an optional UTC acknowledgement deadline, and separate receipt and review dates. The queue filters cases by acknowledgement status and shows due times. | Case history beyond acknowledgement as layer stores arrive. Retain provider-local scope. |
| [Organization preview](src/modules/organization/templates/coordination.html) `/organization?view=preview` | Persistent preview label and link to live cases. Four separate ASL Val Sereno examples with case and layer links. The boarding preview compares working flows and describes aggregate pressure without a score. | Connect representations to live cases as their layer stores ship. |
| [Admin](src/modules/admin/templates/admin.html) `/admin` | Page heading with audit export, grouped index of the 20 anchored sections, forms that return to their section, and section-local notices whose tone follows each handler's outcome. Extensions posts as an ordinary form and returns to its section. The inactive Composer entry sits in the page flow on phones. | Composer palette operations once variants settle. |
| [Wallet handoff and result](src/modules/auth/templates) | Focused task pages: numbered steps, wallet link before QR, hash-only guarantee, refresh and restart recovery, a result page that leads to Choose your handle, and a recovery page for failed callbacks. | Wallet-not-installed guidance once the verifier reports it. |


## 7. Implementation and section compatibility

- Shared shell and navigation own the frame and links. Route controllers derive
  authorized state and the selected view. Module-owned templates and partials
  own markup and reading order. Use existing shared helpers for actor identity,
  status, context gates, topic breadcrumbs, evidence, pagination, preview, and
  provenance. Use browser enhancements after the ordinary HTML flow works.
  [Template renderer](src/interfaces/http/views/templates.js) ·
  [Context panels](src/interfaces/http/views/contextPanel.js) ·
  [Actor labels](src/interfaces/http/views/actorLabel.js)
- Preserve existing `data-composer-*`, `data-verbosity*`, `data-ui-setting`,
  `data-member-hidden`, and `data-partial` hooks. Member Interface settings
  remain in `person.uiSettings` when saved, with a browser-local overlay.
  Deployment defaults remain in admin Composer. Keep public anchors and the
  stable key for each existing logical panel. If a key changes, migrate both
  saved member and deployment layout preferences.
- A panel opts into Sections with a stable `data-composer-section` and a
  friendly `data-section-label`. Keep synthetic `panel-N` keys outside member
  Sections. Keep critical scope and page headings in persistent markup that
  remains visible when optional panels are hidden. Preserve SSR section
  visibility and let the active Composer manage the editing layout.
- Establish each layout on a real route before creating a reusable component.
  Share page headers, collections, status labels, and action anatomy when they
  have the same meaning. Keep workflow-specific evidence, voting, permissions,
  and moderation controls with their module.

### Current section inventory

The keys below are persisted identifiers. Some Profile and delegate-profile
keys have historical names, while their labels identify the content.

| Module | Explicit section keys |
| --- | --- |
| Home | `home-overview`, `home-lane-conversation`, `home-lane-governance`, `home-lane-federation`, `home-ops`. Workspace heading sits outside these panels. |
| Social | `social-wall`, `social-compose`, `social-controls`, `social-follows`. Focused update `social-replies`; both use the `social` page key. The header and opened update stay visible. Filters sit in the main column. |
| Forum | Browse `forum-threads`, `forum-compose`. Focused article `forum-replies`. Both use the `forum` page key. The article and heading stay visible outside optional sections. |
| Discussion | Browse `discussion-feed`, `discussion-compose`, `discussion-filters`, `discussion-topics`. The focused contribution uses the same `discussion` page key and adds `discussion-replies`. Its heading, scope, and original contribution stay visible. |
| Proposals | Browse `petitions-active`, `petitions-discussion`, `petitions-compose`, `petitions-filters` (Proposal filters), `petitions-delegates`, `petitions-due`, and `petitions-fact-checks` (queues gated by moderation rights). Workspace `petition-overview`, `petitions-discussion`, `petition-history`, `petition-ballot`, `petition-details`. Draft, revision, and contribution errors live with their forms. Fact-check controls live on their notes, and the scheduling option lives with the moderation form in `petition-overview`. Both use the `petitions` page key. |
| Organization | Live `organization-case-work` (deadline and receipt history), `organization-case-queue` (search and acknowledgement status). Preview `coordination-workspace`, `pressure-inbox` (case and layer links), `pressure-map` (boarding flow comparison), `operating-map`. |
| Delegation | `delegation-overview`, `delegation-inbox`, `delegation-my-ballots`, `delegation-current`, `delegation-effective`, `delegation-set`, `delegation-recommendations` |
| People | Directory `delegate-directory` (search, now above the results), `delegate-directory-list` (results and pager). Profile views: Overview `delegate-profile-summary`, Delegations `delegate-profile-endorsements`, Votes `delegate-profile-delegations`, Activity `delegate-profile-votes` and `delegate-profile-discussion`, Endorsements `delegate-profile-history`. The record header, section links, and Details rail stay outside optional panels. |
| Groups | Browse `groups-list` (search, results, and pager), `groups-categories`, `groups-create`. Workspace `group-overview` (includes the Recent activity preview), `group-members`, `group-decisions`, `group-activity` (includes the manager-only Settings changes filter), `group-settings`. All use the `groups` page key. Lineage, identity, membership, and section links stay outside optional panels. |
| Governance | `governance-overview` (current rules), `governance-proposals` (open changes and decisions), `governance-propose`. The heading and section links stay visible. |
| Notifications | `notifications-inbox` (linked source headlines), `notifications-preferences` (controller-rendered) |
| Profile | `profile-interface` (Public handle), `profile-summary` (Provider-local fields), `profile-fields` (Interface defaults). The record header, section links, and Session rail stay outside optional panels. |
| Admin | The heading and grouped index sit outside the panels. `circle-settings`, `governance-settings`, `modules`, `composer`, `rate-limits`, `social-media`, `upload-cleanup`, `structure-manager`, `provider-profiles`, `topic-gardener-review`, `federation-gossip`, `provider-blind`, `admin-audit`, `ops-metrics`, `metrics-retention`, `admin-transactions`, `outbound-delivery`, `transaction-summaries`, `extensions`, `session-overrides` |
| Auth/core task panels | `auth-eudi`, `verification-complete`, `error-message`, `module-disabled`, `admin-required`. These panels sit outside member Sections. |

## 8. Delivery order and acceptance

| Slice | Implementation boundary | Acceptance |
| --- | --- | --- |
| 1. Shell and visual foundations | Implemented the shared shell, semantic palette, responsive navigation, base panels and actions, and the Home and Discussion header pilot. | At 390 px and 800 × 600 px, find Discussion, Forum, and Notifications by keyboard with every civic module off. Jump to main and compose. Verify focus, saved settings, role/module gates, and the shared status facts in both themes. |
| 2. Conversation and collections | Discussion and Forum have searchable collections and focused views with attributed replies. Social has in-flow compose, audience, follow filters, and attributed media states. | Find the waiting-list evidence and the free-mandate article in Scenario A. Reply in Discussion and return to the same search. Reply in Forum and send a media-only Social update with ordinary HTML. Confirm direct attachment and reply access. |
| 3. Proposal browse and workspace | Implemented the searchable, category- and stage-filtered collection and four focused views behind the same full and partial read gate, with direct replies and canonical POST destinations. | A deep link opens the ALPI proposal independently of list pagination. The exact frozen revision is discoverable from Ballot. A Reply link selects its parent in both reading layouts, a posted rebuttal appears beneath that claim in Threads, a no vote remains visible under its outcome policy, and a pending delegate can be overridden without counting it as an abstention. Test outsider read and mutation refusals against a members-only lane. |
| 4. Groups, activity, and other records | Focused group sections and lane links, group Activity, explicit promotion destinations, proposal activity, and delegation deep links are implemented. People profiles, governance changes, and the case record use the header–sections–context pattern. People and Groups directories search and paginate. Discussion, group, and Social notifications open their records through the read gate. | A promotion request shows the exact upper-level destination and the accepted item keeps its id and history. A permitted inbox link opens the right scope. On Scenario B, an ASL case retains the attributed source and durable acknowledgement; the preview is visibly separate. |
| 5. Admin and customization polish | Profile, wallet handoff, the organization preview, and admin use the settings-section pattern with shared inline form feedback. Next: component palette operations once variants are established on real routes. | Admin anchors and privileged controls remain reachable. Existing member-hidden panels and saved deployment layouts survive a reload, including a new route with a compatible view key. |

The proposal controller checks the stored group lane on deep reads, edits,
signatures, comments, stage changes, ballots, and promotions. Proposal alert and
delegate links resolve the same lane before including record details. Apply the
same read policy to remaining exports and activity consumers as they are
converted. [Group scope](src/modules/groups/groupScope.js) ·
[Proposal controller](src/modules/petitions/http/petitions.js) ·
[Optimization backlog](OPTIMIZATIONS.md)

### Slice 1 verification

The keyboard regression covers the compact shell at 390 px and 800 × 600
with optional civic modules disabled. It checks the skip link, the route and
compose destinations, the status facts, and focus after enhanced navigation.
The Scenario A walkthrough passed and refreshed the README captures. The pilot
pages were checked in light and dark at desktop, 800 px, 390 px, and 320 px,
including large text and reduced motion. The separate Scenario B review
covered the attributed source, acknowledged case, review date, and preview.

### Forum and proposal workspace verification

The Forum browser regression covers keyboard search, article focus, replies with
and without JavaScript, and returning to the same search. The Scenario A driver
finds the free-mandate article in the collection and captures the article with its
two attributed replies. Proposal regressions cover full and partial private reads,
forged scope fields, public read-only access, disabled lanes, scoped redirects,
inaccessible alert details, enhanced revision navigation, and an ordinary HTML
discussion submission. The Scenario A walkthrough follows the revised cap to the
frozen ballot and exercises the proposal alert read loop. A separate browser
pass checked the member surfaces in both themes at desktop, 800 × 600, 390 px,
and 320 px with large text.
[Forum browser regression](tests/ui.test.js) · [Proposal lane regression](tests/petition-scope.test.js)

### Discussion and Social verification

- [x] Discussion search checks body text, topic breadcrumbs, and evidence links
  in the selected lane. The parent topic includes its descendants. The browser
  test opens the waiting-list evidence at 320 px and returns to the selected
  query and topic with enhanced and ordinary HTML navigation.
- [x] Focused contribution links check current lane and preview visibility.
  Full and partial reads with a missing or forged lane hint withhold private
  content. Promotion writes use the same source gate. After promotion the
  same id resolves in its new lane.
- [x] Social compose uses a native disclosure in the normal scroll flow. Tests
  cover keyboard entry to compose and a media-only direct upload without
  JavaScript. Direct replies retain the conversation audience, and an outsider
  cannot reply to the original or view or report its media by id.
- [x] Stable section keys, theme tokens, and the Interface auto-collapse
  preference carry over. The compose test checks reachability at 800 × 600
  and the draft test keeps a filled disclosure open when scrolling past it.
- [x] The inactive admin Composer stays in the document flow at 320 px so
  it cannot cover member controls. Entering Composer still opens its tools.

The standing review walked the member surfaces in both themes at 1440 × 900,
800 × 600, 390 × 844, and 320 × 700. The smallest pass used large text and
reduced motion. The separate Scenario B pass covered the acknowledged case
and its evidence, the review date, and the preview at desktop and phone widths.

[Discussion access regression](tests/home.test.js) ·
[Composer overlay regression](tests/composer-overlay.test.js) ·
[Browser regressions](tests/ui.test.js)

### Group workspace verification

Scenario A opens the branch workspace, assigns a lane moderator in Members,
reads the ranked election result in Decisions, and follows the scoped Discussion
link. The lane moderator sees the exact parent destination before approval.
The browser regression checks focus after enhanced navigation and membership
changes with JavaScript off. HTTP coverage checks public and members-only lane
links, both HTML response modes, and Settings access after role changes.
The member surfaces were reviewed at 1440 × 900, 800 × 600, 390 × 844, and
320 × 700 in dark and light. The 320 px check opened group Settings disclosures
with larger text. The separate ASL case checks cover provider-local acknowledgement
and phone reflow.
[Group HTTP regression](tests/group-workspace.test.js) ·
[Promotion regression](tests/group-roles-promotion.test.js) ·
[Browser suite](tests/ui.test.js)

### People, governance, and case verification

HTTP regressions cover the People card anatomy and the search with no matches.
They also cover profile GET views, the unknown-view fallback, the Delegate
pre-fill, and the self-view Edit action. A members-only lane proposal stays out
of an outsider's profile counts and Activity but appears for its author.
Governance coverage checks the guest verification action, the current rule
beside the proposed value, and Before and After values on an approved decision.
The Scenario A walkthrough passed and refreshed the People, delegate profile,
and governance captures. A browser pass at 375 px in light and dark checked
the profile, Delegate handoff, Governance, and Cases with no horizontal
overflow. The existing Scenario B case regression covers the restructured
case record, its review date, and the acknowledgement. The Discussion browser
test now waits for the destination heading after an enhanced swap, which
removes an intermittent failure.
[Record workspace regression](tests/record-workspaces.test.js) ·
[Governance regression](tests/governance.test.js) ·
[Case regression](tests/organization-cases.test.js)

### Profile, wallet, and preview verification

HTTP regressions cover the guest and verified Profile headers, the stable
section keys behind the new anchors, the section-returning form actions, the
status line after a save, and the alert, `aria-invalid`, and kept value after
a rejected handle. They check that the rail shows the hash cue but not the
full hash. The wallet tests cover the steps, QR, deep link and fallback,
the privacy guarantee, refresh and restart links, the recovery page, and the
result page without Social when that module is off. The preview test checks
the persistent header. A browser pass on seeded Scenario A checked Profile in
dark at desktop, and the wallet handoff, preview, and an enhanced handle
rejection at 375 px in light with no horizontal overflow. The rejection
announced its error and returned focus to the handle section.
[Settings and task regression](tests/settings-task-pages.test.js)

The admin regression checks the single heading, that all 20 index links
resolve to tagged sections, and that no form posts to bare `/admin`. A module
save is confirmed only inside Modules. A rejected rate-limit override shows a
warning status and an alert summary. A save that requires verification still
reads as success. Quotes and markup in the Circle name and in an echoed
attribute payload are escaped. Enhanced submissions now leave the fragment out
of the request and reapply it for focus. The browser tests and the Scenario A
driver find admin forms by an `/admin` prefix. A Scenario A browser pass checked the index at
a narrow width in dark and an enhanced Rate limits save in light. Focus and
the confirmation both landed in that section.

### Directory and inbox verification

HTTP regressions page People at 24 cards with a search that resets paging,
search Groups by category with a zero-match recovery link, and check the
directory pager wording. The inbox regression opens a group from its creation
alert and a members-only contribution from a promotion request and its decline.
After the requester leaves the lane, the decline stays readable while the
contribution text and link are withheld. Migration 27 gives stored
notifications explicit source ids. A seeded Scenario A pass checked the
Groups search and its empty state at 375 px in light with no horizontal
overflow, and an enhanced search kept the query in the URL and moved focus to
the heading.
[Directory and inbox regression](tests/directory-paging.test.js)

The Social regression opens a public update from its wall permalink and a
mention alert, follows a reply back to its parent in both HTML response modes,
and refuses a direct message to a guest and an outsider in both modes while
both participants can open it and the recipient's inbox links to it. A seeded
Scenario A pass opened an update from the wall with enhanced navigation,
replied through the inline form, and checked the conversation at 375 px in
light with no horizontal overflow.
[Social update regression](tests/social-post-view.test.js)

### Inbox scope, Ballot timeline, and admin outcome verification

The inbox regressions check the scope line on a public group-lane proposal, a
members-only contribution, a top-level group, a public mention, and a direct
message, and that a withheld source shows none of it. The Ballot regression
opens voting on a Scenario A waiting-list proposal and checks the timeline
ahead of the frozen text, the parent-category hand-off to a named delegate,
the abstention warning without a delegation, the readback after a direct vote,
the closing time and moderator after close, and that reopening clears it.
Migration 29 adds the closing fields. The admin regression checks a warning
for an anchor action missing its key and for a skipped gossip run, and a unit
test covers each outcome and a missing one. A seeded Scenario A pass read the
Ballot as a member whose waiting-list delegation forwards through
@giulia.ferrero to @marco.deluca in dark at desktop width, and the inbox at
375 px in light with no horizontal overflow.
[Ballot regression](tests/ballot-timing.test.js) ·
[Admin feedback regression](tests/settings-task-pages.test.js)

### Proposal window verification

Unit tests cover migration 30 recovering the discussion opening from the latest
audit entry (and leaving it unknown without one), window measurement for both
stages, an unrecorded opening, a window set to 0, and the queue's order and
exclusions. The HTTP regression moves a Scenario A waiting-list proposal into
discussion, reads the Overview timeline, checks that only the moderator sees the
queue, and that returning to draft clears the timeline. A seeded Scenario A pass
read the ALPI proposal's discussion timeline and the moderator's empty queue in
dark at desktop width and at 375 px in light with no horizontal overflow. The
populated queue is covered by the unit render, since a live store cannot age a
window.
[Proposal window regression](tests/proposal-windows.test.js)

### Form outcome verification

A unit test checks that the notice cookie holds only a scoped catalog code,
that another page's notice stays put, and that a forged or prototype code
renders nothing. The HTTP regression posts as a navigating browser and
follows each redirect with the one-shot cookie. It covers group creation and
joining, a Settings refusal that returns to the Overview with a warning while
a script client still gets 401 JSON, a missing group, the notice clearing on
reload, an unknown and a saved delegate, clearing a topic with no delegation,
a rejected and an accepted governance proposal, and the Extensions form with
an uninstalled extension and with every box unticked. A seeded Scenario A
pass saved group categories with enhanced navigation at desktop width, read
the unknown-delegate warning at 375 px in light and dark with no horizontal
overflow, and installed an extension from `/admin` with focus landing in the
Extensions section.
[Form outcome regression](tests/form-outcomes.test.js)

### Member refusal verification

Unit tests check the same-origin return path, that a foreign or malformed
Referer falls back to the module page, that enhanced and script requests keep
JSON, that an unmapped error reads as the generic refusal, and where the
notice is inserted. The HTTP regression sends a guest Discussion post back to
its search, refuses an off-site Referer, checks Forum and Social refusals
without internal error names, and confirms that a success sets no notice.
A seeded Scenario A pass refused a proposal stage change with enhanced
navigation, which left the selection in place under an inline alert, and
then without it, which returned to the proposal with the notice under its
header. An empty Discussion post at 375 px in light showed the notice under
the heading with no horizontal overflow.

### Stance filter, stage cues, and Decisions verification

The regression filters a Scenario A waiting-list proposal by stance in both
HTML response modes, checks that counts describe every note, that a rebuttal's
filtered-out claim links to the full deliberation, the filtered empty view, that
an unknown stance shows everything and other views drop the filter, and the
draft band on the collection card. The Decisions regression closes two healthcare
elections and opens an energy one, then checks the Open, Current, and Earlier
order, the winner line and count method, “You voted”, and that Change vote
preselects the cast ranking. A seeded Scenario A pass filtered the ALPI
discussion with enhanced navigation in dark at desktop width (focus moved to
the heading), and read the proposal collection and a populated Decisions view at
375 px in light with no horizontal overflow.
[Filter and Decisions regression](tests/deliberation-filters.test.js)

### Group activity verification

A unit test replays a proposal's promotion trail and checks that each event is
attributed to the group that held it at the time (voting that opened after the
move belongs to the parent), that an outsider sees the creation without its
actor and no joins, and that a declined request is listed while an approval is
read from the move. The HTTP regression drives a Scenario A branch with a
members-only lane: a lane note, a proposal whose promotion request is declined,
a ranked election, and a move of the note into the parent's members-only lane.
It reads Activity in both HTML response modes as a member, who sees the move
with the title withheld, and as the mover, who keeps the link. An outsider sees
the creation and the election but no roster or lane work. It also checks the
family filter and its filtered empty view, the Overview preview, and that
leaving from Activity returns there. The Scenario A seed now gives Public
Healthcare Circle a members-only lane note and a closed ranked election. A
seeded pass read Activity as @giulia.ferrero in dark at 800 × 600, and Overview
and an enhanced Decisions filter at 375 px in light with no horizontal overflow;
focus moved to the heading and the URL kept the filter. A restart test with a
temporary KV store covers role and settings history, a departure with its
original join, repeat saves, and roster and Settings access. Scenario A drives
Luca’s departure and checks the branch role and policy events as Irene. The
browser suite operates the filters by keyboard with and without JavaScript
and checks light and dark reflow at desktop, tablet, and phone widths.
[Group activity regression](tests/group-activity.test.js)

### Proposal collection and thread verification

Scenario A opens Threads on the waiting-list proposal and replies to Sofia’s
Regional competence note as Marco. The discussion capture shows the attributed
reply beneath the claim. The browser regression searches and filters through
ordinary HTML, opens the matching proposal, uses the keyboard to select a reply
at 320 px, and posts it with JavaScript off. It checks reflow in light and dark
at 1440 × 900, 800 × 600, 390 × 700, and 320 × 600. At 320 px, the discussion
heading and controls also met 4.5:1 text contrast in both themes with large text,
reduced motion, and blue, teal, and violet accents. The HTTP regression checks
that returning or writing retains the collection filters and that a reply
targeted at another proposal is refused.
[Scenario A driver](scripts/party-journeys.js) ·
[Browser tests](tests/ui.test.js) ·
[Discussion regression](tests/deliberation-filters.test.js)

### Directory return and election result verification

Scenario A opens the Waiting Lists Workshop from a group search and Valentina
Sanna from a handle search. Both workspaces return to the same results after a
section change. Marco’s Overview shows his loss in the ranked Waiting lists
election and links to the result electing Giulia Ferrero on transfers. HTTP
tests cover a second results page, group form redirects, and a linked election
inside Earlier results. The browser suite checks directory returns with
JavaScript off. The populated Endorsements view fits at 1440, 800, 390, and
320 px in both themes with large text. The earlier result opens by keyboard
with JavaScript off. [Directory regression](tests/directory-paging.test.js) ·
[Election links](tests/deliberation-filters.test.js) ·
[Profile outcomes](tests/delegate-profiles.test.js)

### Discussion replies and activity verification

Scenario A follows a branch reply from Nadia’s inbox, moves the conversation,
and opens the same reply from Tommaso’s People Activity in the parent lane.
Sofia’s proposal alert focuses Marco’s exact reply. The HTTP regression covers
members-only and public lanes, disabled Groups, preview sources, expired lane
context after a move, and a restart. A second regression verifies the existing
proposal preference and one alert per recipient. The Puppeteer suite exercises
replying by keyboard through partial navigation and ordinary HTML and opens the
People Activity link with JavaScript off. The reply, inbox, and People views were
checked at 1440 × 900, 800 × 600, 390 × 700, and 320 × 600 in light and dark with
blue accents, compact density, and enlarged text.
[Scenario A driver](scripts/party-journeys.js) ·
[Discussion replies](tests/discussion-replies.test.js) ·
[Proposal alerts](tests/petition-scope.test.js) ·
[Browser suite](tests/ui.test.js)

### Fact-check review verification

Scenario A follows Valentina’s sampling question through Giulia’s evidence reply,
Elena’s review from the proposal queue, and Valentina’s inbox link back to the
note. The HTTP tests cover open and reviewed filters, group moderator access,
private lane withholding, concurrent copies of a review form, and durable
reopening history. Puppeteer submits a review by keyboard with JavaScript off
and reopens it with enhanced navigation, restoring focus on the same note.
The review queue, open form, and reviewed note were checked in light and dark
at 1440 × 900, 800 × 600, 390 × 700, and 320 × 600 with enlarged text.
[Scenario A driver](scripts/party-journeys.js) ·
[Fact-check tests](tests/fact-checks.test.js) ·
[Browser suite](tests/ui.test.js)

### Scheduled ballot verification

Scenario A opens the ALPI vote with automatic closing, follows the frozen
revision from Ballot, reads its UTC cutoff, and records Luca's dissent.
The browser regression selects the scheduling checkbox by keyboard with
enhanced navigation and closes the ballot early using ordinary HTML. The seeded
review also opens a scheduled vote by keyboard with JavaScript off and checks
Ballot at 1440 × 900, 800 × 600, 390 × 700, and 320 × 600 in light and dark,
with blue accents, compact density, enlarged text, and reduced motion.
The HTTP and domain regressions cover moderator permission, a disabled vote
window, a stale window on the form, the cutoff surviving a governance change and
restart, refused local and gossip votes, and audit recovery. At the cutoff, an
unresolved delegated ballot becomes an abstention and leaves the delegate's queue.
[Scenario A driver](scripts/party-journeys.js) ·
[Ballot tests](tests/ballot-timing.test.js) ·
[Browser suite](tests/ui.test.js)

### Inbox headlines and ASL preview verification

Scenario A opens proposal and Discussion replies from their linked inbox
headlines. HTTP regressions check the current title after a proposal edit,
members-only lane withholding, public and direct Social audiences, and the
linked source on group and contribution alerts. The browser test activates a
headline by keyboard and focuses the exact note.

A separate Scenario B deployment checks the four preview examples, an older
case link, the selected layer, the boarding components, and the protected
case identity. The browser test selects the oncology case and its Funds
view with JavaScript off, then switches to Protection with enhancement and
checks focus. The inbox and preview were checked in both themes at 1440 × 900,
800 × 600, 390 × 700, and 320 × 600 with large text and reduced motion.
[Inbox regression](tests/notification-labels.test.js) ·
[Preview regression](tests/organization-template.test.js) ·
[Browser suite](tests/ui.test.js)

### Proposal form recovery verification

Scenario A submits the ALPI draft by keyboard with JavaScript off, recovers its
title and evidence after a server validation error, and supplies the summary
before saving. The browser regression checks focus and the corrected draft,
with reflow at 1440 × 900, 800 × 600, 390 × 700, and 320 × 600 in both themes
with blue accents, compact density, enlarged text, and reduced motion. The HTTP
regression checks escaped values, private lane access, the revision count,
the original reply parent and filters, and canonical locations on retry. It
also verifies the enhanced validation response.
[Scenario A driver](scripts/party-journeys.js) ·
[Form outcomes](tests/form-outcomes.test.js) ·
[Browser suite](tests/ui.test.js)

### Case acknowledgement verification

In an isolated ASL Val Sereno store, Ferrara opens a case from Nadia's boarding
report, filters the overdue queue, and acknowledges it with JavaScript off.
The original text and evidence remain visible. The record shows the UTC
deadline, attributed receipt, elapsed time, and separate review date. The
browser test also changes the queue filter through partial navigation and
checks reflow at 1440 × 900, 800 × 600, 390 × 700, and 320 × 600 in both themes
with large text and reduced motion. The domain and HTTP tests cover the exact
cutoff, a late receipt, cases with no deadline, invalid dates, duplicate
submissions, a restart, and provider-local access.
[Scenario B driver](scripts/user-journeys.js) ·
[Case regression](tests/organization-cases.test.js) ·
[Browser suite](tests/ui.test.js)

### Review checklist for presentation changes

- [ ] Drive Scenario A using an isolated, seeded strict-Circle deployment. Walk
  the affected member surfaces as the relevant actors. Use English copy, Italian
  names and handles, and the canonical topics and evidence. Use a separate store
  and the Scenario B lens for `/organization`. Preserve each scenario's
  `[drive]`, `[fixture]`, and `[design]` status.
  [Standing UI review](principle-docs/UIReview.md) ·
  [Scenarios](principle-docs/SimulationScenarios.md) ·
  [Scenario A driver](scripts/party-journeys.js)
- [ ] Check wide desktop, 800 × 600, 390 px, and 320 px or equivalent zoom.
  Compare the reference composition with the implemented surface in light/blue
  and dark, then check default and saved accent/density, large text, and reduced
  motion. Inspect contrast, heading order, reflow, overflow, and visible focus.
- [ ] Operate navigation, disclosures, filters, compose, and the changed task by
  keyboard. Repeat core actions with partial navigation and with JavaScript off.
  Check permission refusals, disabled modules, stable deep links, a regular
  empty view, a filtered empty view, and failure/retry behavior where relevant.
- [ ] Run `npm run test:ui` and the nearest targeted tests. Update this file's
  current/target entry and inventory in the same task. Record open optimizations.
  [Browser suite](tests/ui.test.js) ·
  [Interface preferences](tests/interface-settings.test.js) ·
  [Deliberation order](tests/deliberation-order.test.js) ·
  [Delegated ballots](tests/delegated-ballots.test.js) ·
  [Group scope and promotion](tests/group-structure.test.js) ·
  [Case workflow](tests/organization-cases.test.js)
