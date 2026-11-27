import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ORGANIZATION_LAYER_DEFINITIONS,
  renderLayerPanel,
} from '../src/modules/organization/organizationTemplate.js';
import { findOrganizationPreviewCase, ORGANIZATION_TEMPLATE_CASES } from '../src/modules/organization/previewCases.js';
import { getAvailablePort, startServer } from './helpers/server.js';

test('organization template models protected voice and independently layered pressure handling', () => {
  const layerKeys = ORGANIZATION_LAYER_DEFINITIONS.map((entry) => entry.key);
  assert.deepEqual(layerKeys, [
    'communication',
    'protection',
    'responsibilities',
    'hierarchies',
    'authority',
    'funds',
    'sectors',
    'mediation',
    'pressure',
    'impact',
  ]);
  assert.deepEqual(ORGANIZATION_TEMPLATE_CASES.map(({ id, voiceType, visibility }) => [id, voiceType, visibility]), [
    ['boarding-pronto-soccorso', 'Fundamental need', 'Role-visible'],
    ['liste-attesa-cup', 'Advice & innovation', 'Fully attributed'],
    ['farmaci-alto-costo', 'Resource consultation', 'Department-visible'],
    ['conflitto-turni-rsa', 'Dispute', 'Protected relay'],
  ]);

  const modules = {
    coordination: true,
    protectedVoice: false,
    responsibilities: false,
    hierarchies: false,
    authority: false,
    funds: false,
    sectors: false,
    mediation: false,
    pressureAnalytics: false,
    impactTracking: false,
  };
  for (const fixture of ORGANIZATION_TEMPLATE_CASES) {
    for (const layer of ORGANIZATION_LAYER_DEFINITIONS) {
      const panel = renderLayerPanel(fixture, layer, modules);
      assert.match(panel, /Template preview/);
      assert.doesNotMatch(panel, /undefined|anonymous email|out of 100/);
    }
  }
  const protectedFixture = findOrganizationPreviewCase('conflitto-turni-rsa');
  const protection = renderLayerPanel(protectedFixture, ORGANIZATION_LAYER_DEFINITIONS[1], modules);
  assert.match(protection, /Email is inherently attributed/);
  assert.match(protection, /D\.lgs\. 24\/2023.*internal whistleblowing channel.*ANAC/);
  const source = renderLayerPanel(protectedFixture, ORGANIZATION_LAYER_DEFINITIONS[0], modules);
  assert.match(source, /@caso-4471/);
  assert.doesNotMatch(source, /mailto:|&lt;[^<]*@|<form|<textarea/);
});

test('organization coordination route renders the workspace preview separately from live cases', { timeout: 30000 }, async (t) => {
  const port = await getAvailablePort();
  const server = await startServer({ port, dataAdapter: 'memory' });
  t.after(async () => server.stop());

  const response = await fetch(`${server.baseUrl}/organization?view=preview`);
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Coordination workspace/);
  // The route must keep saying, on the page itself, that the cases are illustrative —
  // that honesty cue matters more than any particular headline wording.
  assert.match(html, /Illustrative case data/);
  assert.match(html, /ASL Val Sereno/);
  assert.match(html, /Fundamental need/);
  assert.match(html, /Organizational mirror/);
  assert.match(html, /pressure-layer-protection/);
  assert.doesNotMatch(html, /night medication|rural follow-up|out of 100|PersonalPressure\.md/);

  const preview = `${server.baseUrl}/organization?view=preview`;
  const funds = await fetch(`${preview}&case=farmaci-alto-costo&layer=funds`, { headers: { 'X-Requested-With': 'partial' } }).then((reply) => reply.text());
  assert.match(funds, /h3 id="pressure-layer-funds"/);
  assert.match(funds, /€2,400,000 remaining annual budget/);
  assert.match(funds, /€150,000 without a resolution by the Director General/);
  assert.match(funds, /case=conflitto-turni-rsa&amp;layer=funds#pressure-focus/);
  assert.doesNotMatch(funds, /h3 id="pressure-layer-communication"/);

  const pressure = await fetch(`${preview}&case=boarding-pronto-soccorso&layer=pressure`).then((reply) => reply.text());
  assert.match(pressure, /Signals on four weekends/);
  assert.match(pressure, /\+30% against the 90-day baseline/);
  assert.match(pressure, /Saturated, with admissions blocked at bed management/);
  assert.match(pressure, /bed manager \(@l\.deangelis\)/);

  const legacy = await fetch(`${server.baseUrl}/organization?case=handover-dispute&layer=unknown`).then((reply) => reply.text());
  assert.match(legacy, /id="pressure-focus" tabindex="-1">Recurring dispute over night coverage in the RSA/);
  assert.match(legacy, /id="pressure-layer-communication"/);
  assert.match(legacy, /One care assistant covers 42 residents/);
  assert.doesNotMatch(legacy, /protected-relay@/);

  const live = await fetch(`${server.baseUrl}/organization`);
  assert.equal(live.status, 200);
  assert.doesNotMatch(await live.text(), /Illustrative case data/);
});
