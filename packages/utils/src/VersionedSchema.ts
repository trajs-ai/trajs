import {
  Predicate,
  Record,
  Result,
  Schema,
  SchemaAST,
  SchemaGetter,
  SchemaParser,
  Struct,
} from "effect";

/**
 * A literal string schema for a payload's `version` field.
 *
 * @see {@link make} for starting a version history.
 * @stability stable
 * @category utility types
 */
export type AnyVersion = Schema.Literal<string> | Schema.tag<string>;

type Fields = Schema.Struct.Fields & { readonly version: AnyVersion; readonly _tag?: AnyVersion };

/**
 * A struct schema retaining a literal string `version` field.
 *
 * @see {@link VersionedSchema} for historical decoding support.
 * @stability stable
 * @category utility types
 */
export type AnyVersioned = Schema.Struct<Schema.Struct.Fields> & { readonly fields: Fields };

type Reader<Self extends AnyVersioned, Encoded, RD> = Schema.Codec<
  Self["Type"],
  Encoded,
  RD | Self["DecodingServices"],
  never
> &
  Pick<Self, "~type.make" | "~type.make.in" | "Iso">;

/**
 * A schema union with its current writable schema in `self`.
 *
 * **Details**
 *
 * Decoding accepts current payloads and configured historical versions.
 * Encoding uses the current schema.
 * Decoding requires the services used by fields and migrations.
 * The union keeps its selector on the wire even for the first version.
 *
 * @see {@link make} for starting a version history.
 * @see {@link upgrade} for adding migrations.
 * @stability stable
 * @category schemas
 */
export type VersionedSchema<Self extends AnyVersioned, Encoded = never, RD = never> = Schema.Union<
  readonly [Self, ...Array<Reader<Self, Encoded, RD>>]
> & {
  readonly self: Self;
};

/**
 * A {@link VersionedSchema} without specific fields or historical members.
 *
 * @stability stable
 * @category utility types
 */
export type Any = VersionedSchema<AnyVersioned, object, unknown>;

/**
 * A {@link VersionedSchema} accepting previous payloads and decoding them into new fields.
 *
 * @see {@link upgrade} for construction.
 * @stability stable
 * @category utility types
 */
export type Upgraded<Prev extends Any, More extends Fields, RD = never> = VersionedSchema<
  Schema.Struct<More>,
  Prev["Encoded"],
  Prev["DecodingServices"] | RD
>;

function literal(ast: SchemaAST.Objects, name: string) {
  const field = ast.propertySignatures.find((field) => field.name === name);

  if (!field) return undefined;

  const type = field.type;

  if (
    SchemaAST.isOptional(type) ||
    !SchemaAST.isLiteral(type) ||
    !Predicate.isString(type.literal)
  ) {
    throw new Error(`Expected a required string literal for ${name}`);
  }

  return type.literal;
}

function variant(ast: SchemaAST.AST) {
  if (!SchemaAST.isObjects(ast)) throw new Error("Expected a versioned struct");

  const version = literal(ast, "version");

  if (version === undefined) throw new Error("Missing version");

  return { version, tag: literal(ast, "_tag"), fields: ast.propertySignatures };
}

function union<const Members extends ReadonlyArray<Schema.Top>>(members: Members) {
  const seen = new Map<string, Set<string | undefined>>();

  function check(ast: SchemaAST.AST) {
    if (SchemaAST.isUnion(ast)) return ast.types.forEach(check);

    const { version, tag } = variant(ast);
    const tags = seen.get(version);

    if (tags === undefined) {
      seen.set(version, new Set([tag]));
    } else if (tag === undefined || tags.has(undefined)) {
      throw new Error(`Duplicate version: ${version}`);
    } else if (tags.has(tag)) {
      throw new Error(`Duplicate tag ${tag} for version ${version}`);
    } else {
      tags.add(tag);
    }
  }

  const schema = Schema.Union(members);
  check(SchemaAST.toEncoded(schema.ast));

  return schema;
}

function versioned<Self extends AnyVersioned, Encoded = never, RD = never>(
  self: Self,
  readers: ReadonlyArray<Schema.Top>,
): VersionedSchema<Self, Encoded, RD> {
  const schema = Schema.Union([self, ...readers]);

  // SAFETY: the runtime union starts with `self`, and every supplied reader decodes to `Self["Type"]`.
  const typedSchema = schema as Schema.Union<readonly [Self, ...Array<Reader<Self, Encoded, RD>>]>;

  // SAFETY: `typedSchema` contains the current schema and readers that decode to its type.
  return Object.assign(typedSchema, { self }) as VersionedSchema<Self, Encoded, RD>;
}

/**
 * Starts a version history from a struct with a literal string `version`.
 *
 * **Details**
 *
 * The supplied schema becomes `self` and the only initial union member.
 *
 * @see {@link upgrade} for accepting older versions after a schema change.
 * @stability stable
 * @category constructors
 */
