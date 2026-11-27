import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createVerifiedSession } from './helpers/auth.js';
import { fetchText, postForm } from './helpers/http.js';
import { getAvailablePort, startServer } from './helpers/server.js';

test('Discussion replies inherit their contribution’s lane, stay attached on a move, and survive restart', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'discussion-replies-'));
  const kvFile = join(dir, 'store.json');
  await writeFile(kvFile, JSON.stringify({
    meta: { schemaVersion: 31, migrations: [] },
    discussions: [
      { id: 'preview-contribution', topic: 'Healthcare', content: 'Unvalidated CUP figures', validationStatus: 'preview' },
      { id: 'forum-article', title: 'Free mandate', content: 'Discussion of Article 67', stance: 'article' },
    ],
  }));
  const options = { port: await getAvailablePort(), kvFile, dataAdapter: 'kv', extraEnv: { ENFORCE_CIRCLE: 'true' } };
  let server = await startServer(options);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const { baseUrl } = server;
  const read = (href, actor, headers = {}) => fetchText(new URL(href, baseUrl), { headers: { Cookie: actor.cookie, ...headers } });
  const write = (href, data, actor) => postForm(new URL(href, baseUrl), data, actor);
  const giulia = await createVerifiedSession(baseUrl, { pidHash: 'giulia-ferrero' });
  const sofia = await createVerifiedSession(baseUrl, { pidHash: 'sofia-bianchi' });
  const nadia = await createVerifiedSession(baseUrl, { pidHash: 'nadia-hamdi' });
  assert.equal((await write('/profile', { intent: 'handle', handle: 'sofia.bianchi' }, sofia)).status, 200);
  const created = await write('/groups', { name: 'Waiting Lists Workshop' }, giulia);
  const groupId = new URL(created.url).searchParams.get('group');
  assert.ok(groupId);
  assert.equal((await write('/groups', { action: 'join', groupId }, sofia)).status, 200);
  const setLane = (lanesVisibility) => write('/groups/policy', { groupId, laneDiscussion: 'on', lanesVisibility }, giulia);
  assert.equal((await setLane('members')).status, 200);

  const lane = `/discussion?group=${groupId}`;
  const launch = await write(lane, { groupId, topic: 'Healthcare / Waiting lists', content: 'Branch working note on CUP waiting times.' }, giulia);
  const discussionId = (await launch.text()).match(/class="topic-breadcrumbs contribution-link" href="[^"]*post=([^"]+)"/)?.[1];
  assert.ok(discussionId);
  const thread = `${lane}&q=CUP&topic=Healthcare&page=2&post=${discussionId}`;
  const reply = (href, actor, fields) => write(href, { intent: 'reply', discussionId, ...fields }, actor);
  assert.equal((await read(thread, nadia)).response.status, 404);
  assert.equal((await reply(thread, nadia, { groupId: '', content: 'Unauthorised reply' })).status, 404);
  assert.equal((await setLane('public')).status, 200);
  assert.doesNotMatch((await read(thread, nadia)).text, /id="discussion-reply"/);
  assert.equal((await reply(thread, nadia, { content: 'Unauthorised public reply' })).status, 403);
  assert.equal((await setLane('members')).status, 200);

  for (const id of ['preview-contribution', 'forum-article', 'unknown']) {
    assert.equal((await reply('/discussion', sofia, { discussionId: id, content: 'Wrong source' })).status, 404);
  }
  const posted = await reply(thread, sofia, {
    groupId: 'forged',
    content: 'Compare priority classes before citing the mean.',
    evidenceLinks: 'https://example.rcn.it/waiting-lists/method',
  });
  assert.equal(posted.status, 200);
  assert.equal(new URL(posted.url).searchParams.get('group'), groupId);
  assert.equal(new URL(posted.url).searchParams.get('q'), 'CUP');
  assert.equal(new URL(posted.url).searchParams.get('page'), '2');
  const threadHtml = await posted.text();
  const replyId = threadHtml.match(/id="discussion-reply-([^"]+)"/)?.[1];
  assert.ok(replyId);
  assert.match(threadHtml, /@sofia\.bianchi/);
  assert.match(threadHtml, /href="https:\/\/example\.rcn\.it\/waiting-lists\/method"/);
  assert.match(threadHtml, /group=[^&"]+&amp;q=CUP&amp;topic=Healthcare&amp;page=2" data-partial>Back to Discussion/);
  assert.equal((await reply(thread, sofia, { discussionId: replyId, content: 'Invalid reply target' })).status, 404);
  assert.equal((await reply(thread, giulia, { content: 'I will include the distribution by priority class.' })).status, 200);
  const ordered = (await read(thread, giulia, { 'X-Requested-With': 'partial' })).text;
  assert.ok(ordered.indexOf('Compare priority classes') < ordered.indexOf('I will include the distribution'));
  assert.match((await read(lane, giulia)).text, /#discussion-replies" data-partial>2 replies/);
  assert.doesNotMatch((await read('/discussion?q=priority+classes', sofia)).text, /Compare priority classes/);
  const inbox = (await read('/notifications', giulia)).text;
  assert.equal(inbox.match(/Reply to your contribution/g)?.length, 1);
  assert.ok(inbox.includes(`post=${discussionId}#discussion-reply-${replyId}`));
  const profile = `/delegates/${sofia.pidHash}`;
  assert.match((await read(profile, giulia)).text, /Discussion contributions<\/dt><dd>1<\/dd>/);
  assert.match((await read(profile, nadia)).text, /Discussion contributions<\/dt><dd>0<\/dd>/);
  const recent = (await read(`${profile}?view=activity`, giulia)).text;
  assert.ok(recent.includes(`post=${discussionId}#discussion-reply-${replyId}`));
  assert.match(recent, /Compare priority classes before citing the mean/);
  assert.doesNotMatch((await read(`${profile}?view=activity`, nadia)).text, /Compare priority classes|#discussion-reply-/);

  assert.equal((await write('/admin', { intent: 'modules' }, giulia)).status, 200);
  assert.equal((await read(thread, giulia)).response.status, 404);
  assert.doesNotMatch((await read('/notifications', giulia)).text, /Branch working note|Open reply/);
  assert.equal((await write('/admin', {
    intent: 'modules', module_groups: 'on', module_delegation: 'on', module_coordination: 'on',
  }, giulia)).status, 200);
  assert.equal((await write(thread, { intent: 'promote', discussionId }, giulia)).status, 200);
  assert.equal((await reply(thread, sofia, { content: 'The form was open before the move.' })).status, 409);
  assert.equal((await write('/organization', { intent: 'promote', sourceId: replyId }, giulia)).status, 404);
  await server.stop();
  server = await startServer(options);
  const moved = await read(thread, nadia);
  assert.equal(new URL(moved.response.url).searchParams.get('group'), null);
  assert.match(moved.text, /Compare priority classes/);
  assert.match((await read('/discussion', nadia)).text, /#discussion-replies" data-partial>2 replies/);
  assert.doesNotMatch((await read('/discussion', nadia)).text, /The form was open before the move/);
  const refreshed = (await read('/notifications', giulia)).text;
  assert.ok(refreshed.includes(`/discussion?post=${discussionId}#discussion-reply-${replyId}`));
  assert.ok((await read(`${profile}?view=activity`, nadia)).text.includes(`/discussion?post=${discussionId}#discussion-reply-${replyId}`));
  const store = JSON.parse(await readFile(kvFile, 'utf8'));
  assert.ok(store.transactions.some((event) => event.type === 'discussion_reply' && event.providerLocal && event.payload.replyId === replyId));
});
