import { Schema } from "effect";

const Sharing = Schema.Literals(["shared", "private", "locked"]);

// A directory one `Run` sees. A cache outlives the build, a tmpfs never
// reaches the image, and neither is a fact about the image.
export const Mount = Schema.TaggedUnion({
  Cache: {
    target: Schema.String,
    id: Schema.optional(Schema.String),
    sharing: Schema.optional(Sharing),
  },
  Tmpfs: {
    target: Schema.String,
    size: Schema.optional(Schema.String),
  },
});

export type Mount = typeof Mount.Type;

// The two kinds as names, so a provider narrows with `Mount.CacheMount` instead
// of `Extract<Mount, { _tag: "Cache" }>`.
export type CacheMount = Extract<Mount, { readonly _tag: "Cache" }>;

export type TmpfsMount = Extract<Mount, { readonly _tag: "Tmpfs" }>;

export const cache = (
  target: string,
  options: {
    readonly id?: string;
    readonly sharing?: typeof Sharing.Type;
  } = {},
): CacheMount => Mount.cases.Cache.make({ target, ...options });

export const tmpfs = (target: string, options: { readonly size?: string } = {}): TmpfsMount =>
  Mount.cases.Tmpfs.make({ target, ...options });
