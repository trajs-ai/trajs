import { Equal, Hash } from "effect";
import type { Prompt } from "effect/ai";

export interface Gap {
  readonly start: number;
  readonly deleted: number;
  readonly inserted: number;
}

class MessageInterner {
  readonly #buckets = new Map<
    number,
    Array<{ readonly id: number; readonly message: Prompt.Message }>
  >();
  #nextId = 0;

  get size(): number {
    return this.#nextId;
  }

  intern(message: Prompt.Message): number {
    const hash = Hash.hash(message);
    let bucket = this.#buckets.get(hash);

    if (bucket !== undefined) {
      for (const entry of bucket) {
        if (Equal.equals(entry.message, message)) {
          return entry.id;
        }
      }
    } else {
      bucket = [];
      this.#buckets.set(hash, bucket);
    }

    const id = this.#nextId++;
    bucket.push({ id, message });

    return id;
  }
}

const findMiddleSnake = (
  a: ReadonlyArray<number>,
  aStart: number,
  aEnd: number,
  b: ReadonlyArray<number>,
  bStart: number,
  bEnd: number,
): readonly [number, number] => {
  const n = aEnd - aStart;
  const m = bEnd - bStart;
  const maxD = Math.ceil((n + m) / 2);

  // Diagonals are `k = x - y`. The extra slots keep `k - 1` and `k + 1`
  // in bounds for the extreme diagonals.
  const offset = maxD + 1;
  const size = 2 * maxD + 3;
  const forward = new Int32Array(size).fill(-1);
  const backward = new Int32Array(size).fill(-1);
  forward[offset + 1] = 0;
  backward[offset + 1] = 0;

  const delta = n - m;
  const overlapsOnForward = (delta & 1) !== 0;

  let forwardStart = 0;
  let forwardEnd = 0;
  let backwardStart = 0;
  let backwardEnd = 0;

  for (let d = 0; d < maxD; d++) {
    for (let k = -d + forwardStart; k <= d - forwardEnd; k += 2) {
      const slot = offset + k;
      let x: number;

      if (k === -d || (k !== d && forward[slot - 1]! < forward[slot + 1]!)) {
        x = forward[slot + 1]!;
      } else {
        x = forward[slot - 1]! + 1;
      }

      let y = x - k;

      while (x < n && y < m && a[aStart + x] === b[bStart + y]) {
        x++;
        y++;
      }

      forward[slot] = x;

      if (x > n) {
        forwardEnd += 2;
      } else if (y > m) {
        forwardStart += 2;
      } else if (overlapsOnForward) {
        const other = offset + delta - k;

        if (other >= 0 && other < size && backward[other] !== -1) {
          const mirrored = n - backward[other]!;

          if (x >= mirrored) {
            return [aStart + x, bStart + y];
          }
        }
      }
    }

    for (let k = -d + backwardStart; k <= d - backwardEnd; k += 2) {
      const slot = offset + k;
      let x: number;

      if (k === -d || (k !== d && backward[slot - 1]! < backward[slot + 1]!)) {
        x = backward[slot + 1]!;
      } else {
        x = backward[slot - 1]! + 1;
      }

      let y = x - k;

      while (x < n && y < m && a[aEnd - x - 1] === b[bEnd - y - 1]) {
        x++;
        y++;
      }

      backward[slot] = x;

      if (x > n) {
        backwardEnd += 2;
      } else if (y > m) {
        backwardStart += 2;
      } else if (!overlapsOnForward) {
        const other = offset + delta - k;

        if (other >= 0 && other < size && forward[other] !== -1) {
          const xForward = forward[other]!;
          const yForward = offset + xForward - other;
          const mirrored = n - x;

          if (xForward >= mirrored) {
            return [aStart + xForward, bStart + yForward];
          }
        }
      }
    }
  }

  return [aEnd, bEnd];
};

