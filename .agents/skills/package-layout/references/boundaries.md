# Boundaries

Every declaration sits in one of three places. The deciding question is not how
large or how rough the code is, but whether a consumer can name what it touches.

## Machinery

Move a declaration into `src/internal/` when any of these is true:

- It touches representation the public interface does not declare: prototypes,
  brand keys, mutable implementation fields, caches, counters, sentinels.
- It constructs or destructures values through a path users must not hold: raw
  constructors, unsafe casts, views of the implementation.
- It is a runtime, engine, scheduler, parser, interpreter, compiler, or registry
  whose only purpose is to serve public modules.
- It is a low-level helper with no public consumer that several modules share.
- Its shape is expected to change without a breaking release, because nothing
  promises it to anyone.

If a consumer could observe or depend on the declaration, it is not machinery.

## The Decisive Split: Representation

The usual reason a public module should be two files is a hidden representation.
When the public interface already declares every field an operation needs, that
operation belongs in the public module. When operations need more than the
interface declares, move the representation into `internal/` and hand the public
module the smallest helpers it needs: a constructor, a type guard, an accessor
that returns the implementation view.

Keep the two interfaces distinct. The public interface declares only what a
consumer may read; the implementation interface stays in `internal/` with its
mutable fields and caches, and public code reaches it through that accessor
instead of casting.

Do not split by size. A large public module whose operations only read declared
fields stays whole; a small module split in two only to hide a prototype is
already split.

`BinaryLayout.ts` shows both halves: it declares `BinaryInfo` and `BinaryValue`,
and delegates to `internal/binary-layout.ts`, which imports those types back
with `import type`.

## The `@internal` Exception

Use `@internal` only when the declaration must live in that specific public
file:

- The file is the single source of truth for a public data type that several
  sibling public modules build or match, so node constructors, tag helpers, or
  projection helpers have to sit next to the type they serve.
- A sentinel or constant has to keep the identity defined next to the public
  type that exposes it, the way `BinaryLayout.ts` reads the internal
  `LayoutKey` in its `declare module` augmentation.

An `@internal` export stays importable from the module that declares it, so
treat it as unpublished: it takes no public JSDoc block, it may change in any
release, and it never appears in a public type signature. An `internal/` module
is non-API by location, so it needs no tag of its own.

## Public Modules

Everything else:

- The model: interfaces, tags, error classes consumers catch, variance and
  type-lambda helpers.
- Operations consumers call, with the documentation and examples that turn them
  into a contract.
- Algorithms implemented directly against the declared fields.
- Any declaration a consumer can name in their own signature.

## Dependency Direction

- **Public to internal:** allowed, by value, as
  `import * as internal from "#/internal/binary-layout.ts"`.
- **Internal to the public module that owns it:** type-only, as
  `import type * as ExtraExt from "#/ExtraExt.ts"`. Importing that module by
  value closes a cycle.
- **Internal to another public module:** allowed, by value, as long as that
  module's implementation does not import this internal module, directly or
  transitively.
- **Internal to internal:** allowed, including concept-named helper modules.
- **Public to public:** within the package through the module file,
  `#/Session.ts`, never `#/index.ts`. Across packages through
  `@trajs/<package>/<Module>`, or the package root for its namespace set.
- **Outside the package to internal:** never. Both export maps block those
  subpaths, so a value another package needs becomes public API, or the consumer
  moves into this package.

## Naming

- Mirror a public module that needs machinery at `src/internal/<lowercase>.ts`,
  so the implementation is findable without a search: `BinaryLayout.ts` and
  `internal/binary-layout.ts`.
- Name a shared helper module after the concept it serves, not after one
  consumer: `internal/extra.ts`, `internal/schema.ts`, `internal/types.ts`.
- A module that needs none has no internal file; do not create one in advance.

Placement is complete when every declaration names the boundary it sits behind
and no public signature can reach machinery.
