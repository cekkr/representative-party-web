import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createVerifiedSession } from './helpers/auth.js';
import { fetchText, postForm, postJson } from './helpers/http.js';
import { getAvailablePort, startServer } from './helpers/server.js';
import { runMigrations } from '../src/infra/persistence/migrations.js';
import { closeScheduledProposals } from '../src/modules/petitions/closeScheduler.js';
import { DAY_MS, isProposalVotingOpen } from '../src/modules/petitions/voteTiming.js';
import { listBallotsAwaitingDelegate, tallyVotes } from '../src/modules/delegation/delegatedBallots.js';

const timeline = (html) => html.match(/<dl class="ballot-timing"[^>]*>([\s\S]*?)<\/dl>/)?.[1] || '';

test('scheduled close stops voting at the cutoff and can retry its audit after restart', async () => {
  const now = Date.parse('2026-05-20T12:00:00Z');
  const scheduledCloseAt = new Date(now).toISOString();
  const proposal = { id: 'cup', status: 'open', scheduledCloseAt };
  const vote = { petitionId: proposal.id, authorHash: 'giulia', choice: 'delegate', envelope: { delegate: { hash: 'marco' } } };
  let savedPetitions;
  const state = {
    petitions: [proposal],
    votes: [vote],
    settings: {},
    store: {
      async savePetitions(petitions) { savedPetitions = structuredClone(petitions); },
      async saveTransactions() { throw new Error('Audit store unavailable'); },
    },
  };

  assert.equal(isProposalVotingOpen(proposal, now - 1), true);
  assert.equal(listBallotsAwaitingDelegate(state, 'marco', { now: now - 1 }).length, 1);
  assert.equal(tallyVotes(state, [vote], { now: now - 1 }).get(proposal.id).pending, 1);
  await closeScheduledProposals(state, now - 1);
  assert.equal(proposal.status, 'open');
  assert.equal(isProposalVotingOpen(proposal, now), false);
  assert.equal(listBallotsAwaitingDelegate(state, 'marco', { now }).length, 0);
  assert.equal(tallyVotes(state, [vote], { now }).get(proposal.id).abstain, 1);
  await assert.rejects(closeScheduledProposals(state, now), /Audit store unavailable/);
  assert.equal(savedPetitions[0].closedAt, scheduledCloseAt);
  assert.equal(savedPetitions[0].closedBy, 'schedule');
  assert.ok(savedPetitions[0].pendingScheduledCloseAudit);

  const restarted = { ...state, petitions: savedPetitions, transactions: [], store: { ...state.store, async saveTransactions() {} } };
  await closeScheduledProposals(restarted, now + 1);
  await closeScheduledProposals(restarted, now + 2);
  assert.equal(savedPetitions[0].pendingScheduledCloseAudit, undefined);
  assert.equal(restarted.transactions.length, 1);
  assert.equal(restarted.transactions[0].createdAt, scheduledCloseAt);
  assert.equal(restarted.transactions[0].providerLocal, true);
  assert.equal(restarted.transactions[0].actorHash, null);
});

test('migration 29 gives existing proposals explicit closing fields', () => {
  const { data } = runMigrations({
    data: { petitions: [{ id: 'p1', status: 'closed' }, { id: 'p2', closedAt: '2026-03-01T10:00:00.000Z', closedBy: 'x' }] },
    meta: { schemaVersion: 28, migrations: [] },
  });
  assert.equal(data.petitions[0].closedAt, null);
  assert.equal(data.petitions[0].closedBy, null);
  assert.equal(data.petitions[1].closedAt, '2026-03-01T10:00:00.000Z');
  assert.equal(data.petitions[1].closedBy, 'x');
});

