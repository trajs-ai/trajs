import type { VersionedSchema } from "@trajs/utils";
import { Data, Schema } from "effect";

import { UuidFromByte } from "#/internal/schema.ts";
import type * as SessionExtensionKit from "#/SessionExtensionKit.ts";

export const mainSessionId = 0;

const MetadataFields = {
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
};

export class SessionMetadata extends Schema.Class<
  SessionMetadata,
  { readonly brand: unique symbol }
>("SessionMetadata")({
  sessionId: Schema.Finite,
  ...MetadataFields,
}) {}

export class SessionExtensionMetadata extends Schema.Class<
  SessionExtensionMetadata,
  { readonly brand: unique symbol }
>("SessionExtensionMetadata")(MetadataFields) {}

export class SessionExtension<
  const Pkg extends string,
  const Id extends string,
  Session extends VersionedSchema.Any,
> extends Data.TaggedClass("SessionExtension") {
  readonly tag: `${Pkg}/${Id}`;
  readonly metadata: SessionExtensionMetadata;
  readonly session: Session;

  constructor({
    packageName,
    id,
    name,
    description,
    session,
  }: Readonly<{
    packageName: Pkg;
    id: Id;
    name?: string;
    description?: string;
    session: Session;
  }>) {
    super();

    this.tag = `${packageName}/${id}` as const;
    this.metadata = new SessionExtensionMetadata({ name, description });
    this.session = session;
  }
}

export type Any = SessionExtension<string, string, VersionedSchema.Any>;

export const make = <
  const Pkg extends string,
  const Id extends string,
  Session extends VersionedSchema.Any,
>(options: {
  readonly packageName: Pkg;
  readonly id: Id;
  readonly name?: string;
  readonly description?: string;
  readonly session: Session;
}): SessionExtension<Pkg, Id, Session> => new SessionExtension(options);

type ExtensionFields<Kit extends SessionExtensionKit.Any> = {
  readonly [Ext in Kit["exts"][keyof Kit["exts"]] as Ext["tag"]]: Schema.optional<Ext["session"]>;
};

type Extensions<Kit extends SessionExtensionKit.Any> = Schema.Struct.Type<ExtensionFields<Kit>>;

type ExtensionsEncoded = Readonly<Record<string, VersionedSchema.Any["Encoded"]>>;

type ExtensionDecodingServices<Kit extends SessionExtensionKit.Any> =
  Schema.Struct.DecodingServices<ExtensionFields<Kit>>;

type ExtensionEncodingServices<Kit extends SessionExtensionKit.Any> =
  Schema.Struct.EncodingServices<ExtensionFields<Kit>>;

type ExtensionSchema<Kit extends SessionExtensionKit.Any> = Schema.Codec<
  Extensions<Kit>,
  ExtensionsEncoded,
  ExtensionDecodingServices<Kit>,
  ExtensionEncodingServices<Kit>
>;

const extensionFields = <Kit extends SessionExtensionKit.Any>(kit: Kit): ExtensionFields<Kit> => {
  const fields = Object.values(kit.exts).map(
    ({ tag, session }) => [tag, Schema.optional(session)] as const,
  );

  // SAFETY: each entry uses its extension's tag and optional session schema.
  return Object.fromEntries(fields) as ExtensionFields<Kit>;
};

const extensionSchema = <Kit extends SessionExtensionKit.Any>(kit: Kit): ExtensionSchema<Kit> =>
  // SAFETY: encoding widens the extension fields to the shared encoded record.
  Schema.Struct(extensionFields(kit)) as ExtensionSchema<Kit>;

type SessionFields<Kit extends SessionExtensionKit.Any> = {
  readonly name: Schema.optional<Schema.String>;
  readonly description: Schema.optional<Schema.String>;
  readonly extensions: Schema.optional<ExtensionSchema<Kit>>;
};

const sessionFields = <Kit extends SessionExtensionKit.Any>(kit: Kit): SessionFields<Kit> => ({
  ...MetadataFields,
  extensions: Schema.optional(extensionSchema(kit)),
});

export type MainSession<Kit extends SessionExtensionKit.Any> = Readonly<{
  _tag: "main";
  id: typeof mainSessionId;
  name?: string;
  description?: string;
  extensions?: Extensions<Kit>;
}>;

