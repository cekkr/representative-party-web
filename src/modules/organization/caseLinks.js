import { parsePage } from '../../shared/utils/pagination.js';
import { sanitizeText } from '../../shared/utils/text.js';

export const CASE_QUEUE_FILTERS = {
  awaiting: 'Awaiting acknowledgement',
  overdue: 'Overdue for acknowledgement',
  acknowledged: 'Acknowledged',
};

export function readCaseBrowse(params) {
  const status = params.get('status');
  return {
    q: sanitizeText(params.get('q'), 120),
    status: Object.hasOwn(CASE_QUEUE_FILTERS, status) ? status : '',
    page: parsePage(params.get('page')),
  };
}

export function caseHref(caseId = '', { q, status, page } = {}) {
  const params = new URLSearchParams();
  if (caseId) params.set('case', caseId);
  if (q) params.set('q', q);
  if (status) params.set('status', status);
  if (page > 1) params.set('page', page);
  return params.size ? `/organization?${params}` : '/organization';
}
