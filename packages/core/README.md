# @trajs/core

## Exchange decoding

`Exchange.decode(kits)(source, { chunkCacheCapacity: 1 })` retains the most recently used chunk for repeated `at` calls or paged `atRange` reads. Set the capacity to the number of chunks the reader revisits. The default is `0`, which reads and verifies chunk bodies on every request.

Positive capacities are for stable sources. Each cached chunk holds its verified body bytes and four bytes per frame boundary. Body decoding still uses the services supplied by the caller. Failed chunk reads can be retried.
