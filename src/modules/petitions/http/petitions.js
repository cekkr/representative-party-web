import { randomUUID } from 'node:crypto';

import { getPerson } from '../../identity/person.js';
import { classifyTopic } from '../../topics/classification.js';
import { ensureTopicPath } from '../../topics/registry.js';
import { resolveDelegation } from '../../delegation/delegation.js';
import { findGroupById, recommendDelegationForPerson } from '../../groups/groups.js';
import { evaluateAction, getEffectivePolicy } from '../../circle/policy.js';
import { isModuleEnabled, resolveModuleSettings } from '../../circle/modules.js';
import { createNotification, createNotificationWithOutbound } from '../../messaging/notifications.js';
import { persistDiscussions, persistPetitions, persistVotes } from '../../../infra/persistence/storage.js';
import { countSignatures, getQuorumAdvanceStage, hasSigned, signPetition } from '../signatures.js';
import { buildFreezeSnapshot } from '../lifecycle.js';
import { DAY_MS, hasProposalVotingEnded, isProposalVotingOpen, isVotingStage, scheduledVoteCutoff } from '../voteTiming.js';
import { canReadProposal, proposalBrowseHref, proposalHref, proposalNoteHref, readProposalBrowse, readProposalDiscussion, resolveProposalScope } from '../proposalLinks.js';
import { canReviewFactCheck, recordFactCheckReview } from '../factChecks.js';
import { renderFactCheckQueue } from './factCheckView.js';
import { resolveNotificationPreferences } from '../../messaging/outbound.js';
import { extractMentions } from '../../social/posts.js';
import { findSessionByHandle, findSessionByHash } from '../../identity/sessions.js';
import { buildVoteEnvelope } from '../../votes/voteEnvelope.js';
import { filterVisibleEntries, findVisibleEntry, stampLocalEntry } from '../../federation/replication.js';
import { logTransaction } from '../../transactions/registry.js';
import { sendHtml, sendJson, sendRateLimit, sendRedirect } from '../../../shared/utils/http.js';
import { readRequestBody } from '../../../shared/utils/request.js';
import { escapeHtml, parseEvidenceLinks, sanitizeText } from '../../../shared/utils/text.js';
import { parseBoolean } from '../../../shared/utils/parse.js';
import { renderProposalBrowseFields, renderProposalCollection, renderProposalDiscussionFeed, renderProposalsPastWindow, renderProposalWorkspace } from '../../../interfaces/http/views/petitionView.js';
import { proposalFormAttributes, proposalFormValue, renderProposalFormErrors } from './proposalFormFeedback.js';
import { renderPager, resolveTopicBreadcrumb } from '../../../interfaces/http/views/shared.js';
import { paginate } from '../../../shared/utils/pagination.js';
import { getActorLabels, resolveHandleForHash, resolvePersonHandle } from '../../../interfaces/http/views/actorLabel.js';
import { renderPage } from '../../../interfaces/http/views/templates.js';
import { renderModuleDisabled, sendModuleDisabledJson } from '../../../interfaces/http/views/moduleGate.js';
import { consumeRateLimit, resolveRateLimitActor } from '../../identity/rateLimit.js';
import { recordRateLimit } from '../../ops/metrics.js';
import { normalizeCommentStance } from '../../petitions/commentStance.js';
import { getGovernanceSettings } from '../../governance/constitution.js';
import { getTopicConfig } from '../../topics/topicGardenerClient.js';
import { getTopicPreferences } from '../../topics/preferences.js';
import { buildTopicOptions, renderTopicDatalist, renderTopicFilterOptions } from '../../../interfaces/http/views/topicHelpers.js';
import { canonicalizeTopicKey } from '../../topics/topicMatch.js';
import {
  DELEGATED_CHOICE,
  buildDelegatedBallot,
  effectiveDelegateDeadline,
  getDelegateVoteWindowDays,
  listOwnersFollowingDelegate,
} from '../../delegation/delegatedBallots.js';
import {
  canPostToGroupLane,
  listPostableGroupLanes,
  listReadableGroupLanes,
  matchesGroupScope,
  readGroupScope,
  resolveGroupScope,
} from '../../groups/groupScope.js';
import {
  applyPromotion,
  applyPromotionDecision,
  applyPromotionRequest,
  evaluatePromotion,
  evaluatePromotionDecision,
  evaluatePromotionRequest,
} from '../../groups/promotion.js';


// A proposal's topic decides which delegations, group cachets and category filters can ever
// reach it. The classifier only ever returns an anchor, and with no gardener or classifying
// extension installed that is always the first anchor — so every proposal on a default
// deployment landed on `general`, collapsing topic-scoped delegation to a single bucket.
// A member's own pick is therefore authoritative when they made one; the classifier is the
// fallback for when they did not. `previous` keeps an edit that omits the field from
// silently reclassifying a proposal someone already filed deliberately.
async function resolvePetitionTopic(state, { input, classifyText, previous } = {}) {
  const picked = sanitizeText(input || '', 80);
  const fallback = picked || previous || '';
  const raw = fallback || (await classifyTopic(classifyText || '', state));
  const result = await ensureTopicPath(state, raw, { source: 'petition' });
  return {
    topic: result.topic?.label || raw || 'general',
    topicId: result.topic?.id || null,
    topicPath: result.path?.length ? result.path.map((entry) => entry.label) : [],
    chosenByAuthor: Boolean(picked),
  };
}