export type MainSessionEncoded = Readonly<{
  _tag: "main";
  id: typeof mainSessionId;
  name?: string;
  description?: string;
  extensions?: ExtensionsEncoded;
}>;

type MainSessionSchema<Kit extends SessionExtensionKit.Any> = Schema.TaggedStruct<
  "main",
  SessionFields<Kit> & { readonly id: Schema.Literal<typeof mainSessionId> }
>;

export const MainSession = <Kit extends SessionExtensionKit.Any>(
  kit: Kit,
): MainSessionSchema<Kit> =>
  Schema.TaggedStruct("main", {
    id: Schema.Literal(mainSessionId),
    ...sessionFields(kit),
  }).annotate({ identifier: "MainSession" }) satisfies Schema.Codec<
    MainSession<Kit>,
    MainSessionEncoded,
    ExtensionDecodingServices<Kit>,
    ExtensionEncodingServices<Kit>
  >;

export type SubSession<Kit extends SessionExtensionKit.Any> = Readonly<{
  _tag: "sub";
  id: number;
  fork: string;
  name?: string;
  description?: string;
  extensions?: Extensions<Kit>;
}>;

export type SubSessionEncoded = Readonly<{
  _tag: "sub";
  id: number;
  fork: Uint8Array;
  name?: string;
  description?: string;
  extensions?: ExtensionsEncoded;
}>;

type SubSessionSchema<Kit extends SessionExtensionKit.Any> = Schema.TaggedStruct<
  "sub",
  SessionFields<Kit> & {
    readonly id: Schema.Finite;
    readonly fork: typeof UuidFromByte;
  }
>;

export const SubSession = <Kit extends SessionExtensionKit.Any>(kit: Kit): SubSessionSchema<Kit> =>
  Schema.TaggedStruct("sub", {
    id: Schema.Finite,
    fork: UuidFromByte,
    ...sessionFields(kit),
  }).annotate({ identifier: "SubSession" }) satisfies Schema.Codec<
    SubSession<Kit>,
    SubSessionEncoded,
    ExtensionDecodingServices<Kit>,
    ExtensionEncodingServices<Kit>
  >;

export type ResumeSession<Kit extends SessionExtensionKit.Any> = Readonly<{
  _tag: "resume";
  id: number;
  name?: string;
  description?: string;
  extensions?: Extensions<Kit>;
}>;

export type ResumeSessionEncoded = Readonly<{
  _tag: "resume";
  id: number;
  name?: string;
  description?: string;
  extensions?: ExtensionsEncoded;
}>;

type ResumeSessionSchema<Kit extends SessionExtensionKit.Any> = Schema.TaggedStruct<
  "resume",
  SessionFields<Kit> & { readonly id: Schema.Finite }
>;

export const ResumeSession = <Kit extends SessionExtensionKit.Any>(
  kit: Kit,
): ResumeSessionSchema<Kit> =>
  Schema.TaggedStruct("resume", {
    id: Schema.Finite,
    ...sessionFields(kit),
  }).annotate({ identifier: "ResumeSession" }) satisfies Schema.Codec<
    ResumeSession<Kit>,
    ResumeSessionEncoded,
    ExtensionDecodingServices<Kit>,
    ExtensionEncodingServices<Kit>
  >;

export type Session<Kit extends SessionExtensionKit.Any> =
  | MainSession<Kit>
  | SubSession<Kit>
  | ResumeSession<Kit>;

export type SessionEncoded = MainSessionEncoded | SubSessionEncoded | ResumeSessionEncoded;

type SessionSchema<Kit extends SessionExtensionKit.Any> = Schema.Union<
  readonly [MainSessionSchema<Kit>, SubSessionSchema<Kit>, ResumeSessionSchema<Kit>]
>;

export const Session = <Kit extends SessionExtensionKit.Any>(kit: Kit): SessionSchema<Kit> =>
  Schema.Union([MainSession(kit), SubSession(kit), ResumeSession(kit)]).annotate({
    identifier: "Session",
  }) satisfies Schema.Codec<
    Session<Kit>,
    SessionEncoded,
    ExtensionDecodingServices<Kit>,
    ExtensionEncodingServices<Kit>
  >;