test('Ballot shows the voting timeline and what handing the ballot to a delegate would do', async (t) => {
  const port = await getAvailablePort();
  const { baseUrl, stop } = await startServer({ port, extraEnv: { ENFORCE_CIRCLE: 'true' } });
  t.after(stop);

  const giulia = await createVerifiedSession(baseUrl, { pidHash: 'giulia-ferrero' });
  const marco = await createVerifiedSession(baseUrl, { pidHash: 'marco-deluca' });
  const irene = await createVerifiedSession(baseUrl, { pidHash: 'irene-calo' });
  const sofia = await createVerifiedSession(baseUrl, { pidHash: 'sofia-bianchi' });
  await postForm(`${baseUrl}/admin`, { intent: 'session', sessionId: sofia.sessionId, sessionRole: 'moderator' });
  for (const [session, handle] of [[giulia, 'giulia.ferrero'], [marco, 'marco.deluca'], [irene, 'irene.calo'], [sofia, 'sofia.bianchi']]) {
    await postForm(`${baseUrl}/profile`, { intent: 'handle', handle }, session);
  }

  const draft = await postForm(`${baseUrl}/petitions`, {
    title: 'Publish CUP waiting times weekly',
    summary: 'Every ASP publishes class B waiting times each week.',
    topic: 'Healthcare / Waiting lists',
  }, { ...giulia, partial: true });
  const proposalUrl = new URL(draft.url);
  const petitionId = proposalUrl.searchParams.get('proposal');
  assert.ok(petitionId);
  const ballotUrl = new URL(proposalUrl);
  ballotUrl.searchParams.set('view', 'ballot');

  // Marco delegates the parent category; the proposal is filed under a subcategory.
  assert.equal((await postForm(`${baseUrl}/delegation`, { topic: 'Healthcare', delegateHash: '@irene.calo' }, marco)).status, 200);

  const open = await postForm(`${baseUrl}/petitions/status`, { petitionId, status: 'vote', confirmFreeze: 'on' }, sofia);
  assert.equal(open.status, 200);

  const marcoBallot = (await fetchText(ballotUrl, { headers: { Cookie: marco.cookie } })).text;
  const openTimeline = timeline(marcoBallot);
  assert.match(openTimeline, /<dt>Voting opened<\/dt><dd><time datetime="[^"]+">/);
  assert.match(openTimeline, /<dt>Vote window<\/dt><dd>7 days, until <time datetime="[^"]+">[^<]+<\/time> · 7 days left\. A moderator closes voting\.<\/dd>/);
  // The timeline leads the Ballot, ahead of the frozen text.
  assert.ok(marcoBallot.indexOf('class="ballot-timing"') < marcoBallot.indexOf('Frozen proposal text'));
  assert.match(openTimeline, /<dt>Delegate window<\/dt><dd>5 days to vote a ballot handed to a delegate<\/dd>/);
  assert.match(marcoBallot, /Handing this ballot to your delegate gives it to [\s\S]*?@irene\.calo[\s\S]*?under your <strong>Healthcare<\/strong> delegation\.\s+They have 5 days to vote\./);

  // Without a covering delegation, the page says the hand-off would abstain.
  const giuliaBallot = (await fetchText(ballotUrl, { headers: { Cookie: giulia.cookie } })).text;
  assert.match(giuliaBallot, /No delegation of yours covers Healthcare \/ Waiting lists\.\s+Handing this ballot to a delegate records an abstention\./);

  // Once a choice exists the preview gives way to the readback.
  await postForm(`${baseUrl}/petitions/vote`, { petitionId, choice: 'yes' }, giulia);
  const voted = (await fetchText(ballotUrl, { headers: { Cookie: giulia.cookie } })).text;
  assert.match(voted, /You voted <strong>yes/);
  assert.doesNotMatch(voted, /ballot-delegation/);

  const close = await postForm(`${baseUrl}/petitions/status`, { petitionId, status: 'closed' }, sofia);
  assert.equal(close.status, 200);
  const closed = (await fetchText(ballotUrl, { headers: { Cookie: marco.cookie, 'X-Requested-With': 'partial' } })).text;
  const closedTimeline = timeline(closed);
  assert.match(closedTimeline, /<dt>Voting closed<\/dt><dd><time datetime="[^"]+">[^<]+<\/time> by [\s\S]*?@sofia\.bianchi/);
  assert.doesNotMatch(closedTimeline, /Vote window/);
  assert.doesNotMatch(closed, /ballot-delegation/);

  // Reopening clears the closing record.
  await postForm(`${baseUrl}/petitions/status`, { petitionId, status: 'vote', confirmFreeze: 'on' }, sofia);
  const reopened = timeline((await fetchText(ballotUrl, { headers: { Cookie: marco.cookie } })).text);
  assert.doesNotMatch(reopened, /Voting closed/);
  assert.match(reopened, /Vote window/);
});

