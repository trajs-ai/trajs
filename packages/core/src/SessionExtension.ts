import { VersionedSchema } from "@trajs/utils";
import { Data, Schema } from "effect";

import { UuidFromByte } from "#/internal/schema.ts";
import * as SessionExtensionKit from "#/SessionExtensionKit.ts";

export const mainSessionId = 0;

type ExtensionFields<Kit extends SessionExtensionKit.Any> = {
  readonly [Ext in Kit["exts"][keyof Kit["exts"]] as Ext["tag"]]: Schema.optional<Ext["session"]>;
};

const extensionFields = <Kit extends SessionExtensionKit.Any>(kit: Kit): ExtensionFields<Kit> => {
  const fields = Object.fromEntries(
    Object.values(kit.exts).map(({ tag, session }) => [tag, Schema.optional(session)]),
  );

  // SAFETY: each entry uses its extension's tag and optional session schema.
  return fields as ExtensionFields<Kit>;
};

const sessionFields = <Kit extends SessionExtensionKit.Any>(kit: Kit) => {
  const extensions = Schema.Struct(extensionFields(kit));

  return {
    name: Schema.optional(Schema.String),
    description: Schema.optional(Schema.String),
    extensions: Schema.optional(extensions),
  };
};

export const MainSession = <Kit extends SessionExtensionKit.Any>(kit: Kit) => {
  return Schema.TaggedStruct("main", {
    id: Schema.Literal(mainSessionId),
    ...sessionFields(kit),
  });
};

export type MainSession<Kit extends SessionExtensionKit.Any> = Schema.Schema.Type<
  ReturnType<typeof MainSession<Kit>>
>;

export type MainSessionEncoded<Kit extends SessionExtensionKit.Any> = Schema.Codec.Encoded<
  ReturnType<typeof MainSession<Kit>>
>;

export const SubSession = <Kit extends SessionExtensionKit.Any>(kit: Kit) => {
  return Schema.TaggedStruct("sub", {
    id: Schema.Finite,
    fork: UuidFromByte,
    ...sessionFields(kit),
  });
};

export type SubSession<Kit extends SessionExtensionKit.Any> = Schema.Schema.Type<
  ReturnType<typeof SubSession<Kit>>
>;

export type SubSessionEncoded<Kit extends SessionExtensionKit.Any> = Schema.Codec.Encoded<
  ReturnType<typeof SubSession<Kit>>
>;

export const ResumeSession = <Kit extends SessionExtensionKit.Any>(kit: Kit) => {
  return Schema.TaggedStruct("resume", {
    id: Schema.Finite,
    ...sessionFields(kit),
  });
};

export type ResumeSession<Kit extends SessionExtensionKit.Any> = Schema.Schema.Type<
  ReturnType<typeof ResumeSession<Kit>>
>;

export type ResumeSessionEncoded<Kit extends SessionExtensionKit.Any> = Schema.Codec.Encoded<
  ReturnType<typeof ResumeSession<Kit>>
>;

export class SessionMetadata extends Schema.Class<
  SessionMetadata,
  { readonly brand: unique symbol }
>("SessionMetadata")({
  sessionId: Schema.Finite,
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
}) {}

export class SessionExtensionMetadata extends Schema.Class<
  SessionExtensionMetadata,
  { readonly brand: unique symbol }
>("SessionExtensionMetadata")({
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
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
