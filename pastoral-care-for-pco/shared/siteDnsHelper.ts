/**
 * Pure DNS record formatting and host-label helpers for Custom Domains
 * (Cloudflare for SaaS). Computes exact registrar-friendly relative Host/Name
 * values alongside full FQDNs so pastors and church admins do not accidentally
 * double-append their root domain in GoDaddy, Cloudflare, Namecheap, or Squarespace.
 */
import type { SiteDomainEntry } from '../types/siteBuilder';

const TWO_PART_PUBLIC_SUFFIXES = new Set([
  'co.uk',
  'org.uk',
  'ac.uk',
  'gov.uk',
  'me.uk',
  'net.uk',
  'com.au',
  'org.au',
  'net.au',
  'edu.au',
  'asn.au',
  'co.nz',
  'org.nz',
  'net.nz',
  'govt.nz',
  'co.za',
  'org.za',
  'net.za',
  'com.br',
  'org.br',
  'net.br',
  'com.mx',
  'org.mx',
  'co.jp',
  'or.jp',
  'ne.jp',
  'co.in',
  'org.in',
  'net.in',
  'com.sg',
  'org.sg',
  'com.hk',
  'org.hk',
  'com.ph',
  'org.ph',
  'com.my',
  'org.my',
  'co.ke',
  'or.ke',
  'com.ng',
  'org.ng',
]);

export interface ParsedDomainParts {
  hostname: string;
  rootDomain: string;
  hostLabel: string;
  isApex: boolean;
  isWww: boolean;
}

export interface DomainDnsRecord {
  id: string;
  type: 'CNAME' | 'TXT';
  purpose: 'Website Traffic' | 'Domain Verification' | 'SSL Validation';
  required: boolean;
  host: string;
  fqdn: string;
  value: string;
  ttl: string;
  proxyNote?: string;
  description: string;
}

export interface DomainDnsPlan extends ParsedDomainParts {
  cnameTarget: string;
  records: DomainDnsRecord[];
  plainTextSummary: string;
}

function cleanHostname(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/\.+$/, '');
}

/**
 * Splits a hostname into its registrable root domain and relative DNS Host label.
 * Examples:
 * - "www.vbcrowlett.com" -> rootDomain: "vbcrowlett.com", hostLabel: "www", isApex: false
 * - "vbcrowlett.com"     -> rootDomain: "vbcrowlett.com", hostLabel: "@",   isApex: true
 * - "give.vbcrowlett.com"-> rootDomain: "vbcrowlett.com", hostLabel: "give",isApex: false
 * - "www.grace.org.uk"   -> rootDomain: "grace.org.uk",   hostLabel: "www", isApex: false
 */
export function parseDomainParts(rawHostname: string): ParsedDomainParts {
  const hostname = cleanHostname(rawHostname);
  const labels = hostname.split('.').filter(Boolean);

  if (labels.length <= 2) {
    return {
      hostname,
      rootDomain: hostname,
      hostLabel: '@',
      isApex: true,
      isWww: false,
    };
  }

  const lastTwo = `${labels[labels.length - 2]}.${labels[labels.length - 1]}`;
  const rootLabelCount = TWO_PART_PUBLIC_SUFFIXES.has(lastTwo) ? 3 : 2;

  if (labels.length <= rootLabelCount) {
    return {
      hostname,
      rootDomain: hostname,
      hostLabel: '@',
      isApex: true,
      isWww: false,
    };
  }

  const rootDomain = labels.slice(-rootLabelCount).join('.');
  const hostLabel = labels.slice(0, labels.length - rootLabelCount).join('.');

  return {
    hostname,
    rootDomain,
    hostLabel,
    isApex: false,
    isWww: hostLabel === 'www',
  };
}

/**
 * Converts a full DNS record name (e.g. "_cf-custom-hostname.www.vbcrowlett.com")
 * into the relative Host/Name expected by GoDaddy, Cloudflare, Namecheap, and Squarespace
 * (e.g. "_cf-custom-hostname.www").
 */
export function toRelativeDnsHost(rawRecordName: string, rootDomain: string): string {
  const recordName = cleanHostname(rawRecordName);
  const root = cleanHostname(rootDomain);
  if (!recordName) return '@';
  if (!root || recordName === root) return '@';
  const suffix = `.${root}`;
  if (recordName.endsWith(suffix)) {
    const trimmed = recordName.slice(0, -suffix.length);
    return trimmed || '@';
  }
  return recordName;
}