export async function renderPetitions({ req, res, state, wantsPartial, url, formError }) {
  if (!isModuleEnabled(state, 'petitions')) {
    return renderModuleDisabled({ req, res, state, wantsPartial, moduleKey: 'petitions' });
  }
  const person = getPerson(req, state);
  const query = url || new URL(req.url, `http://${req.headers.host}`);
  const browse = readProposalBrowse(query.searchParams);
  if (query.searchParams.has('proposal')) {
    return renderFocusedProposal({ res, state, wantsPartial, person, query, browse });
  }

  const scope = resolveGroupScope(state, person, readGroupScope(query.searchParams), { lane: 'petitions' });
  const activeGroupId = scope.ok ? scope.groupId : null;
  const petitions = filterVisibleEntries(state.petitions, state, (entry) => matchesGroupScope(entry, activeGroupId));
  const stageFilter = browse.stage || 'all';
  const { filtered, topics } = filterProposalCollection(petitions, state, browse);
  const hasFilters = Boolean(browse.stage || browse.q || browse.topic);
  const clearFilterHref = proposalBrowseHref(activeGroupId);
  const pageInfo = paginate(filtered, { page: browse.page });
  const pageBrowse = { ...browse, page: pageInfo.page };
  const petitionLookup = buildPetitionLookup(filtered);
  const comments = filterVisibleEntries(state.discussions, state, (entry) => petitionLookup.has(entry.petitionId));
  const commentsByPetition = groupCommentsByPetition(comments);
  const signatures = filterVisibleEntries(state.signatures, state, (entry) => petitionLookup.has(entry.petitionId));
  const petitionGate = evaluateAction(state, person, 'petition');
  const canParticipate = canPostToGroupLane(state, person, scope.ok ? scope.group : null, 'petitions');
  const canCompose = petitionGate.allowed && canParticipate;
  const draftError = canCompose ? formError : undefined;
  const composeUrl = new URL(proposalBrowseHref(activeGroupId, pageBrowse), 'http://local');
  composeUrl.searchParams.set('compose', 'proposal');
  const createHref = composeUrl.pathname + composeUrl.search + '#petitions-compose';
  const modules = resolveModuleSettings(state);
  const topicConfig = getTopicConfig(state);
  const html = await renderPage(
    'petitions',
    {
      person,
      personHandle: resolvePersonHandle(person),
      workspaceCreateHref: canCompose ? createHref : '',
      petitionsCreateAction: canCompose ? `<a class="cta" href="${escapeHtml(createHref)}" data-partial>Draft proposal</a>` : '',
      petitionsScopeLabel: escapeHtml(scope.ok && scope.group ? scope.group.name || 'Group' : 'Whole Circle'),
      petitionsScopeTabs: renderPetitionScopeTabs({ state, person, activeGroupId }),
      petitionsScopeNotice: scope.ok ? '' : `<p class="muted small">${escapeHtml(scope.message)}</p>`,
      petitionsFilterScope: activeGroupId ? `<input type="hidden" name="group" value="${escapeHtml(activeGroupId)}" />` : '',
      petitionsSearch: escapeHtml(browse.q),
      petitionsFiltersOpen: hasFilters ? 'open' : '',
      petitionsTopicOptions: renderTopicFilterOptions(topics, canonicalizeTopicKey(browse.topic), canonicalizeTopicKey),
      petitionsBrowseFields: renderProposalBrowseFields(pageBrowse),
      petitionsClearFilters: hasFilters ? `<a class="ghost" href="${escapeHtml(clearFilterHref)}" data-partial>Clear filters</a>` : '',
      petitionsList: renderProposalCollection(pageInfo.items, {
        state, signatures, commentsByPetition, browse: pageBrowse, activeGroupId,
        filteredEmpty: hasFilters && petitions.length > 0,
        createHref: canCompose ? createHref : '',
      }),
      petitionsPager: renderPager(pageInfo, {
        baseHref: '/petitions',
        query: { stage: browse.stage, q: browse.q, topic: browse.topic, group: activeGroupId || '' },
        label: 'proposals',
      }),
      petitionsGroupPicker: renderPetitionGroupPicker(state, person, draftError ? readGroupScope(draftError.body.groupId) : activeGroupId),
      petitionsBrowseGroup: escapeHtml(activeGroupId || ''),
      proposalComposeErrors: renderProposalFormErrors(draftError, 'proposal-create', 'Proposal not drafted'),
      proposalTitleAttributes: proposalFormAttributes(draftError, 'proposal-create', 'title'),
      proposalSummaryAttributes: proposalFormAttributes(draftError, 'proposal-create', 'summary'),
      ...Object.fromEntries([
        'title', 'summary', 'quorum', 'topic', 'problem', 'proposedAction', 'impact', 'risks',
        'implementationPlan', 'body', 'evidenceSummary', 'evidenceLinks',
      ].map((field) => [`proposalDraftValues.${field}`, proposalFormValue(draftError, field)])),
      proposalOutlineOpen: draftError && ['problem', 'proposedAction', 'impact', 'risks', 'implementationPlan']
        .some((field) => draftError.body[field]) ? 'open' : '',
      proposalComposeFormHidden: canCompose ? '' : 'hidden',
      proposalComposeNotice: canCompose ? '' : escapeHtml(canParticipate
        ? petitionGate.message || 'Drafting is unavailable for this session.'
        : 'Join the group to draft a proposal here.'),
      topicDatalist: renderTopicDatalist(buildTopicOptions({
        anchors: topicConfig.anchors,
        pinned: topicConfig.pinned,
        preferences: getTopicPreferences(state, person),
        entries: petitions,
      })),
      delegationSuggestions: modules.delegation && modules.groups
        ? renderSuggestions(person, state)
        : modules.delegation ? 'Group suggestions unavailable (groups disabled).' : 'Delegation module disabled.',
      quorumAdvanceLabel: getQuorumAdvanceLabel(state),
      quorumDefault: getGovernanceSettings(state).quorumDefault,
      discussionFeed: renderProposalDiscussionFeed(buildDiscussionFeedItems(comments, petitionLookup), state, pageBrowse),
      stageFilterOptions: renderStageFilterOptions(stageFilter),
      petitionsDue: evaluateAction(state, person, 'moderate').allowed ? renderProposalsPastWindow(state, person) : '',
      petitionsFactChecks: canReviewFactCheck(state, person, scope.ok ? scope.group : null)
        ? renderFactCheckQueue(comments, petitionLookup, pageBrowse) : '',
      composeOpen: canCompose && (draftError || query.searchParams.has('compose')) ? 'open' : '',
    },
    { wantsPartial, title: 'Proposals & Votes', state },
  );
  return sendProposalPage(res, html, formError);
}

async function renderFocusedProposal({ res, state, wantsPartial, person, query, browse, formError }) {
  const id = sanitizeText(query.searchParams.get('proposal'), 120);
  const proposal = findVisibleEntry(state.petitions, state, (entry) => entry.id === id);
  if (!canReadProposal(state, person, proposal)) {
    const html = await renderPage('petition-unavailable', { person, pageKey: 'petitions' }, {
      state, wantsPartial, title: 'Proposal unavailable',
    });
    return sendHtml(res, html, {}, 404);
  }

  const scope = resolveProposalScope(state, person, proposal);
  const requestedView = query.searchParams.get('view');
  const view = ['discussion', 'history', 'ballot'].includes(requestedView) ? requestedView : 'overview';
  const discussion = view === 'discussion' ? readProposalDiscussion(query.searchParams) : {};
  if (!matchesGroupScope(proposal, readGroupScope(query.searchParams))) {
    return sendRedirect(res, proposalHref(proposal, { ...browse, view, ...discussion }));
  }

  const canParticipate = canPostToGroupLane(state, person, scope.group, 'petitions');
  const petitionGate = evaluateAction(state, person, 'petition');
  const voteGate = evaluateAction(state, person, 'vote');
  const postGate = evaluateAction(state, person, 'post');
  const modules = resolveModuleSettings(state);
  const html = await renderPage('petition-workspace', {
    person,
    pageKey: 'petitions',
    ...renderProposalWorkspace(proposal, {
      state, person, scope, browse, view, formError, ...discussion,
      signatures: filterVisibleEntries(state.signatures, state, (entry) => entry.petitionId === id),
      comments: view === 'discussion'
        ? filterVisibleEntries(state.discussions, state, (entry) => entry.petitionId === id)
        : [],
      votes: view === 'ballot' && modules.votes
        ? filterVisibleEntries(state.votes, state, (entry) => entry.petitionId === id)
        : [],
      allowEditing: canParticipate && petitionGate.allowed,
      allowSigning: canParticipate && voteGate.allowed,
      allowCommenting: canParticipate && postGate.allowed,
      allowFactCheckReview: view === 'discussion' && canReviewFactCheck(state, person, scope.group),
      allowVoting: modules.votes,
      canVote: canParticipate && voteGate.allowed,
      voteNotice: canParticipate ? voteGate.message : 'Join the group to vote on this proposal.',
      allowDelegation: modules.delegation,
      canModerate: evaluateAction(state, person, 'moderate').allowed,
      actorLabelPlural: getActorLabels(state).actorLabelPlural,
      promotable: (entry) => evaluatePromotion(state, person, { kind: 'petition', entry }),
      requestable: (entry) => evaluatePromotionRequest(state, person, { kind: 'petition', entry }),
      decidable: (entry) => evaluatePromotionDecision(state, person, { kind: 'petition', entry }),
    }),
  }, { state, wantsPartial, title: proposal.title });
  return sendProposalPage(res, html, formError);
}

