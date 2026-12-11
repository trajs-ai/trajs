export type ValuesOf<Collection> =
  Collection extends ReadonlyArray<infer Item> ? Item : Collection[keyof Collection];

export type IndexByKey<Collection, Key extends PropertyKey> =
  Collection extends ReadonlyArray<infer Item>
    ? {
        readonly [
          Value in Item extends Record<Key, infer Tag extends PropertyKey> ? Tag : never
        ]: Item extends Record<Key, Value> ? Item : never;
      }
    : { readonly [Name in keyof Collection]: Collection[Name] };
