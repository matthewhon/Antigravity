/**
 * Verification tests for SSRF guards, custom domain validation, reserved subdomains,
 * and AI address normalization (specifically guarding against the church-name-in-city bug).
 */
import assert from 'node:assert/strict';
import {
  isPrivateOrReservedIp,
  isValidCustomHostname,
  isValidSubdomain,
  normalizeAndValidateAddress,
  validateExternalCrawlUrl,
  validateExtractedSitePayload,
} from './siteValidation';

// 1. SSRF Private IP & Hostname Protection
assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
assert.equal(isPrivateOrReservedIp('10.0.0.5'), true);
assert.equal(isPrivateOrReservedIp('192.168.1.10'), true);
assert.equal(isPrivateOrReservedIp('172.16.0.1'), true);
assert.equal(isPrivateOrReservedIp('::1'), true);
assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);

assert.equal(validateExternalCrawlUrl('http://localhost:8080').ok, false);
assert.equal(validateExternalCrawlUrl('http://169.254.169.254/latest/meta-data').ok, false);
assert.equal(validateExternalCrawlUrl('file:///etc/passwd').ok, false);
assert.equal(validateExternalCrawlUrl('www.vbcrowlett.com').ok, true);

// 2. Subdomain & Custom Hostname Guards
assert.equal(isValidSubdomain('admin').ok, false);
assert.equal(isValidSubdomain('pastoralcare').ok, false);
assert.equal(isValidSubdomain('vbcrowlett').ok, true);
assert.equal(isValidCustomHostname('https://www.vbcrowlett.com/visit').hostname, 'www.vbcrowlett.com');
assert.equal(isValidCustomHostname('https://www.vbcrowlett.com/visit').ok, true);
assert.equal(isValidCustomHostname('127.0.0.1').ok, false);

// 3. Guard Against White Oak Media's "Victory Baptist Church, TX" Address Extraction Bug
const fixedAddr = normalizeAndValidateAddress(
  {
    street: '6821 Lakeview Parkway',
    city: 'Victory Baptist Church', // Simulated LLM extraction artifact
    state: 'TX',
    zip: '75089',
  },
  'Victory Baptist Church',
  'Visit us at 6821 Lakeview Pkwy, Rowlett, TX 75089 every Sunday!'
);
assert.equal(fixedAddr.city, 'Rowlett');
assert.equal(fixedAddr.state, 'TX');
assert.equal(fixedAddr.zip, '75089');

// 4. Full Extracted Payload Normalization
const payload = validateExtractedSitePayload(
  {
    churchName: 'Victory Baptist Church',
    address: { street: '6821 Lakeview Parkway', city: 'Victory Baptist Church', state: 'tx', zip: '75089-1234' },
    legacyRedirects: [
      { fromPath: '/home-page', toPath: '/' },
      { fromPath: '/upcoming-events', toPath: '/events' },
    ],
  },
  'Victory Baptist Church',
  'Located at 6821 Lakeview Parkway, Rowlett, TX 75089.'
);
assert.equal(payload.address.city, 'Rowlett');
assert.equal(payload.address.state, 'TX');
assert.equal(payload.legacyRedirects.length, 2);

console.log('✓ All siteValidation tests passed!');
