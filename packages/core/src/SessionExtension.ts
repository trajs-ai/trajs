import type { VersionedSchema } from "@trajs/utils";
import { Data, Match, Schema } from "effect";

import { UuidFromByte } from "#/internal/schema.ts";
import type * as SessionExtensionKit from "#/SessionExtensionKit.ts";

export const mainSessionId = 0;

const MetadataFields = {
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
};

export type MainSessionMeta = Readonly<{
  _tag: "main";
  id: typeof mainSessionId;
  name?: string;
  description?: string;
}>;

export type MainSessionMetaEncoded = MainSessionMeta;

export const MainSessionMeta: Schema.TaggedStruct<
  "main",
  {
    readonly id: Schema.Literal<typeof mainSessionId>;
    readonly name: Schema.optional<Schema.String>;
    readonly description: Schema.optional<Schema.String>;
  }
> = Schema.TaggedStruct("main", {
  id: Schema.Literal(mainSessionId),
  ...MetadataFields,
}) satisfies Schema.Codec<MainSessionMeta, MainSessionMetaEncoded>;

export type SubSessionMeta = Readonly<{
  _tag: "sub";
  id: number;
  fork: string;
  name?: string;
  description?: string;
}>;

export type SubSessionMetaEncoded = Readonly<{
  _tag: "sub";
  id: number;
  fork: Uint8Array;
  name?: string;
  description?: string;
}>;

export const SubSessionMeta: Schema.TaggedStruct<
  "sub",
  {
    readonly id: Schema.Finite;
    readonly fork: typeof UuidFromByte;
    readonly name: Schema.optional<Schema.String>;
    readonly description: Schema.optional<Schema.String>;
  }
> = Schema.TaggedStruct("sub", {
  id: Schema.Finite,
  fork: UuidFromByte,
  ...MetadataFields,
}) satisfies Schema.Codec<SubSessionMeta, SubSessionMetaEncoded>;

export type ResumeSessionMeta = Readonly<{
  _tag: "resume";
  id: number;
  name?: string;
  description?: string;
}>;

export type ResumeSessionMetaEncoded = ResumeSessionMeta;

export const ResumeSessionMeta: Schema.TaggedStruct<
  "resume",
  {
    readonly id: Schema.Finite;
    readonly name: Schema.optional<Schema.String>;
    readonly description: Schema.optional<Schema.String>;
  }
> = Schema.TaggedStruct("resume", {
  id: Schema.Finite,
  ...MetadataFields,
}) satisfies Schema.Codec<ResumeSessionMeta, ResumeSessionMetaEncoded>;

export type SessionMeta = MainSessionMeta | SubSessionMeta | ResumeSessionMeta;

export type SessionMetaEncoded =
  | MainSessionMetaEncoded
  | SubSessionMetaEncoded
  | ResumeSessionMetaEncoded;

export const SessionMeta = Schema.Union([
  MainSessionMeta,
  SubSessionMeta,
  ResumeSessionMeta,
]) satisfies Schema.Codec<SessionMeta, SessionMetaEncoded>;

export class SessionMetadata extends Schema.Class<
  SessionMetadata,
  { readonly brand: unique symbol }
>("SessionMetadata")({
  sessionId: Schema.Finite,
  ...MetadataFields,
}) {}

export class SessionExtensionMetadata extends Schema.TaggedClass<
  SessionExtensionMetadata,
  { readonly brand: unique symbol }
>()("SessionExtensionMetadata", {
  packageName: Schema.String,
  id: Schema.String,
  ...MetadataFields,
}) {}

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
    this.metadata = new SessionExtensionMetadata({ packageName, id, name, description });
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

export type Extensions<Kit extends SessionExtensionKit.Any> = Schema.Struct.Type<
  ExtensionFields<Kit>
>;

export type ExtensionsEncoded = Readonly<Record<string, VersionedSchema.Any["Encoded"]>>;

export type SessionDecodingServices<Kit extends SessionExtensionKit.Any> =
  Schema.Struct.DecodingServices<ExtensionFields<Kit>>;

export type SessionEncodingServices<Kit extends SessionExtensionKit.Any> =
  Schema.Struct.EncodingServices<ExtensionFields<Kit>>;

type ExtensionSchema<Kit extends SessionExtensionKit.Any> = Schema.Codec<
  Extensions<Kit>,
  ExtensionsEncoded,
  SessionDecodingServices<Kit>,
  SessionEncodingServices<Kit>
>;

const extensionFields = <Kit extends SessionExtensionKit.Any>(kit: Kit): ExtensionFields<Kit> => {
  const fields = Object.values(kit.exts).map(
    ({ tag, session }) => [tag, Schema.optional(session)] as const,
  );

  // SAFETY: each entry uses its extension's tag and optional session schema.
  return Object.fromEntries(fields) as ExtensionFields<Kit>;
};

