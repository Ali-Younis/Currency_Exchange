'use client';

/** Shared pager: range counter, prev/next, numbered pages, page-size selector. */
export function Pagination({
  page,
  pageSize,
  total,
  onPage,
  onPageSize,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
  onPageSize?: (n: number) => void;
}) {
  if (total <= 0) return null;
  const totalPages = Math.max(Math.ceil(total / pageSize), 1);
  const nums = Array.from({ length: totalPages }, (_, i) => i + 1)
    .filter((n) => n === 1 || n === totalPages || Math.abs(n - page) <= 2)
    .reduce<Array<number | '…'>>(
      (acc, n, i, arr) => (i > 0 && n - (arr[i - 1] as number) > 1 ? [...acc, '…', n] : [...acc, n]),
      [],
    );
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 border-t border-gray-100 text-sm text-gray-600">
      <span>
        {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} / {total}
      </span>
      <div className="flex items-center gap-1">
        <button disabled={page <= 1} onClick={() => onPage(page - 1)}
          className="px-2.5 py-1 rounded-lg border border-gray-300 disabled:opacity-40 hover:bg-gray-50">‹</button>
        {nums.map((n, i) =>
          n === '…' ? (
            <span key={`gap-${i}`} className="px-1 text-gray-400">…</span>
          ) : (
            <button key={n} onClick={() => onPage(n)}
              className={`px-2.5 py-1 rounded-lg border ${n === page ? 'bg-[#0a146e] text-white border-[#0a146e] font-semibold' : 'border-gray-300 hover:bg-gray-50'}`}>
              {n}
            </button>
          ),
        )}
        <button disabled={page >= totalPages} onClick={() => onPage(page + 1)}
          className="px-2.5 py-1 rounded-lg border border-gray-300 disabled:opacity-40 hover:bg-gray-50">›</button>
      </div>
      {onPageSize && (
        <select value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}
          className="border border-gray-300 rounded-lg px-2 py-1 text-sm">
          {[10, 15, 25, 50].map((n) => (
            <option key={n} value={n}>{n} / page</option>
          ))}
        </select>
      )}
    </div>
  );
}
