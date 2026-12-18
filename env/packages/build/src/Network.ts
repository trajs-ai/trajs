import { Array, type Pipeable, Redacted, Schema, Struct } from "effect";

export const Capability = Schema.Literals([
  "network.egress.allow.address",
  "network.egress.allow.domain",
  "network.egress.block",
  "network.egress.deny.address",
  "network.egress.deny.domain",
  "network.egress.dns",
  "network.egress.forward",
  "network.egress.header",
  "network.egress.proxy.auth",
  "network.egress.proxy.http",
  "network.egress.proxy.socks5",
  "network.egress.proxy.tls",
  "network.ingress.allow.address",
  "network.ingress.public",
]);

export type Capability = typeof Capability.Type;

const nonEmpty = Schema.NonEmptyString;

const ProxySchema = Schema.Struct({
  protocol: Schema.Literals(["http", "socks5"]),
  address: nonEmpty,
  username: Schema.optionalKey(Schema.String),
  password: Schema.optionalKey(Schema.Redacted(Schema.String)),
  tls: Schema.optionalKey(Schema.Boolean),
});

export type EgressProxy = typeof ProxySchema.Type;

const EgressSchema = Schema.Struct({
  allowAddresses: Schema.optionalKey(Schema.NonEmptyArray(nonEmpty)),
  allowDomains: Schema.optionalKey(Schema.NonEmptyArray(nonEmpty)),
  block: Schema.optionalKey(Schema.Boolean),
  denyAddresses: Schema.optionalKey(Schema.NonEmptyArray(nonEmpty)),
  denyDomains: Schema.optionalKey(Schema.NonEmptyArray(nonEmpty)),
  dnsServers: Schema.optionalKey(Schema.NonEmptyArray(nonEmpty)),
  forwards: Schema.optionalKey(Schema.Record(Schema.String, nonEmpty)),
  headers: Schema.optionalKey(
    Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.Redacted(Schema.String))),
  ),
  proxy: Schema.optionalKey(ProxySchema),
});

type Egress = typeof EgressSchema.Type;

const IngressSchema = Schema.Struct({
  allowAddresses: Schema.optionalKey(Schema.NonEmptyArray(nonEmpty)),
  public: Schema.optionalKey(Schema.Boolean),
});

type Ingress = typeof IngressSchema.Type;

class NetworkClass extends Schema.Class<
  NetworkClass,
  Pipeable.Pipeable & { readonly brand: unique symbol }
>("Network")({
  egress: Schema.optionalKey(EgressSchema),
  ingress: Schema.optionalKey(IngressSchema),
}) {}

declare const Requirements: unique symbol;

export type Network<C extends Capability = Capability> = NetworkClass & {
  readonly [Requirements]?: C;
};

export const make = (): Network<never> => new NetworkClass();

const setEgress =
  <N extends Capability>(update: (egress: Egress) => Egress) =>
  <C extends Capability>(self: Network<C>): Network<C | N> =>
    new NetworkClass(self.pipe(Struct.assign({ egress: update(self.egress ?? {}) })));

const setIngress =
  <N extends Capability>(update: (ingress: Ingress) => Ingress) =>
  <C extends Capability>(self: Network<C>): Network<C | N> =>
    new NetworkClass(self.pipe(Struct.assign({ ingress: update(self.ingress ?? {}) })));

export const allowDomains = (...domains: Array.NonEmptyReadonlyArray<string>) =>
  setEgress<"network.egress.allow.domain">((egress) => ({
    ...egress,
    allowDomains: [...(egress.allowDomains ?? []), ...domains],
  }));

export const denyDomains = (...domains: Array.NonEmptyReadonlyArray<string>) =>
  setEgress<"network.egress.deny.domain">((egress) => ({
    ...egress,
    denyDomains: [...(egress.denyDomains ?? []), ...domains],
  }));

export const allowAddresses = (...addresses: Array.NonEmptyReadonlyArray<string>) =>
  setEgress<"network.egress.allow.address">((egress) => ({
    ...egress,
    allowAddresses: [...(egress.allowAddresses ?? []), ...addresses],
  }));

