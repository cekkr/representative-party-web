import { escapeHtml } from '../../shared/utils/text.js';

export const ORGANIZATION_LAYER_DEFINITIONS = [
  {
    key: 'communication',
    moduleKey: 'coordination',
    label: 'Communication',
    description: 'Keep the source message, reply path, and shared understanding together.',
  },
  {
    key: 'protection',
    moduleKey: 'protectedVoice',
    label: 'Protection',
    description: 'Let people choose the least exposing identity mode that still permits a safe response.',
  },
  {
    key: 'responsibilities',
    moduleKey: 'responsibilities',
    label: 'Responsibilities',
    description: 'Separate outcome ownership, action commitments, consultation, and notification.',
  },
  {
    key: 'hierarchies',
    moduleKey: 'hierarchies',
    label: 'Structure',
    description: 'Show the smallest contextual escalation route needed for this pressure.',
  },
  {
    key: 'authority',
    moduleKey: 'authority',
    label: 'Authority',
    description: 'Make decision rights explicit, scoped, sourced, and time-bound.',
  },
  {
    key: 'funds',
    moduleKey: 'funds',
    label: 'Funds',
    description: 'Connect exposure, ceilings, approvals, evidence, and reconciliation.',
  },
  {
    key: 'sectors',
    moduleKey: 'sectors',
    label: 'Sectors',
    description: 'View one case through multiple operating domains without duplicating it.',
  },
  {
    key: 'mediation',
    moduleKey: 'mediation',
    label: 'Mediation',
    description: 'Acknowledge harm, review without blame, mediate, and escalate without suppressing accountability.',
  },
  {
    key: 'pressure',
    moduleKey: 'pressureAnalytics',
    label: 'Pressure',
    description: 'Read volume, velocity, persistence, spread, and operating state at aggregate level.',
  },
  {
    key: 'impact',
    moduleKey: 'impactTracking',
    label: 'Impact',
    description: 'Track whether an intervention relieved pressure, moved it elsewhere, or created useful learning.',
  },
];

function previewHref(caseId, layer, anchor) {
  const query = new URLSearchParams({ view: 'preview', case: caseId });
  if (layer !== 'communication') query.set('layer', layer);
  return escapeHtml(`/organization?${query}#${anchor}`);
}

export function renderPressureInbox(cases, selectedId, layer) {
  return cases
    .map((entry) => {
      const active = entry.id === selectedId;
      return `
        <a
          class="pressure-case${active ? ' is-active' : ''}"
          href="${previewHref(entry.id, layer, 'pressure-focus')}"
          data-partial
          ${active ? 'aria-current="true"' : ''}
        >
          <span class="pressure-case__sender">${escapeHtml(entry.sender)}</span>
          <strong>${escapeHtml(entry.title)}</strong>
          <span class="pressure-case__preview">${escapeHtml(entry.subject)}</span>
          <span class="pressure-case__meta">
            <span class="pressure-case__classification">${escapeHtml(entry.voiceType)}</span>
            <span class="muted tiny">${escapeHtml(entry.visibility)}</span>
          </span>
        </a>
      `;
    })
    .join('\n');
}

export function renderLayerLinks(selectedId, activeLayer, modules) {
  return ORGANIZATION_LAYER_DEFINITIONS.map((layer) => {
    const enabled = modules[layer.moduleKey] !== false;
    const active = layer === activeLayer;
    return `
      <a
        class="pressure-layer-tab${active ? ' is-active' : ''}"
        href="${previewHref(selectedId, layer.key, `pressure-layer-${layer.key}`)}"
        data-partial
        ${active ? 'aria-current="page"' : ''}
      >
        <span>${escapeHtml(layer.label)}</span>
        ${enabled ? '' : '<span class="pressure-layer-tab__status is-preview">Off</span>'}
      </a>
    `;
  }).join('\n');
}

export function renderLayerPanel(selected, layer, modules, { canConfigure = false } = {}) {
  const enabled = modules[layer.moduleKey] !== false;
  return `
      <section class="pressure-layer-panel${enabled ? '' : ' is-preview'}" aria-labelledby="pressure-layer-${layer.key}">
        <div class="pressure-layer-panel__heading">
          <h3 id="pressure-layer-${layer.key}" tabindex="-1">${escapeHtml(layer.label)}</h3>
          <span class="pill ghost">Template preview</span>
        </div>
        <p class="muted small">${escapeHtml(layer.description)}</p>
        ${enabled ? '' : renderLayerPreviewNote({ canConfigure })}
        ${renderLayerContent(layer.key, selected)}
      </section>
  `;
}

export function renderLayerReadiness(modules = {}) {
  return ORGANIZATION_LAYER_DEFINITIONS.map((layer) => {
    const enabled = modules[layer.moduleKey] !== false;
    return `
      <li>
        <span>${escapeHtml(layer.label)}</span>
        <span class="pressure-readiness__state${enabled ? ' is-on' : ''}">${enabled ? 'On' : 'Available'}</span>
      </li>
    `;
  }).join('\n');
}

