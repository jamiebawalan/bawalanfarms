import { describe, expect, it, vi } from "vitest";
import { readAll } from "./pages";

const table = (n: number) => Array.from({ length: n }, (_, i) => ({ i }));

const server = (rows: { i: number }[]) =>
  vi.fn(async (from: number, to: number) => ({
    data: rows.slice(from, to + 1),
    error: null,
  }));

describe("reading a whole table past Supabase's 1,000-row cap", () => {
  /*
   * The cap is silent: a table of 1,500 rows answers with 1,000 and no error.
   * Every cost figure in the app is computed from these rows, so a quiet
   * truncation reads as a farm that spent less than it did.
   */
  it("keeps asking until a short page says there is no more", async () => {
    const fetchPage = server(table(2_500));
    const result = await readAll(fetchPage, 1_000);
    expect(result.error).toBeNull();
    expect(result.data).toHaveLength(2_500);
    expect(result.data?.[2_499]).toEqual({ i: 2_499 });
    expect(fetchPage).toHaveBeenCalledTimes(3);
  });

  it("asks once for a table that does not fill a page", async () => {
    const fetchPage = server(table(12));
    expect((await readAll(fetchPage, 1_000)).data).toHaveLength(12);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it("asks once more when the table is exactly one page", async () => {
    const fetchPage = server(table(1_000));
    const result = await readAll(fetchPage, 1_000);
    expect(result.data).toHaveLength(1_000);
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it("reads an empty table as no rows, not as an error", async () => {
    expect(await readAll(server(table(0)), 1_000)).toEqual({ data: [], error: null });
  });

  /*
   * A permissions error that came back as an empty list would be a farm
   * quietly reporting that it had spent nothing. It must still throw upstream,
   * so the error is handed back untouched and no rows are returned with it.
   */
  it("hands back the first error and stops", async () => {
    const fetchPage = vi.fn(async (from: number) =>
      from === 0
        ? { data: table(1_000), error: null }
        : { data: null, error: { code: "42501", message: "permission denied" } },
    );
    const result = await readAll(fetchPage, 1_000);
    expect(result.data).toBeNull();
    expect(result.error).toEqual({ code: "42501", message: "permission denied" });
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });
});
