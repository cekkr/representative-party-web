import { persistGroupPolicies } from '../../infra/persistence/storage.js';
import { stampLocalEntry } from '../federation/replication.js';
import { recordGroupChange } from './groupHistory.js';

export function getGroupPolicy(state, groupId) {
  const found = (state.groupPolicies || []).find((p) => p.groupId === groupId);
  const defaults = state?.settings?.groupPolicy || {};
  const base = found || {
    groupId,
    electionMode: defaults.electionMode || 'priority', // or 'vote'
    conflictRule: defaults.conflictRule || 'highest_priority', // or 'prompt_user'
    categoryWeighted: false,
  };
  // Internal lanes are opt-in per group and default off: a group is a delegation and
  // election structure first, and a cohort that only wants a delegate cachet should not
  // silently acquire an empty forum and ballot box. `lanesVisibility` decides whether the
  // lane is readable by non-members; "members" is what makes a lane genuinely internal.
  return {
    ...base,
    categoryWeighted: Boolean(base.categoryWeighted),
    lanes: normalizeLanes(base.lanes),
    lanesVisibility: base.lanesVisibility === 'public' ? 'public' : 'members',
    // Opt-in, parent-side: when set, this group also considers the closed elections of its
    // branches for a topic it has no election of its own on. Off by default because a parent
    // adopting a branch's choice without saying so would make the branch's vote bind people
    // who never joined it.
    adoptBranchElections: Boolean(base.adoptBranchElections),
  };
}

export function normalizeLanes(lanes) {
  return {
    discussion: Boolean(lanes?.discussion),
    petitions: Boolean(lanes?.petitions),
  };
}

export function isGroupLaneEnabled(state, groupId, lane) {
  if (!groupId) return true; // site level is always on; module toggles gate it instead
  const policy = getGroupPolicy(state, groupId);
  return Boolean(policy.lanes?.[lane]);
}

export async function setGroupPolicy(state, policy, actorHash) {
  const list = state.groupPolicies || [];
  const filtered = list.filter((p) => p.groupId !== policy.groupId);
  const previous = getGroupPolicy(state, policy.groupId);
  const next = {
    ...policy,
    categoryWeighted: Boolean(policy.categoryWeighted),
    lanes: normalizeLanes(policy.lanes),
    lanesVisibility: policy.lanesVisibility === 'public' ? 'public' : 'members',
    adoptBranchElections: Boolean(policy.adoptBranchElections),
    history: previous.history || [],
  };
  const fields = [
    [previous, next, ['electionMode', 'conflictRule', 'categoryWeighted', 'lanesVisibility', 'adoptBranchElections']],
    [previous.lanes, next.lanes, ['discussion', 'petitions']],
  ];
  const changes = fields.flatMap(([from, to, keys]) => keys
    .filter((key) => from[key] !== to[key])
    .map((key) => ({ key, before: from[key], after: to[key] })));
  if (changes.length) {
    recordGroupChange(next, { type: 'policy_changed', actorHash, changes, at: new Date().toISOString() });
  }
  filtered.push(stampLocalEntry(state, next));
  state.groupPolicies = filtered;
  await persistGroupPolicies(state);
}
