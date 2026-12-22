type LineEnding = "\n" | "\r\n" | "\r";

type SourceLine = {
  text: string;
  ending: LineEnding | undefined;
};

export type Replacement = readonly [
  start: number,
  oldLength: number,
  newLines: ReadonlyArray<string>,
];

const endingAt = (contents: string, cursor: number): readonly [LineEnding, number] | undefined => {
  const char = contents[cursor];

  if (char === "\r") return contents[cursor + 1] === "\n" ? ["\r\n", 2] : ["\r", 1];

  return char === "\n" ? ["\n", 1] : undefined;
};

export class SourceFile {
  private lines: Array<SourceLine>;

  private readonly preferredEnding: LineEnding;

  private constructor(lines: Array<SourceLine>, preferredEnding: LineEnding) {
    this.lines = lines;
    this.preferredEnding = preferredEnding;
  }

  static parse(contents: string): SourceFile {
    const lines: Array<SourceLine> = [];
    let preferredEnding: LineEnding | undefined;
    let lineStart = 0;
    let cursor = 0;

    while (cursor < contents.length) {
      const found = endingAt(contents, cursor);

      if (found === undefined) {
        cursor++;
        continue;
      }

      const [ending, length] = found;

      preferredEnding ??= ending;
      lines.push({
        text: contents.slice(lineStart, cursor),
        ending,
      });
      cursor += length;
      lineStart = cursor;
    }

    if (lineStart < contents.length)
      lines.push({ text: contents.slice(lineStart), ending: undefined });

    return new SourceFile(lines, preferredEnding ?? "\n");
  }

  lineTexts(): Array<string> {
    return this.lines.map((line) => line.text);
  }

  applyReplacements(replacements: ReadonlyArray<Replacement>): void {
    const source = this.lines;
    const newLines: Array<SourceLine> = [];
    let sourceIndex = 0;

    for (const [start, oldLength, segment] of replacements) {
      for (let index = sourceIndex; index < start; index++) newLines.push(source[index]);

      for (const text of segment) newLines.push({ text, ending: this.preferredEnding });

      sourceIndex = start + oldLength;
    }

    for (let index = sourceIndex; index < source.length; index++) newLines.push(source[index]);

    // Updates have historically added a trailing newline, which also gives an
    // unterminated last line an ending if an insertion moved it inward.
    this.lines = newLines.map((line) => ({
      text: line.text,
      ending: line.ending ?? this.preferredEnding,
    }));
  }

  intoContents(): string {
    return this.lines.map((line) => line.text + (line.ending ?? "")).join("");
  }
}
