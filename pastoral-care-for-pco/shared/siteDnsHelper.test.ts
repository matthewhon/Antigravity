/**
 * Unit tests for custom-domain DNS record parsing and registrar host formatting.
 */
import assert from 'node:assert/strict';
import {
  buildDomainDnsPlan,
  parseDomainParts,
  toRelativeDnsHost,
} from './siteDnsHelper';
import type { SiteDomainEntry } from '../types/siteBuilder';

// 1. Standard www subdomain
const wwwParts = parseDomainParts('www.vbcrowlett.com');
assert.deepEqual(wwwParts, {
  hostname: 'www.vbcrowlett.com',
  rootDomain: 'vbcrowlett.com',
  hostLabel: 'www',
  isApex: false,
  isWww: true,
});

// 2. Apex / root domain
const apexParts = parseDomainParts('vbcrowlett.com');
assert.deepEqual(apexParts, {
  hostname: 'vbcrowlett.com',
  rootDomain: 'vbcrowlett.com',
  hostLabel: '@',
  isApex: true,
  isWww: false,
});

// 3. Non-www custom subdomain & nested subdomain
const customSub = parseDomainParts('give.vbcrowlett.com');
assert.equal(customSub.rootDomain, 'vbcrowlett.com');
assert.equal(customSub.hostLabel, 'give');
assert.equal(customSub.isApex, false);
assert.equal(customSub.isWww, false);

const nestedSub = parseDomainParts('youth.east.vbcrowlett.com');
assert.equal(nestedSub.rootDomain, 'vbcrowlett.com');
assert.equal(nestedSub.hostLabel, 'youth.east');
assert.equal(nestedSub.isApex, false);

// 4. Multi-part public suffixes (.org.uk, .com.au)
const ukWww = parseDomainParts('www.gracechurch.org.uk');
assert.deepEqual(ukWww, {
  hostname: 'www.gracechurch.org.uk',
  rootDomain: 'gracechurch.org.uk',
  hostLabel: 'www',
  isApex: false,
  isWww: true,
});

const ukApex = parseDomainParts('gracechurch.org.uk');
assert.deepEqual(ukApex, {
  hostname: 'gracechurch.org.uk',
  rootDomain: 'gracechurch.org.uk',
  hostLabel: '@',
  isApex: true,
  isWww: false,
});

// 5. Relative TXT host stripping
assert.equal(
  toRelativeDnsHost('_cf-custom-hostname.www.vbcrowlett.com', 'vbcrowlett.com'),
  '_cf-custom-hostname.www'
);
assert.equal(
  toRelativeDnsHost('_cf-custom-hostname.vbcrowlett.com', 'vbcrowlett.com'),
  '_cf-custom-hostname'
);
assert.equal(
  toRelativeDnsHost('_cf-custom-hostname.www.gracechurch.org.uk.', 'gracechurch.org.uk'),
  '_cf-custom-hostname.www'
);
assert.equal(
  toRelativeDnsHost('vbcrowlett.com', 'vbcrowlett.com'),
  '@'
);

// 6. Full DNS plan with CNAME + Ownership TXT + distinct SSL Validation TXT
const entry: SiteDomainEntry = {
  hostname: 'www.vbcrowlett.com',
  isPrimary: true,
  status: 'pending_dns',
  cnameTarget: 'sites.barnabassites.com',
  txtVerificationName: '_cf-custom-hostname.www.vbcrowlett.com',
  txtVerificationValue: 'cf-token-1234',
  sslValidationName: '_acme-challenge.www.vbcrowlett.com',
  sslValidationValue: 'acme-token-5678',
};

const plan = buildDomainDnsPlan(entry, 'sites.barnabassites.com');
assert.equal(plan.records.length, 3);
assert.equal(plan.records[0].type, 'CNAME');
assert.equal(plan.records[0].host, 'www');
assert.equal(plan.records[0].value, 'sites.barnabassites.com');

assert.equal(plan.records[1].type, 'TXT');
assert.equal(plan.records[1].purpose, 'Domain Verification');
assert.equal(plan.records[1].host, '_cf-custom-hostname.www');
assert.equal(plan.records[1].fqdn, '_cf-custom-hostname.www.vbcrowlett.com');
assert.equal(plan.records[1].value, 'cf-token-1234');

assert.equal(plan.records[2].type, 'TXT');
assert.equal(plan.records[2].purpose, 'SSL Validation');
assert.equal(plan.records[2].host, '_acme-challenge.www');
assert.equal(plan.records[2].value, 'acme-token-5678');

assert.ok(plan.plainTextSummary.includes('Name / Host: www'));
assert.ok(plan.plainTextSummary.includes('Name / Host: _cf-custom-hostname.www'));
assert.ok(plan.plainTextSummary.includes('Value / Target: sites.barnabassites.com'));

// 7. Duplicate SSL validation TXT matching ownership TXT is deduplicated
const dedupPlan = buildDomainDnsPlan(
  {
    ...entry,
    sslValidationName: '_cf-custom-hostname.www.vbcrowlett.com',
    sslValidationValue: 'cf-token-1234',
  },
  'sites.barnabassites.com'
);
assert.equal(dedupPlan.records.length, 2);

console.log('✓ All siteDnsHelper tests passed!');
