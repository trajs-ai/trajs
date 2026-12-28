import type * as Sandboxes from "@distilled.cloud/e2b/sandboxes";
import type { Network, Snapshot } from "@trajs/env/build";
import { CreateSandbox } from "@trajs/env/platform";
import { ByteSize, Effect, Predicate, Record, Redacted } from "effect";

const capabilities = [
  "resources.cpuCount",
  "resources.memory",
  "network.egress.allow.address",
  "network.egress.allow.domain",
  "network.egress.block",
  "network.egress.deny.address",
  "network.egress.dns",
  "network.egress.header",
  "network.egress.inspect",
  "network.egress.proxy.auth",
  "network.egress.proxy.socks5",
  "network.egress.proxy.tls",
  "network.ingress.public",
] as const;

type Capability = (typeof capabilities)[number];

const egressProxy = ({
  address,
  username,
  password,
  tls,
}: Network.EgressProxy): Sandboxes.SandboxEgressProxyConfig => ({
  address,
  username,
  password,
  tls:
    tls === undefined ? undefined : { enabled: true, serverName: tls.servername, caCert: tls.ca },
});

const networkConfig = ({ egress, ingress }: Network.Network): Sandboxes.SandboxNetworkConfig => {
  const allowOut: Array<string> = [];
  const denyOut: Array<string> = [];

  for (const rule of egress?.rules ?? []) {
    if (Predicate.isTagged(rule, "AllowAddress")) allowOut.push(rule.address);
    else if (Predicate.isTagged(rule, "AllowDomain")) allowOut.push(rule.domain);
    else if (Predicate.isTagged(rule, "DenyAddress")) denyOut.push(rule.address);
  }

  return {
    allowPublicTraffic: ingress?.public,
    allowOut: allowOut.length === 0 ? undefined : allowOut,
    // Alchemy denies all unlisted destinations when allowOut is set and denyOut is omitted.
    denyOut: allowOut.length === 0 && denyOut.length === 0 ? undefined : denyOut,
    dnsServers: egress?.dnsServers?.slice(),
    egressProxy: egress?.proxy === undefined ? undefined : egressProxy(egress.proxy),
    rules:
      egress?.headers === undefined
        ? undefined
        : Record.map(egress.headers, (headers) => [
            { transform: { headers: Record.map(headers, Redacted.value) } },
          ]),
  };
};

const createOptions = (
  snapshot: Snapshot,
  { resources, network }: CreateSandbox.CreateOptions<Capability>,
): Sandboxes.CreateSandboxRequest => {
  const { cpuCount, memory } = resources ?? {};

  return {
    templateID: snapshot,
    cpuCount,
    memoryMB: memory === undefined ? undefined : ByteSize.toUnit(memory, "MiB"),
    allow_internet_access: network?.egress?.default === "deny" ? false : undefined,
    network: network === undefined ? undefined : networkConfig(network),
  };
};

export const platform = <R>(
  create: (request: Sandboxes.CreateSandboxRequest) => Effect.Effect<string, Error, R>,
) =>
  Effect.gen(function* () {
    const context = yield* Effect.context<R>();

    return CreateSandbox.Platform({
      capabilities,
      create: (snapshot) => (settings) =>
        Effect.suspend(() => create(createOptions(snapshot, settings))).pipe(
          Effect.provideContext(context),
        ),
    });
  });
