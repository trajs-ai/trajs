import { Data, Match, Predicate, Schema } from "effect";
import * as Prompt from "effect/ai/Prompt";

import * as internal from "./internal/event.ts";

export * from "effect/ai/Prompt";

export const PatchOp = Schema.TaggedUnion({
  add: {
    index: Schema.Natural,
    value: Prompt.Message,
  },
  remove: {
    index: Schema.Natural,
  },
  replace: {
    index: Schema.Natural,
    value: Prompt.Message,
  },
});

export type PatchOp = Schema.Schema.Type<typeof PatchOp>;

export const Patch = Schema.Array(PatchOp);

export type Patch = Schema.Schema.Type<typeof Patch>;

export type PatchEncoded = Schema.Codec.Encoded<typeof Patch>;

export class PatchError extends Data.TaggedError("PatchError")<{
  readonly message: string;
  readonly opIndex: number;
  readonly index: number;
  readonly length: number;
}> {}

export const applyPatch = (source: Prompt.Prompt, patch: Patch): Prompt.Prompt => {
  if (patch.length === 0) return source;

  const sourceContent = source.content;

  let sourceIndex = 0;
  const output: Array<Prompt.Message> = [];

  for (let opIndex = 0; opIndex < patch.length; opIndex++) {
    const op = patch[opIndex]!;
    const index = op.index;
    const length = output.length + (sourceContent.length - sourceIndex);

    if (!Number.isSafeInteger(index) || index < 0) {
      throw new PatchError({
        message: `Operation ${opIndex} has invalid index ${index}`,
        opIndex,
        index,
        length,
      });
    }

    if (index > length || (index === length && !Predicate.isTagged(op, "add"))) {
      throw new PatchError({
        message: `Operation ${opIndex} addresses index ${index} of an array of length ${length}`,
        opIndex,
        index,
        length,
      });
    }

    if (index < output.length) {
      // The target is already part of `output`, so an out-of-order operation
      // edits the emitted prefix directly. This is the only case that splices.
      Match.value(op).pipe(
        Match.tag("add", (op) => {
          output.splice(index, 0, op.value);
        }),
        Match.tag("remove", () => {
          output.splice(index, 1);
        }),
        Match.tag("replace", (op) => {
          output[index] = op.value;
        }),
        Match.exhaustive,
      );

      continue;
    }

    // The current array is `output` followed by the unread source suffix, so
    // copy the source prefix up to `index`.
    const copyCount = index - output.length;

    for (let end = sourceIndex + copyCount; sourceIndex < end; sourceIndex++) {
      output.push(sourceContent[sourceIndex]!);
    }

    Match.value(op).pipe(
      Match.tag("add", (op) => {
        output.push(op.value);
      }),
      Match.tag("remove", () => {
        sourceIndex++;
      }),
      Match.tag("replace", (op) => {
        output.push(op.value);
        sourceIndex++;
      }),
      Match.exhaustive,
    );
  }

  for (; sourceIndex < sourceContent.length; sourceIndex++) {
    output.push(sourceContent[sourceIndex]!);
  }

  return Prompt.fromMessages(output);
};

const toPatch = (target: Prompt.Prompt, gaps: ReadonlyArray<internal.Gap>): Patch => {
  const patch: Array<PatchOp> = [];

  for (const { start, deleted, inserted } of gaps) {
    const paired = Math.min(deleted, inserted);

    for (let i = 0; i < paired; i++) {
      patch.push(
        PatchOp.cases.replace.make({ index: start + i, value: target.content[start + i]! }),
      );
    }

    for (let i = paired; i < inserted; i++) {
      patch.push(PatchOp.cases.add.make({ index: start + i, value: target.content[start + i]! }));
    }

    for (let i = paired; i < deleted; i++) {
      patch.push(PatchOp.cases.remove.make({ index: start + paired }));
    }
  }

  return patch;
};

export const diff: (source: Prompt.Prompt, target: Prompt.Prompt) => Patch = (source, target) =>
  toPatch(target, internal.diff(source, target));
