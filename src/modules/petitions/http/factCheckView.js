import { escapeHtml } from '../../../shared/utils/text.js';
import { formatTimestamp } from '../../../shared/utils/time.js';
import { renderActorLabel } from '../../../interfaces/http/views/actorLabel.js';
import { renderEvidenceLinks } from '../../../interfaces/http/views/shared.js';
import { readFactCheck } from '../factChecks.js';
import { proposalNoteFragment, proposalNoteHref } from '../proposalLinks.js';

export function renderFactCheckQueue(notes, proposals, browse) {
  const open = [];
  for (const note of notes) {
    const request = readFactCheck(note);
    if (request?.status === 'open') open.push({ note, since: request.latest?.at || note.createdAt });
  }
  if (!open.length) return '';
  open.sort((a, b) => String(a.since || '').localeCompare(String(b.since || '')));
  const items = open.slice(0, 8);
  return `
    <section class="panel stack" id="petitions-fact-checks" aria-labelledby="petitions-fact-checks-title" data-composer-section="petitions-fact-checks" data-section-label="Fact-check queue">
      <h2 id="petitions-fact-checks-title">Open fact checks</h2>
      <ul class="due-list">${items.map(({ note, since }) => {
    const proposal = proposals.get(note.petitionId);
    const text = String(note.argumentTitle || note.content || '').trim().replace(/\s+/g, ' ');
    const label = text.length > 80 ? `${text.slice(0, 79).trimEnd()}…` : text;
    const date = formatTimestamp(since);
    return `<li class="due-row">
      <a href="${escapeHtml(proposalNoteHref(proposal, note.id, browse))}" data-partial>${escapeHtml(label || 'Open request')}</a>
      <p class="muted small">${escapeHtml(proposal.title)}${date ? ` · <time datetime="${escapeHtml(since)}">${date}</time>` : ''}</p>
    </li>`;
  }).join('')}</ul>
      ${open.length > items.length ? `<p class="muted small">Showing the ${items.length} oldest of ${open.length} open requests.</p>` : ''}
    </section>`;
}

export function renderFactCheckFilter(notes, selected, href) {
  const counts = { open: 0, reviewed: 0 };
  for (const note of notes) {
    const request = readFactCheck(note);
    if (request) counts[request.status] += 1;
  }
  if (!selected && !counts.open && !counts.reviewed) return '';
  const options = [['', 'Any review status'], ['open', 'Open fact checks'], ['reviewed', 'Reviewed fact checks']];
  return `<nav class="filter-links" aria-label="Filter notes by fact-check status">
    ${options.map(([key, label]) => `
      <a class="filter-links__link" href="${href(key)}"${key === selected ? ' aria-current="page"' : ''} data-partial>${label}${key
    ? ` <span class="filter-links__count">${counts[key]}</span>` : ''}</a>`).join('')}
  </nav>`;
}

export function renderFactCheckBadge(note) {
  const request = readFactCheck(note);
  if (!request) return '';
  return request.status === 'reviewed'
    ? '<span class="pill ghost">Fact check reviewed</span>'
    : '<span class="pill warning">Fact check requested</span>';
}

export function renderFactCheckReview(note, state, { allowed, groupId, formFields, layout, stance }) {
  const request = readFactCheck(note);
  if (!request) return '';
  const earlier = request.history.slice(0, -1);
  const nextStatus = request.status === 'open' ? 'reviewed' : 'open';
  const action = nextStatus === 'reviewed' ? 'Record review' : 'Reopen request';
  return `
    ${request.latest ? renderReview(request.latest, state) : ''}
    ${earlier.length ? `<details class="form-toggle">
      <summary>Earlier reviews</summary>
      <ol class="discussion-list">${earlier.map((review) => `<li>${renderReview(review, state)}</li>`).join('')}</ol>
    </details>` : ''}
    ${allowed ? `<details class="form-toggle" data-fact-check-review>
      <summary>${action}</summary>
      <form class="stack" method="post" action="/petitions/fact-check${escapeHtml(proposalNoteFragment(note.id))}" data-enhance="petitions">
        ${formFields}
        <input type="hidden" name="noteId" value="${escapeHtml(note.id)}" />
        <input type="hidden" name="reviewGroupId" value="${escapeHtml(groupId || '')}" />
        <input type="hidden" name="reviewVersion" value="${escapeHtml(request.latest?.id || '')}" />
        <input type="hidden" name="reviewStatus" value="${nextStatus}" />
        ${layout ? '<input type="hidden" name="discussionLayout" value="threads" />' : ''}
        ${stance ? `<input type="hidden" name="discussionStance" value="${escapeHtml(stance)}" />` : ''}
        <label class="field">
          <span>${nextStatus === 'reviewed' ? 'What did the evidence show?' : 'Why are you reopening this request?'}</span>
          <textarea name="explanation" rows="3" maxlength="500" required></textarea>
        </label>
        <label class="field">
          <span>Evidence links (optional, one URL per line)</span>
          <textarea name="evidenceLinks" rows="2"></textarea>
        </label>
        <button class="ghost" type="submit">${action}</button>
      </form>
    </details>` : ''}
  `;
}

function renderReview(review, state) {
  const date = formatTimestamp(review.at);
  const label = review.status === 'reviewed' ? 'Reviewed by' : 'Reopened by';
  return `<div class="callout stack">
    <p class="small">${label} ${renderActorLabel(state, review.actorHash)}${date ? ` · <time datetime="${escapeHtml(review.at)}">${date}</time>` : ''}</p>
    <p>${escapeHtml(review.explanation)}</p>
    ${renderEvidenceLinks(review.evidenceLinks)}
  </div>`;
}
