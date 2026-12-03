import DOMPurify from 'dompurify';

/**
 * Sanitizes untrusted or rich-text HTML before rendering via dangerouslySetInnerHTML.
 * Strips <script>, inline event handlers (onerror/onclick), javascript: URLs, and
 * unsafe embeds while preserving standard formatting, links, tables, and images.
 */
export function sanitizeHtml(dirty: string | null | undefined): string {
  if (!dirty) return '';
  return DOMPurify.sanitize(dirty, {
    USE_PROFILES: { html: true },
    ADD_ATTR: ['target', 'rel', 'style', 'class'],
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'textarea', 'select'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'onblur'],
  });
}

/**
 * Escapes plain text for safe interpolation into HTML attributes or text nodes.
 */
export function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
