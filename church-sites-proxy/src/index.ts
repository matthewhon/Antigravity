/**
 * Cloudflare Worker Fallback Origin Proxy for Barnabas Website Studio (`barnabassites.com`).
 *
 * Routes wildcard church subdomains (`*.barnabassites.com`) and Cloudflare for SaaS
 * custom church domains (`www.gracechurch.org`) to the `church-sites` Cloud Run renderer:
 * - Rewrites Host to the Cloud Run service host so Cloud Run accepts arbitrary custom domains.
 * - Binds both `X-Forwarded-Host` and `__host` strictly to the verified incoming hostname
 *   (preventing host spoofing and guaranteeing per-tenant edge cache key isolation).
 * - Streams upstream bodies directly without buffering and preserves 301/302 SEO redirects.
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const incomingUrl = new URL(request.url);
    const incomingHost = incomingUrl.hostname.toLowerCase();

    try {
      const originBase = (
        env.ORIGIN_URL || 'https://church-sites-420611303326.us-central1.run.app'
      ).replace(/\/+$/, '');
      const upstreamUrl = new URL(incomingUrl.pathname + incomingUrl.search, originBase);

      const isHealthCheck = incomingUrl.pathname === '/healthz';
      if (!isHealthCheck) {
        upstreamUrl.searchParams.set('__host', incomingHost);
      }

      const upstreamHeaders = new Headers(request.headers);
      upstreamHeaders.delete('host');
      upstreamHeaders.set('X-Forwarded-Host', incomingHost);
      upstreamHeaders.set('X-Forwarded-Proto', 'https');

      const isCacheableMethod = request.method === 'GET' || request.method === 'HEAD';
      const init: RequestInit & { cf?: RequestInitCfProperties } = {
        method: request.method,
        headers: upstreamHeaders,
        redirect: 'manual',
      };

      if (!isCacheableMethod) {
        init.body = request.body;
      } else if (!isHealthCheck) {
        // Do NOT force-cache HTML on the internal Cloud Run upstream URL (which cannot be purged
        // by zone cache-purge on non-Enterprise Cloudflare plans). The `church-sites` origin serves
        // published snapshots directly from RAM via real-time Firestore listeners + versioned ETags.
        init.cf = {
          cacheEverything: false,
          cacheTtl: 0,
        };
      }

      const upstreamResponse = await fetch(upstreamUrl.toString(), init);

      const responseHeaders = new Headers(upstreamResponse.headers);
      responseHeaders.set('X-Powered-By', 'Barnabas-Sites');
      if (isCacheableMethod && !isHealthCheck && upstreamResponse.status < 400) {
        // Ensure edge/browser revalidate promptly after publishing while preserving ETag/304 speed
        const contentType = responseHeaders.get('content-type') || '';
        if (contentType.includes('text/html')) {
          responseHeaders.set('Cache-Control', 'public, max-age=0, must-revalidate');
        }
      }

      return new Response(upstreamResponse.body, {
        status: upstreamResponse.status,
        statusText: upstreamResponse.statusText,
        headers: responseHeaders,
      });
    } catch (error) {
      console.error(
        JSON.stringify({
          message: 'church-sites-proxy upstream error',
          host: incomingHost,
          path: incomingUrl.pathname,
          method: request.method,
          error: error instanceof Error ? error.message : String(error),
        })
      );
      return new Response('Temporarily unable to load church website. Please refresh shortly.', {
        status: 502,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }
  },
} satisfies ExportedHandler<Env>;
