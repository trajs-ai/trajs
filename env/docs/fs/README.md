# Remote filesystem operations

This document lists the filesystem operations each provider exposes to callers outside the sandbox. Code blocks express each provider's API surface as TypeScript types; sections after each code block describe the semantics of every API, followed by extra information on path rules, size limits, permissions, errors and mount differences. Shell commands run through a process API count only as fallbacks, not as filesystem APIs.

## Providers

- [Boat](./boat.md)
- [E2B](./e2b.md)
- [Daytona](./daytona.md)
- [Modal](./modal.md)
- [Archil](./archil.md)
- [AgentENV](./agentenv.md)
- [Agent Sandbox](./agent-sandbox.md)

## Cross-provider differences

- **Surface shape**: Boat, Daytona, E2B and AgentENV run an in-sandbox agent exposing HTTP/gRPC file APIs; Modal runs a helper in the SDK/exec channel; Archil splits into a sandbox transfer API, a key-addressed disk object/S3 API and a FUSE mount.
- **Path rules**: Boat confines paths to `/home/user` or `/tmp`; Modal and current Daytona API/SDK require absolute paths; E2B and AgentENV resolve relative paths against the user's home; legacy Daytona v0 examples resolve against home; Archil object keys are disk-relative paths without a leading `/`.
- **Read/write model**: Boat inline read/write is capped at 5 MiB and larger files require signed URLs; E2B supports text/bytes/blob/stream streaming reads and writes, multi-file writes, gzip and pre-signed URLs; Daytona supports in-memory reads/writes, multipart bulk reads/writes, streamed local-file transfers, atomic uploads and pre-signed URLs; Modal provides in-memory reads/writes and local streaming copy, capped at 5 GiB for reads with unlimited writes; Archil's sandbox API only streams uploads/downloads, with everything else through the object API or FUSE.
- **Directory and permissions**: E2B `Remove` is always recursive and `MakeDir` reports an existing directory; Daytona, Boat and Modal require an explicit recursive flag; Daytona `mkdir` sets an existing directory's mode again and supports chmod/chown/chgrp; Boat changes mode bits only; Modal has no permission-setting API; Archil object writes accept uid/gid/mode, with full POSIX ownership through FUSE.
- **Search and replace**: Boat supports name globs, literal/extended-regex text search and literal replace over up to 100 files; Daytona supports glob, literal UTF-8 text search and per-file literal replace; Archil `disk.grep` supports parallel regex search but has no replace API; E2B, Modal and AgentENV need command fallbacks.
- **Watch**: E2B and AgentENV use envd WatchDir plus polling watchers covering create/write/remove/rename/chmod; Daytona uses SSE with overflow reporting and limits of 128 watches / 4,096 directories; Modal watches via an exec helper and folds rename into Modify; Boat and Archil have no remote watch API.
- **Limits and mounts**: Daytona caps recursive listings at 10,000 with depth 1–32 and does not support atomic upload on volume mounts; Boat caps lists/search at 10,000 entries and find at 1,000 lines; Modal recursive remove/watch is unsupported on some mounts (such as `CloudBucketMount`), Volume writes have background commit; E2B network-mount watch needs explicit opt-in; Archil S3 caps a single PutObject at 5 GiB and multipart at 5 TiB, and FUSE does not support ACLs or `renameat2` flags.

## References

- Boat API reference: <https://docs.boat.dev/api/reference/agent/read-sandbox-file> and sibling file endpoint pages
- E2B Filesystem SDK docs: <https://docs.e2b.dev/sdk-reference/js-sdk/v2.68.0/sandbox-filesystem>, <https://docs.e2b.dev/filesystem>
- Daytona Files API / TypeScript SDK: <https://www.daytona.com/docs/api/toolbox/files>, <https://www.daytona.com/docs/typescript-sdk/file-system>
- Modal Sandbox JavaScript SDK: <https://modal.com/docs/sdk/js/latest/Sandbox>
- Archil Files and objects / TS SDK: <https://docs.archil.com/disks/files-and-objects>, <https://docs.archil.com/sdks/typescript>
- AgentENV CLI / Sandboxes docs: <https://kvcache-ai.github.io/AgentENV/latest/getting-started/aenv-cli/sandboxes.html>, <https://kvcache-ai.github.io/AgentENV/latest/concepts/sandboxes/working.html>