function sendProposalPage(res, html, formError) {
  return formError ? sendHtml(res, html, { 'Cache-Control': 'no-store', Vary: 'Accept' }, 400) : sendHtml(res, html);
}

export function renderProposalFormRecovery(context, formError) {
  const { body, petition } = formError;
  const browse = readSubmittedProposalBrowse(body);
  if (!petition) {
    const url = new URL(proposalBrowseHref(readGroupScope(body.browseGroup), browse), 'http://local');
    return renderPetitions({ ...context, url, formError });
  }
  const view = context.url.pathname === '/petitions/comment' ? 'discussion' : 'overview';
  const discussion = readProposalDiscussion(new URLSearchParams({
    layout: body.discussionLayout || '',
    stance: body.discussionStance || '',
    factCheck: body.discussionFactCheck || '',
    reply: body.argumentParentId || '',
  }));
  const query = new URL(proposalHref(petition, { ...browse, view, ...discussion }), 'http://local');
  return renderFocusedProposal({ ...context, person: getPerson(context.req, context.state), query, browse, formError });
}

function requiredDraftFields(body, title, summary, petition) {
  return {
    body, petition, error: 'missing_fields', message: 'Title and summary are required.',
    fields: { ...(!title && { title: 'Enter a title.' }), ...(!summary && { summary: 'Write a summary.' }) },
  };
}

function requirePetitionAction(res, state, person, petitionId, { requireMembership = true } = {}) {
  const petition = findVisibleEntry(state.petitions, state, (item) => item.id === petitionId);
  if (!petition) {
    sendJson(res, 404, { error: 'petition_not_found', message: 'That proposal no longer exists or you can no longer open it.' });
    return null;
  }
  // A submitted group cannot authorize an action. Always check the record's current lane.
  const scope = resolveProposalScope(state, person, petition);
  if (!scope.ok) {
    sendJson(res, scope.error === 'group_not_found' ? 404 : 403, { error: scope.error, message: scope.message });
    return null;
  }
  if (requireMembership && !canPostToGroupLane(state, person, scope.group, 'petitions')) {
    sendJson(res, 403, { error: 'group_membership_required', message: 'Join the group to participate in its proposal lane.' });
    return null;
  }
  return petition;
}

function readSubmittedProposalBrowse(body) {
  return readProposalBrowse(new URLSearchParams({
    stage: body.browseStage || '',
    q: body.browseSearch || '',
    topic: body.browseTopic || '',
    page: body.browsePage || '',
  }));
}

function redirectToProposal(res, proposal, view, body = {}) {
  return sendRedirect(res, proposalHref(proposal, { ...readSubmittedProposalBrowse(body), view, layout: body.discussionLayout }));
}

function renderPetitionScopeTabs({ state, person, activeGroupId }) {
  const groups = listReadableGroupLanes(state, person, 'petitions');
  if (!groups.length) return '';
  const tab = (href, label, active) =>
    `<a class="pill ${active ? '' : 'ghost'}" href="${escapeHtml(href)}" ${active ? 'aria-current="page"' : ''} data-partial>${escapeHtml(label)}</a>`;
  const tabs = [tab('/petitions', 'Whole Circle', !activeGroupId)];
  for (const group of groups) {
    tabs.push(
      tab(`/petitions?group=${encodeURIComponent(group.id)}`, group.name || 'Group', activeGroupId === group.id),
    );
  }
  return `<nav class="discussion__meta" aria-label="Proposal lanes">${tabs.join('')}</nav>`;
}

// Only shown when the member belongs to a group with an open proposals lane.
function renderPetitionGroupPicker(state, person, activeGroupId) {
  const groups = listPostableGroupLanes(state, person, 'petitions');
  if (!groups.length) return '';
  const options = groups
    .map(
      (group) =>
        `<option value="${escapeHtml(group.id)}" ${activeGroupId === group.id ? 'selected' : ''}>${escapeHtml(group.name || 'Group')}</option>`,
    )
    .join('');
  return `
    <label class="field">
      <span>Propose to</span>
      <select name="groupId">
        <option value="" ${activeGroupId ? '' : 'selected'}>Whole Circle</option>
        ${options}
      </select>
    </label>
  `;
}

function renderSuggestions(person, state) {
  if (!person) return 'Login to see group delegate suggestions.';
  const rec = recommendDelegationForPerson(person, 'general', state);
  if (!rec.suggestions || !rec.suggestions.length) return 'No suggestions.';
  const conflictNote = rec.conflict
    ? `<p class="muted small">Conflict detected (${rec.conflictRule || 'highest_priority'}). Choose a delegate to resolve.</p>`
    : '';
  const options = rec.suggestions
    .map((suggestion) => {
      const label = formatSuggestionLabel(suggestion);
      return `<option value="${escapeHtml(suggestion.delegateHash)}">${escapeHtml(label)}</option>`;
    })
    .join('');
  return `
    <form data-enhance="delegation-conflict" action="/delegation/conflict" method="post" class="stack">
      <label>Select delegate for topic "general"</label>
      <select name="delegateHash">
        ${options}
      </select>
      ${conflictNote}
      <input type="hidden" name="topic" value="general" />
      <button class="ghost" type="submit">Use delegate</button>
    </form>
  `;
}

function formatSuggestionLabel(suggestion = {}) {
  const meta = formatSuggestionMeta(suggestion);
  const base = suggestion.delegateHash || 'delegate';
  return meta ? `${base} (${meta})` : base;
}

function formatSuggestionMeta(suggestion = {}) {
  const parts = [];
  if (suggestion.groupId) {
    parts.push(`group ${suggestion.groupId}`);
  }
  const isElection = suggestion.provider === 'group-election' || suggestion.electionId;
  if (isElection) {
    const electionBits = ['election winner'];
    if (suggestion.electionMethod) {
      electionBits.push(`method ${suggestion.electionMethod}`);
    }
    if (suggestion.electionId) {
      electionBits.push(`id ${String(suggestion.electionId).slice(0, 8)}`);
    }
    parts.push(electionBits.join(' - '));
  } else {
    const priority = Number.isFinite(suggestion.priority) ? suggestion.priority : 0;
    parts.push(`priority ${priority}`);
    if (suggestion.provider) {
      parts.push(`source ${suggestion.provider}`);
    }
  }
  return parts.join(' | ');
}

