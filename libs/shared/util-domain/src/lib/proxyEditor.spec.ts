import { describe, expect, it } from 'vitest';
import { parseManualProxyInput } from './proxyEditor';

describe('parseManualProxyInput', () => {
  it('parses URL with scheme, credentials, and remark', () => {
    expect(
      parseManualProxyInput('socks5://alice:s3cr3t@203.0.113.10:1080#US%20Res')
    ).toEqual({
      protocol: 'socks5',
      host: '203.0.113.10',
      port: 1080,
      username: 'alice',
      password: 's3cr3t',
      suggestedName: 'US Res',
    });

    expect(parseManualProxyInput('http://proxy.example.com:8080')).toEqual({
      protocol: 'http',
      host: 'proxy.example.com',
      port: 8080,
    });
  });

  it('parses colon-delimited host:port:user:pass preserving colons in password', () => {
    expect(parseManualProxyInput('1.2.3.4:1080:user:pa:ss')).toEqual({
      host: '1.2.3.4',
      port: 1080,
      username: 'user',
      password: 'pa:ss',
    });
  });

  it('parses @-delimited user:pass@host:port and host:port@user:pass', () => {
    expect(parseManualProxyInput('user:pass@1.2.3.4:1080')).toEqual({
      host: '1.2.3.4',
      port: 1080,
      username: 'user',
      password: 'pass',
    });

    expect(parseManualProxyInput('1.2.3.4:1080@user:pass')).toEqual({
      host: '1.2.3.4',
      port: 1080,
      username: 'user',
      password: 'pass',
    });
  });

  it('parses bracketed IPv6 and whitespace-delimited columns', () => {
    expect(parseManualProxyInput('[2001:db8::1]:1080')).toEqual({
      host: '2001:db8::1',
      port: 1080,
    });

    expect(parseManualProxyInput('1.2.3.4 1080 user pass')).toEqual({
      host: '1.2.3.4',
      port: 1080,
      username: 'user',
      password: 'pass',
    });
  });

  it('returns null for plain hostnames without port or unsupported schemes', () => {
    expect(parseManualProxyInput('203.0.113.10')).toBeNull();
    expect(parseManualProxyInput('proxy.example.com')).toBeNull();
    expect(parseManualProxyInput('vless://uuid@example.com:443')).toBeNull();
  });
});
