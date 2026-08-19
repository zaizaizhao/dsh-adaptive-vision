# dsh-adaptive-vision

`dsh-adaptive-vision` is a three-package pnpm monorepo for model-aware image routing in DeepSeek Harness. Users install the `dsh-adaptive-vision` bundle; that bundle installs a separate Host plugin and Web Client plugin.

- A parent model that explicitly declares `text` and `image` input receives the authorized Harness image attachment natively. The delegation Tool and its prompt section are removed from that request.
- A text-only parent, or a route with unknown modality metadata, receives a stable text asset reference and can call an isolated visual subagent.
- Sent user messages continue to display images in the Web UI on either route.
- `visionProvider` and `visionModel` reference an existing Harness model route. No package owns API-key, endpoint, header, or credential configuration.

See [README.zh-CN.md](./README.zh-CN.md) for the complete installation guide, configuration table, lifecycle explanation, security policy, verification steps, and the historical-image limitation when switching an already multimodal Session back to a text-only model.

## Workspace packages

```text
packages/
├── host/      dsh-adaptive-vision-host: assets, routing, Tool, subagent, HTTP
├── client/    dsh-adaptive-vision-client: intake, projection, presentation
└── bundle/    dsh-adaptive-vision: installable profile patch and dependencies
```

The dependency direction is deliberate:

```text
dsh-adaptive-vision (bundle)
├── dsh-adaptive-vision-host
└── dsh-adaptive-vision-client
       └── build-time use of host/protocol only
```

The Client does not import Host routing, storage, or execution implementation. The Host publishes the small `./protocol` interface shared by the browser build.

## Development

```bash
pnpm install
pnpm run check
```

`pnpm run check` includes type checking, unit tests, builds, package-format linting, and a clean install from the three generated tarballs. Run the assembled Harness smoke separately when a compatible checkout is available:

```bash
DSH_REPO=../deepseek-harness pnpm run verify:harness
```

Run both gates before publishing:

```bash
DSH_REPO=../deepseek-harness pnpm run release:check
```

See [RELEASING.md](./RELEASING.md) for the clean-tree, version, tag, publication-order, and post-publication checks.

Install the linked bundle checkout into a Web profile:

```bash
cd ../deepseek-harness
pnpm dsh plugin --profile web add \
  ../dsh-adaptive-vision/packages/host \
  ../dsh-adaptive-vision/packages/client \
  ../dsh-adaptive-vision/packages/bundle
```

The Host and Client warnings about a missing `dsh.bundle` are expected: they are installed as plain profile dependencies, while only the Bundle becomes a profile layer. A registry installation needs only `dsh-adaptive-vision` because pnpm resolves its published dependencies normally.

Select an existing Harness vision route without moving its credentials into this plugin:

```bash
export DSH_VISION_PROVIDER=your-existing-provider
export DSH_VISION_MODEL=your-existing-vision-model
pnpm dsh --profile web
```

The Bundle mounts both the Host and Client Loader rows. After all three packages are published, users install only the bundle:

```bash
dsh plugin --profile web add dsh-adaptive-vision
```

## Compatibility

Developed against DeepSeek Harness `0.1.0-rc.5` at commit `60e1c9bf7ba11021322b103b6604de83605dc8b6`, with Node.js `^22.19.0` or `>=24`.

DeepSeek Harness is pre-release software. Re-run the build, package, configuration-dump, native-model, text-model, switch, and resume checks after a Harness upgrade.

## License

MIT