export const make = <Self extends AnyVersioned>(self: Self): VersionedSchema<Self> => {
  variant(SchemaAST.toEncoded(self.ast));

  return versioned(self, []);
};

function readOnly<T, E, R>(decode: SchemaGetter.Getter<T, E, R>) {
  return { decode, encode: SchemaGetter.forbiddenEncoding };
}

/**
 * Adds a current schema and a migration from the previous version history.
 *
 * **When to use**
 *
 * Use when stored payloads must remain readable after fields change.
 *
 * **Details**
 *
 * `fields` receives the previous `self` fields and returns the new fields.
 * `decode` receives the previous decoded value and returns the new encoded value.
 * Earlier migrations remain reachable through the previous schema.
 * Encoding writes the new schema, not a historical version.
 *
 * **Gotchas**
 *
 * The migration must produce the new encoded representation, including its `version`.
 * Reusing a version literal from the history throws during construction.
 *
 * **Example** (Migrating a renamed field)
 *
 * ```ts
 * import { Effect, Schema, SchemaGetter } from "effect"
 * import { VersionedSchema } from "@trajs/utils"
 *
 * const first = Schema.Struct({ version: Schema.Literal("1"), name: Schema.String }).pipe(VersionedSchema.make)
 * const second = first.pipe(VersionedSchema.upgrade(
 *   () => ({ version: Schema.Literal("2"), label: Schema.String }),
 *   { decode: SchemaGetter.transform((previous) => ({ version: "2" as const, label: previous.name })) },
 * ))
 * const value = await Effect.runPromise(Schema.decodeUnknownEffect(second)({ version: "1", name: "run" }))
 *
 * value // => { version: "2", label: "run" }
 * ```
 *
 * @see {@link across} for a union without migration.
 * @stability stable
 * @category combinators
 */
export const upgrade =
  <Prev extends Any, More extends Fields, RD = never>(
    fields: (previous: Prev["self"]["fields"]) => More,
    change: {
      readonly decode: SchemaGetter.Getter<Schema.Struct<More>["Encoded"], Prev["Type"], RD>;
    },
  ) =>
  (previous: Prev): Upgraded<Prev, More, RD> => {
    const self = Schema.Struct(fields(previous.self.fields));
    const { version } = variant(SchemaAST.toEncoded(self.ast));

    // A failed write must not retry the current field encoders through each reader.
    const parse = SchemaGetter.transformEffect(SchemaParser.decodeEffect(self));
    const decode = change.decode.pipe(SchemaGetter.compose(parse));

    const migrate = Schema.decodeTo<
      Schema.toType<typeof self>,
      Prev["members"][number],
      RD | typeof self.DecodingServices
    >(Schema.toType(self), readOnly(decode));

    const readers = previous.members.map((member) => {
      if (variant(SchemaAST.toEncoded(member.ast)).version === version) {
        throw new Error(`Duplicate version: ${version}`);
      }

      return member.pipe(migrate);
    });

    return versioned(self, readers);
  };

/**
 * Combines the members of two schema unions without migrating between them.
 *
 * **Gotchas**
 *
 * The result has no `self` or `table` property.
 * Member order follows `a`, then `b`.
 * Construction throws if both sides declare the same version.
 *
 * @see {@link upgrade} for migrating historical values into one current schema.
 * @stability stable
 * @category combining
 */
export const across = <A extends ReadonlyArray<Schema.Top>, B extends ReadonlyArray<Schema.Top>>(
  a: Schema.Union<A>,
  b: Schema.Union<B>,
): Schema.Union<readonly [...A, ...B]> => union([...a.members, ...b.members]);

type Tagged<Tag extends string, Encoded> = Encoded extends object
  ? (Omit<Encoded, "_tag"> & { readonly _tag: Tag }) | Extract<Encoded, { readonly _tag: string }>
  : never;

type TaggedEntry<Tag extends string, Entry extends Any> = VersionedSchema<
  Schema.TaggedStruct<
    Tag,
    Omit<Entry["self"]["fields"], "_tag"> & Pick<Entry["self"]["fields"], "version">
  >,
  Tagged<Tag, Entry["Encoded"]>,
  Entry["DecodingServices"]
>;

function taggedStruct(schema: AnyVersioned, tag: string, previous: string | undefined) {
  const self = Schema.Struct({ ...schema.fields, _tag: Schema.tag(tag) });

  if (!schema.ast.checks) return self;

  // Struct checks must see the tag they were declared with.
  const check = SchemaParser.decodeUnknownResult(Schema.toType(schema));

  return self.check(
    Schema.makeFilter((value, _, options) => {
      const result = check(restoreTag(value, previous), options);

      if (Result.isFailure(result)) return result.failure;
    }),
  );
}

