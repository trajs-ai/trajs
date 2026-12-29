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
  "network.egress.inspect",
  "network.egress.proxy.auth",
  "network.egress.proxy.http",
  "network.egress.proxy.socks5",
  "network.egress.proxy.tls",
  "network.ingress.allow.address",
  "network.ingress.public",
]);

export type Capability = typeof Capability.Type;

const nonEmpty = Schema.NonEmptyString;

const Rule = Schema.TaggedUnion({
  AllowDomain: { domain: nonEmpty },
  DenyDomain: { domain: nonEmpty },
  AllowAddress: { address: nonEmpty },
  DenyAddress: { address: nonEmpty },
});

type Rule = typeof Rule.Type;

const ProxyTlsSchema = Schema.Struct({
  servername: Schema.optionalKey(nonEmpty),
  ca: Schema.optionalKey(nonEmpty),
});

const ProxySchema = Schema.Struct({
  protocol: Schema.Literals(["http", "socks5"]),
  address: nonEmpty,
  username: Schema.optionalKey(Schema.String),
  password: Schema.optionalKey(Schema.Redacted(Schema.String)),
  tls: Schema.optionalKey(ProxyTlsSchema),
});

type ProxyTls = typeof ProxyTlsSchema.Type;

export type EgressProxy = typeof ProxySchema.Type;

const EgressSchema = Schema.Struct({
  rules: Schema.optionalKey(Schema.NonEmptyArray(Rule)),
  default: Schema.optionalKey(Schema.Literals(["allow", "deny"])),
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

export type Any = Network<Capability>;

type Update<N extends Capability> = <C extends Capability>(self: Network<C>) => Network<C | N>;

export const make = <N extends Capability = never>(
  ...updates: ReadonlyArray<Update<N>>
): Network<N> => updates.reduce<Network<N>>((self, update) => update(self), new NetworkClass());

const setEgress =
  <N extends Capability>(update: (egress: Egress) => Egress): Update<N> =>
  (self) =>
    new NetworkClass(self.pipe(Struct.assign({ egress: update(self.egress ?? {}) })));

const setIngress =
  <N extends Capability>(update: (ingress: Ingress) => Ingress): Update<N> =>
  (self) =>
    new NetworkClass(self.pipe(Struct.assign({ ingress: update(self.ingress ?? {}) })));

const append =
  (rules: Array.NonEmptyReadonlyArray<Rule>) =>
  (egress: Egress): Egress => ({
    ...egress,
    rules: [...(egress.rules ?? []), ...rules],
  });

export const allowDomains = (...domains: Array.NonEmptyReadonlyArray<string>) =>
  setEgress<"network.egress.allow.domain">(
    append(Array.map(domains, (domain) => Rule.cases.AllowDomain.make({ domain }))),
  );

export const denyDomains = (...domains: Array.NonEmptyReadonlyArray<string>) =>
  setEgress<"network.egress.deny.domain">(
    append(Array.map(domains, (domain) => Rule.cases.DenyDomain.make({ domain }))),
  );

export const allowAddresses = (...addresses: Array.NonEmptyReadonlyArray<string>) =>
  setEgress<"network.egress.allow.address">(
    append(Array.map(addresses, (address) => Rule.cases.AllowAddress.make({ address }))),
  );

export const denyAddresses = (...addresses: Array.NonEmptyReadonlyArray<string>) =>
  setEgress<"network.egress.deny.address">(
    append(Array.map(addresses, (address) => Rule.cases.DenyAddress.make({ address }))),
  );

export const dnsServers = (...servers: Array.NonEmptyReadonlyArray<string>) =>
  setEgress<"network.egress.dns">((egress) => ({
    ...egress,
    dnsServers: [...(egress.dnsServers ?? []), ...servers],
  }));

export const injectHeaders = (domain: string, headers: Record<string, Redacted.Redacted<string>>) =>
  setEgress<"network.egress.header" | "network.egress.inspect">((egress) => ({
    ...egress,
    headers: {
      ...egress.headers,
      [domain]: { ...egress.headers?.[domain], ...headers },
    },
  }));

export const forward = (options: { readonly from: string; readonly to: string }) =>
  setEgress<"network.egress.forward" | "network.egress.inspect">((egress) => ({
    ...egress,
    forwards: { ...egress.forwards, [options.from]: options.to },
  }));

export const blockEgress = () =>
  setEgress<"network.egress.block">((egress) => ({ ...egress, default: "deny" }));

type ProtocolCapability<P extends "http" | "socks5"> = P extends "http"
  ? "network.egress.proxy.http"
  : "network.egress.proxy.socks5";

type ProxyCapabilities<P extends EgressProxy> =
  | ProtocolCapability<P["protocol"]>
  | (P extends { readonly tls: ProxyTls } ? "network.egress.proxy.tls" : never)
  | (P extends { readonly username: string }
      ? "network.egress.proxy.auth"
      : P extends { readonly password: Redacted.Redacted<string> }
        ? "network.egress.proxy.auth"
        : never);

export const egressProxy = <const P extends EgressProxy>(proxy: P) =>
  setEgress<ProxyCapabilities<P>>((egress) => ({ ...egress, proxy }));

export const allowPublicIngress = () =>
  setIngress<"network.ingress.public">((ingress) => ({ ...ingress, public: true }));

export const denyPublicIngress = () =>
  setIngress<"network.ingress.public">((ingress) => ({ ...ingress, public: false }));

export const allowIngressFrom = (...addresses: Array.NonEmptyReadonlyArray<string>) =>
  setIngress<"network.ingress.allow.address">((ingress) => ({
    ...ingress,
    allowAddresses: [...(ingress.allowAddresses ?? []), ...addresses],
  }));

const ruleCapability = (rule: Rule): Capability =>
  Rule.match(rule, {
    AllowDomain: (): Capability => "network.egress.allow.domain",
    DenyDomain: (): Capability => "network.egress.deny.domain",
    AllowAddress: (): Capability => "network.egress.allow.address",
    DenyAddress: (): Capability => "network.egress.deny.address",
  });

const egressFields: ReadonlyArray<[keyof Egress, Capability]> = [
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

  if (proxy.tls !== undefined) required.push("network.egress.proxy.tls");

  return required;
};

export const requirements = (self: Network): ReadonlyArray<Capability> => {
  const required = Array.empty<Capability>();
  const egress = self.egress;
  const ingress = self.ingress;

  if (egress !== undefined) {
    for (const rule of egress.rules ?? []) required.push(ruleCapability(rule));

    for (const [field, capability] of egressFields) {
      if (egress[field] !== undefined) required.push(capability);
    }

    if (egress.default === "deny") required.push("network.egress.block");

    if (egress.headers !== undefined || egress.forwards !== undefined) {
      required.push("network.egress.inspect");
    }

    if (egress.proxy !== undefined) required.push(...proxyCapabilities(egress.proxy));
  }

  if (ingress !== undefined) {
    for (const [field, capability] of ingressFields) {
      if (ingress[field] !== undefined) required.push(capability);
    }
  }

  return Array.dedupe(required);
};
