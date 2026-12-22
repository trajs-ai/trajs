const punctuation: ReadonlyMap<string, string> = new Map([
  ["\u2010", "-"],
  ["\u2011", "-"],
  ["\u2012", "-"],
  ["\u2013", "-"],
  ["\u2014", "-"],
  ["\u2015", "-"],
  ["\u2212", "-"],
  ["\u2018", "'"],
  ["\u2019", "'"],
  ["\u201A", "'"],
  ["\u201B", "'"],
  ["\u201C", '"'],
  ["\u201D", '"'],
  ["\u201E", '"'],
  ["\u201F", '"'],
  ["\u00A0", " "],
  ["\u2002", " "],
  ["\u2003", " "],
  ["\u2004", " "],
  ["\u2005", " "],
  ["\u2006", " "],
  ["\u2007", " "],
  ["\u2008", " "],
  ["\u2009", " "],
  ["\u200A", " "],
  ["\u202F", " "],
  ["\u205F", " "],
  ["\u3000", " "],
]);

const normalise = (line: string): string =>
  line
    .trim()
    .split("")
    .map((char) => punctuation.get(char) ?? char)
    .join("");

const matches = (
  lines: ReadonlyArray<string>,
  pattern: ReadonlyArray<string>,
  searchStart: number,
  same: (line: string, expected: string) => boolean,
): number | undefined => {
  for (let index = searchStart; index <= lines.length - pattern.length; index++)
    if (pattern.every((expected, offset) => same(lines[index + offset], expected))) return index;

  return undefined;
};

/**
 * Finds `pattern` within `lines` at or after `start`, trying exact, right-trim,
 * trim, and punctuation-normalised matches in turn. With `eof`, the search
 * starts at the position where the pattern would end the file.
 */
export const seekSequence = (
  lines: ReadonlyArray<string>,
  pattern: ReadonlyArray<string>,
  start: number,
  eof: boolean,
): number | undefined => {
  if (pattern.length === 0) return start;

  if (pattern.length > lines.length) return undefined;

  const searchStart =
    eof && lines.length >= pattern.length ? Math.max(lines.length - pattern.length, start) : start;

  return (
    matches(lines, pattern, searchStart, (line, expected) => line === expected) ??
    matches(
      lines,
      pattern,
      searchStart,
      (line, expected) => line.trimEnd() === expected.trimEnd(),
    ) ??
    matches(lines, pattern, searchStart, (line, expected) => line.trim() === expected.trim()) ??
    matches(
      lines,
      pattern,
      searchStart,
      (line, expected) => normalise(line) === normalise(expected),
    )
  );
};