export async function submitPetition({ req, res, state }) {
  if (!isModuleEnabled(state, 'petitions')) {
    return sendModuleDisabledJson({ res, moduleKey: 'petitions', state });
  }
  const person = getPerson(req, state);
  const permission = evaluateAction(state, person, 'petition');
  if (!permission.allowed) {
    return sendJson(res, 401, { error: permission.reason, message: permission.message || 'Proposal drafting not allowed.' });
  }
  const actorKey = resolveRateLimitActor({ person, req });
  const rateLimit = consumeRateLimit(state, { key: 'petition_draft', actorKey });
  if (!rateLimit.allowed) {
    recordRateLimit(state, 'petition_draft');
    return sendRateLimit(res, {
      action: 'petition_draft',
      message: rateLimit.message,
      retryAfter: rateLimit.retryAfter,
      limit: rateLimit.limit,
      remaining: rateLimit.remaining,
      resetAt: rateLimit.resetAt,
    });
  }

  const body = await readRequestBody(req);
  const title = sanitizeText(body.title || '', 120);
  const summary = sanitizeText(body.summary || '', 800);
  const proposalText = sanitizeText(body.body || '', 4000);
  const evidenceSummary = sanitizeText(body.evidenceSummary || '', 800);
  const evidenceLinks = parseEvidenceLinks(body.evidenceLinks || '');
  const structuredFields = parseStructuredFields(body);
  // A proposal may live in a group's internal lane. Membership and the lane toggle are both
  // enforced here, so a crafted POST cannot file a proposal inside a group.
  const requestedGroup = readGroupScope(sanitizeText(body.groupId || '', 80));
  const petitionScope = resolveGroupScope(state, person, requestedGroup, { lane: 'petitions' });
  if (!petitionScope.ok) {
    return sendJson(res, petitionScope.error === 'group_not_found' ? 404 : 403, {
      error: petitionScope.error,
      message: petitionScope.message,
    });
  }
  if (
    petitionScope.scoped &&
    !listPostableGroupLanes(state, person, 'petitions').some((g) => g.id === petitionScope.groupId)
  ) {
    return sendJson(res, 403, {
      error: 'group_membership_required',
      message: 'Join the group to file a proposal in its internal lane.',
    });
  }
  if (!title || !summary) return requiredDraftFields(body, title, summary);

  const topicResult = await resolvePetitionTopic(state, {
    input: body.topic,
    classifyText: `${title} ${summary} ${proposalText} ${structuredFields.problem} ${structuredFields.proposedAction} ${structuredFields.impact} ${structuredFields.risks} ${structuredFields.implementationPlan}`,
  });
  const { topic, topicPath } = topicResult;

  const createdAt = new Date().toISOString();
  const petitionId = randomUUID();
  const governance = getGovernanceSettings(state);
  const quorumInput = body.quorum === undefined || body.quorum === '' ? Number.NaN : Number(body.quorum);
  const quorum = Number.isFinite(quorumInput) ? quorumInput : governance.quorumDefault;
  const petition = {
    id: petitionId,
    title,
    summary,
    body: proposalText,
    evidenceSummary,
    evidenceLinks,
    problem: structuredFields.problem,
    proposedAction: structuredFields.proposedAction,
    impact: structuredFields.impact,
    risks: structuredFields.risks,
    implementationPlan: structuredFields.implementationPlan,
    authorHash: person?.pidHash || 'anonymous',
    createdAt,
    updatedAt: createdAt,
    updatedBy: person?.pidHash || 'anonymous',
    status: 'draft',
    quorum,
    groupId: petitionScope.groupId,
    topic,
    topicId: topicResult.topicId,
    topicPath,
    versions: [
      buildPetitionRevision({
        petitionId,
        title,
        summary,
        body: proposalText,
        person,
        note: 'Initial draft',
        topic,
        topicId: topicResult.topicId,
        topicPath,
        evidenceSummary,
        evidenceLinks,
        problem: structuredFields.problem,
        proposedAction: structuredFields.proposedAction,
        impact: structuredFields.impact,
        risks: structuredFields.risks,
        implementationPlan: structuredFields.implementationPlan,
        createdAt,
      }),
    ],
  };

  const stamped = stampLocalEntry(state, petition);
  state.petitions.unshift(stamped);
  await persistPetitions(state);
  await logTransaction(state, {
    type: 'petition_drafted',
    actorHash: person?.pidHash || 'anonymous',
    petitionId: petition.id,
    payload: { title, topic, summary },
  });
  if (person?.pidHash) {
    await createNotification(state, {
      type: 'petition_created',
      recipientHash: person.pidHash,
      petitionId: petition.id,
      expiresAt: null,
    });
  }

  return redirectToProposal(res, petition, 'overview', body);
}

export async function updatePetitionDraft({ req, res, state }) {
  if (!isModuleEnabled(state, 'petitions')) {
    return sendModuleDisabledJson({ res, moduleKey: 'petitions', state });
  }
  const person = getPerson(req, state);
  const permission = evaluateAction(state, person, 'petition');
  if (!permission.allowed) {
    return sendJson(res, 401, { error: permission.reason, message: permission.message || 'Proposal drafting not allowed.' });
  }
  const actorKey = resolveRateLimitActor({ person, req });
  const rateLimit = consumeRateLimit(state, { key: 'petition_update', actorKey });
  if (!rateLimit.allowed) {
    recordRateLimit(state, 'petition_update');
    return sendRateLimit(res, {
      action: 'petition_update',
      message: rateLimit.message,
      retryAfter: rateLimit.retryAfter,
      limit: rateLimit.limit,
      remaining: rateLimit.remaining,
      resetAt: rateLimit.resetAt,
    });
  }

  const body = await readRequestBody(req);
  const petitionId = sanitizeText(body.petitionId || '', 120);
  const petition = requirePetitionAction(res, state, person, petitionId);
  if (!petition) return;
  if (!isEditableStage(petition.status)) {
    return sendJson(res, 400, { error: 'petition_locked', message: 'Draft editing is closed once voting opens.' });
  }

  const title = sanitizeText(body.title || petition.title || '', 120);
  const summary = sanitizeText(body.summary || petition.summary || '', 800);
  const proposalText = sanitizeText(body.body || petition.body || '', 4000);
  const evidenceSummaryInput = Object.prototype.hasOwnProperty.call(body, 'evidenceSummary')
    ? body.evidenceSummary
    : petition.evidenceSummary || '';
  const evidenceLinksInput = Object.prototype.hasOwnProperty.call(body, 'evidenceLinks')
    ? body.evidenceLinks
    : petition.evidenceLinks || '';
  const evidenceSummary = sanitizeText(evidenceSummaryInput || '', 800);
  const evidenceLinks = parseEvidenceLinks(evidenceLinksInput || '');
  const structuredFields = parseStructuredFields(body, petition);
  const note = sanitizeText(body.note || '', 240);
  if (!title || !summary) return requiredDraftFields(body, title, summary, petition);

  const topicResult = await resolvePetitionTopic(state, {
    input: body.topic,
    previous: petition.topic,
    classifyText: `${title} ${summary} ${proposalText} ${structuredFields.problem} ${structuredFields.proposedAction} ${structuredFields.impact} ${structuredFields.risks} ${structuredFields.implementationPlan}`,
  });
  const { topic, topicPath } = topicResult;

  const revision = buildPetitionRevision({
    petitionId,
    title,
    summary,
    body: proposalText,
    person,
    note: note || 'Draft update',
    topic,
    topicId: topicResult.topicId || petition.topicId || null,
    topicPath,
    evidenceSummary,
    evidenceLinks,
    problem: structuredFields.problem,
    proposedAction: structuredFields.proposedAction,
    impact: structuredFields.impact,
    risks: structuredFields.risks,
    implementationPlan: structuredFields.implementationPlan,
  });

  petition.title = title;
  petition.summary = summary;
  petition.body = proposalText;
  petition.evidenceSummary = evidenceSummary;
  petition.evidenceLinks = evidenceLinks;
  petition.problem = structuredFields.problem;
  petition.proposedAction = structuredFields.proposedAction;
  petition.impact = structuredFields.impact;
  petition.risks = structuredFields.risks;
  petition.implementationPlan = structuredFields.implementationPlan;
  petition.topic = topic;
  petition.topicId = topicResult.topicId || petition.topicId || null;
  petition.topicPath = topicPath.length ? topicPath : petition.topicPath || [];
  petition.updatedAt = revision.createdAt;
  petition.updatedBy = revision.authorHash;
  petition.versions = [revision, ...(Array.isArray(petition.versions) ? petition.versions : [])].slice(0, 50);

  await persistPetitions(state);
  await logTransaction(state, {
    type: 'petition_revision',
    actorHash: revision.authorHash,
    petitionId,
    payload: { revisionId: revision.id, note: revision.note || null, topic },
  });

  return redirectToProposal(res, petition, 'overview', body);
}

