import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createVerifiedSession } from './helpers/auth.js';
import { postForm } from './helpers/http.js';
import { getAvailablePort, startServer } from './helpers/server.js';
import { describeAcknowledgement } from '../src/modules/organization/cases.js';

const SOURCE_TEXT = 'At 03:40 we have 11 patients waiting for a bed, four for more than 24 hours, including two people over eighty.';

test('the acknowledgement clock uses its own deadline and supports cases created before deadlines', () => {
  const createdAt = '2026-11-21T10:00:00.000Z';
  const dueAt = '2026-11-21T12:00:00.000Z';
  const cutoff = Date.parse(dueAt);
  const entry = { createdAt, acknowledgementDueAt: dueAt, reviewAt: '2026-11-23' };
  assert.deepEqual(describeAcknowledgement(entry, cutoff), { dueAt, elapsedMs: null, outcome: 'awaiting' });
  assert.equal(describeAcknowledgement(entry, cutoff + 1).outcome, 'overdue');
  assert.deepEqual(describeAcknowledgement({ ...entry, acknowledgement: { at: dueAt } }, cutoff + 1), {
    dueAt, elapsedMs: 7_200_000, outcome: 'on-time',
  });
  assert.equal(describeAcknowledgement({ ...entry, acknowledgement: { at: '2026-11-21T12:02:00Z' } }).outcome, 'late');
  assert.deepEqual(describeAcknowledgement({ createdAt, reviewAt: entry.reviewAt, acknowledgement: { at: dueAt } }), {
    dueAt: null, elapsedMs: 7_200_000, outcome: null,
  });
  assert.deepEqual(describeAcknowledgement({ acknowledgement: {} }), { dueAt: null, elapsedMs: null, outcome: null });
});