export function renderOperatingSteps(modules = {}) {
  return ORGANIZATION_LAYER_DEFINITIONS.map((layer, index) => {
    const enabled = modules[layer.moduleKey] !== false;
    return `
      <li class="operating-step${enabled ? ' is-on' : ''}">
        <span class="operating-step__number">${index + 1}</span>
        <span>
          <strong>${escapeHtml(layer.label)}</strong>
          <small>${escapeHtml(layer.description)}</small>
        </span>
      </li>
    `;
  }).join('\n');
}

function renderLayerPreviewNote({ canConfigure }) {
  const action = canConfigure
    ? '<a class="ghost tiny" href="/admin#modules" data-partial>Open module settings</a>'
    : '<span class="muted tiny">An administrator can enable this layer independently.</span>';
  return `
    <div class="pressure-preview-note">
      <span>This module is off. The example shows the proposed workflow.</span>
      ${action}
    </div>
  `;
}

function renderLayerContent(key, selected) {
  if (key === 'communication') return renderCommunicationLayer(selected);
  if (key === 'protection') return renderProtectionLayer(selected);
  if (key === 'responsibilities') return renderResponsibilitiesLayer(selected);
  if (key === 'hierarchies') return renderHierarchyLayer(selected);
  if (key === 'authority') return renderAuthorityLayer(selected);
  if (key === 'funds') return renderFundsLayer(selected);
  if (key === 'sectors') return renderSectorsLayer(selected);
  if (key === 'mediation') return renderMediationLayer(selected);
  if (key === 'pressure') return renderPressureLayer(selected);
  if (key === 'impact') return renderImpactLayer(selected);
  return '';
}

function renderCommunicationLayer(selected) {
  return `
    <div class="pressure-question-grid">
      ${renderQuestion('What is being asked?', selected.request)}
      ${renderQuestion('What creates pressure?', selected.consequence)}
      ${renderQuestion('What is the next safe move?', selected.nextMove)}
    </div>
    <article class="pressure-email">
      <header class="pressure-email__header">
        <div>
          <span class="muted tiny">From</span>
          <strong>${escapeHtml(selected.sender)}</strong>
        </div>
        <div class="discussion__meta">
          <span class="pill ghost">${escapeHtml(selected.sourceChannel)} example</span>
          <span class="pill ghost">${escapeHtml(selected.visibility)}</span>
        </div>
      </header>
      <p class="pressure-email__subject">${escapeHtml(selected.subject)}</p>
      <p>${escapeHtml(selected.sourceText)}</p>
    </article>
    ${selected.replyDraft ? `<details class="pressure-reply">
      <summary>Example acknowledgement</summary>
      <p>${escapeHtml(selected.replyDraft)}</p>
    </details>` : ''}
  `;
}

function renderProtectionLayer(selected) {
  const levels = [
    ['Protected', 'Random case identity; replies pass through a steward or protected relay.'],
    ['Department-visible', 'The operating unit is visible, while the individual remains shielded.'],
    ['Role-visible', 'The professional role is visible without exposing the person by default.'],
    ['Fully attributed', 'The contributor chooses a public professional identity and direct dialogue.'],
  ];
  return `
    <div class="pressure-protection-grid">
      ${levels.map(([label, note]) => {
        const active = label === selected.visibility || (label === 'Protected' && selected.visibility === 'Protected relay');
        return `
          <article class="${active ? 'is-active' : ''}">
            <div><strong>${escapeHtml(label)}</strong>${active ? '<span class="pill">Current case</span>' : ''}</div>
            <p class="muted small">${escapeHtml(note)}</p>
          </article>
        `;
      }).join('\n')}
    </div>
    <div class="pressure-safeguards">
      <span>Metadata minimization</span>
      <span>Disclosure by consent</span>
      <span>Retaliation reporting</span>
      <span>Human moderation</span>
    </div>
    <p class="pressure-principle">Email is inherently attributed. Protected intake requires a separate audited channel.</p>
    <p class="muted small">For reports covered by D.lgs. 24/2023, use the ASL's dedicated internal whistleblowing channel or ANAC's external channel when its conditions apply. See <a href="https://www.anticorruzione.it/-/whistleblowing">ANAC's whistleblowing guidance</a>.</p>
  `;
}

function renderResponsibilitiesLayer(selected) {
  return selected.responsibilities
    ? renderDefinitionRows(selected.responsibilities, 'pressure-responsibility-grid')
    : '<p class="muted small">This example has no recorded assignments.</p>';
}

export function renderPreviewFlows(selected) {
  return `
    <div class="pressure-flow-compare">
      <article><span class="muted tiny">Formal reporting view</span><strong>${escapeHtml(selected.formalFlow)}</strong></article>
      <article><span class="muted tiny">Observed working flow</span><strong>${escapeHtml(selected.actualFlow)}</strong></article>
    </div>
  `;
}

function renderHierarchyLayer(selected) {
  return selected.formalFlow ? renderPreviewFlows(selected) : '<p class="muted small">This example has no recorded flow comparison.</p>';
}