export async function castVote({ req, res, state }) {
  if (!isModuleEnabled(state, 'petitions')) {
    return sendModuleDisabledJson({ res, moduleKey: 'petitions', state });
  }
  if (!isModuleEnabled(state, 'votes')) {
    return sendModuleDisabledJson({ res, moduleKey: 'votes', state });
  }
  const person = getPerson(req, state);
  const permission = evaluateAction(state, person, 'vote');
  if (!permission.allowed) {
    return sendJson(res, 401, { error: permission.reason, message: permission.message || 'Voting not allowed.' });
  }

  const body = await readRequestBody(req);
  const petitionId = sanitizeText(body.petitionId || '', 120);
  let choice = sanitizeText(body.choice || '', 16) || 'abstain';

  const exists = requirePetitionAction(res, state, person, petitionId);
  if (!exists) return;
  const now = Date.now();
  if (!isProposalVotingOpen(exists, now)) {
    return sendJson(res, 400, { error: 'petition_closed', message: 'Proposal not open for votes.' });
  }

  if (choice === 'auto' && !isModuleEnabled(state, 'delegation')) {
    choice = 'abstain';
  }
  // A delegated ballot is not a choice — it hands the choice to the delegate and stays open
  // until they vote. `delegate` records who holds it and by when, so the tally can resolve it
  // through their vote (transitively) instead of silently counting it as an abstention.
  let delegateBallot = null;
  const voteCutoff = scheduledVoteCutoff(exists);
  if (!choice || choice === 'auto') {
    const delegation = resolveDelegation(person, exists.topic, state, {
      notify: (notification) => createNotification(state, notification),
      topicPath: exists.topicPath,
    });
    if (delegation?.delegateHash) {
      const group = exists.groupId ? findGroupById(state, exists.groupId) : null;
      if (group && !canPostToGroupLane(state, { pidHash: delegation.delegateHash }, group, 'petitions')) {
        return sendJson(res, 403, {
          error: 'delegate_outside_group_lane',
          message: 'Your delegate cannot vote in this group lane. Choose a vote yourself or select a delegate who belongs to the group.',
        });
      }
      delegateBallot = buildDelegatedBallot({
        delegateHash: delegation.delegateHash,
        via: delegation.via || 'direct',
        topic: delegation.matchedTopic || exists.topic,
        windowDays: getDelegateVoteWindowDays(state),
        now,
      });
      choice = DELEGATED_CHOICE;
    } else {
      choice = 'abstain';
    }
  }

  const policy = getEffectivePolicy(state);
  if (policy.enforceCircle && (!person || !person.pidHash)) {
    const actorLabelPlural = getActorLabels(state).actorLabelPlural;
    return sendJson(res, 401, {
      error: 'strict_requires_verification',
      message: `Strict Circle: only verified ${actorLabelPlural} may vote.`,
    });
  }

  const authorHash = person?.pidHash || 'anonymous';
  // Read who was following this voter *before* the store changes: once their vote lands, a
  // ballot it resolves no longer looks like it was ever waiting.
  const followers = delegateBallot
    ? []
    : listOwnersFollowingDelegate(state, { petitionId, delegateHash: authorHash, now });
  const vote = {
    petitionId,
    authorHash,
    choice,
    createdAt: new Date(now).toISOString(),
  };
  if (delegateBallot) {
    vote.delegate = delegateBallot;
  }
  const stamped = stampLocalEntry(state, vote);
  vote.envelope = buildVoteEnvelope({ ...stamped, ...vote }, {
    policy,
    issuer: state.issuer,
    providerBlind: state.settings?.providerBlind,
  });

  // Replace previous vote by same author on the same petition
  const filtered = state.votes.filter((entry) => !(entry.petitionId === petitionId && entry.authorHash === authorHash));
  filtered.unshift({ ...stamped, ...vote });
  state.votes = filtered;
  await persistVotes(state);
  await logTransaction(state, {
    type: 'vote_cast',
    actorHash: authorHash,
    petitionId,
    payload: {
      choice,
      delegate: delegateBallot ? { hash: delegateBallot.hash, via: delegateBallot.via, deadline: delegateBallot.deadline } : null,
      envelope: vote.envelope,
    },
  });
  const delegateDeadline = delegateBallot ? effectiveDelegateDeadline(delegateBallot.deadline, voteCutoff) : null;
  const overrideUntil = voteCutoff === null ? 'any time' : 'before voting closes';
  if (person?.pidHash) {
    await createNotification(state, {
      type: 'vote_recorded',
      recipientHash: person.pidHash,
      petitionId,
      message: delegateBallot
        ? `You handed your ballot to @${resolveHandleForHash(state, delegateBallot.hash)}${describeBallotDeadline(delegateDeadline)}. Vote yourself ${overrideUntil} to override.`
        : `You voted ${choice}.`,
      expiresAt: null,
    });
  }

  // Tell the delegate a ballot is now riding on them, with the deadline they have to act.
  if (delegateBallot?.hash && delegateBallot.hash !== authorHash) {
    await createNotification(state, {
      type: 'delegated_ballot_received',
      recipientHash: delegateBallot.hash,
      petitionId,
      message: delegateDeadline ? `Voting window${describeBallotDeadline(delegateDeadline)}.` : '',
      expiresAt: null,
    });
  }

  // Tell everyone whose ballot flows through this voter, so overriding stays their call.
  for (const follower of followers) {
    if (!follower.ownerHash || follower.ownerHash === authorHash ||
        !canReadProposal(state, findSessionByHash(state, follower.ownerHash), exists)) continue;
    await createNotification(state, {
      type: 'delegated_ballot_resolved',
      recipientHash: follower.ownerHash,
      petitionId,
      message: `@${resolveHandleForHash(state, authorHash)} voted ${choice}. Vote yourself to override.`,
      expiresAt: null,
    });
  }

  return redirectToProposal(res, exists, 'ballot', body);
}

// " — 5 days to vote" / "" when the deployment runs without a delegate window.
function describeBallotDeadline(deadline) {
  if (!deadline) return '';
  const ms = Date.parse(deadline);
  if (!Number.isFinite(ms)) return '';
  const days = Math.max(0, Math.ceil((ms - Date.now()) / (1000 * 60 * 60 * 24)));
  return ` — ${days} day${days === 1 ? '' : 's'} to vote`;
}

