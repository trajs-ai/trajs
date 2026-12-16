import { Context, Layer } from "effect";

export const tagOf = <Pkg extends string, Id extends string>(ext: {
  readonly packageName: Pkg;
  readonly id: Id;
}): `${Pkg}/${Id}` => `${ext.packageName}/${ext.id}`;

const extensions = new WeakMap<object, unknown>();

export const service = <
  Identifier,
  Self extends { readonly packageName: string; readonly id: string },
>(
  kind: string,
  ext: Self,
): Context.Service<Identifier, Self> & {
  readonly layer: Layer.Layer<Identifier>;
  readonly tag: `${Self["packageName"]}/${Self["id"]}`;
} => {
  const key = Context.Service<Identifier, Self>(`${ext.packageName}/${kind}/${ext.id}`);

  const output = Object.assign(key, {
    layer: Layer.succeed(key, ext),
    tag: tagOf(ext),
  });

  extensions.set(output, ext);

  return output;
};

type ExtensionOf<Service extends Context.Service.Any> =
  Service extends Context.Key<any, infer Extension> ? Extension : never;

export type ExtensionsOf<Services extends ReadonlyArray<Context.Service.Any>> = {
  [Index in keyof Services]: ExtensionOf<Services[Index]>;
};

export const extensionOf = <Service extends Context.Service.Any>(
  service: Service,
): ExtensionOf<Service> => {
  // SAFETY: `service` is registered with its extension in `extensions`.
  return extensions.get(service) as ExtensionOf<Service>;
};

export const serviceKey = <
  Identifier,
  Self extends { readonly packageName: string; readonly id: string },
>(
  kind: string,
  ext: Self,
): Context.Service<Identifier, Self> =>
  Context.Service<Identifier, Self>(`${ext.packageName}/${kind}/${ext.id}`);