export const Extensions = <Kit extends SessionExtensionKit.Any>(kit: Kit): ExtensionSchema<Kit> =>
  // SAFETY: encoding widens the extension fields to the shared encoded record.
  Schema.Struct(extensionFields(kit)) as ExtensionSchema<Kit>;

type NewSessionFields<Kit extends SessionExtensionKit.Any> = {
  readonly name: Schema.optional<Schema.String>;
  readonly description: Schema.optional<Schema.String>;
  readonly extensions: ExtensionSchema<Kit>;
};

const newSessionFields = <Kit extends SessionExtensionKit.Any>(
  kit: Kit,
): NewSessionFields<Kit> => ({
  ...MetadataFields,
  extensions: Extensions(kit),
});

export type MainSession<Kit extends SessionExtensionKit.Any> = Readonly<{
  _tag: "main";
  id: typeof mainSessionId;
  name?: string;
  description?: string;
  extensions: Extensions<Kit>;
}>;

export type MainSessionEncoded = Readonly<{
  _tag: "main";
  id: typeof mainSessionId;
  name?: string;
  description?: string;
  extensions: ExtensionsEncoded;
}>;

export const MainSession = <Kit extends SessionExtensionKit.Any>(
  kit: Kit,
): Schema.TaggedStruct<
  "main",
  NewSessionFields<Kit> & { readonly id: Schema.Literal<typeof mainSessionId> }
> =>
  Schema.TaggedStruct("main", {
    id: Schema.Literal(mainSessionId),
    ...newSessionFields(kit),
  }).annotate({ identifier: "MainSession" }) satisfies Schema.Codec<
    MainSession<Kit>,
    MainSessionEncoded,
    SessionDecodingServices<Kit>,
    SessionEncodingServices<Kit>
  >;

export type SubSession<Kit extends SessionExtensionKit.Any> = Readonly<{
  _tag: "sub";
  id: number;
  fork: string;
  name?: string;
  description?: string;
  extensions: Extensions<Kit>;
}>;

export type SubSessionEncoded = Readonly<{
  _tag: "sub";
  id: number;
  fork: Uint8Array;
  name?: string;
  description?: string;
  extensions: ExtensionsEncoded;
}>;

export const SubSession = <Kit extends SessionExtensionKit.Any>(
  kit: Kit,
): Schema.TaggedStruct<
  "sub",
  NewSessionFields<Kit> & {
    readonly id: Schema.Finite;
    readonly fork: typeof UuidFromByte;
  }
> =>
  Schema.TaggedStruct("sub", {
    id: Schema.Finite,
    fork: UuidFromByte,
    ...newSessionFields(kit),
  }).annotate({ identifier: "SubSession" }) satisfies Schema.Codec<
    SubSession<Kit>,
    SubSessionEncoded,
    SessionDecodingServices<Kit>,
    SessionEncodingServices<Kit>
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

export const ResumeSession = <Kit extends SessionExtensionKit.Any>(
  kit: Kit,
): Schema.TaggedStruct<
  "resume",
  {
    readonly name: Schema.optional<Schema.String>;
    readonly description: Schema.optional<Schema.String>;
    readonly extensions: Schema.optional<ExtensionSchema<Kit>>;
    readonly id: Schema.Finite;
  }
> =>
  Schema.TaggedStruct("resume", {
    id: Schema.Finite,
    ...MetadataFields,
    extensions: Schema.optional(Extensions(kit)),
  }).annotate({ identifier: "ResumeSession" }) satisfies Schema.Codec<
    ResumeSession<Kit>,
    ResumeSessionEncoded,
    SessionDecodingServices<Kit>,
    SessionEncodingServices<Kit>
  >;

export type Session<Kit extends SessionExtensionKit.Any> =
  | MainSession<Kit>
  | SubSession<Kit>
  | ResumeSession<Kit>;

export type SessionEncoded = MainSessionEncoded | SubSessionEncoded | ResumeSessionEncoded;

export const toSessionMeta = <Kit extends SessionExtensionKit.Any>(
  session: Session<Kit>,
): SessionMeta =>
  Match.valueTags(session, {
    main: ({ extensions: _extensions, ...meta }) => meta,
    sub: ({ extensions: _extensions, ...meta }) => meta,
    resume: ({ extensions: _extensions, ...meta }) => meta,
  });

export const Session = <Kit extends SessionExtensionKit.Any>(
  kit: Kit,
): Schema.Union<
  readonly [
    ReturnType<typeof MainSession<Kit>>,
    ReturnType<typeof SubSession<Kit>>,
    ReturnType<typeof ResumeSession<Kit>>,
  ]
> =>
  Schema.Union([MainSession(kit), SubSession(kit), ResumeSession(kit)]).annotate({
    identifier: "Session",
  }) satisfies Schema.Codec<
    Session<Kit>,
    SessionEncoded,
    SessionDecodingServices<Kit>,
    SessionEncodingServices<Kit>
  >;
