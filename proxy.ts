import createMiddleware from 'next-intl/middleware';
import { routing } from './i18n/routing';

export default createMiddleware(routing);

export const config = {
  // Skip API routes, Next internals, and static/metadata files. Generated
  // share images (…/opengraph-image) are skipped too: Next links them with the
  // locale prefix (/el/…), which the locale redirect would otherwise bounce.
  matcher: ['/((?!api|_next|.*\\..*|.*opengraph-image).*)'],
};
