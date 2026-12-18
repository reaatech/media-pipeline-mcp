import {
  MediaProvider,
  type ProviderInput,
  type ProviderOutput,
  type CostEstimate,
} from '@reaatech/media-pipeline-mcp-provider-core';
import { generate } from './media.js';

export interface PixelRouterConfig {
  apiKey: string;
  imageLimitUsd: number;
  videoLimitUsd: number;
  /** Exact trusted HTTPS CDN hostnames for live downloads. */
  outputHosts?: string[];
  request?: typeof fetch;
}

export class PixelRouterProvider extends MediaProvider {
  readonly name = 'pixelrouter';
  readonly supportedOperations = ['image.generate', 'video.generate'];
  private readonly options: PixelRouterConfig;

  constructor(options: PixelRouterConfig) {
    super();
    this.options = options;
  }
  private settings({ operation, params }: ProviderInput) {
    if (!this.supportedOperations.includes(operation)) throw new Error('Unsupported operation');
    const type = operation === 'image.generate' ? 'image' : 'video';
    const limit = type === 'image' ? this.options.imageLimitUsd : this.options.videoLimitUsd;
    if (!Number.isFinite(limit) || limit <= 0) throw new Error('Invalid spending limit');
    if (typeof params.prompt !== 'string' || !params.prompt.trim())
      throw new Error('Missing prompt');
    for (const field of Object.keys(params)) {
      if (
        !['prompt', 'model', 'aspect_ratio', ...(type === 'video' ? ['duration'] : [])].includes(
          field
        )
      )
        throw new Error('Unsupported text generation option: ' + field);
    }
    return { type, limit, prompt: params.prompt } as const;
  }

  // The configured maximum is a conservative estimate. Execution bills the returned receipt.
  async estimateCost(input: ProviderInput): Promise<CostEstimate> {
    const { limit } = this.settings(input);
    return { costUsd: this.options.apiKey.startsWith('pr_test_') ? 0 : limit, currency: 'USD' };
  }

  async execute(input: ProviderInput): Promise<ProviderOutput> {
    const { type, limit, prompt } = this.settings(input);
    const { apiKey: key, outputHosts = [], request = fetch } = this.options;
    const { model, aspect_ratio, duration } = input.params;
    if (!key.startsWith('pr_test_') && !outputHosts.length)
      throw new Error('Configure trusted output hosts before live generation');
    const job = await generate(
      {
        type,
        prompt,
        model: model == null ? 'auto' : String(model),
        aspect_ratio: aspect_ratio == null ? '16:9' : String(aspect_ratio),
        duration: duration == null ? undefined : Number(duration),
      },
      { key, limit, request }
    );
    if (!job.sandbox && !outputHosts.includes(new URL(job.url).hostname))
      throw new Error('Untrusted output host');
    const asset = await request(job.url, { redirect: 'error', signal: AbortSignal.timeout(90000) });
    const mimeType = asset.headers.get('content-type')?.split(';')[0].trim() ?? '';
    if (
      !asset.ok ||
      !asset.body ||
      !(type === 'image' ? ['image/png', 'image/jpeg', 'image/webp'] : ['video/mp4']).includes(
        mimeType
      )
    )
      throw new Error('Invalid Pixel Router media');
    return {
      data: asset.body,
      mimeType,
      costUsd: job.costUsd,
      metadata: { model: job.model, receipt: job.id, sandbox: job.sandbox },
    };
  }
}
