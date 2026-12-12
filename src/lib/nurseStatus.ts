export function resolveNurseStatus(status?: string | null, fallback?: string | null, verified?: boolean): string {
  const current = status || fallback;
  if (current === 'Approved') return 'Active';
  if (current === 'Pending') return 'Pending Verification';
  return current || (verified ? 'Active' : 'Pending Verification');
}

export function isNurseApprovalBlocked(status?: string | null): boolean {
  return [
    'Pending', 'Pending Verification', 'Rejected', 'Removed', 'Deleted', 'Inactive', 'Suspended', 'Terminated'
  ].some((blocked) => blocked === status);
}

export function isNurseApproved(status?: string | null, verified?: boolean): boolean {
  return !isNurseApprovalBlocked(status) && (status === 'Active' || status === 'Approved' || Boolean(verified));
}
