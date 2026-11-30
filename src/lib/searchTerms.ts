/**
 * Splits a feed search into words that are safe inside a PostgREST `or=(...)`
 * filter (Trello #129). Commas, parentheses, quotes, backslashes and the
 * wildcards `*` / `%` are PostgREST or LIKE syntax, so they are dropped rather
 * than escaped. Every word must match (AND); a word matches if any of the
 * searched columns contains it (OR).
 */
export const SEARCH_MIN_LENGTH = 2;
const MAX_TERMS = 5;
const MAX_TERM_LENGTH = 40;

export function searchTerms(raw: string): string[] {
  return raw
    .replace(/[,()*%\\"'`]/g, " ")
    .split(/\s+/)
    .map((w) => w.trim().slice(0, MAX_TERM_LENGTH))
    .filter((w) => w.length > 0)
    .slice(0, MAX_TERMS);
}

export function isSearchActive(raw: string): boolean {
  return searchTerms(raw).join(" ").length >= SEARCH_MIN_LENGTH;
}

/** One `or` filter per word: `title.ilike.*cykel*,description.ilike.*cykel*`. */
export function orFiltersFor(terms: string[], columns: string[]): string[] {
  return terms.map((term) => columns.map((c) => `${c}.ilike.*${term}*`).join(","));
}
