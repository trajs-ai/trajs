import { Containerfile, Template } from "@trajs/env/build";
import { Effect } from "effect";
import { expect, test } from "vite-plus/test";

import { buildOptions } from "#/internal/build-image.ts";

const options = (start?: Template.Build["start"]) => {
  const template = Template.make({ containerfile: Containerfile.make("alpine"), start });

  return Effect.runSync(buildOptions({ start: template.start }));
};

test("leaves startup to E2B unless the template specifies a command", () => {
  expect(options().startCmd).toBeUndefined();
  expect(options().readyCmd).toBeUndefined();

  const settings = options({ cmd: ["node", "app's entry.js", "$HOME"] });

  expect(settings.startCmd).toBe("'node' 'app'\\''s entry.js' '$HOME'");
  expect(settings.readyCmd).toBeUndefined();
});

test("translates readiness conditions into E2B commands", () => {
  const readyCmd = (ready: NonNullable<Template.Build["start"]>["ready"]) =>
    options({ cmd: ["app"], ready }).readyCmd;

  expect(readyCmd({ _tag: "Command", cmd: ["check", "a b"] })).toBe("'check' 'a b'");
  expect(readyCmd({ _tag: "File", path: "/tmp/ready" })).toBe("'test' '-f' '/tmp/ready'");
  expect(readyCmd({ _tag: "Process", name: "nginx" })).toBe("'pgrep' '-x' '--' 'nginx'");
  expect(readyCmd({ _tag: "Port", port: 3000 })).toBe("'ss' '-Hltn' 'sport = :3000' | grep -q .");
  expect(readyCmd({ _tag: "Delay", seconds: 1.5 })).toBe("'sleep' '1.5'");

  const url = "http://localhost/it's-ready";
  const curl =
    "'curl' '-s' '-o' '/dev/null' '-w' '%{http_code}' '--' 'http://localhost/it'\\''s-ready'";

  expect(readyCmd({ _tag: "URL", url })).toBe(`${curl} | 'grep' '-Fxq' '200'`);
  expect(readyCmd({ _tag: "URL", url, status: 204 })).toBe(`${curl} | 'grep' '-Fxq' '204'`);
});
