---
name: package-layout
description: Use when adding a module or module namespace to a @trajs package, moving implementation into internal/, exposing a new public entry, or reviewing where code belongs. Covers public/internal boundaries, entry points, and import direction.
---

# Package Layout

A top-level file in a package's `src/` is public: the `./*` export map
resolves it, and `src/index.ts` decides whether the package root names it too.
Machinery lives in `src/internal/`, which both export maps block. That split
makes the documented signature the contract, so implementation can change shape
without a breaking release.

## Workflow

1. Classify every declaration the change adds, moves, or exposes as a public
   model, a public operation, or machinery, using
   [boundaries.md](references/boundaries.md).
   Continue when every declaration names the boundary it sits behind and why.
2. Wire the surface with [surface.md](references/surface.md): module header,
   barrel line, export map, import specifier, test placement.
   Continue when every public module has one documented path and no internal
   path resolves from outside the package.
3. Answer the review questions in
   [maintenance.md](references/maintenance.md) and run the checks it names.

Declaration wording, tags, and examples belong to
[jsdocs](../jsdocs/SKILL.md); package scaffolding and registration belong to
[scaffold](../scaffold/SKILL.md).

Placement is complete when every declaration in scope sits behind a named
boundary, no public signature names machinery, and no internal export lacks a
production consumer.
