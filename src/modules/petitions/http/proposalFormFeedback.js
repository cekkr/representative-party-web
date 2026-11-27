import { renderFormErrors } from '../../../interfaces/http/views/formFeedback.js';
import { escapeHtml } from '../../../shared/utils/text.js';

export function proposalFormValue(formError, field, fallback = '') {
  const value = formError?.body[field];
  return escapeHtml(typeof value === 'string' ? value : fallback);
}

export function renderProposalFormErrors(formError, id, title) {
  return formError ? renderFormErrors(Object.values(formError.fields), { id: `${id}-errors`, title }) : '';
}

export function proposalFormAttributes(formError, id, field) {
  if (!formError?.fields[field]) return '';
  const focus = Object.keys(formError.fields)[0] === field ? ' autofocus' : '';
  return ` aria-invalid="true" aria-describedby="${id}-errors"${focus}`;
}
