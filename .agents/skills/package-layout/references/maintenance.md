# Boundary Maintenance

The export maps block `internal/` mechanically. Everything else this boundary
needs is review: no script here proves that a public signature stays free of
machinery, or that a barrel line matches the files that exist.

## Checks

- `vp run check` formats, lints, and typechecks the change. The `check` script
  is required: `@effect/tsgo` carries the Effect lint plugin, and plain
  `vp check` rejects it.
- Run the tests the change touches, named by file or test name. A bare `vp test`
  is forbidden.
- Read both export maps in `package.json`. Each needs `"./internal/*": null` and
  `"./*/index": null`; `*` also matches across slashes, so the explicit internal
  entry is what keeps `src/internal/` unreachable.
- Compare `src/index.ts` against the files in `src/`. A public module missing
  from the barrel is reachable only by deep path, which is sometimes intended.

## Review Questions

Ask these of every layout change. Each names the failure it catches.

- Does every new declaration sit behind a boundary, or did it land in a public
  module because that was convenient?
- Does any public signature name an `@internal` or `internal/` declaration,
  pinning machinery into the API?
- Is the same representation declared twice, once publicly and once in
  `internal/`, so the two can drift?
- Does an internal module import the public module that owns it by value,
  closing a cycle?
- Is a new top-level file actually machinery that just became public API?
- Does an internal export have a production consumer, or is it speculative?
- Does the public module still state the contract, or has implementation detail
  grown into it?

## Splitting Code That Grew In The Wrong Place

1. Write the public declaration with its documented signature and no
   implementation wiring.
2. Move the representation into `internal/` and export the constructor, guard,
   and implementation accessor the public module needs. Tag a declaration
   `@internal` only if it has to stay in the public file.
3. Bind the public declaration to the internal implementation, keeping the
   explicit signature.
4. Delete the public helpers that are now unused, then grep their names: nothing
   reports an internal export that lost its consumer.
5. Report any signature that changed in the process as an API change.

When an internal declaration becomes necessary in a public signature, declare
the model publicly and keep only the behavior internal. Re-exporting the
internal declaration to satisfy the compiler puts machinery in the contract.

This branch is complete when the checks covering the change have run, every
review question has an answer or a recorded reason, and no split is left half
done.