/**
 * Builds the complete, structured DNS record checklist and plain-text copyable
 * instructions for a church's custom domain entry.
 */
export function buildDomainDnsPlan(
  domain: SiteDomainEntry,
  fallbackCnameTarget: string
): DomainDnsPlan {
  const parts = parseDomainParts(domain.hostname);
  const target = cleanHostname(domain.cnameTarget || fallbackCnameTarget);
  const records: DomainDnsRecord[] = [
    {
      id: 'cname-primary',
      type: 'CNAME',
      purpose: 'Website Traffic',
      required: true,
      host: parts.hostLabel,
      fqdn: parts.hostname,
      value: target,
      ttl: 'Auto (or 1 hour)',
      proxyNote: 'DNS Only (Gray Cloud) if using Cloudflare',
      description: parts.isApex
        ? `Points your root domain (${parts.hostname}) to Barnabas hosting. Requires a DNS provider that supports CNAME flattening, ALIAS, or ANAME at @.`
        : `Points ${parts.hostname} to Barnabas hosting and enables automatic SSL.`,
    },
  ];

  const txtName = domain.txtVerificationName?.trim();
  const txtValue = domain.txtVerificationValue?.trim();
  if (txtName && txtValue) {
    const cleanTxtFqdn = cleanHostname(txtName);
    records.push({
      id: 'txt-ownership',
      type: 'TXT',
      purpose: 'Domain Verification',
      required: true,
      host: toRelativeDnsHost(cleanTxtFqdn, parts.rootDomain),
      fqdn: cleanTxtFqdn,
      value: txtValue,
      ttl: 'Auto',
      description:
        'Verifies that your church owns this domain so SSL certificates can be issued and renewed automatically.',
    });
  }

  const sslName = domain.sslValidationName?.trim();
  const sslValue = domain.sslValidationValue?.trim();
  if (
    sslName &&
    sslValue &&
    (cleanHostname(sslName) !== cleanHostname(txtName || '') || sslValue !== txtValue)
  ) {
    const cleanSslFqdn = cleanHostname(sslName);
    records.push({
      id: 'txt-ssl',
      type: 'TXT',
      purpose: 'SSL Validation',
      required: true,
      host: toRelativeDnsHost(cleanSslFqdn, parts.rootDomain),
      fqdn: cleanSslFqdn,
      value: sslValue,
      ttl: 'Auto',
      description: 'Validates HTTPS / SSL certificate issuance for your custom domain.',
    });
  }

  const lines: string[] = [
    `DNS Records for ${parts.hostname}`,
    `Root Domain: ${parts.rootDomain}`,
    '',
    'Add the following DNS records at your domain registrar (GoDaddy, Cloudflare, Namecheap, Squarespace, etc.):',
    '',
  ];

  records.forEach((rec, idx) => {
    lines.push(`${idx + 1}. ${rec.type} Record (${rec.purpose})`);
    lines.push(`   Name / Host: ${rec.host}`);
    if (rec.fqdn !== rec.host) {
      lines.push(`   Full Name (if required by your DNS host): ${rec.fqdn}`);
    }
    lines.push(`   Value / Target: ${rec.value}`);
    lines.push(`   TTL: ${rec.ttl}`);
    if (rec.proxyNote) {
      lines.push(`   Cloudflare Proxy: ${rec.proxyNote}`);
    }
    lines.push('');
  });

  lines.push(
    `Note: Most DNS providers automatically append ".${parts.rootDomain}" to the Name / Host field. Remove any conflicting A or CNAME record on "${parts.hostLabel}" before saving.`
  );
  if (parts.isApex) {
    lines.push(
      `Root Domain Tip: If your registrar does not support CNAME/ALIAS on "@", add "www.${parts.hostname}" instead and forward ${parts.hostname} -> https://www.${parts.hostname}.`
    );
  } else if (parts.isWww) {
    lines.push(
      `Optional Tip: Forward ${parts.rootDomain} -> https://${parts.hostname} in your registrar so visitors who omit "www" arrive at your site automatically.`
    );
  }

  return {
    ...parts,
    cnameTarget: target,
    records,
    plainTextSummary: lines.join('\n'),
  };
}