// Move a group's proposal one level up: to the parent group, or to the Circle when the
// group is top level. The proposal keeps its id, so its signatures, comments and votes come
// with it rather than being forked.
export async function promotePetition({ req, res, state }) {
  if (!isModuleEnabled(state, 'petitions')) {
    return sendModuleDisabledJson({ res, moduleKey: 'petitions', state });
  }
  const person = getPerson(req, state);
  const body = await readRequestBody(req);
  const intent = sanitizeText(body.intent || 'promote', 24);
  const petitionId = sanitizeText(body.petitionId || '', 120);
  const entry = requirePetitionAction(res, state, person, petitionId, { requireMembership: false });
  if (!entry) return;

  if (intent === 'promote-request') {
    const request = applyPromotionRequest(state, person, {
      kind: 'petition',
      entry,
      note: sanitizeText(body.note || '', 240),
    });
    if (!request.ok) {
      return sendJson(res, request.error === 'entry_not_found' ? 404 : 403, {
        error: request.error,
        message: request.message,
      });
    }
    await persistPetitions(state);
    await logTransaction(state, {
      type: 'petition_promotion_requested',
      actorHash: person?.pidHash || 'anonymous',
      petitionId,
      payload: { groupId: entry.groupId, targetGroupId: request.targetId },
    });
    for (const hash of listGroupDeciders(request.group)) {
      await createNotification(state, {
        type: 'promotion_requested',
        recipientHash: hash,
        petitionId,
        message: `A member asked to move this proposal to ${request.targetLabel}.`,
      });
    }
    return redirectToProposal(res, entry, 'overview');
  }

  if (intent === 'promote-decide') {
    const verdict = sanitizeText(body.decision || 'decline', 16);
    const result = applyPromotionDecision(state, person, {
      kind: 'petition',
      entry,
      decision: verdict,
      reason: sanitizeText(body.reason || '', 240),
    });
    if (!result.ok) {
      return sendJson(res, result.error === 'entry_not_found' ? 404 : 403, {
        error: result.error,
        message: result.message,
      });
    }
    await persistPetitions(state);
    await logTransaction(state, {
      type: result.approved ? 'petition_promoted' : 'petition_promotion_declined',
      actorHash: person?.pidHash || 'anonymous',
      petitionId,
      payload: {
        fromGroupId: result.fromGroupId ?? null,
        toGroupId: result.toGroupId ?? null,
        requestedByHash: result.request?.byHash || null,
      },
    });
    if (result.request?.byHash) {
      await createNotification(state, {
        type: result.approved ? 'promotion_approved' : 'promotion_declined',
        recipientHash: result.request.byHash,
        petitionId,
        message: result.approved
          ? `The proposal moved to ${result.request.targetLabel}.`
          : result.request.reason || '',
      });
    }
    return redirectToProposal(res, entry, 'overview');
  }

  const decision = applyPromotion(state, person, { kind: 'petition', entry });
  if (!decision.ok) {
    return sendJson(res, decision.error === 'entry_not_found' ? 404 : 403, {
      error: decision.error,
      message: decision.message,
    });
  }
  await persistPetitions(state);
  await logTransaction(state, {
    type: 'petition_promoted',
    actorHash: person?.pidHash || 'anonymous',
    petitionId,
    payload: { fromGroupId: decision.fromGroupId, toGroupId: decision.toGroupId },
  });
  await createNotification(state, {
    type: 'petition_promoted',
    recipientHash: entry.authorHash || 'broadcast',
    petitionId,
    message: `Moved to ${decision.targetLabel}.`,
  });
  return redirectToProposal(res, entry, 'overview');
}

// Group admins and lane moderators — the people who may decide a request.
function listGroupDeciders(group) {
  return (group?.roles || [])
    .filter((entry) => entry.role === 'admin' || entry.role === 'laneModerator')
    .map((entry) => entry.hash)
    .filter(Boolean);
}

export async function updatePetitionStatus({ req, res, state }) {
  if (!isModuleEnabled(state, 'petitions')) {
    return sendModuleDisabledJson({ res, moduleKey: 'petitions', state });
  }
  const person = getPerson(req, state);
  const permission = evaluateAction(state, person, 'moderate');
  if (!permission.allowed) {
    return sendJson(res, 401, { error: permission.reason, message: permission.message || 'Moderation not allowed.' });
  }
  const body = await readRequestBody(req);
  const petitionId = sanitizeText(body.petitionId || '', 120);
  const rawStatus = sanitizeText(body.status || '', 32);
  const status = rawStatus === 'vote' ? 'open' : rawStatus;
  const quorum = Number(body.quorum || 0);
  const validStatus = ['draft', 'discussion', 'open', 'vote', 'closed'];
  if (!validStatus.includes(status)) {
    return sendJson(res, 400, { error: 'invalid_status', message: 'That stage change is not available.' });
  }
  const petition = requirePetitionAction(res, state, person, petitionId, { requireMembership: false });
  if (!petition) return;
  const wasVoting = isVotingStage(petition.status);
  const willVote = isVotingStage(status);
  const willClose = status === 'closed';
  const now = Date.now();
  if (wasVoting && !isProposalVotingOpen(petition, now)) {
    return sendJson(res, 409, {
      error: 'scheduled_vote_ended',
      message: 'The voting deadline has passed. Refresh after the scheduled close is recorded.',
    });
  }
  if (willVote && !wasVoting) {
    const confirmed = parseBoolean(body.confirmFreeze, false);
    if (!confirmed) {
      return sendJson(res, 400, {
        error: 'vote_freeze_required',
        message: 'Confirm the draft freeze before opening voting.',
      });
    }
    const schedule = parseBoolean(body.scheduleClose, false);
    const { voteWindowDays } = getGovernanceSettings(state);
    if (schedule && (!voteWindowDays || !isModuleEnabled(state, 'votes'))) {
      return sendJson(res, 400, {
        error: 'vote_schedule_unavailable',
        message: 'Scheduling requires the Votes module and a vote window greater than zero.',
      });
    }
    if (schedule && body.scheduleWindowDays !== undefined && Number(body.scheduleWindowDays) !== voteWindowDays) {
      return sendJson(res, 409, {
        error: 'vote_schedule_changed',
        message: 'The vote window changed. Reload the proposal and review the new window before opening voting.',
      });
    }
    petition.freeze = buildFreezeSnapshot(petition, person);
    petition.scheduledCloseAt = schedule
      ? new Date(Date.parse(petition.freeze.frozenAt) + voteWindowDays * DAY_MS).toISOString()
      : null;
  } else if (!willVote && !willClose && wasVoting) {
    petition.freeze = null;
  } else if (willVote && !petition.freeze) {
    petition.freeze = buildFreezeSnapshot(petition, person);
  }
  // Closing records when and by whom, so the Ballot can say when voting ended.
  // Any other stage clears it: a reopened vote has not closed yet.
  if (willClose && petition.status !== 'closed') {
    petition.closedAt = new Date(now).toISOString();
    petition.closedBy = person?.pidHash || 'anonymous';
  } else if (!willClose) {
    petition.closedAt = null;
    petition.closedBy = null;
    if (!willVote) petition.scheduledCloseAt = null;
  }
  // Discussion records when it opened, so the workspace can measure the
  // constitution's discussion window. Returning to draft clears it.
  if (status === 'discussion' && petition.status !== 'discussion') {
    petition.discussionOpenedAt = new Date().toISOString();
  } else if (status === 'draft') {
    petition.discussionOpenedAt = null;
  }
  petition.status = status;
  petition.quorum = quorum;
  await persistPetitions(state);
  await logTransaction(state, {
    type: 'petition_status',
    actorHash: person?.pidHash || 'anonymous',
    petitionId,
    providerLocal: Boolean(petition.groupId && scheduledVoteCutoff(petition) !== null),
    payload: {
      status,
      quorum,
      freezeRevisionId: petition.freeze?.revisionId || null,
      frozenAt: petition.freeze?.frozenAt || null,
      ...(petition.scheduledCloseAt ? { scheduledCloseAt: petition.scheduledCloseAt } : {}),
    },
  });

  return redirectToProposal(res, petition, willVote || willClose ? 'ballot' : 'overview', body);
}

