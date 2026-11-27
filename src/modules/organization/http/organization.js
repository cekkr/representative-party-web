import { getPerson } from '../../identity/person.js';
import { isModuleEnabled, resolveModuleSettings } from '../../circle/modules.js';
import { canAdministerProvider } from '../../identity/privileges.js';
import { logTransaction } from '../../transactions/registry.js';
import { persistOrganizationCases } from '../../../infra/persistence/storage.js';
import { sendHtml, sendRedirect } from '../../../shared/utils/http.js';
import { readRequestBody } from '../../../shared/utils/request.js';
import { sanitizeText } from '../../../shared/utils/text.js';
import { renderPage } from '../../../interfaces/http/views/templates.js';
import { renderModuleDisabled } from '../../../interfaces/http/views/moduleGate.js';
import { resolvePersonHandle } from '../../../interfaces/http/views/actorLabel.js';
import { acknowledgeCase, canWorkWithCases, promoteCase } from '../cases.js';
import { caseHref, readCaseBrowse } from '../caseLinks.js';
import { buildCaseView } from '../caseView.js';
import {
  ORGANIZATION_LAYER_DEFINITIONS,
  renderLayerPanel,
  renderLayerReadiness,
  renderLayerLinks,
  renderOperatingSteps,
  renderPressureInbox,
  renderPreviewFlows,
} from '../organizationTemplate.js';
import { findOrganizationPreviewCase, ORGANIZATION_TEMPLATE_CASES } from '../previewCases.js';

export async function renderCoordination({ req, res, state, wantsPartial, url }) {
  if (!isModuleEnabled(state, 'coordination')) {
    return renderModuleDisabled({ req, res, state, wantsPartial, moduleKey: 'coordination' });
  }

  const person = getPerson(req, state);
  const query = url.searchParams;
  const previewCase = findOrganizationPreviewCase(query.get('case'));
  if (query.get('view') === 'preview' || previewCase) {
    return renderCoordinationPreview({ res, state, wantsPartial, person, query, previewCase });
  }
  return renderLiveCases({ res, state, wantsPartial, person, query });
}

const caseWrites = new WeakMap();

export async function updateCoordination({ req, res, state, wantsPartial, url }) {
  if (!isModuleEnabled(state, 'coordination')) {
    return renderModuleDisabled({ req, res, state, wantsPartial, moduleKey: 'coordination' });
  }

  const body = await readRequestBody(req);
  const draft = {
    sourceId: sanitizeText(body.sourceId, 120),
    caseId: sanitizeText(body.caseId, 120),
    summary: sanitizeText(body.summary, 120),
    voiceType: sanitizeText(body.voiceType, 24),
    consequence: sanitizeText(body.consequence, 500),
    acknowledgementDueAt: sanitizeText(body.acknowledgementDueAt, 40),
    note: sanitizeText(body.note, 500),
    reviewAt: sanitizeText(body.reviewAt, 40),
  };

  // Resolve the source and any previous transition inside the write queue. Two
  // submissions for the same post must agree on the case and its acknowledgement.
  const write = (caseWrites.get(state) || Promise.resolve()).then(async () => {
    if (!isModuleEnabled(state, 'coordination')) return { disabled: true };
    const person = getPerson(req, state);
    if (!canWorkWithCases(state, person)) {
      return { status: person ? 403 : 401, message: 'Sign in with permission to post to use the case workspace.' };
    }
    const acknowledge = body.intent === 'acknowledge';
    if (!acknowledge && body.intent !== 'promote') {
      return { status: 400, message: 'Choose a case action.' };
    }
    const result = acknowledge ? acknowledgeCase(state, person, draft) : promoteCase(state, person, draft);
    if (!result.entry) return result;
    if (result.cases) await persistOrganizationCases(state, result.cases);

    const { entry } = result;
    const type = acknowledge ? 'organization_case_acknowledged' : 'organization_case_opened';
    await logTransaction(state, {
      id: `${type}:${entry.caseId}`,
      type,
      actorHash: acknowledge ? entry.acknowledgement.actorHash : entry.createdBy,
      createdAt: acknowledge ? entry.acknowledgement.at : entry.createdAt,
      payload: { caseId: entry.caseId, sourceMessageId: entry.sourceMessageId },
      providerLocal: true,
    });
    return result;
  });
  caseWrites.set(state, write.catch(() => {}));

  const result = await write;
  if (result.disabled) return renderModuleDisabled({ req, res, state, wantsPartial, moduleKey: 'coordination' });
  if (!result.entry) {
    return renderLiveCases({
      res, state, wantsPartial, person: getPerson(req, state), query: url.searchParams,
      draft, message: result.message, status: result.status,
    });
  }
  return sendRedirect(res, caseHref(result.entry.caseId, readCaseBrowse(url.searchParams)));
}

async function renderLiveCases({ res, state, wantsPartial, person, query, draft, message, status = 200 }) {
  const view = buildCaseView(state, { query, canWork: canWorkWithCases(state, person), draft, message });
  const html = await renderPage(
    'organization-cases',
    { ...view, person, personHandle: resolvePersonHandle(person), pageKey: 'coordination' },
    { wantsPartial, title: 'Coordination workspace', state },
  );
  return sendHtml(res, html, { 'Cache-Control': 'private, no-store' }, status);
}

async function renderCoordinationPreview({ res, state, wantsPartial, person, query, previewCase }) {
  const modules = resolveModuleSettings(state);
  const boardingCase = ORGANIZATION_TEMPLATE_CASES[0];
  const selected = previewCase || boardingCase;
  const layer = ORGANIZATION_LAYER_DEFINITIONS.find((entry) => entry.key === query.get('layer')) || ORGANIZATION_LAYER_DEFINITIONS[0];
  const canConfigure = canAdministerProvider(person, state);
  const optionalLayers = ORGANIZATION_LAYER_DEFINITIONS.slice(1);
  const enabledOptionalLayers = optionalLayers.filter((layer) => modules[layer.moduleKey] !== false).length;

  const html = await renderPage(
    'coordination',
    {
      pageKey: 'coordination',
      person,
      personHandle: resolvePersonHandle(person),
      roleLabel: person?.role || 'guest',
      previewCaseCount: ORGANIZATION_TEMPLATE_CASES.length,
      pressureInbox: renderPressureInbox(ORGANIZATION_TEMPLATE_CASES, selected.id, layer.key),
      selectedTitle: selected.title,
      selectedStatus: selected.status,
      selectedDependency: selected.dependency,
      selectedVoiceType: selected.voiceType,
      selectedVisibility: selected.visibility,
      selectedScope: selected.scope,
      layerLinks: renderLayerLinks(selected.id, layer, modules),
      layerPanel: renderLayerPanel(selected, layer, modules, { canConfigure }),
      boardingFlows: renderPreviewFlows(boardingCase),
      layerReadiness: renderLayerReadiness(modules),
      operatingSteps: renderOperatingSteps(modules),
      enabledLayerCount: enabledOptionalLayers,
      optionalLayerCount: optionalLayers.length,
      configureAction: canConfigure
        ? '<a class="ghost" href="/admin#modules" data-partial>Configure modules</a>'
        : '<span class="muted small">Module activation is controlled by the organization administrator.</span>',
    },
    { wantsPartial, title: 'Coordination workspace preview', state },
  );
  return sendHtml(res, html);
}
