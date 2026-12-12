import { Predicate, Record, Schema, SchemaAST, SchemaGetter, Struct } from "effect";

/**
 * A schema union with its current writable schema in `self`.
 *
 * **Details**
 *
 * Decoding accepts current payloads and configured historical versions.
 * Encoding uses the current schema.
 * Decoding requires the services used by fields and migrations.
 *
 * @see {@link make} for starting a version history.
 * @see {@link upgrade} for adding migrations.
 * @stability stable
 * @category schemas
 */
export type VersionedSchema<
  Self extends Schema.Struct<Schema.Struct.Fields>,
  Members extends ReadonlyArray<Schema.Top> = ReadonlyArray<Schema.Top>,
> = Schema.Union<Members> & {
  readonly self: Self;
};

/**
 * A {@link VersionedSchema} without specific fields or historical members.
 *
 * @stability stable
 * @category utility types
 */
export type Any = VersionedSchema<Schema.Struct<Schema.Struct.Fields>>;

/**
 * A literal string schema for a payload's `version` field.
 *
 * @see {@link make} for starting a version history.
 * @stability stable
 * @category utility types
 */
export type AnyVersion = Schema.Literal<string>;

/**
 * A struct schema retaining a literal string `version` field.
 *
 * @see {@link VersionedSchema} for historical decoding support.
 * @stability stable
 * @category utility types
 */
export type AnyVersioned = Schema.Struct<{ readonly version: AnyVersion }>;

type Fields = Schema.Struct.Fields & AnyVersioned["fields"];

type WithReader<Self extends Any["self"], Reader extends Schema.Top> = VersionedSchema<
  Self,
  readonly [Self, Reader]
>;

/**
 * A {@link VersionedSchema} accepting previous payloads and decoding them into new fields.
 *
 * @see {@link upgrade} for construction.
 * @stability stable
 * @category utility types
 */
export type Upgraded<Prev extends Any, More extends Fields, RD = never> = WithReader<
  Schema.Struct<More>,
  Schema.decodeTo<Schema.Struct<More>, Prev, RD>
>;

export function assemble<
  Self extends Schema.Struct<Schema.Struct.Fields>,
  const Members extends ReadonlyArray<Schema.Top>,
>(self: Self, readers: Members): VersionedSchema<Self, Members> {
  return Object.assign(Schema.Union(readers), { self });
}

type Step = { readonly previous: Any; readonly tag?: string };

const steps = new WeakMap<Any, Step>();

function extend<Self extends Any["self"], Reader extends Schema.Top>(
  self: Self,
  reader: Reader,
  step: Step,
): WithReader<Self, Reader> {
  const schema = assemble(self, [self, reader]);
  steps.set(schema, step);

  return schema;
}

function readOnly<T, E, R>(decode: SchemaGetter.Getter<T, E, R>) {
  return { decode, encode: SchemaGetter.forbiddenEncoding };
}

function literal(field: Schema.Constraint | undefined) {
  const ast = field?.ast;

  return ast && SchemaAST.isLiteral(ast) && Predicate.isString(ast.literal)
    ? ast.literal
    : undefined;
}

function* history(entry: Any, alias?: string) {
  const tags = new Set<string>();

  if (alias !== undefined) tags.add(alias);

  while (true) {
    const step = steps.get(entry);

    // A rename applies to every older version without introducing a new one.
    if (step?.tag !== undefined) {
      tags.add(step.tag);
    } else {
      const fields = entry.self.fields;
      const tag = literal(fields._tag);

      if (tag !== undefined) tags.add(tag);

      yield { fields, version: literal(fields.version), tag, tags };
    }

    if (!step) return;

    entry = step.previous;
  }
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
export const make = <Self extends Schema.Struct<Fields>>(
  schema: Self,
): VersionedSchema<Self, readonly [Self]> => assemble(schema, [schema]);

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
    const self = previous.self.mapFields(fields);
    const version = self.fields.version.literal;

    for (const past of history(previous)) {
      if (past.version === version) {
        throw new Error(`Duplicate version: ${version}`);
      }
    }

    const reader = previous.pipe(Schema.decodeTo(self, readOnly(change.decode)));

    return extend(self, reader, { previous });
  };

