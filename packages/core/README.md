# @trajs/core

## Exchange decoding

`Exchange.decode(kits)(source, { chunkCacheCapacity: 1 })` retains the most recently used chunk for repeated `at` calls or paged `atRange` reads. Set the capacity to the number of chunks the reader revisits. The default is `0`, which reads and verifies chunk bodies on every request.

Positive capacities are for stable sources. Each cached chunk holds its verified body bytes and four bytes per frame boundary. Body decoding still uses the services supplied by the caller. Failed chunk reads can be retried.

## Part caching

`TrajectoryFile.cache(file)` and `SessionFile.cache(file)` keep the most recently read parts in an in-memory LRU cache, so a reader that revisits scattered indexes serves them without reading their chunks or decoding their bodies again. `capacity` counts parts and defaults to `1024`; both `at` and `atRange` fill and read the same cache, and a range asks the source only for its missing runs.

A cached file reads `length` and `metas` through to the source, and a failed part read is retried rather than retained. A part that the cache evicts costs one source read on its next access, so size the capacity to the number of parts the reader revisits.
