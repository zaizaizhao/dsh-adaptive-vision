# dsh-adaptive-vision

Installable DeepSeek Harness Bundle for adaptive image routing. This package contains the profile patch and depends on:

- `dsh-adaptive-vision-host` for Host behavior.
- `dsh-adaptive-vision-client` for Web image intake and presentation.

Install after all three packages have been published:

```bash
dsh plugin --profile web add dsh-adaptive-vision
```

Set `DSH_VISION_PROVIDER` and `DSH_VISION_MODEL` to identifiers already configured in Harness. This Bundle and its runtime packages do not accept or manage API keys.
