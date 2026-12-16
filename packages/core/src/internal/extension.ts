import { Context } from "effect";

export const tagOf = <Pkg extends string, Id extends string>(ext: {
  readonly packageName: Pkg;
  readonly id: Id;
}): `${Pkg}/${Id}` => `${ext.packageName}/${ext.id}`;

const services = new Map<string, Context.Key<any, any>>();

// A fresh key per access makes equal descriptors unequal under `Data` equality, so keys are
// interned by their string identity.
export const service = <
  Identifier,
  Self extends { readonly packageName: string; readonly id: string },
>(
  kind: string,
  ext: Self,
): Context.Key<Identifier, Self> => {
  const key = `${ext.packageName}/${kind}/${ext.id}`;
  const cached = services.get(key);

  if (cached !== undefined) return cached;

  const created = Context.Service<Identifier, Self>(key);

  services.set(key, created);

  return created;
};
