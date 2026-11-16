import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createVerifiedSession } from './helpers/auth.js';
import { fetchText, postForm } from './helpers/http.js';
import { getAvailablePort, startServer } from './helpers/server.js';
import { proposalHref, readProposalStance } from '../src/modules/petitions/proposalLinks.js';

const filterNav = (html) => html.match(/<nav class="stance-filter"[\s\S]*?<\/nav>/)?.[0] || '';
const noteIds = (html) => [...html.matchAll(/id="proposal-note-([^"]+)"/g)].map((match) => match[1]);

test('stance filter links stay on the Discussion view and ignore unknown stances', () => {
  const proposal = { id: 'p1', groupId: 'g1' };
  assert.equal(proposalHref(proposal, { view: 'discussion', stance: 'concern' }), '/petitions?group=g1&proposal=p1&view=discussion&stance=concern');
  // Other views never carry a reading filter.
  assert.equal(proposalHref(proposal, { view: 'ballot', stance: 'concern' }), '/petitions?group=g1&proposal=p1&view=ballot');
  assert.equal(readProposalStance(new URLSearchParams('stance=Support')), 'support');
  assert.equal(readProposalStance(new URLSearchParams('stance=<script>')), '');
});

test('proposal Discussion filters notes by stance without losing the deliberation', async (t) => {
  const port = await getAvailablePort();
  const { baseUrl, stop } = await startServer({ port, extraEnv: { ENFORCE_CIRCLE: 'true' } });
  t.after(stop);

  const giulia = await createVerifiedSession(baseUrl, { pidHash: 'giulia-ferrero' });
  const marco = await createVerifiedSession(baseUrl, { pidHash: 'marco-deluca' });
  await postForm(`${baseUrl}/profile`, { intent: 'handle', handle: 'giulia.ferrero' }, giulia);
  await postForm(`${baseUrl}/profile`, { intent: 'handle', handle: 'marco.deluca' }, marco);

  const draft = await postForm(`${baseUrl}/petitions`, {
    title: 'Conditional intramoenia',
    summary: 'Suspend intramoenia where public waiting times exceed the regional maximum.',
    topic: 'Healthcare / Waiting lists',
    proposedAction: 'Publish waiting times for each ASL.',
    evidenceLinks: 'https://www.salute.gov.it/monitoring',
  }, { ...giulia, partial: true });
  const petitionId = new URL(draft.url).searchParams.get('proposal');
  assert.ok(petitionId);

  const comment = (fields, actor) => postForm(`${baseUrl}/petitions/comment`, { petitionId, ...fields }, actor);
  await comment({ stance: 'support', content: 'Waiting times at ASP Bari exceed 120 days for class B.', argumentTitle: 'Class B waits exceed the maximum' }, giulia);
  const allUrl = `${baseUrl}/petitions?proposal=${petitionId}&view=discussion`;
  const read = async (url, partial = false) => (await fetchText(url, {
    headers: { Cookie: marco.cookie, ...(partial ? { 'X-Requested-With': 'partial' } : {}) },
  })).text;
  const [claimId] = noteIds(await read(allUrl));
  await comment({ stance: 'concern', content: 'A blanket suspension pushes specialists to private practice.', argumentTitle: 'Specialist flight', argumentParentId: claimId }, marco);
  await comment({ stance: 'question', content: 'Which threshold applies to oncology?' }, marco);

  const all = await read(allUrl);
  const nav = filterNav(all);
  assert.match(nav, /aria-label="Filter notes by stance"/);
  assert.match(nav, /aria-current="page"[^>]*>All notes <span class="stance-filter__count">3<\/span>/);
  assert.match(nav, /stance=support[^"]*"[^>]*>Support <span class="stance-filter__count">1<\/span>/);
  assert.doesNotMatch(nav, /stance=comment/, 'a stance with no notes is not offered');
  assert.equal(noteIds(all).length, 3);
  assert.match(all, /comment-card--support/);
  assert.match(all, /comment-card--concern/);

  const threadsUrl = `${allUrl}&layout=threads`;
  const threads = await read(threadsUrl, true);
  const [, concernId] = noteIds(all);
  assert.deepEqual(noteIds(threads), noteIds(all), 'each contribution has one anchor');
  const childList = threads.split('<ul class="discussion-list argument-children">')[1];
  assert.ok(childList.startsWith(`<li>\n    <article class="discussion comment-card comment-card--concern" id="proposal-note-${concernId}"`));
  const reply = await read(`${threadsUrl}&stance=concern&reply=${concernId}`);
  assert.match(reply, /Replying to <a[^>]*>“Specialist flight”<\/a>/);
  assert.match(reply, new RegExp(`name="argumentParentId" value="${concernId}"`));
  assert.match(reply, /name="discussionLayout" value="threads"/);

  for (const partial of [false, true]) {
    const concerns = await read(`${allUrl}&stance=concern`, partial);
    assert.equal(noteIds(concerns).length, 1);
    assert.match(filterNav(concerns), /stance=concern"[^>]*aria-current="page"/);
    // The rebuttal's claim is filtered out, so its link opens the full deliberation.
    assert.match(concerns, new RegExp(`href="/petitions\\?proposal=${petitionId}&amp;view=discussion#proposal-note-${claimId}" data-partial>Builds on “Class B waits exceed the maximum”`));
    // Counts still describe every note, and the compose form stays.
    assert.match(filterNav(concerns), />All notes <span class="stance-filter__count">3<\/span>/);
    assert.match(concerns, /action="\/petitions\/comment"/);
  }

  // A stance with no notes reads as a filtered empty view with a way back.
  const empty = await read(`${allUrl}&stance=comment`);
  assert.equal(noteIds(empty).length, 0);
  assert.match(empty, /No note on this proposal is marked Note yet\. <a href="\/petitions\?proposal=[^"]+&amp;view=discussion" data-partial>Show all notes<\/a>/);

  // Another view drops the filter, and an unknown stance shows everything.
  assert.equal(noteIds(await read(`${allUrl}&stance=bogus`)).length, 3);
  const overview = await read(`${baseUrl}/petitions?proposal=${petitionId}&stance=concern`);
  assert.doesNotMatch(overview, /stance-filter/);
  assert.match(overview, /stage--draft/);

  // The collection carries the same stage cue as a card band.
  assert.match(await read(`${baseUrl}/petitions`), new RegExp(`record-card record-card--draft" id="petition-${petitionId}"`));

  const other = await postForm(`${baseUrl}/petitions`, {
    title: 'Minimum wage coverage',
    summary: 'Follow up with seasonal workers.',
    topic: 'Labour / Minimum wage',
  }, giulia);
  const otherId = new URL(other.url).searchParams.get('proposal');
  const crossProposal = await postForm(`${baseUrl}/petitions/comment`, {
    petitionId: otherId, argumentParentId: concernId, content: 'This reply belongs elsewhere.',
  }, marco);
  assert.equal(crossProposal.status, 404);
  assert.equal((await crossProposal.json()).error, 'missing_parent');
  const unavailable = await read(`${baseUrl}/petitions?proposal=${otherId}&view=discussion&reply=${concernId}`);
  assert.match(unavailable, /That note is unavailable/);
  assert.doesNotMatch(unavailable, /Specialist flight|name="argumentParentId"/);

  const filteredBrowse = `${baseUrl}/petitions?stage=draft&q=REGIONAL&topic=Healthcare`;
  const filtered = await read(filteredBrowse);
  assert.match(filtered, /<option value="Healthcare" selected>/);
  assert.match(filtered, /Conditional intramoenia/);
  assert.doesNotMatch(filtered, /Minimum wage coverage/);
  assert.match(await read(`${baseUrl}/petitions?q=each+ASL`), /Conditional intramoenia/);
  assert.match(await read(`${baseUrl}/petitions?q=salute.gov.it`), /Conditional intramoenia/);
  assert.match(await read(`${baseUrl}/petitions?q=nonexistent`), /No proposals match these filters/);
  const focused = await read(`${filteredBrowse}&proposal=${petitionId}&view=discussion`);
  assert.match(focused, /href="\/petitions\?stage=draft&amp;q=REGIONAL&amp;topic=Healthcare" data-partial>Back to proposals/);
  const posted = await comment({
    content: 'Regional public contracts can retain specialists.',
    argumentParentId: concernId,
    discussionLayout: 'threads',
    browseStage: 'draft',
    browseSearch: 'REGIONAL',
    browseTopic: 'Healthcare',
  }, marco);
  const destination = new URL(posted.url);
  assert.deepEqual(Object.fromEntries(destination.searchParams), {
    stage: 'draft', q: 'REGIONAL', topic: 'Healthcare', proposal: petitionId, view: 'discussion', layout: 'threads',
  });
});

test('group Decisions separates open elections, current results, and earlier results', async (t) => {
  const port = await getAvailablePort();
  const { baseUrl, stop } = await startServer({ port, extraEnv: { ENFORCE_CIRCLE: 'true' } });
  t.after(stop);

  const irene = await createVerifiedSession(baseUrl, { pidHash: 'irene-fabbri' });
  const giulia = await createVerifiedSession(baseUrl, { pidHash: 'giulia-ferrero' });
  const marco = await createVerifiedSession(baseUrl, { pidHash: 'marco-deluca' });
  for (const [session, handle] of [[irene, 'irene.fabbri'], [giulia, 'giulia.ferrero'], [marco, 'marco.deluca']]) {
    await postForm(`${baseUrl}/profile`, { intent: 'handle', handle }, session);
  }
  const created = await postForm(`${baseUrl}/groups`, { name: 'Public Healthcare Circle', topics: 'Healthcare' }, irene);
  const groupId = new URL(created.url).searchParams.get('group');
  const decisionsUrl = `${created.url}&view=decisions`;
  const read = async (actor = irene) => (await fetchText(decisionsUrl, { headers: { Cookie: actor.cookie } })).text;
  const elections = async () => [...(await read()).matchAll(/id="election-([^"]+)"/g)].map((match) => match[1]);

  assert.match(await read(), /No elections yet\./);

  const start = (topic) => postForm(`${baseUrl}/groups`, { action: 'startElection', groupId, topic, candidates: '@giulia.ferrero, @marco.deluca' }, irene);
  const vote = (electionId, candidate) => postForm(`${baseUrl}/groups`, { action: 'voteElection', electionId, candidateHash: candidate }, irene);
  const close = (electionId) => postForm(`${baseUrl}/groups`, { action: 'closeElection', electionId }, irene);

  await start('healthcare');
  const [first] = await elections();
  await vote(first, 'marco-deluca');
  await close(first);
  await start('healthcare');
  const second = (await elections()).find((id) => id !== first);
  await vote(second, 'giulia-ferrero');
  await close(second);
  await start('energy');

  const html = await read();
  const openAt = html.indexOf('<h3>Open elections');
  const currentAt = html.indexOf('<h3>Current results');
  const earlierAt = html.indexOf('<summary>Earlier results (1)</summary>');
  assert.ok(openAt > -1 && currentAt > openAt && earlierAt > currentAt, 'open, current, then earlier');
  assert.match(html, /<h3>Open elections <span class="muted small">\(1\)<\/span><\/h3>/);
  assert.match(html, /<h3>Current results <span class="muted small">\(1\)<\/span><\/h3>/);
  // The newest closed healthcare election is current; the older one folds away.
  assert.ok(html.indexOf(`id="election-${second}"`) < earlierAt);
  assert.ok(html.indexOf(`id="election-${first}"`) > earlierAt);
  assert.match(html.slice(currentAt, earlierAt), /<strong>Winner:<\/strong>[\s\S]*?@giulia\.ferrero[\s\S]*?1 ballot · First-preference majority · Closed <time datetime=/);
  // The voter sees their own ballot recorded, and the open card offers a change.
  assert.match(html, /You voted/);
  const openCard = html.slice(openAt, currentAt);
  assert.match(openCard, /stage--vote">Open/);
  assert.match(openCard, />Vote<\/button>/);
  await vote((await elections()).find((id) => id !== first && id !== second), 'giulia-ferrero');
  const changed = await read();
  const changedOpen = changed.slice(0, changed.indexOf('<h3>Current results'));
  assert.match(changedOpen, />Change vote<\/button>/);
  assert.match(changedOpen, /name="candidateHash"[^>]*>[\s\S]*?<option value="giulia-ferrero" selected>/);

  const profileUrl = `${baseUrl}/delegates/marco-deluca`;
  const overview = (await fetchText(profileUrl)).text;
  assert.match(overview, /Delegations received/);
  assert.match(overview, /Not elected[\s\S]*?Winner.*?@giulia\.ferrero/);
  const endorsements = (await fetchText(`${profileUrl}?view=endorsements`, {
    headers: { 'X-Requested-With': 'partial' },
  })).text;
  assert.match(endorsements, /<strong>Elected<\/strong>/);
  assert.doesNotMatch(endorsements, /<strong>[^<]+<\/strong> · <a[^>]+>energy/);
  const olderHref = endorsements.match(new RegExp(`href="([^"]*election=${first}#election-${first})"`))?.[1];
  assert.ok(olderHref);
  const older = (await fetchText(`${baseUrl}${olderHref.replaceAll('&amp;', '&')}`)).text;
  assert.match(older, /<details class="note" open>\s*<summary>Earlier results/);
  assert.match(older, new RegExp(`id="election-${first}"`));
});
