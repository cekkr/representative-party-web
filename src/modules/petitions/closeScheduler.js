import { persistPetitions } from '../../infra/persistence/storage.js';
import { isModuleEnabled } from '../circle/modules.js';
import { logTransaction } from '../transactions/registry.js';
import { isProposalVotingOpen, isVotingStage, SCHEDULE_ACTOR } from './voteTiming.js';

const SWEEP_INTERVAL_MS = 30_000;

export async function closeScheduledProposals(state, now = Date.now()) {
  if (!isModuleEnabled(state, 'petitions') || !isModuleEnabled(state, 'votes')) return;

  const pending = [];
  for (const proposal of state.petitions) {
    if (isVotingStage(proposal.status) && !isProposalVotingOpen(proposal, now)) {
      proposal.status = 'closed';
      proposal.closedAt = proposal.scheduledCloseAt;
      proposal.closedBy = SCHEDULE_ACTOR;
      // Save the close and its pending audit entry together. A restart or an
      // audit write failure can then retry even if a moderator has reopened it.
      proposal.pendingScheduledCloseAudit = {
        id: `petition-schedule:${proposal.id}:${proposal.closedAt}`,
        type: 'petition_status',
        petitionId: proposal.id,
        createdAt: proposal.closedAt,
        providerLocal: true,
        payload: {
          status: 'closed',
          closedBy: SCHEDULE_ACTOR,
          quorum: proposal.quorum,
          freezeRevisionId: proposal.freeze?.revisionId || null,
          frozenAt: proposal.freeze?.frozenAt || null,
        },
      };
    }
    if (proposal.pendingScheduledCloseAudit) pending.push(proposal);
  }
  if (!pending.length) return;

  await persistPetitions(state);
  for (const proposal of pending) {
    await logTransaction(state, proposal.pendingScheduledCloseAudit);
    delete proposal.pendingScheduledCloseAudit;
  }
  await persistPetitions(state);
}

export function startProposalCloseScheduler(state) {
  let running = false;
  const sweep = async () => {
    if (running) return;
    running = true;
    try {
      await closeScheduledProposals(state);
    } catch (error) {
      console.warn('[proposal schedule] close sweep failed', error);
    } finally {
      running = false;
    }
  };
  const interval = setInterval(sweep, SWEEP_INTERVAL_MS);
  interval.unref();
  return { sweep, stop: () => clearInterval(interval) };
}
