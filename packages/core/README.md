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

A declaration states in its body the toolkit that its session's parts were
written with, so a read decodes a trajectory whose tools it never declared while
the footer stays an index of the parts. A fork (`{ _tag: "sub", id, fork }`)
starts a new session. `fork` is the UUID of an earlier `Response` or `Event`.
The new session inherits the toolkit in use at that point. A resume
(`{ _tag: "resume", id }`) continues the existing session with that ID and
applies its patch from then on. A tool the reader declares keeps the reader's
schema, and the file states the tools it leaves out.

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

## Building a file

`TrajectoryFile.make` and `SessionFile.make` state a file over parts a reader
already holds. `length`, `at`, and `metas` are required; `atRange` reads the
positions through `at` when the reader states no range of its own, so a source
that reads one part at a time needs no range implementation. Both brand the
file, which is what the combinators of the module dispatch on, so a file built
this way takes `cache`, `filterByMeta`, and `toStream` like any other.

## A file that changes

A part keeps the position it was written at, so the length of a file states
everything it holds, and a file that changes is one that holds more positions
than before. Every file states that length as `changes`, a stream that emits
the length the file holds now and then every later one, the pair
`SubscriptionRef` states as `value` and `changes`. A reader that appends as a
session is written remembers the last length it read and takes `atRange` from
it, and `Stream.changes` drops a length that repeats, so a reader renders once
per change rather than once per emission.

`make` states a `changes` of the length it holds, because a file over parts a
reader already holds appends nothing. `cache` reads `length` through to the
source it wraps, so it forwards `changes` too. A file narrowed to a selection
of a source freezes that selection on its first read, so it states the length
it froze rather than the length the source reaches.

## From stream to file

`Cache.cache(extkits)(stream, options)` reads a trajectory stream once and
returns a `TrajectoryFile` over the parts it read, so a trajectory a harness runs
becomes a file that any reader walks in any order. The parts are stored in the
`KeyValueStore` in context, one body under each part's `uuid`, and an index
states the position each uuid holds, which is what `at`, `atRange`, and `metas`
read.

The file keeps the parts it read last in memory in the same LRU cache that
`TrajectoryFile.cache` states, so `capacity` counts those parts and defaults to
`1024`. A part the cache evicts is read from the store again on its next access.

The store keeps a part through the JSON codec of the schema that declares it, so
a field with no JSON data type is stated as the JSON value its schema names. A
`DateTime` is written as an ISO string and a `Uint8Array` as base64, and both
read back equal to the part that was written. A declaration whose values have no
JSON form fails the write instead of dropping fields.

A conversion over a store that already holds parts continues after the last
position, and a uuid written twice keeps one body, so replaying parts extends
the file. Give each trajectory its own store, or prefix the one in context, to
keep two files apart.

`Cache.cacheInMemory(extkits)(stream)` reads the same stream into a file that
holds the parts as they were read, so a reader reads them back without a store
and without a codec. The parts are the ones the stream emitted, so a reader that
changes one changes the file, and a trajectory is held for as long as the file
is.