function restoreTag(value: { readonly _tag: string }, previous: string | undefined) {
  return previous === undefined ? Struct.omit(value, ["_tag"]) : { ...value, _tag: previous };
}

export function tagSchema<Tag extends string, Entry extends Any>(
  tag: Tag,
  entry: Entry,
): TaggedEntry<Tag, Entry>;
export function tagSchema(tag: string, entry: Any): Schema.Top {
  const current = variant(SchemaAST.toEncoded(entry.self.ast));
  const versions = new Map<string, Any["members"][number]>();
  const aliases: Array<Any["members"][number]> = [];
  let matches = 0;

  for (const member of entry.members) {
    const { version, tag: previous } = variant(SchemaAST.toEncoded(member.ast));

    if (previous === tag) {
      versions.set(version, member);
      matches++;
    } else {
      if (!versions.has(version)) versions.set(version, member);

      if (previous !== undefined) aliases.push(member);
    }
  }

  if (
    current.tag === tag &&
    matches === versions.size &&
    entry.self.fields._tag?.ast.context?.constructorDefault !== undefined
  )
    return entry;

  const self = taggedStruct(entry.self, tag, current.tag);

  const rename = Schema.decodeTo<Schema.toType<typeof self>, Schema.Schema<Any["Type"]>>(
    Schema.toType(self),
    readOnly(
      SchemaGetter.transform((value: Any["Type"]) => ({
        ...value,
        version: current.version,
        _tag: tag,
      })),
    ),
  );

  const readers = aliases.map((member) => member.pipe(rename));
  versions.delete(current.version);

  // Each historical version must have its own required literal tag for SchemaBinary.
  for (const member of versions.values()) {
    const { tag: previous, fields } = variant(SchemaAST.toEncoded(member.ast));

    if (previous === tag) {
      readers.push(member.pipe(rename));
      continue;
    }

    const input = Schema.Struct({
      ...Object.fromEntries(fields.map((field) => [field.name, Schema.make(field.type)])),
      _tag: Schema.Literal(tag),
    });

    const restore = SchemaGetter.transform((value: typeof input.Type) =>
      restoreTag(value, previous),
    );

    readers.push(input.pipe(Schema.decodeTo(member, readOnly(restore)), rename));
  }

  // SAFETY: `self` is the entry's current version with a required tag literal, and every reader decodes to its type.
  return versioned(self, readers) as TaggedEntry<typeof tag, typeof entry>;
}

type Schemas = Readonly<Record<string, Any>>;

type TaggedTable<Table extends Schemas> = {
  readonly [K in keyof Table & string]: TaggedEntry<K, Table[K]>;
};

/**
 * A schema union retaining its versioned members in `table`.
 *
 * @see {@link TaggedUnion} for construction and tag behavior.
 * @stability stable
 * @category schemas
 */
export type TaggedUnion<Table extends Schemas> = Schema.Union<ReadonlyArray<Table[keyof Table]>> & {
  readonly table: Table;
};

/**
 * Creates a union with each table key added as its member's `_tag`.
 *
 * **Details**
 *
 * Each member keeps its version history.
 * Decoding historical payloads adds the member's tag.
 * Encoding writes the current fields with that tag.
 * `table` holds the tagged schemas for later upgrades.
 *
 * **Gotchas**
 *
 * Every payload states `_tag`, including the payloads of earlier versions.
 * A version that declared no tag takes the current tag.
 * An explicit tag must match the current tag or a historical tag for that version.
 * Construction throws if two members share a tag and version.
 *
 * @see {@link upgradeTags} for rebuilding a union from an updated table.
 * @stability stable
 * @category constructors
 */
export function TaggedUnion<const Table extends Schemas>(
  table: Table,
): TaggedUnion<TaggedTable<Table>>;
export function TaggedUnion(table: Schemas) {
  const tagged = Record.map(table, (schema, tag) => tagSchema(tag, schema));
  const members = Record.values(tagged);

  return Object.assign(union(members), { table: tagged });
}

/**
 * Rebuilds a tagged union from a mapping of its existing table.
 *
 * **Details**
 *
 * The mapping can upgrade, add, remove, or rename members.
 * Resulting table keys determine the new tags.
 *
 * **Gotchas**
 *
 * Omitted members lose their decoding histories.
 * Retaining a member's history requires retaining or upgrading its schema.
 *
 * @see {@link upgrade} for migrating one member.
 * @see {@link TaggedUnion} for tag construction.
 * @stability stable
 * @category combinators
 */
export const upgradeTags =
  <Table extends Schemas, Next extends Schemas>(mapping: (table: Table) => Next) =>
  (previous: TaggedUnion<Table>): TaggedUnion<TaggedTable<Next>> =>
    TaggedUnion(mapping(previous.table));
