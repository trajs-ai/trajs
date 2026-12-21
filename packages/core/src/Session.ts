import { Schema } from "effect";

import { UuidFromByte } from "#/internal/schema.ts";
import * as SessionExtensionKit from "#/SessionExtensionKit.ts";

export const mainSessionId = 0;

type Mode = "Type" | "Encoded";

type ExtensionsOf<Kit extends SessionExtensionKit.Any, M extends Mode> = {
  readonly [Ext in Kit["exts"][number] as Ext["tag"]]?: M extends "Type"
    ? Schema.Schema.Type<Ext["session"]>
    : Schema.Codec.Encoded<Ext["session"]>;
};

type WithExtensions<
  Session_,
  Kit extends SessionExtensionKit.Any,
  M extends Mode,
> = Session_ extends unknown
  ? Session_ & {
      readonly extensions?: ExtensionsOf<Kit, M>;
    }
  : never;

type ExtensionServices<
  Kit extends SessionExtensionKit.Any,
  Services extends "DecodingServices" | "EncodingServices",
> = {
  [Ext in Kit["exts"][number] as Ext["tag"]]: Ext["session"][Services];
}[Kit["exts"][number]["tag"]];

const SessionFields = {
  name: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
};

const MainSessionBase = Schema.TaggedStruct("main", {
  id: Schema.Literal(mainSessionId),
  ...SessionFields,
});

const SubSessionBase = Schema.TaggedStruct("sub", {
  id: Schema.Finite,
  fork: UuidFromByte,
  ...SessionFields,
});

const extensionSchemas = (kit: SessionExtensionKit.Any) => {
  const fields: Record<string, Schema.Top> = {};

  for (const extension of kit.exts) {
    fields[extension.tag] = Schema.optional(extension.session);
  }

  return Schema.Struct(fields);
};

const withExtensions = <Schema_ extends Schema.Struct<Schema.Struct.Fields>>(
  schema: Schema_,
  extensions: Schema.Top,
) => schema.pipe(Schema.fieldsAssign({ extensions: Schema.optional(extensions) }));

export const MainSession = <Extkit extends SessionExtensionKit.Any = SessionExtensionKit.Empty>(
  extensions?: Extkit,
) => {
  const kit = extensions ?? SessionExtensionKit.empty;
  const schema: Schema.Top = withExtensions(MainSessionBase, extensionSchemas(kit));

  // SAFETY: the session schema is built with the extension fields keyed by the kit's extensions.
  return schema as Schema.Codec<
    WithExtensions<Schema.Schema.Type<typeof MainSessionBase>, Extkit, "Type">,
    WithExtensions<Schema.Codec.Encoded<typeof MainSessionBase>, Extkit, "Encoded">,
    ExtensionServices<Extkit, "DecodingServices">,
    ExtensionServices<Extkit, "EncodingServices">
  >;
};

export type MainSession<Extkit extends SessionExtensionKit.Any = SessionExtensionKit.Empty> =
  Schema.Schema.Type<ReturnType<typeof MainSession<Extkit>>>;

export type MainSessionEncoded<Extkit extends SessionExtensionKit.Any = SessionExtensionKit.Empty> =
  Schema.Codec.Encoded<ReturnType<typeof MainSession<Extkit>>>;

export const SubSession = <Extkit extends SessionExtensionKit.Any = SessionExtensionKit.Empty>(
  extensions?: Extkit,
) => {
  const kit = extensions ?? SessionExtensionKit.empty;
  const schema: Schema.Top = withExtensions(SubSessionBase, extensionSchemas(kit));

  // SAFETY: the session schema is built with the extension fields keyed by the kit's extensions.
  return schema as Schema.Codec<
    WithExtensions<Schema.Schema.Type<typeof SubSessionBase>, Extkit, "Type">,
    WithExtensions<Schema.Codec.Encoded<typeof SubSessionBase>, Extkit, "Encoded">,
    ExtensionServices<Extkit, "DecodingServices">,
    ExtensionServices<Extkit, "EncodingServices">
  >;
};

export type SubSession<Extkit extends SessionExtensionKit.Any = SessionExtensionKit.Empty> =
  Schema.Schema.Type<ReturnType<typeof SubSession<Extkit>>>;

export type SubSessionEncoded<Extkit extends SessionExtensionKit.Any = SessionExtensionKit.Empty> =
  Schema.Codec.Encoded<ReturnType<typeof SubSession<Extkit>>>;

export const ResumeSession = Schema.TaggedStruct("resume", {
  id: Schema.Finite,
});

export type ResumeSession = Schema.Schema.Type<typeof ResumeSession>;

export type ResumeSessionEncoded = Schema.Codec.Encoded<typeof ResumeSession>;
