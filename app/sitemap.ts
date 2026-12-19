import type { MetadataRoute } from 'next';

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = 'https://clipthat.in';
  const lastUpdated = new Date('2026-12-19T00:00:00Z');

  return [
    { url: `${baseUrl}/`, lastModified: lastUpdated },
    { url: `${baseUrl}/pricing`, lastModified: lastUpdated },
    { url: `${baseUrl}/gaming`, lastModified: lastUpdated },
    { url: `${baseUrl}/podcast`, lastModified: lastUpdated },
    { url: `${baseUrl}/clipper-hub`, lastModified: lastUpdated },
    { url: `${baseUrl}/referral`, lastModified: lastUpdated },
    { url: `${baseUrl}/support`, lastModified: lastUpdated },
    { url: `${baseUrl}/buy-tokens`, lastModified: lastUpdated },
  ];
}