test('a moderator can schedule a ballot and an overdue cutoff survives restart', async (t) => {
  const port = await getAvailablePort();
  const dir = await mkdtemp(join(tmpdir(), 'weborg-ballot-schedule-'));
  const kvFile = join(dir, 'store.json');
  const options = { port, kvFile, dataAdapter: 'kv', dataMode: 'hybrid', extraEnv: { ENFORCE_CIRCLE: 'true' } };
  let server = await startServer(options);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });

  const { baseUrl } = server;
  const giulia = await createVerifiedSession(baseUrl, { pidHash: 'giulia-ferrero' });
  const elena = await createVerifiedSession(baseUrl, { pidHash: 'elena-rossi' });
  await postForm(`${baseUrl}/admin`, { intent: 'session', sessionId: elena.sessionId, sessionRole: 'moderator' });
  await postForm(`${baseUrl}/admin`, { intent: 'governance', governanceVoteWindowDays: '0' });
  const draft = await postForm(`${baseUrl}/petitions`, {
    title: 'Publish CUP waiting times weekly',
    summary: 'Every ASP publishes class B waiting times each week.',
    topic: 'Healthcare / Waiting lists',
  }, giulia);
  const ballotUrl = new URL(draft.url);
  ballotUrl.searchParams.set('view', 'ballot');
  const petitionId = ballotUrl.searchParams.get('proposal');
  const stage = (fields, who = elena) => postForm(`${baseUrl}/petitions/status`, { petitionId, ...fields }, who);
  const openFields = { status: 'vote', confirmFreeze: 'yes', scheduleClose: 'yes' };
  assert.equal((await stage(openFields, giulia)).status, 401);
  const disabledSchedule = await stage(openFields);
  assert.equal(disabledSchedule.status, 400);
  assert.equal((await disabledSchedule.json()).error, 'vote_schedule_unavailable');

  await postForm(`${baseUrl}/admin`, { intent: 'governance', governanceVoteWindowDays: '7' });
  const stale = await stage({ ...openFields, scheduleWindowDays: '14' });
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).error, 'vote_schedule_changed');
  assert.equal((await stage({ ...openFields, scheduleWindowDays: '7' })).status, 200);
  const readBallot = async (partial = false) => (await fetchText(ballotUrl, {
    headers: { Cookie: giulia.cookie, ...(partial ? { 'X-Requested-With': 'partial' } : {}) },
  })).text;
  const before = timeline(await readBallot());
  const openedAt = before.match(/<dt>Voting opened<\/dt><dd><time datetime="([^"]+)"/)?.[1];
  const scheduledAt = before.match(/<dt>Scheduled close<\/dt><dd><time datetime="([^"]+)"/)?.[1];
  assert.equal(Date.parse(scheduledAt) - Date.parse(openedAt), 7 * DAY_MS);
  assert.match(before, /UTC<\/time>\. Voting closes automatically/);
  await postForm(`${baseUrl}/admin`, { intent: 'governance', governanceVoteWindowDays: '14' });
  assert.equal(timeline(await readBallot(true)), before);
  assert.equal((await postForm(`${baseUrl}/petitions/vote`, { petitionId, choice: 'yes' }, giulia)).status, 200);

  // Move the saved schedule into the past while the provider is stopped.
  await server.stop();
  const data = JSON.parse(await readFile(kvFile, 'utf8'));
  const proposal = data.petitions.find((item) => item.id === petitionId);
  const { envelope } = data.votes.find((vote) => vote.petitionId === petitionId);
  const cutoff = new Date(Math.max(Date.now(), Date.parse(envelope.createdAt) + 1)).toISOString();
  proposal.scheduledCloseAt = cutoff;
  await writeFile(kvFile, JSON.stringify(data));
  server = await startServer(options);

  const closed = await readBallot(true);
  assert.ok(timeline(closed).includes(`datetime="${cutoff}"`));
  assert.match(timeline(closed), /Voting closed[\s\S]*as scheduled/);
  assert.doesNotMatch(closed, /id="proposal-vote"|@schedule/);
  assert.match(closed, /yes: 1/);
  assert.equal((await postForm(`${baseUrl}/petitions/vote`, { petitionId, choice: 'no' }, giulia)).status, 400);
  const gossip = await postJson(`${baseUrl}/votes/gossip`, { entries: [envelope] });
  assert.equal(gossip.status, 200);
  const replication = await gossip.json();
  assert.equal(replication.rejected, 1);
  assert.deepEqual(replication.errors, [{ error: 'scheduled_vote_ended', petitionId }]);

  const saved = JSON.parse(await readFile(kvFile, 'utf8'));
  assert.equal(saved.petitions.find((item) => item.id === petitionId).closedBy, 'schedule');
  assert.equal(saved.transactions.filter((entry) => entry.petitionId === petitionId && entry.payload?.closedBy === 'schedule').length, 1);
  assert.equal((await stage({ status: 'vote', confirmFreeze: 'yes' })).status, 200);
  const reopened = await readBallot();
  assert.match(timeline(reopened), /14 days[\s\S]*A moderator closes voting/);
  assert.doesNotMatch(timeline(reopened), /Scheduled close|Voting closed/);
  assert.match(reopened, /id="proposal-vote"/);
});
