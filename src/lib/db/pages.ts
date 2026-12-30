/**
 * Reading a whole table through PostgREST.
 *
 * Supabase caps a response at 1,000 rows by default, and it does it quietly:
 * no error, no flag, just the first page. `loadLedger` asks for every row of
 * every table and computes the farm's figures from what comes back, so once a
 * table passes a thousand rows the app starts reporting that the farm spent
 * less than it did. At roughly 700 expenses a year, each one splitting into
 * several allocation rows, this farm reaches that line inside two years.
 *
 * So every table that grows with the farm's work is read a page at a time,
 * in a fixed order, until a short page says there is no more. A deterministic
 * order is not optional: PostgREST applies the range to whatever order the
 * planner felt like, so paging an unordered table can return one row twice
 * and miss another.
 */

const PAGE = 1000;

export type Page<T> = { data: T[] | null; error: unknown };

/**
 * Runs `fetchPage` from row 0 upward and returns every row as one result, in
 * the same shape a single query would have returned, so the caller's error
 * handling does not change. The first error stops it and is handed back.
 */
export async function readAll<T>(
  fetchPage: (from: number, to: number) => PromiseLike<Page<T>>,
  pageSize: number = PAGE,
): Promise<Page<T>> {
  const all: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const page = await fetchPage(from, from + pageSize - 1);
    if (page.error) return { data: null, error: page.error };
    const rows = page.data ?? [];
    all.push(...rows);
    // A page that is not full is the last one. A table whose size is an exact
    // multiple of the page costs one more request that returns nothing.
    if (rows.length < pageSize) return { data: all, error: null };
  }
}