/**
 * Combines the members of two schema unions without migrating between them.
 *
 * **Gotchas**
 *
 * The result has no `self` or `table` property.
 * Member order follows `a`, then `b`.
 *
 * @see {@link upgrade} for migrating historical values into one current schema.
 * @stability stable
 * @category combining
 */
export const across = <
  AMembers extends ReadonlyArray<Schema.Top>,
  BMembers extends ReadonlyArray<Schema.Top>,
>(
  a: Schema.Union<AMembers>,
  b: Schema.Union<BMembers>,
): Schema.Union<readonly [...AMembers, ...BMembers]> => Schema.Union([...a.members, ...b.members]);

type Schemas = Readonly<Record<string, Any>>;

type TaggedSelf<Tag extends string, Entry extends Any> = Schema.Struct<
  Omit<Entry["self"]["fields"], "_tag"> & { readonly _tag: Schema.tag<Tag> }
>;

type TaggedInput<Tag extends string, Encoded> = Encoded extends object
  ? Encoded | (Omit<Encoded, "_tag"> & { readonly _tag: Tag })
  : Encoded;

type TaggedEntry<Tag extends string, Entry extends Any> = WithReader<
  TaggedSelf<Tag, Entry>,
  Schema.decodeTo<
    Schema.toType<TaggedSelf<Tag, Entry>>,
    Schema.compose<Entry, Schema.Codec<Entry["Encoded"], TaggedInput<Tag, Entry["Encoded"]>>>
  >
>;

function historicalTag(tag: string | undefined, tags: ReadonlyArray<string>) {
  const accepted = Schema.Literals(tags);

  return tag === undefined
    ? Schema.optionalKey(accepted).pipe(
        Schema.decodeTo(Schema.optionalKey(Schema.Never), readOnly(SchemaGetter.omit())),
      )
    : accepted.pipe(
        Schema.decodeTo(Schema.Literal(tag), readOnly(SchemaGetter.transform(() => tag))),
      );
}

function taggedInput(tag: string, entry: Any) {
  const versions = Array.from(history(entry, tag), (past, index) => {
    const tags = [...past.tags];
    // The current schema handles its own tag so failed field decoders run only once.
    const accepted = index === 0 ? tags.filter((t) => t !== tag) : tags;

    return Schema.Struct({
      ...Struct.map(past.fields, Schema.toEncoded),
      _tag: historicalTag(past.tag, accepted),
    });
  });

  return Schema.Union(versions);
}

export function tagSchema<Tag extends string, Entry extends Any>(
  tag: Tag,
  entry: Entry,
): TaggedEntry<Tag, Entry>;
export function tagSchema(tag: string, entry: Any): Any {
  if (steps.get(entry)?.tag === tag) return entry;

  const self = entry.self.mapFields(
    (fields) => ({ _tag: Schema.tag(tag), ...Struct.omit(fields, ["_tag"]) }),
    { unsafePreserveChecks: true },
  );

  const reader = taggedInput(tag, entry).pipe(
    Schema.decodeTo(entry),
    Schema.decodeTo(
      Schema.toType(self),
      // SAFETY: every version decodes to the current struct.
      readOnly(SchemaGetter.transform((value) => ({ ...(value as object), _tag: tag }))),
    ),
  );

  return extend(self, reader, { previous: entry, tag });
}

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

function checkTags(members: ReadonlyArray<Any>) {
  const versions = new Map<string | undefined, Set<string>>();

  for (const member of members) {
    for (const { version, tags } of history(member)) {
      const seen = versions.get(version) ?? new Set<string>();

      for (const tag of tags) {
        if (seen.has(tag)) throw new Error(`Duplicate tag ${tag} for version ${version}`);

        seen.add(tag);
      }

      versions.set(version, seen);
    }
  }
}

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
 * Historical payloads can omit `_tag`.
 * Untagged payloads decode with the first matching member.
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
export function TaggedUnion(table: Schemas): TaggedUnion<Schemas> {
  const tagged = Record.map(table, (schema, tag) => tagSchema(tag, schema));
  const members = Record.values(tagged);

  checkTags(members);

  return Object.assign(Schema.Union(members), { table: tagged });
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
