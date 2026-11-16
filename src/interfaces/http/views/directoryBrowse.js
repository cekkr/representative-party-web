import { parsePage } from '../../../shared/utils/pagination.js';
import { sanitizeText } from '../../../shared/utils/text.js';

export function readDirectoryBrowse(params, pageKey = 'page') {
  return {
    query: sanitizeText(params.get('q'), 64),
    page: parsePage(params.get(pageKey)),
  };
}

export function withDirectoryBrowse(href, browse = {}, pageKey = 'directoryPage') {
  if (!browse.query && !(browse.page > 1)) return href;
  const url = new URL(href, 'http://local');
  if (browse.query) url.searchParams.set('q', browse.query);
  if (browse.page > 1) url.searchParams.set(pageKey, String(browse.page));
  return url.pathname + url.search + url.hash;
}
