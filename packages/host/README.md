# dsh-adaptive-vision-host

Host-side Cordis plugin for `dsh-adaptive-vision`. It owns image admission and authorization, per-step model-capability routing, native image restoration, the visual delegation Tool, isolated subagent execution, and same-origin image routes.

This package intentionally exposes only two entry points:

- `dsh-adaptive-vision-host` installs the Host plugin.
- `dsh-adaptive-vision-host/protocol` contains the stable Host/Client constants, reference parser, and wire types.

End users normally install the `dsh-adaptive-vision` Bundle instead of installing this package directly. Model credentials remain owned by DeepSeek Harness.
