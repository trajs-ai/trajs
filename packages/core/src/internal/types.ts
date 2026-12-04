export type ValuesOf<T> = T extends ReadonlyArray<infer Item> ? Item : T[keyof T];

export type IndexByKey<T, Key extends PropertyKey> =
  T extends ReadonlyArray<infer Item>
    ? {
        readonly [
          Value in Item extends Record<Key, infer Tag extends PropertyKey> ? Tag : never
        ]: Item extends Record<Key, Value> ? Item : never;
      }
    : { readonly [Name in keyof T]: T[Name] };
