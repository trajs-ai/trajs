# @trajs/core

## Exchange decoding

`Exchange.decode(kits)(source)` reads the footer from the end of the source and
returns it together with the parts. The value is the stream of parts, and the
footer fields sit on it: `metas`, `compressionAlgorithm`, `digestAlgorithm`,
`digestLen`, `crc`, and `digest`. The parts are read once, in order, so a reader
that walks the whole exchange streams it rather than holding it.

The body is one compressed stream, so a read decompresses it as it goes and
checks the footer digest once the bodies end. The footer states the digest
algorithm it holds, so a read states no algorithm of its own. A truncated or
corrupt exchange fails while the stream is read, not when `decode` returns.

## Part caching

`TrajectoryFile.cache(file)` and `SessionFile.cache(file)` keep the most recently
read parts in an in-memory LRU cache, so a reader that revisits scattered indexes
serves them without decoding their bodies again. `capacity` counts parts and
defaults to `1024`; both `at` and `atRange` fill and read the same cache, and a
range asks the source only for its missing runs.

A cached file reads `length` and `metas` through to the source, and a failed part
read is retried rather than retained. A part that the cache evicts costs one
source read on its next access, so size the capacity to the number of parts the
reader revisits.
