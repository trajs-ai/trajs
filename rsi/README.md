# RSI

Implementations of the harness-rsi paradigm for the trajs ecosystem.

A harness on its own has no preset way of running or no preset purpose: it is
assembled from the plugins supplied at startup. This family of libraries takes
the harness and presets an RSI mode of operation with the environment that goes
with it. Concretely, RSI is modeled as a harness running over a set of infra,
with the goal of eventually producing a new harness that improves on a given
set of benchmarks.

- Improvement is a trajs harness project maintained and updated in a code
  version control system.
- Evolution is running the preset benchmarks with that recursively improved
  harness and evaluating whether the results improved.
- Recursion is that updating the harness is fully automated, driven by the outer
  harness supplied at startup.

Because the RSI mode is preset, the entry point requires:

- the filesystem and process environment specified in [`env`](../env), plus a
  version control system;
- the benchmarks specified in [`eval`](../eval) as the final optimization
  target.

Everything else is free to be customized, keeping maximal flexibility.
