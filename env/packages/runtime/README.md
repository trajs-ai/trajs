# @trajs/env-runtime

`Runtime.make(launch, { capabilities })` checks the requested capabilities before calling `launch`. The provider resolves `snapshot.artifact.reference`, verifies the digest, and starts `snapshot.start.cmd` with the requested environment and resource limits. The provider registers cleanup for partially acquired resources in the supplied Effect scope.

`runtime.start(snapshot, options)` returns an instance once its main process is running and its optional readiness command exits with code 0. The runtime executes the command inside the instance and retries unsuccessful exits every 250 ms. `startupTimeout` defaults to 30 seconds and covers both launch and readiness. An early exit, failed probe execution, or elapsed deadline fails startup with `StartError`. Failed and interrupted starts close their own scope immediately.

The process host, file system, and file handles belong to the same instance. `instance.wait` observes the main process exit. Concurrent calls to `instance.stop` share one operation. Closing the caller's scope stops the instance if needed and releases provider resources. Call `stop` explicitly to handle an `InstanceError` from shutdown.
