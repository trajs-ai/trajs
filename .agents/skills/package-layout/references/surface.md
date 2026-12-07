# Public Surface Wiring

A file at the top level of a package's `src/` is public: the `./*` export map
resolves every one of them as `@trajs/<package>/<Module>`. Machinery created
there becomes API by accident, so a new file at that level is a decision about
the public surface, never a storage choice. `src/index.ts` decides whether the
package root names the module as well.

## Headers And Declarations

- A public module opens with a module JSDoc block before its imports. Its
  contents and tags are [jsdocs](../../jsdocs/SKILL.md) territory; the layout
  fact is that the block belongs to the module and not to its first declaration.
- An `internal/` module takes no module header, so it stays out of public
  documentation by location rather than by tag.
- Declare the model in the public module a consumer imports. `internal/` imports
  it back with `import type`, as `internal/binary-layout.ts` does with
  `BinaryInfo`.
- Bind an operation implemented in `internal/` at the seam, keeping the public
  name and annotation: `export const getBinaryInfo = internal.getBinaryInfo`.
  Annotate the constant when inference would publish an internal type or a
  widened parameter list.
- Implement small operations directly when the declared field set is enough.
- Keep representation out of the public module: no prototypes, no casts, no
  mutable implementation state.

## Entry Points And Barrels

- `src/index.ts` is hand-maintained. One line per module:
  `export * as Foo from "#/Foo.ts"` for a namespace, or
  `export * from "#/Foo.ts"` for a module of error classes consumers catch.
- There is no codegen. Add the line with the file. Without it the module stays
  reachable at `@trajs/<package>/<Module>` but absent from the package root, as
  `Cache` and `SchemaBinary` are in `@trajs/core`.
- In-package source imports `#/<Module>.ts`, never `#/index.ts`.
- Consumers outside the package import `@trajs/<package>/<Module>` or the
  package root; never `@trajs/<package>/internal/...` and never a directory
  index.

## Manifest And Tests

- Both `exports` and `publishConfig.exports` carry `"./internal/*": null` and
  `"./*/index": null` beside the `./*` map. `*` matches across slashes, so the
  first keeps `src/internal/` unreachable and the second blocks a directory
  index such as `@trajs/core/transform/index`.
- Tests live in `tests/` and import a public module by its `#/` path, as
  `tests/binary-layout.test.ts` imports `#/BinaryLayout.ts`. Import an
  `internal/` module only when the behavior cannot be observed through the
  public surface.

Wiring is complete when every public module has one documented path, every
internal path is blocked, and in-package source imports the module exactly as a
consumer would.
