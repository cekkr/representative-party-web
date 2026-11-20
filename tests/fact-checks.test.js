import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { runMigrations } from '../src/infra/persistence/migrations.js';
import { createVerifiedSession } from './helpers/auth.js';
import { fetchText, postForm } from './helpers/http.js';
import { getAvailablePort, startServer } from './helpers/server.js';

test('migration 33 opens legacy requests and retains recorded reviews', () => {
  const history = [{ id: 'review-1', status: 'reviewed' }];
  const plainNote = { id: 'note-3', petitionId: 'p1', factCheck: false };
  const { data } = runMigrations({
    meta: { schemaVersion: 32, migrations: [] },
    data: { discussions: [
      { id: 'note-1', petitionId: 'p1', factCheck: true },
      { id: 'note-2', petitionId: 'p1', factCheck: true, factCheckReviews: history },
      plainNote,
    ] },
  });
  assert.deepEqual(data.discussions.map((note) => note.factCheckReviews), [[], history, undefined]);
});

test('fact-check queues, reviews, and notifications follow the proposal lane and survive restart', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'fact-checks-'));
  const options = { port: await getAvailablePort(), dataAdapter: 'kv', kvFile: join(dir, 'store.json'), extraEnv: { ENFORCE_CIRCLE: 'true' } };
  let server = await startServer(options);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const { baseUrl } = server;
  const write = (path, fields, actor) => postForm(new URL(path, baseUrl), fields, actor);
  const read = (path, actor, headers = {}) => fetchText(new URL(path, baseUrl), { headers: { Cookie: actor.cookie, ...headers } });
  const irene = await createVerifiedSession(baseUrl, { pidHash: 'irene-fabbri' });
  const sofia = await createVerifiedSession(baseUrl, { pidHash: 'sofia-bianchi' });
  const valentina = await createVerifiedSession(baseUrl, { pidHash: 'valentina-sanna' });
  const outsider = await createVerifiedSession(baseUrl, { pidHash: 'tommaso-ricci' });
  assert.equal((await write('/profile', { intent: 'handle', handle: 'sofia.bianchi' }, sofia)).status, 200);
  const group = await write('/groups', { name: 'Waiting Lists Workshop' }, irene);
  const groupId = new URL(group.url).searchParams.get('group');
  for (const actor of [sofia, valentina]) {
    assert.equal((await write('/groups', { groupId, action: 'join' }, actor)).status, 200);
  }
  assert.equal((await write('/groups/roles', { groupId, memberHash: '@sofia.bianchi', role: 'laneModerator' }, irene)).status, 200);
  assert.equal((await write('/groups/policy', { groupId, lanePetitions: 'on', lanesVisibility: 'members' }, irene)).status, 200);
  const drafted = await write('/petitions', { groupId, title: 'Conditional intramoenia', topic: 'Healthcare / Waiting lists', summary: 'Check public waiting times for each health authority.' }, irene);
  const petitionId = new URL(drafted.url).searchParams.get('proposal');
  const discussion = `${drafted.url}&view=discussion`;
  const comment = (fields) => write('/petitions/comment', { ...fields, petitionId }, valentina);
  const asked = await comment({ stance: 'question', factCheck: 'yes', content: 'Does a survey of 14 health authorities support a national cap?' });
  const factCheckId = (await asked.text()).match(/id="proposal-note-([^"]+)"/)?.[1];
  assert.ok(factCheckId);
  const reply = await comment({ stance: 'support', argumentParentId: factCheckId, content: 'The sample documents variation in participating health authorities.' });
  const replyNoteId = [...(await reply.text()).matchAll(/id="proposal-note-([^"]+)"/g)].map((match) => match[1]).find((id) => id !== factCheckId);
  const lane = `/petitions?group=${groupId}&q=intramoenia&topic=Healthcare`;
  const requestPath = `view=discussion#proposal-note-${factCheckId}`;
  const queue = (await read(lane, sofia)).text;
  assert.match(queue, /id="petitions-fact-checks"/);
  assert.ok(queue.includes(requestPath));
  assert.doesNotMatch((await read(lane, valentina)).text, /id="petitions-fact-checks"/);
  assert.doesNotMatch((await read(lane, outsider)).text, /Does a survey of 14 health authorities|id="petitions-fact-checks"/);
  assert.doesNotMatch((await read('/petitions', sofia)).text, /Does a survey of 14 health authorities/);
  assert.doesNotMatch((await read(`${discussion}&factCheck=open`, valentina)).text, /participating health authorities|data-fact-check-review/);
  assert.match((await read(`${discussion}&factCheck=reviewed`, valentina)).text, /No fact-check requests match these filters/);

  const review = (actor, fields = {}) => write('/petitions/fact-check', {
    petitionId, noteId: factCheckId, reviewGroupId: groupId, reviewStatus: 'reviewed',
    explanation: 'The survey is useful for the participating authorities, with limits on national extrapolation.',
    evidenceLinks: 'javascript:alert(1)\nhttps://example.rcn.it/waiting-lists/survey-method',
    ...fields,
  }, actor);
  assert.equal((await review(outsider)).status, 403);
  assert.equal((await review(valentina)).status, 403);
  assert.equal((await review(sofia, { reviewGroupId: 'forged' })).status, 409);
  assert.equal((await review(sofia, { noteId: replyNoteId })).status, 404);
  const unrelated = await write('/petitions', { groupId, title: 'Minimum wage coverage', summary: 'Review seasonal work.' }, irene);
  assert.equal((await review(sofia, { petitionId: new URL(unrelated.url).searchParams.get('proposal') })).status, 404);
  assert.equal((await review(sofia, { explanation: ' ' })).status, 400);
  const concurrent = await Promise.all([
    review(sofia, { discussionLayout: 'threads', discussionStance: 'question', browseSearch: 'intramoenia' }),
    review(sofia, { discussionLayout: 'threads', discussionStance: 'question', browseSearch: 'intramoenia' }),
  ]);
  assert.deepEqual(concurrent.map((response) => response.status).sort(), [200, 409]);
  const result = concurrent.find((response) => response.ok);
  const destination = new URL(result.url);
  assert.equal(destination.searchParams.get('group'), groupId);
  assert.equal(destination.searchParams.get('layout'), 'threads');
  assert.equal(destination.searchParams.get('stance'), 'question');
  assert.equal(destination.searchParams.get('q'), 'intramoenia');
  const resultText = await result.text();
  assert.match(resultText, /Fact check reviewed/);
  assert.match(resultText, /Reviewed by[^\n]+@sofia\.bianchi/);
  assert.match(resultText, /href="https:\/\/example\.rcn\.it\/waiting-lists\/survey-method"/);
  assert.doesNotMatch(resultText, /javascript:alert/);
  assert.doesNotMatch((await read(lane, sofia)).text, /id="petitions-fact-checks"/);
  const inbox = (await read('/notifications', valentina)).text;
  assert.equal(inbox.match(/Fact-check request reviewed/g)?.length, 1);
  assert.ok(inbox.includes(requestPath));

  const version = resultText.match(/name="reviewVersion" value="([^"]+)"/)?.[1];
  assert.ok(version);
  assert.equal((await review(sofia, { reviewStatus: 'open' })).status, 409);
  assert.equal((await review(sofia, { reviewStatus: 'open', reviewVersion: version, explanation: 'New CUP figures call for another review.' })).status, 200);
  await server.stop();
  server = await startServer(options);
  const reopened = (await read(`${discussion}&factCheck=open`, valentina)).text;
  assert.match(reopened, /Fact check requested/);
  assert.match(reopened, /New CUP figures call for another review/);
  assert.match(reopened, /Earlier reviews/);
  assert.match(reopened, /limits on national extrapolation/);
  assert.match((await read(lane, sofia)).text, /id="petitions-fact-checks"/);
  const store = JSON.parse(await readFile(options.kvFile, 'utf8'));
  assert.equal(store.discussions.find((note) => note.id === factCheckId).factCheckReviews.length, 2);
  const audit = store.transactions.filter((event) => event.type === 'petition_fact_check_review');
  assert.deepEqual(audit.map((event) => event.payload.status), ['open', 'reviewed']);
  assert.ok(audit.every((event) => event.providerLocal && event.payload.noteId === factCheckId));
  const exported = await fetch(`${baseUrl}/transactions?type=petition_fact_check_review`).then((response) => response.json());
  assert.deepEqual(exported.transactions, []);
});
