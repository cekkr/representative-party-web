export function recordGroupChange(record, event) {
  record.history = [...(record.history || []), event];
}

export function findCreatorRole(group) {
  const created = Date.parse(group.createdAt || '');
  if (Number.isNaN(created)) return null;
  const hasCreatorRecord = Object.hasOwn(group, 'createdBy');
  return (group.roles || []).find((entry) => {
    const joined = Date.parse(entry.joinedAt || '');
    if (hasCreatorRecord) return entry.hash === group.createdBy && joined === created;
    // Older groups have no explicit creator. Keep the original inference.
    return entry.role === 'admin' && Math.abs(joined - created) < 2000;
  }) || null;
}