const visitMatches = (
  a: ReadonlyArray<number>,
  aStart: number,
  aEnd: number,
  b: ReadonlyArray<number>,
  bStart: number,
  bEnd: number,
  onMatch: (sourceStart: number, targetStart: number, length: number) => void,
): void => {
  let prefix = 0;

  while (
    aStart + prefix < aEnd &&
    bStart + prefix < bEnd &&
    a[aStart + prefix] === b[bStart + prefix]
  ) {
    prefix++;
  }

  if (prefix > 0) {
    onMatch(aStart, bStart, prefix);
    aStart += prefix;
    bStart += prefix;
  }

  let suffix = 0;

  while (
    aEnd - suffix > aStart &&
    bEnd - suffix > bStart &&
    a[aEnd - suffix - 1] === b[bEnd - suffix - 1]
  ) {
    suffix++;
  }

  aEnd -= suffix;
  bEnd -= suffix;

  if (aStart < aEnd && bStart < bEnd) {
    const [aMiddle, bMiddle] = findMiddleSnake(a, aStart, aEnd, b, bStart, bEnd);

    const atStart = aMiddle === aStart && bMiddle === bStart;
    const atEnd = aMiddle === aEnd && bMiddle === bEnd;

    if (!atStart && !atEnd) {
      visitMatches(a, aStart, aMiddle, b, bStart, bMiddle, onMatch);
      visitMatches(a, aMiddle, aEnd, b, bMiddle, bEnd, onMatch);
    }
  }

  if (suffix > 0) {
    onMatch(aEnd, bEnd, suffix);
  }
};

export const diff = (
  { content: sourceContent }: Prompt.Prompt,
  { content: targetContent }: Prompt.Prompt,
): ReadonlyArray<Gap> => {
  const gaps: Array<Gap> = [];

  if (sourceContent === targetContent) return gaps;

  // Trim equal ends before hashing. This keeps the append-only case linear and
  // avoids paying for hashes of messages that are common to both prompts.
  let prefix = 0;
  const shortest = Math.min(sourceContent.length, targetContent.length);

  while (prefix < shortest && Equal.equals(sourceContent[prefix], targetContent[prefix]!)) {
    prefix++;
  }

  let sourceEnd = sourceContent.length;
  let targetEnd = targetContent.length;

  while (
    sourceEnd > prefix &&
    targetEnd > prefix &&
    Equal.equals(sourceContent[sourceEnd - 1], targetContent[targetEnd - 1]!)
  ) {
    sourceEnd--;
    targetEnd--;
  }

  const deleted = sourceEnd - prefix;
  const inserted = targetEnd - prefix;

  if (deleted === 0 || inserted === 0) {
    gaps.push({ start: prefix, deleted, inserted });

    return gaps;
  }

  const interner = new MessageInterner();
  const sourceIds: Array<number> = [];

  for (let index = prefix; index < sourceEnd; index++) {
    sourceIds.push(interner.intern(sourceContent[index]!));
  }

  const targetIds: Array<number> = [];
  // IDs below this boundary were assigned to messages present in the source.
  const sourceIdCount = interner.size;
  let hasCommonMessage = false;

  for (let index = prefix; index < targetEnd; index++) {
    const id = interner.intern(targetContent[index]!);

    if (id < sourceIdCount) hasCommonMessage = true;
    targetIds.push(id);
  }

  let sourceCursor = 0;
  let targetCursor = 0;

  if (hasCommonMessage) {
    visitMatches(
      sourceIds,
      0,
      deleted,
      targetIds,
      0,
      inserted,
      (sourceStart, targetStart, length) => {
        gaps.push({
          start: prefix + targetCursor,
          deleted: sourceStart - sourceCursor,
          inserted: targetStart - targetCursor,
        });
        sourceCursor = sourceStart + length;
        targetCursor = targetStart + length;
      },
    );
  }

  gaps.push({
    start: prefix + targetCursor,
    deleted: deleted - sourceCursor,
    inserted: inserted - targetCursor,
  });

  return gaps;
};
