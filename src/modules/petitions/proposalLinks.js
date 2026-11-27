import { isModuleEnabled } from '../circle/modules.js';
import { someVisibleEntries } from '../federation/replication.js';
import { resolveGroupScope } from '../groups/groupScope.js';
import { parsePage } from '../../shared/utils/pagination.js';
import { sanitizeText } from '../../shared/utils/text.js';
import { listCommentStances } from './commentStance.js';

const STAGES = new Set(['draft', 'discussion', 'vote', 'closed']);

export function readProposalBrowse(params) {
  const stage = (params.get('stage') || '').toLowerCase();
  return {
    stage: stage === 'open' ? 'vote' : STAGES.has(stage) ? stage : '',
    q: sanitizeText(params.get('q'), 120),
    topic: sanitizeText(params.get('topic'), 420),
    page: parsePage(params.get('page')),
  };
}

export function proposalBrowseHref(groupId, browse = {}) {
  const query = new URLSearchParams();
  if (groupId) query.set('group', groupId);
  if (browse.stage) query.set('stage', browse.stage);
  if (browse.q) query.set('q', browse.q);
  if (browse.topic) query.set('topic', browse.topic);
  if (browse.page > 1) query.set('page', browse.page);
  return query.size ? `/petitions?${query}` : '/petitions';
}

// A Discussion filter narrows which notes show; it is a reading choice, never a
// write target, so only the Discussion view carries it.
export function readProposalStance(params) {
  const stance = String(params.get('stance') || '').trim().toLowerCase();
  return listCommentStances().some((entry) => entry.value === stance) ? stance : '';
}

export function readProposalDiscussion(params) {
  const factCheck = params.get('factCheck');
  return {
    stance: readProposalStance(params),
    layout: params.get('layout') === 'threads' ? 'threads' : '',
    reply: sanitizeText(params.get('reply'), 120),
    factCheck: factCheck === 'open' || factCheck === 'reviewed' ? factCheck : '',
  };
}

export function proposalHref(proposal, { view = '', stance = '', layout = '', reply = '', factCheck = '', ...browse } = {}) {
  const url = new URL(proposalBrowseHref(proposal.groupId, browse), 'http://local');
  url.searchParams.set('proposal', proposal.id);
  if (view && view !== 'overview') url.searchParams.set('view', view);
  if (view === 'discussion') {
    if (stance) url.searchParams.set('stance', stance);
    if (layout === 'threads') url.searchParams.set('layout', layout);
    if (reply) url.searchParams.set('reply', reply);
    if (factCheck) url.searchParams.set('factCheck', factCheck);
  }
  return url.pathname + url.search;
}

export function proposalNoteFragment(noteId) {
  return `#proposal-note-${encodeURIComponent(noteId)}`;
}

export function proposalNoteHref(proposal, noteId, context = {}) {
  return proposalHref(proposal, { ...context, view: 'discussion' }) + proposalNoteFragment(noteId);
}

export function resolveProposalScope(state, person, proposal) {
  return resolveGroupScope(state, person, proposal.groupId, { lane: 'petitions' });
}

export function canReadProposal(state, person, proposal) {
  return Boolean(proposal) && isModuleEnabled(state, 'petitions') &&
    someVisibleEntries([proposal], state) && resolveProposalScope(state, person, proposal).ok;
}
