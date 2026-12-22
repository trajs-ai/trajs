---
name: public-schema
description: Use when defining or changing an exported Effect Schema and its public model types. Covers explicit decoded and encoded types, schema annotations, and Codec validation.
---

# Public Schema

Match Effect AI `Response`: declare decoded and encoded types explicitly, annotate the schema, and check it with `satisfies`.

1. Declare `Type` and `TypeEncoded` before the schema. Use `Readonly<{ ... }>` with `field?: T` for optional fields. Do not derive public types from `Schema.Schema.Type` or `Schema.Codec.Encoded`. Encoded types must not take any generics.
2. Annotate the exported schema with its public schema type, such as `Schema.Struct<{ ... }>` or `Schema.TaggedUnion<{ ... }>`.
3. End with `satisfies Schema.Codec<Type, TypeEncoded>`. Put `.annotate({ identifier: "Name" })` before it when appropriate.

```ts
export type Foo = Readonly<{
  name: string;
  count?: number;
}>;

export type FooEncoded = Readonly<{
  name: string;
  count?: number;
}>;

export const Foo: Schema.Struct<{
  readonly name: Schema.String;
  readonly count: Schema.optional<Schema.Number>;
}> = Schema.Struct({
  name: Schema.String,
  count: Schema.optional(Schema.Number),
}).annotate({ identifier: "Foo" }) satisfies Schema.Codec<Foo, FooEncoded>;
```

Keep encoded types beside the schemas that own them and import them where needed instead of redeclaring them.
