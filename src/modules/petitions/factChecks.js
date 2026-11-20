import { randomUUID } from 'node:crypto';

import { parseEvidenceLinks, sanitizeText } from '../../shared/utils/text.js';
import { evaluateAction } from '../circle/policy.js';
import { canModerateGroupLane } from '../groups/groups.js';

export function readFactCheck(note) {
  if (!note?.factCheck) return null;
  const history = Array.isArray(note.factCheckReviews) ? note.factCheckReviews : [];
  const latest = history.at(-1);
  return { status: latest?.status || 'open', latest, history };
}

export function canReviewFactCheck(state, person, group) {
  return Boolean(person?.pidHash && (evaluateAction(state, person, 'moderate').allowed ||
    (canModerateGroupLane(group, person.pidHash) && evaluateAction(state, person, 'post').allowed)));
}

export function recordFactCheckReview(note, reviewer, input) {
  const request = readFactCheck(note);
  if (!request) {
    return { error: 'fact_check_not_found', status: 404, message: 'This note has no fact-check request.' };
  }
  const status = input.reviewStatus;
  if (status !== 'open' && status !== 'reviewed') {
    return { error: 'invalid_status', status: 400, message: 'Choose a valid fact-check action.' };
  }
  if (sanitizeText(input.reviewVersion, 120) !== (request.latest?.id || '') || request.status === status) {
    return { error: 'fact_check_changed', status: 409, message: 'This request has already changed. Reopen the note and read its latest review.' };
  }
  const explanation = sanitizeText(input.explanation, 500);
  if (!explanation) {
    return { error: 'fact_check_explanation_required', status: 400, message: 'Explain what the evidence shows or why the request is being reopened.' };
  }
  const review = {
    id: randomUUID(),
    status,
    actorHash: reviewer.pidHash,
    at: new Date().toISOString(),
    explanation,
    evidenceLinks: parseEvidenceLinks(input.evidenceLinks),
  };
  note.factCheckReviews = [...request.history, review];
  return { review };
}
