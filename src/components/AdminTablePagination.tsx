import { useMemo, useState } from 'react';

const PAGE_SIZE = 25;

export function useAdminTablePage<T>(results: T[], filterKey = '') {
  const [selection, setSelection] = useState({ filterKey, page: 0 });
  const total = results.length;
  const lastPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
  const page = selection.filterKey === filterKey ? Math.min(selection.page, lastPage) : 0;
  const offset = page * PAGE_SIZE;
  const rows = useMemo(() => results.slice(offset, offset + PAGE_SIZE), [results, offset]);
  return { rows, total, page, lastPage, offset, moveTo: (next: number) => setSelection({ filterKey, page: next }) };
}

interface AdminTablePaginationProps {
  label: string;
  total: number;
  page: number;
  lastPage: number;
  offset: number;
  moveTo: (page: number) => void;
}

export function AdminTablePagination({ label, total, page, lastPage, offset, moveTo }: AdminTablePaginationProps) {
  if (lastPage === 0) return null;
  return (
    <nav aria-label={`${label} pages`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.65rem', padding: '0.65rem 1rem', borderBottom: '1px solid var(--neutral-200)' }}>
      <span aria-live="polite" style={{ fontSize: '0.82rem', color: 'var(--neutral-600)' }}>
        Showing {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} of {total}
      </span>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
        <button type="button" className="btn btn-outline btn-sm" disabled={page === 0} onClick={() => moveTo(page - 1)}>Previous</button>
        <button type="button" className="btn btn-outline btn-sm" disabled={page === lastPage} onClick={() => moveTo(page + 1)}>Next</button>
      </div>
    </nav>
  );
}
