import { type Pipeable, Schema } from "effect";

export const Snapshot = Schema.String.pipe(Schema.brand("Snapshot"));

export type Snapshot = typeof Snapshot.Type;

export const Capability = Schema.Literals([
  "snapshot.filesystem",
  "snapshot.memory",
  "snapshot.name",
  "snapshot.source.keepAlive",
]);

export type Capability = typeof Capability.Type;

class CaptureClass extends Schema.Class<CaptureClass, Pipeable.Pipeable>("SnapshotCapture")({
  filesystem: Schema.Literal(true),
  memory: Schema.optionalKey(Schema.Literal(true)),
  name: Schema.optionalKey(Schema.NonEmptyString),
  source: Schema.optionalKey(Schema.Literals(["keepAlive", "allowTermination"])),
}) {}

declare const Requirements: unique symbol;

export type Capture<C extends Capability = Capability> = CaptureClass & {
  readonly [Requirements]?: C;
};

export const Capture = CaptureClass;

type Options = Pick<CaptureClass, "name" | "source">;

type Filesystem = Pick<CaptureClass, "filesystem">;

type Memory = Required<Pick<CaptureClass, "memory">>;

type Contents = [Filesystem] | [Filesystem, Memory] | [Memory, Filesystem];

type OptionNeeds<O extends Options> =
  | (Extract<O["name"], string> extends never ? never : "snapshot.name")
  | (Extract<O["source"], "keepAlive"> extends never ? never : "snapshot.source.keepAlive");

type Needs<A> =
  | "snapshot.filesystem"
  | (A extends Memory ? "snapshot.memory" : never)
  | (A extends Options ? OptionNeeds<A> : never);

export const filesystem = (): Filesystem => ({ filesystem: true });

export const memory = (): Memory => ({ memory: true });

const decode = Schema.decodeUnknownSync(Capture);

export const make = <const A extends Contents | [Options, ...Contents]>(
  ...args: A
): Capture<Needs<A[number]>> => decode(Object.assign({}, ...args));

export const requirements = (self: Capture): ReadonlyArray<Capability> => {
  const required: Array<Capability> = ["snapshot.filesystem"];

  if (self.memory) required.push("snapshot.memory");

  if (self.name !== undefined) required.push("snapshot.name");

  if (self.source === "keepAlive") required.push("snapshot.source.keepAlive");

  return required;
};

export const Profile = Schema.Struct({
  kind: Schema.Literals(["filesystem", "memory"]),
  name: Schema.optionalKey(Schema.Literals(["optional", "required"])),
  impact: Schema.optionalKey(Schema.Literals(["none", "pause", "terminate"])),
}).annotate({ identifier: "SnapshotProfile" });

export type Profile = typeof Profile.Type;

export const supports =
  (profile: Profile) =>
  (self: Capture): boolean => {
    if (self.memory && profile.kind !== "memory") return false;

    if (profile.name === "required" && self.name === undefined) return false;

    if (profile.name === undefined && self.name !== undefined) return false;

    if (self.source === "keepAlive") return profile.impact === "none" || profile.impact === "pause";

    return profile.impact !== "terminate" || self.source === "allowTermination";
  };