export const denyAddresses = (...addresses: Array.NonEmptyReadonlyArray<string>) =>
  setEgress<"network.egress.deny.address">((egress) => ({
    ...egress,
    denyAddresses: [...(egress.denyAddresses ?? []), ...addresses],
  }));

export const dnsServers = (...servers: Array.NonEmptyReadonlyArray<string>) =>
  setEgress<"network.egress.dns">((egress) => ({
    ...egress,
    dnsServers: [...(egress.dnsServers ?? []), ...servers],
  }));

export const injectHeaders = (domain: string, headers: Record<string, Redacted.Redacted<string>>) =>
  setEgress<"network.egress.header">((egress) => ({
    ...egress,
    headers: {
      ...egress.headers,
      [domain]: { ...egress.headers?.[domain], ...headers },
    },
  }));

export const forward = (options: { readonly from: string; readonly to: string }) =>
  setEgress<"network.egress.forward">((egress) => ({
    ...egress,
    forwards: { ...egress.forwards, [options.from]: options.to },
  }));

export const blockEgress = () =>
  setEgress<"network.egress.block">((egress) => ({ ...egress, block: true }));

type ProtocolCapability<P extends "http" | "socks5"> = P extends "http"
  ? "network.egress.proxy.http"
  : "network.egress.proxy.socks5";

type ProxyCapabilities<P extends EgressProxy> =
  | ProtocolCapability<P["protocol"]>
  | (P extends { readonly tls: true } ? "network.egress.proxy.tls" : never)
  | (P extends { readonly username: string }
      ? "network.egress.proxy.auth"
      : P extends { readonly password: Redacted.Redacted<string> }
        ? "network.egress.proxy.auth"
        : never);

export const egressProxy =
  <const P extends EgressProxy>(proxy: P) =>
  <C extends Capability>(self: Network<C>): Network<C | ProxyCapabilities<P>> =>
    setEgress<ProxyCapabilities<P>>((egress) => ({ ...egress, proxy }))(self);

export const allowPublicIngress = () =>
  setIngress<"network.ingress.public">((ingress) => ({ ...ingress, public: true }));

export const denyPublicIngress = () =>
  setIngress<"network.ingress.public">((ingress) => ({ ...ingress, public: false }));

export const allowIngressFrom = (...addresses: Array.NonEmptyReadonlyArray<string>) =>
  setIngress<"network.ingress.allow.address">((ingress) => ({
    ...ingress,
    allowAddresses: [...(ingress.allowAddresses ?? []), ...addresses],
  }));

const egressFields: ReadonlyArray<[keyof Egress, Capability]> = [
  ["allowAddresses", "network.egress.allow.address"],
  ["allowDomains", "network.egress.allow.domain"],
  ["denyAddresses", "network.egress.deny.address"],
  ["denyDomains", "network.egress.deny.domain"],
  ["dnsServers", "network.egress.dns"],
  ["forwards", "network.egress.forward"],
  ["headers", "network.egress.header"],
];

const ingressFields: ReadonlyArray<[keyof Ingress, Capability]> = [
  ["allowAddresses", "network.ingress.allow.address"],
  ["public", "network.ingress.public"],
];

const proxyCapabilities = (proxy: EgressProxy): ReadonlyArray<Capability> => {
  const required = Array.empty<Capability>();

  required.push(
    proxy.protocol === "http" ? "network.egress.proxy.http" : "network.egress.proxy.socks5",
  );

  if (proxy.username !== undefined || proxy.password !== undefined) {
    required.push("network.egress.proxy.auth");
  }

  if (proxy.tls === true) required.push("network.egress.proxy.tls");

  return required;
};

export const requirements = (self: Network): ReadonlyArray<Capability> => {
  const required = Array.empty<Capability>();
  const egress = self.egress;
  const ingress = self.ingress;

  if (egress !== undefined) {
    for (const [field, capability] of egressFields) {
      if (egress[field] !== undefined) required.push(capability);
    }

    if (egress.block === true) required.push("network.egress.block");

    if (egress.proxy !== undefined) required.push(...proxyCapabilities(egress.proxy));
  }

  if (ingress !== undefined) {
    for (const [field, capability] of ingressFields) {
      if (ingress[field] !== undefined) required.push(capability);
    }
  }

  return required;
};