export async function signPetitionRoute({ req, res, state }) {
  if (!isModuleEnabled(state, 'petitions')) {
    return sendModuleDisabledJson({ res, moduleKey: 'petitions', state });
  }
  const person = getPerson(req, state);
  const permission = evaluateAction(state, person, 'vote');
  if (!permission.allowed) {
    return sendJson(res, 401, { error: permission.reason, message: permission.message || 'Signing not allowed.' });
  }
  const body = await readRequestBody(req);
  const petitionId = sanitizeText(body.petitionId || '', 120);
  const petition = requirePetitionAction(res, state, person, petitionId);
  if (!petition) return;
  if (hasSigned(petitionId, person, state)) {
    return sendJson(res, 400, { error: 'already_signed', message: 'You have already signed this proposal.' });
  }
  await signPetition({ petition, person, state });
  return redirectToProposal(res, petition, 'overview', body);
}

export async function postPetitionComment({ req, res, state }) {
  if (!isModuleEnabled(state, 'petitions')) {
    return sendModuleDisabledJson({ res, moduleKey: 'petitions', state });
  }
  const person = getPerson(req, state);
  const permission = evaluateAction(state, person, 'post');
  if (!permission.allowed) {
    return sendJson(res, 401, { error: permission.reason, message: permission.message || 'Posting not allowed.' });
  }
  const actorKey = resolveRateLimitActor({ person, req });
  const rateLimit = consumeRateLimit(state, { key: 'petition_comment', actorKey });
  if (!rateLimit.allowed) {
    recordRateLimit(state, 'petition_comment');
    return sendRateLimit(res, {
      action: 'petition_comment',
      message: rateLimit.message,
      retryAfter: rateLimit.retryAfter,
      limit: rateLimit.limit,
      remaining: rateLimit.remaining,
      resetAt: rateLimit.resetAt,
    });
  }
  const body = await readRequestBody(req);
  const petitionId = sanitizeText(body.petitionId || '', 120);
  const content = sanitizeText(body.content || '', 800);
  const stance = normalizeCommentStance(body.stance || '');
  const factCheck = parseBoolean(body.factCheck, false);
  const argumentTitle = sanitizeText(body.argumentTitle || '', 120);
  const argumentParentId = sanitizeText(body.argumentParentId || '', 120);
  const evidenceLinks = parseEvidenceLinks(body.evidenceLinks || '');
  if (!petitionId) {
    return sendJson(res, 400, { error: 'missing_fields', message: 'Write a contribution before posting.' });
  }
  const petition = requirePetitionAction(res, state, person, petitionId);
  if (!petition) return;
  if (hasProposalVotingEnded(petition)) {
    return sendJson(res, 400, { error: 'petition_closed', message: 'Discussion closed for this proposal.' });
  }
  const resolvedArgumentParent = argumentParentId
    ? findVisibleEntry(state.discussions, state, (entry) => entry.id === argumentParentId && entry.petitionId === petitionId)
    : null;
  if (argumentParentId && !resolvedArgumentParent) {
    return sendJson(res, 404, { error: 'missing_parent', message: 'That note is no longer available in this discussion. Choose a note to reply to and try again.' });
  }
  if (!content) {
    return {
      body, petition, error: 'missing_fields', message: 'Write a contribution before posting.',
      fields: { content: 'Write a contribution before posting.' },
    };
  }
  let topicId = petition.topicId || null;
  let topicPath = Array.isArray(petition.topicPath) ? petition.topicPath : [];
  if (!topicId) {
    const fallback = await ensureTopicPath(state, petition.topic || 'general', { source: 'petition' });
    topicId = fallback.topic?.id || null;
    topicPath = fallback.path?.length ? fallback.path.map((entry) => entry.label) : topicPath;
  }
  if (hasProposalVotingEnded(petition)) {
    return sendJson(res, 400, { error: 'petition_closed', message: 'Discussion closed for this proposal.' });
  }
  const entry = {
    id: randomUUID(),
    petitionId,
    topic: petition.topic || 'general',
    topicId,
    topicPath,
    stance,
    content,
    factCheck: Boolean(factCheck),
    ...(factCheck ? { factCheckReviews: [] } : {}),
    argumentTitle,
    argumentParentId,
    evidenceLinks,
    authorHash: person?.pidHash || 'anonymous',
    createdAt: new Date().toISOString(),
  };
  const stamped = stampLocalEntry(state, entry);
  state.discussions.unshift(stamped);
  await persistDiscussions(state);
  await logTransaction(state, {
    type: 'petition_comment',
    actorHash: person?.pidHash || 'anonymous',
    petitionId,
    payload: {
      petitionId,
      stance,
      factCheck: Boolean(factCheck),
      argumentTitle: argumentTitle || null,
      argumentParentId: argumentParentId || null,
      evidenceLinks,
    },
  });
  await notifyProposalParticipants(state, { petition, commenter: person, note: entry, parent: resolvedArgumentParent });
  return redirectToProposal(res, petition, 'discussion', body);
}

export async function postFactCheckReview({ req, res, state }) {
  if (!isModuleEnabled(state, 'petitions')) {
    return sendModuleDisabledJson({ res, moduleKey: 'petitions', state });
  }
  const person = getPerson(req, state);
  const body = await readRequestBody(req);
  const petitionId = sanitizeText(body.petitionId, 120);
  const petition = requirePetitionAction(res, state, person, petitionId, { requireMembership: false });
  if (!petition) return;
  const group = findGroupById(state, petition.groupId);
  if (!canReviewFactCheck(state, person, group)) {
    return sendJson(res, 403, { error: 'fact_check_moderator_required', message: 'A moderator for this proposal can record a fact-check review.' });
  }
  if (readGroupScope(sanitizeText(body.reviewGroupId, 80)) !== (petition.groupId || null)) {
    return sendJson(res, 409, { error: 'fact_check_changed', message: 'The proposal moved to a different lane. Reopen the note before recording a review.' });
  }
  const noteId = sanitizeText(body.noteId, 120);
  const note = findVisibleEntry(state.discussions, state, (entry) => entry.id === noteId && entry.petitionId === petitionId);
  const result = recordFactCheckReview(note, person, body);
  if (!result.review) {
    return sendJson(res, result.status, { error: result.error, message: result.message });
  }
  const { review } = result;
  await persistDiscussions(state);
  await logTransaction(state, {
    type: 'petition_fact_check_review',
    actorHash: person.pidHash,
    petitionId,
    providerLocal: true,
    payload: { noteId, reviewId: review.id, status: review.status },
  });
  const requester = findSessionByHash(state, note.authorHash);
  if (requester && requester.pidHash !== person.pidHash && canReadProposal(state, requester, petition)) {
    await createNotification(state, {
      type: review.status === 'reviewed' ? 'petition_fact_check_reviewed' : 'petition_fact_check_reopened',
      recipientHash: requester.pidHash,
      petitionId,
      noteId,
      message: review.status === 'reviewed' ? 'A moderator recorded a review of your request.' : 'A moderator reopened your request.',
    });
  }
  return sendRedirect(res, proposalNoteHref(petition, noteId, {
    ...readSubmittedProposalBrowse(body),
    layout: body.discussionLayout,
    stance: body.discussionStance === normalizeCommentStance(note.stance) ? body.discussionStance : '',
  }));
}

