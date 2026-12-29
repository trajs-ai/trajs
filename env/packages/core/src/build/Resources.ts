import {
  Array,
  ByteSize,
  Combiner,
  Number,
  type Pipeable,
  Predicate,
  Schema,
  Struct,
} from "effect";

export const Capability = Schema.Literals([
  "resources.cpuCount",
  "resources.disk",
  "resources.gpuCount",
  "resources.memory",
]);

export type Capability = typeof Capability.Type;

const positive = Schema.isGreaterThan(0);
const size = Schema.ByteSize.check(Schema.isGreaterThanBigInt(0n));

class ResourcesClass extends Schema.Class<
  ResourcesClass,
  Pipeable.Pipeable & { readonly brand: unique symbol }
>("Resources")({
  cpuCount: Schema.optionalKey(Schema.Finite.check(positive)),
  disk: Schema.optionalKey(size),
  gpuCount: Schema.optionalKey(Schema.Int.check(positive)),
  memory: Schema.optionalKey(size),
}) {}

declare const Requirements: unique symbol;

export type Resources<C extends Capability = Capability> = ResourcesClass & {
  readonly [Requirements]?: C;
};

export type Any = Resources<Capability>;

type Values = typeof ResourcesClass.Encoded;

type Update<N extends Capability> = <C extends Capability>(self: Resources<C>) => Resources<C | N>;

export const make = <N extends Capability = never>(
  ...updates: ReadonlyArray<Update<N>>
): Resources<N> =>
  updates.reduce<Resources<N>>((self, update) => update(self), new ResourcesClass());

const set =
  <K extends keyof Values>(fields: Pick<Required<Values>, K>): Update<`resources.${K}`> =>
  (self) =>
    new ResourcesClass(self.pipe(Struct.assign(fields)));

export const cpuCount = (count: number) => set({ cpuCount: count });

export const memory = (input: ByteSize.Input) => set({ memory: ByteSize.fromInputUnsafe(input) });

export const disk = (input: ByteSize.Input) => set({ disk: ByteSize.fromInputUnsafe(input) });

export const gpuCount = (count: number) => set({ gpuCount: count });

const optional = <A>(combiner: Combiner.Combiner<A>) =>
  Combiner.make<A | undefined>((self, that) =>
    self === undefined ? that : that === undefined ? self : combiner.combine(self, that),
  );

const combine = (select: typeof Combiner.max) => {
  const count = optional(select(Number.Order));
  const bytes = optional(select(ByteSize.Order));

  const values = Struct.makeCombiner<Values>(
    { cpuCount: count, disk: bytes, gpuCount: count, memory: bytes },
    { omitKeyWhen: Predicate.isUndefined },
  );

  return <R extends Capability>(that: Resources<R>): Update<R> =>
    (self) =>
      new ResourcesClass(values.combine(self, that));
};

export const max = combine(Combiner.max);

export const min = combine(Combiner.min);

const fields = Struct.keys(ResourcesClass.fields);

export const requirements = (self: Resources): ReadonlyArray<Capability> => {
  const required = Array.empty<Capability>();

  for (const key of fields) {
    if (self[key] !== undefined) required.push(`resources.${key}`);
  }

  return required;
};