function renderAuthorityLayer(selected) {
  if (!selected.authority) return '<p class="muted small">This example has no recorded decision rights.</p>';
  return `
    <div class="pressure-authority-grid">
      ${selected.authority.map(([right, actor, scope]) => `
        <article>
          <span class="pressure-authority__right">${escapeHtml(right)}</span>
          <strong>${escapeHtml(actor)}</strong>
          <p class="muted small">${escapeHtml(scope)}</p>
        </article>
      `).join('\n')}
    </div>
    <p class="pressure-principle">Every power needs a source, scope, start, and expiry. A title alone is not an authorization.</p>
  `;
}

function renderFundsLayer(selected) {
  if (!selected.funds) return '<p class="muted small">This example has no spending consultation.</p>';
  return `
    <div class="pressure-funds-summary">
      ${selected.funds.map(([label, value]) => renderMetric(label, value)).join('')}
    </div>
    <ol class="pressure-checklist">
      <li><span>1</span><p><strong>Shared constraint</strong><small>Expose the real envelope and lifecycle costs without expecting everyone to become an accountant.</small></p></li>
      <li><span>2</span><p><strong>Structured consultation</strong><small>Let daily users and experts explain consequences that the budget holder may not see.</small></p></li>
      <li><span>3</span><p><strong>Accountable decision</strong><small>Record who decided, under which power, with what rationale and ceiling.</small></p></li>
      <li><span>4</span><p><strong>Execution and reconciliation</strong><small>Keep spending separate from approval, then compare the outcome with the promise.</small></p></li>
    </ol>
  `;
}

function renderSectorsLayer(selected) {
  return `
    <div class="pressure-sector-grid">
      ${selected.sectors.map(([sector, relation, note]) => `
        <article>
          <div><strong>${escapeHtml(sector)}</strong><span class="pill ghost">${escapeHtml(relation)}</span></div>
          <p class="muted small">${escapeHtml(note)}</p>
        </article>
      `).join('\n')}
    </div>
    <p class="pressure-principle">Sectors are views over the same case. They must not fork ownership, evidence, or status into competing copies.</p>
  `;
}

function renderMediationLayer(selected) {
  if (selected.visibility !== 'Protected relay') return '<p class="muted small">This example has no mediation track.</p>';
  const steps = [
    ['Acknowledge', 'Confirm receipt, safety, visibility, and a named case steward.'],
    ['Review', 'Separate system conditions, evidence, interests, and immediate risks from blame.'],
    ['Dialogue', 'Use a neutral human mediator; assistance may frame but never adjudicate.'],
    ['Agreement', 'Record a bounded action, owner, review date, and participant consent.'],
    ['Escalate', 'Use formal, legal, or safety channels when mediation cannot contain material risk.'],
  ];
  return `
    <div class="pressure-mediation-heading">
      <span class="pill">${escapeHtml(selected.voiceType)}</span>
      <span class="pill ghost">${escapeHtml(selected.visibility)}</span>
    </div>
    <ol class="pressure-mediation-path">
      ${steps.map(([label, note], index) => `
        <li><span>${index + 1}</span><p><strong>${escapeHtml(label)}</strong><small>${escapeHtml(note)}</small></p></li>
      `).join('\n')}
    </ol>
    <p class="pressure-principle">A mediator can help resolve the dispute. The night staffing level still needs its own review and a follow-up with the accountable service.</p>
  `;
}

function renderPressureLayer(selected) {
  const state = [selected.pressureType, selected.pressureState].filter(Boolean).join(' · ');
  const components = selected.components?.map(([label, value]) => renderMetric(label, value)).join('');
  return `
    ${state ? `<p>${escapeHtml(state)}${selected.trend ? ` · ${escapeHtml(selected.trend)}` : ''}</p>` : ''}
    ${components ? `<div class="pressure-dynamics-summary">${components}</div>
      <p class="muted small">This illustrative sample covers four weekends. Its uncertainty is unmeasured.</p>`
      : '<p class="muted small">This example has no aggregate measurements.</p>'}
    <p class="pressure-principle">Pressure analytics describe systems and aggregates. They must not become sentiment-policing, a worker score, or an automatic trigger for punitive action.</p>
  `;
}

function renderImpactLayer(selected) {
  if (!selected.impact) return '<p class="muted small">This example has no impact review.</p>';
  return `
    ${renderDefinitionRows(selected.impact, 'pressure-impact-grid')}
    <p class="pressure-principle">A closed case is not automatically a solved problem. Impact tracking keeps the explanation, observed effect, and reusable learning together.</p>
  `;
}

function renderQuestion(label, value) {
  return `<article><span>${escapeHtml(label)}</span><p>${escapeHtml(value)}</p></article>`;
}

function renderMetric(label, value) {
  return `<article><span class="muted tiny">${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></article>`;
}

function renderDefinitionRows(rows, className) {
  return `
    <div class="${className}">
      ${rows.map(([label, value, note]) => `
        <article>
          <span class="muted tiny">${escapeHtml(label)}</span>
          <strong>${escapeHtml(value)}</strong>
          <p class="muted small">${escapeHtml(note)}</p>
        </article>
      `).join('\n')}
    </div>
  `;
}
