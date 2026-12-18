# Pixel Router

Register an instance in the provider configuration. No server defaults change.

```ts
import { PixelRouterProvider } from '@reaatech/media-pipeline-mcp-pixelrouter';

const provider = new PixelRouterProvider({
  apiKey: process.env.PIXELROUTER_API_KEY!,
  imageLimitUsd: 0.25,
  videoLimitUsd: 2,
});
const output = await provider.execute({
  operation: 'image.generate',
  params: { prompt: 'A lake at dawn', aspect_ratio: '16:9' },
  config: {},
});
```

Use a sandbox key to receive saved samples. For a clip use video.generate. Both operations accept text, an optional model ID (default auto) and aspect_ratio. Live video also accepts duration in seconds.

Live requests send prompts to Pixel Router and the selected provider and charge your account. Configure outputHosts with exact trusted public CDN hostnames before using live keys. Other hosts and redirects fail. An unavailable download can still incur charges. Consume the returned stream once and use skip cache mode. For routing, estimates use the per-output ceiling in live mode and zero in sandbox. Receipt costs are reported on completion. Check activity before retrying failed jobs.