function groupCommentsByPetition(comments = []) {
  const map = new Map();
  for (const comment of comments) {
    if (!comment.petitionId) continue;
    const list = map.get(comment.petitionId) || [];
    list.push(comment);
    map.set(comment.petitionId, list);
  }
  return map;
}

function buildPetitionLookup(petitions = []) {
  const map = new Map();
  for (const petition of petitions) {
    if (!petition?.id) continue;
    map.set(petition.id, petition);
  }
  return map;
}

function getQuorumAdvanceLabel(state) {
  const stage = getQuorumAdvanceStage(state);
  return stage === 'vote' ? 'vote' : 'discussion';
}

async function notifyProposalParticipants(state, { petition, commenter, note, parent }) {
  const commenterLabel = commenter?.handle ? `@${commenter.handle}` : 'someone';
  const types = {
    petition_comment_reply: `${commenterLabel} replied to your note.`,
    petition_comment_mention: `${commenterLabel} mentioned you in a note.`,
    petition_comment: `New comment from ${commenterLabel}.`,
  };
  const recipients = new Map();
  const add = (session, type) => {
    if (!session || session.pidHash === commenter?.pidHash || recipients.has(session.pidHash)) return;
    recipients.set(session.pidHash, { session, type });
  };
  // A direct reply takes precedence over a mention or a general author alert.
  if (parent && findVisibleEntry([parent], state)) {
    add(findSessionByHash(state, parent.authorHash), 'petition_comment_reply');
  }
  for (const handle of extractMentions(note.content)) {
    add(findSessionByHandle(state, handle), 'petition_comment_mention');
  }
  add(findSessionByHash(state, petition.authorHash), 'petition_comment');
  for (const [recipientHash, { session, type }] of recipients) {
    if (!canReadProposal(state, session, petition)) continue;
    const contact = { sessionId: session.id, handle: session.handle };
    if (!resolveNotificationPreferences(state, contact).proposalComments) continue;
    await createNotificationWithOutbound(
      state,
      {
        type,
        recipientHash,
        petitionId: petition.id,
        noteId: note.id,
        message: types[type],
      },
      contact,
    );
  }
}

function normalizeStageFilter(value) {
  const normalized = String(value || '').toLowerCase();
  const allowed = new Set(['all', 'draft', 'discussion', 'vote', 'open', 'closed']);
  if (!allowed.has(normalized)) return 'all';
  return normalized === 'open' ? 'vote' : normalized;
}

function filterProposalCollection(petitions, state, { stage, q, topic }) {
  const now = Date.now();
  const search = q.toLowerCase();
  const selectedTopic = canonicalizeTopicKey(topic);
  const topics = new Map();
  const topicCache = new Map();
  const filtered = petitions.filter((proposal) => {
    const breadcrumb = resolveTopicBreadcrumb(proposal, state, topicCache);
    const parts = breadcrumb.split(/[>/]/).map((part) => part.trim()).filter(Boolean);
    const paths = parts.map((_, i) => parts.slice(0, i + 1).join(' / '));
    const keys = paths.map(canonicalizeTopicKey);
    paths.forEach((path, i) => topics.set(keys[i], path));
    const proposalStage = hasProposalVotingEnded(proposal, now) ? 'closed' : normalizeStageFilter(proposal.status);
    if (stage && proposalStage !== stage) return false;
    if (selectedTopic && !keys.includes(selectedTopic)) return false;
    return !search || [
      proposal.title, proposal.summary, proposal.body, breadcrumb,
      proposal.problem, proposal.proposedAction, proposal.impact, proposal.risks, proposal.implementationPlan,
      proposal.evidenceSummary,
      ...(Array.isArray(proposal.evidenceLinks) ? proposal.evidenceLinks : []),
    ].some((value) => String(value || '').toLowerCase().includes(search));
  });
  if (selectedTopic && !topics.has(selectedTopic)) topics.set(selectedTopic, topic);
  return { filtered, topics: [...topics.values()].sort((a, b) => a.localeCompare(b, 'en')) };
}

function renderStageFilterOptions(selected = 'all') {
  const options = [
    { value: 'all', label: 'All stages' },
    { value: 'discussion', label: 'Discussion' },
    { value: 'vote', label: 'Vote' },
    { value: 'draft', label: 'Draft' },
    { value: 'closed', label: 'Closed' },
  ];
  return options
    .map((option) => {
      const chosen = selected === option.value ? ' selected' : '';
      return `<option value="${option.value}"${chosen}>${option.label}</option>`;
    })
    .join('\n');
}

function buildDiscussionFeedItems(comments = [], petitionLookup) {
  const items = [];
  for (const comment of comments) {
    const petition = petitionLookup.get(comment.petitionId);
    if (!petition) continue;
    items.push({ comment, petition });
  }
  return items.sort((a, b) => Date.parse(b.comment.createdAt) - Date.parse(a.comment.createdAt)).slice(0, 30);
}

function buildPetitionRevision({
  petitionId,
  title,
  summary,
  body,
  evidenceSummary,
  evidenceLinks,
  problem,
  proposedAction,
  impact,
  risks,
  implementationPlan,
  person,
  note,
  topic,
  topicId,
  topicPath,
  createdAt,
} = {}) {
  return {
    id: randomUUID(),
    petitionId,
    title,
    summary,
    body,
    evidenceSummary: evidenceSummary || '',
    evidenceLinks: Array.isArray(evidenceLinks) ? evidenceLinks : [],
    problem: problem || '',
    proposedAction: proposedAction || '',
    impact: impact || '',
    risks: risks || '',
    implementationPlan: implementationPlan || '',
    note: note || '',
    authorHash: person?.pidHash || 'anonymous',
    authorHandle: person?.handle || null,
    topic,
    topicId: topicId || null,
    topicPath: Array.isArray(topicPath) ? topicPath : [],
    createdAt: createdAt || new Date().toISOString(),
  };
}

function isEditableStage(status = '') {
  const normalized = String(status || '').toLowerCase();
  return normalized === 'draft' || normalized === 'discussion';
}

function parseStructuredFields(body = {}, fallback = {}) {
  return {
    problem: readOptionalField(body, 'problem', fallback.problem, 800),
    proposedAction: readOptionalField(body, 'proposedAction', fallback.proposedAction, 800),
    impact: readOptionalField(body, 'impact', fallback.impact, 800),
    risks: readOptionalField(body, 'risks', fallback.risks, 800),
    implementationPlan: readOptionalField(body, 'implementationPlan', fallback.implementationPlan, 800),
  };
}

function readOptionalField(body, key, fallback, limit) {
  const hasValue = Object.prototype.hasOwnProperty.call(body, key);
  const source = hasValue ? body[key] : fallback || '';
  return sanitizeText(source || '', limit);
}
