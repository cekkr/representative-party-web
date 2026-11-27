import { randomUUID } from 'node:crypto';

import { persistSignatures, persistPetitions } from '../../infra/persistence/storage.js';
import { createNotificationWithOutbound } from '../messaging/notifications.js';
import { countVisibleEntries, someVisibleEntries, stampLocalEntry } from '../federation/replication.js';
import { buildFreezeSnapshot } from './lifecycle.js';
import { logTransaction } from '../transactions/registry.js';

export function countSignatures(petitionId, state) {
  return countVisibleEntries(state.signatures, state, (s) => s.petitionId === petitionId);
}

export function hasSigned(petitionId, person, state) {
  if (!person?.pidHash) return false;
  return someVisibleEntries(
    state.signatures,
    state,
    (s) => s.petitionId === petitionId && s.authorHash === person.pidHash,
  );
}

export async function signPetition({ petition, person, state }) {
  if (!person?.pidHash) return;
  const entry = {
    id: randomUUID(),
    petitionId: petition.id,
    authorHash: person.pidHash,
    createdAt: new Date().toISOString(),
  };
  const stamped = stampLocalEntry(state, entry);
  state.signatures.unshift(stamped);
  await persistSignatures(state);
  await logTransaction(state, {
    type: 'petition_signed',
    actorHash: person.pidHash,
    petitionId: petition.id,
    payload: { petitionId: petition.id },
  });
  const count = countSignatures(petition.id, state);
  if (petition.quorum && count >= petition.quorum && petition.status === 'draft') {
    const advanceStage = getQuorumAdvanceStage(state);
    if (advanceStage === 'vote') petition.freeze = buildFreezeSnapshot(petition, person);
    petition.status = advanceStage === 'vote' ? 'open' : 'discussion';
    if (petition.status === 'discussion') petition.discussionOpenedAt = new Date().toISOString();
    await persistPetitions(state);
    const nextLabel = advanceStage === 'vote' ? 'vote' : 'discussion';
    await logTransaction(state, {
      type: 'petition_quorum',
      actorHash: person.pidHash,
      petitionId: petition.id,
      payload: {
        petitionId: petition.id,
        status: petition.status,
        signatures: count,
        freezeRevisionId: petition.freeze?.revisionId || null,
        frozenAt: petition.freeze?.frozenAt || null,
      },
    });
    await createNotificationWithOutbound(
      state,
      {
        type: 'quorum_reached',
        recipientHash: person.pidHash,
        petitionId: petition.id,
        message: `Quorum reached for proposal "${petition.title}". Status set to ${nextLabel}.`,
        inboxMessage: advanceStage === 'vote' ? 'Voting opened.' : 'Discussion opened.',
      },
      { sessionId: person.sessionId, handle: person.handle },
    );
  }
}

export function getQuorumAdvanceStage(state) {
  const raw = state?.settings?.petitionQuorumAdvance || 'discussion';
  return raw === 'vote' ? 'vote' : 'discussion';
}
