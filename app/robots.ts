import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = 'https://clipthat.in';

  return {
    rules: [
      {
        userAgent: '*',
        allow: [
          '/',
          '/pricing',
          '/gaming',
          '/podcast',
          '/clipper-hub',
          '/referral',
          '/support',
          '/buy-tokens',
        ],
        disallow: [
          '/admin/',
          '/api/',
          '/dashboard/',
          '/generate/',
          '/generations/',
          '/your-videos/',
          '/settings/',
          '/auth/',
          '/signup/',
        ],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
    host: baseUrl,
  };
}
