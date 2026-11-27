export const DAY_MS = 24 * 60 * 60 * 1000;
export const SCHEDULE_ACTOR = 'schedule';

export function isVotingStage(status = '') {
  const normalized = String(status || '').toLowerCase();
  return normalized === 'open' || normalized === 'vote';
}

export function scheduledVoteCutoff(proposal) {
  const scheduled = Date.parse(proposal?.scheduledCloseAt);
  if (!Number.isFinite(scheduled)) return null;
  if (proposal.status !== 'closed') return scheduled;
  const closed = Date.parse(proposal.closedAt);
  return Number.isFinite(closed) ? Math.min(scheduled, closed) : scheduled;
}

export function isProposalVotingOpen(proposal, now = Date.now()) {
  if (!isVotingStage(proposal?.status)) return false;
  const cutoff = scheduledVoteCutoff(proposal);
  return cutoff === null || now < cutoff;
}

export function hasProposalVotingEnded(proposal, now = Date.now()) {
  return proposal.status === 'closed' || (isVotingStage(proposal.status) && !isProposalVotingOpen(proposal, now));
}
