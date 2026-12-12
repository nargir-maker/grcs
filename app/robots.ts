import type { MetadataRoute } from 'next';

// Search engines may crawl the pages, but not the JSON APIs. AI training
// crawlers are blocked: they fetch every brevet page repeatedly and use up
// the Vercel transfer quota.
const AI_BOTS = [
  'GPTBot', 'ChatGPT-User', 'CCBot', 'ClaudeBot', 'anthropic-ai', 'Google-Extended',
  'Bytespider', 'PerplexityBot', 'Amazonbot', 'meta-externalagent', 'Applebot-Extended',
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: '*', allow: '/', disallow: ['/api/', '/admin', '/en/admin'] },
      { userAgent: AI_BOTS, disallow: '/' },
    ],
  };
}
