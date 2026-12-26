import { ProcessEnv } from "@trajs/env";
import { Schema } from "effect";

const Reason = Schema.TaggedUnion({
  EnvirtInvalidCommand: { name: Schema.String },
  EnvirtReservedCommand: { name: Schema.String },
  EnvirtDuplicateCommand: { name: Schema.String },
  EnvirtProcessFailed: { cause: ProcessEnv.ProcessError },
});

export class EnvirtError extends Schema.TaggedError<
  EnvirtError,
  { readonly brand: unique symbol }
>()("EnvirtError", {
  reason: Reason,
}) {
  static readonly invalidCommand = (name: string) =>
    new EnvirtError({ reason: Reason.cases.EnvirtInvalidCommand.make({ name }) });

  static readonly reservedCommand = (name: string) =>
    new EnvirtError({ reason: Reason.cases.EnvirtReservedCommand.make({ name }) });

  static readonly duplicateCommand = (name: string) =>
    new EnvirtError({ reason: Reason.cases.EnvirtDuplicateCommand.make({ name }) });

  static readonly processFailed = (cause: ProcessEnv.ProcessError) =>
    new EnvirtError({ reason: Reason.cases.EnvirtProcessFailed.make({ cause }) });

  override get message(): string {
    return Reason.match(this.reason, {
      EnvirtInvalidCommand: ({ name }) =>
        name ? `Invalid command name '${name}'` : "Empty command name",
      EnvirtReservedCommand: ({ name }) => `Reserved command name '${name}'`,
      EnvirtDuplicateCommand: ({ name }) => `Duplicate command '${name}'`,
      EnvirtProcessFailed: ({ cause }) => cause.message,
    });
  }
}