test('Scenario B discussion promotion is private, preserves the source, and records a durable acknowledgement', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'organization-cases-'));
  const kvFile = join(dir, 'store.json');
  // Exercise an upgrade from a store with group and preview content but no case key.
  await writeFile(kvFile, JSON.stringify({
    meta: { schemaVersion: 25, migrations: [] },
    discussions: [
      { id: 'restricted', groupId: 'medicina-urgenza', content: 'Emergency Medicine lane', authorHash: 'marino' },
      { id: 'preview', validationStatus: 'preview', content: 'Unvalidated boarding report', authorHash: 'calabrese' },
      { id: 'anonymous', content: 'Unattributed boarding report', authorHash: 'anonymous' },
    ],
  }));
  const port = await getAvailablePort();
  const options = { port, kvFile, dataAdapter: 'kv', allowPreviews: true, extraEnv: { ENFORCE_CIRCLE: 'false', TZ: 'Europe/Rome' } };
  let server = await startServer(options);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const store = async () => JSON.parse(await readFile(kvFile, 'utf8'));
  assert.equal(Object.hasOwn(await store(), 'organizationCases'), false);

  const { baseUrl } = server;
  const workspace = baseUrl + '/organization';
  const discussion = baseUrl + '/discussion';
  const admin = baseUrl + '/admin';
  const calabrese = await createVerifiedSession(baseUrl, { pidHash: 'n-calabrese' });
  const ferrara = await createVerifiedSession(baseUrl, { pidHash: 'r-ferrara' });
  const operator = await createVerifiedSession(baseUrl, { pidHash: 'asl-provider' });
  assert.equal((await postForm(admin, { intent: 'session', sessionId: operator.sessionId, sessionRole: 'admin' })).status, 200);
  assert.equal((await postForm(admin, { intent: 'modules', module_coordination: 'on' }, operator)).status, 200);
  assert.equal((await postForm(baseUrl + '/profile', { intent: 'handle', handle: 'n.calabrese' }, calabrese)).status, 200);
  assert.equal((await postForm(baseUrl + '/profile', { intent: 'handle', handle: 'r.ferrara' }, ferrara)).status, 200);
  const evidence = 'https://example.org/asl-val-sereno/admissions-flow';
  const posted = await postForm(discussion, {
    content: SOURCE_TEXT, stance: 'concern', topic: 'Emergency Department / Admissions', evidenceLinks: evidence,
  }, calabrese);
  assert.equal(posted.status, 200);
  const source = (await store()).discussions[0];
  const discussionHtml = await fetch(discussion, { headers: { Cookie: ferrara.cookie } }).then((res) => res.text());
  assert.ok(discussionHtml.includes(`/organization?source=${source.id}`));
  assert.doesNotMatch(discussionHtml, /organization\?source=(preview|anonymous|restricted)/);

  const promote = {
    intent: 'promote',
    sourceId: source.id,
    summary: 'Weekend boarding in the Emergency Department',
    voiceType: 'need',
    consequence: 'Triage staff must reassess patients while they wait for admission.',
    acknowledgementDueAt: '2000-01-03T12:00',
  };
  assert.equal((await postForm(workspace, promote)).status, 401);
  for (const sourceId of ['preview', 'anonymous', 'restricted', 'unknown']) {
    const denied = await postForm(workspace, { ...promote, sourceId }, ferrara);
    assert.equal(denied.status, 404);
    assert.doesNotMatch(await denied.text(), /Emergency Medicine lane|Unvalidated boarding report|Unattributed boarding report/);
  }
  assert.equal((await postForm(workspace, { ...promote, voiceType: 'protected' }, ferrara)).status, 400);
  const invalidDeadline = await postForm(workspace, { ...promote, acknowledgementDueAt: '2000-02-31T12:00' }, ferrara);
  assert.equal(invalidDeadline.status, 400);
  assert.match(await invalidDeadline.text(), /Enter a valid acknowledgement deadline in UTC/);
  const form = await fetch(`${workspace}?source=${source.id}`, { headers: { Cookie: ferrara.cookie } });
  assert.equal(form.status, 200);
  assert.match(await form.text(), /Acknowledge by \(UTC, optional\)/);
  assert.equal(Object.hasOwn(await store(), 'organizationCases'), false);

  const [opened, retry] = await Promise.all([
    postForm(workspace, promote, ferrara),
    postForm(workspace, promote, ferrara),
  ]);
  assert.equal(opened.status, 200);
  assert.equal(opened.url, retry.url);
  const caseId = new URL(opened.url).searchParams.get('case');
  assert.ok(caseId);
  const openedHtml = await opened.text();
  assert.match(openedHtml, /Acknowledgement overdue/);
  assert.match(openedHtml, /datetime="2000-01-03T12:00:00\.000Z"/);
  assert.match(openedHtml, /03\/01\/2000, 12:00:00 UTC/);
  assert.ok(openedHtml.includes(SOURCE_TEXT));
  assert.ok(openedHtml.includes(evidence));
  assert.match(openedHtml, /@n\.calabrese/);

  const acknowledgement = {
    intent: 'acknowledge', caseId, reviewAt: '2027-01-18', note: 'Received. The admissions-flow group will review the weekend evidence.',
  };
  const queue = `${workspace}?q=reassess&status=overdue`;
  const session = { headers: { Cookie: ferrara.cookie } };
  const queueHtml = await fetch(queue, session).then((res) => res.text());
  assert.match(queueHtml, new RegExp(`href="/organization\\?case=${caseId}&amp;q=reassess&amp;status=overdue"`));
  assert.match(queueHtml, /<option value="overdue" selected>/);
  assert.equal((await postForm(workspace, { ...promote, acknowledgementDueAt: '2027-01-03T12:00' }, ferrara)).url, opened.url);
  assert.equal((await postForm(workspace, { ...acknowledgement, reviewAt: '2027-02-31' }, ferrara)).status, 400);
  const acknowledged = await postForm(queue, acknowledgement, ferrara);
  assert.equal(acknowledged.status, 200);
  assert.equal(new URL(acknowledged.url).searchParams.get('status'), 'overdue');
  const ackHtml = await acknowledged.text();
  assert.match(ackHtml, /after opening · after the deadline/);
  assert.match(ackHtml, /<strong>Acknowledged<\/strong> by [^\n]+<time datetime="[^"]+">[^<]+ UTC<\/time>/);
  assert.match(ackHtml, /No cases match your filters/);
  assert.equal((await postForm(workspace, { ...acknowledgement, note: 'Replace the acknowledgement' }, calabrese)).status, 200);

  const beforeRestart = await store();
  assert.equal(beforeRestart.organizationCases.length, 1);
  assert.deepEqual(beforeRestart.discussions.find((entry) => entry.id === source.id), source);
  assert.equal(beforeRestart.organizationCases[0].sourceMessageId, source.id);
  assert.equal(beforeRestart.organizationCases[0].acknowledgement.note, acknowledgement.note);
  assert.equal(beforeRestart.organizationCases[0].acknowledgementDueAt, '2000-01-03T12:00:00.000Z');
  assert.doesNotMatch(JSON.stringify(beforeRestart.organizationCases), /At 03:40/);
  const audit = beforeRestart.transactions.filter((entry) => entry.type.startsWith('organization_case_'));
  assert.deepEqual(audit.map((entry) => entry.type), ['organization_case_acknowledged', 'organization_case_opened']);
  assert.ok(audit.every((entry) => entry.providerLocal));
  for (const route of ['/health', '/transactions', '/transactions/export']) {
    assert.doesNotMatch(await fetch(baseUrl + route).then((res) => res.text()), /organization_case_/);
  }
  assert.doesNotMatch(await fetch(opened.url).then((res) => res.text()), /Weekend boarding|admissions-flow group/);

  await server.stop();
  server = await startServer(options);
  const headers = { Cookie: ferrara.cookie, 'X-Requested-With': 'partial' };
  const restored = await fetch(opened.url, { headers });
  assert.equal(restored.headers.get('cache-control'), 'private, no-store');
  const restoredHtml = await restored.text();
  assert.doesNotMatch(restoredHtml, /<!doctype html>/i);
  assert.match(restoredHtml, /Review on 18\/01\/2027/);
  assert.match(restoredHtml, /@r\.ferrara/);
  assert.match(restoredHtml, /after opening · after the deadline/);
  assert.ok(restoredHtml.includes(SOURCE_TEXT));
  assert.match(await fetch(`${workspace}?q=reassess`, { headers }).then((res) => res.text()), /Weekend boarding/);
  assert.match(await fetch(`${workspace}?q=oncology`, { headers }).then((res) => res.text()), /No cases match/);

  assert.equal((await postForm(admin, { intent: 'session', sessionId: ferrara.sessionId, sessionBanned: 'true' }, operator)).status, 200);
  assert.equal((await postForm(workspace, acknowledgement, ferrara)).status, 403);
  assert.equal((await postForm(admin, { intent: 'modules' }, operator)).status, 200);
  assert.equal((await fetch(opened.url, { headers })).status, 403);
  assert.equal((await postForm(workspace, promote, calabrese)).status, 403);
  assert.doesNotMatch(await fetch(discussion, { headers: { Cookie: calabrese.cookie } }).then((res) => res.text()), /organization\?case=/);
  assert.equal((await postForm(admin, { intent: 'modules', module_coordination: 'on' }, operator)).status, 200);
  assert.match(await fetch(opened.url, { headers: { Cookie: calabrese.cookie } }).then((res) => res.text()), /Review on 18\/01\/2027/);
});
