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

export type AnyVersion = Schema.Literal<string> | Schema.tag<string>;

type Fields = Schema.Struct.Fields & { readonly _version: AnyVersion; readonly _tag?: AnyVersion };

export type AnyVersioned = Schema.Struct<Schema.Struct.Fields> & { readonly fields: Fields };

type Reader<Self extends AnyVersioned, Encoded, RD> = Schema.Codec<
  Self["Type"],
  Encoded,
  RD | Self["DecodingServices"],
  never
> &
  Pick<Self, "~type.make" | "~type.make.in" | "Iso">;

export type VersionedSchema<Self extends AnyVersioned, Encoded = never, RD = never> = Schema.Union<
  readonly [Self, ...Array<Reader<Self, Encoded, RD>>]
> & {
  readonly self: Self;
};

export type Any = VersionedSchema<AnyVersioned, object, unknown>;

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

  const version = literal(ast, "_version");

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

  // SAFETY: the union starts with `self`, and every reader decodes to `Self["Type"]`.
  const typedSchema = schema as Schema.Union<readonly [Self, ...Array<Reader<Self, Encoded, RD>>]>;

  // SAFETY: `typedSchema` holds `self` and readers that decode to its type.
  return Object.assign(typedSchema, { self }) as VersionedSchema<Self, Encoded, RD>;
}

export const make = <Self extends AnyVersioned>(self: Self): VersionedSchema<Self> => {
  variant(SchemaAST.toEncoded(self.ast));

  return versioned(self, []);
};

function readOnly<T, E, R>(decode: SchemaGetter.Getter<T, E, R>) {
  return { decode, encode: SchemaGetter.forbiddenEncoding };
}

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
    Omit<Entry["self"]["fields"], "_tag"> & Pick<Entry["self"]["fields"], "_version">
  >,
  Tagged<Tag, Entry["Encoded"]>,
  Entry["DecodingServices"]
>;

function taggedStruct(schema: AnyVersioned, tag: string, previous: string | undefined) {
  const self = Schema.Struct({ ...schema.fields, _tag: Schema.tag(tag) });

  if (!schema.ast.checks) return self;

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
        _version: current.version,
        _tag: tag,
      })),
    ),
  );

  const readers = aliases.map((member) => member.pipe(rename));
  versions.delete(current.version);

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

  // SAFETY: `self` is the entry's current version and every reader decodes to its type.
  return versioned(self, readers) as TaggedEntry<typeof tag, typeof entry>;
}

type Schemas = Readonly<Record<string, Any>>;

type TaggedTable<Table extends Schemas> = {
  readonly [K in keyof Table & string]: TaggedEntry<K, Table[K]>;
};

export type TaggedUnion<Table extends Schemas> = Schema.Union<
  ReadonlyArray<TaggedTable<Table>[keyof Table & string]>
> & {
  readonly table: TaggedTable<Table>;
};

export function TaggedUnion<const Table extends Schemas>(table: Table): TaggedUnion<Table>;
export function TaggedUnion(table: Schemas) {
  const tagged = Record.map(table, (schema, tag) => tagSchema(tag, schema));
  const members = Record.values(tagged);

  return Object.assign(union(members), { table: tagged });
}

export const upgradeTags =
  <Table extends Schemas, Next extends Schemas>(mapping: (table: TaggedTable<Table>) => Next) =>
  (previous: TaggedUnion<Table>): TaggedUnion<Next> =>
    TaggedUnion(mapping(previous.table));
