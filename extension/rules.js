export class InterfaceError extends Error {
  constructor(code, line) {
    super(code);
    this.code = code;
    this.line = line;
  }
}

const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function bypassRules(text) {
  const rules = new Set();
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim().toLowerCase();
    if (!line) continue;
    try {
      const [address, bits, extra] = line.split('/');
      if (extra !== undefined || /[\s@?#%\\;,<>]/.test(address)) throw new Error();
      const ipv6 = address.includes(':');
      const numeric = /^\d+(?:\.\d+){3}$/.test(address);
      if (bits !== undefined && (!(ipv6 || numeric) || !/^\d{1,3}$/.test(bits) || Number(bits) > (ipv6 ? 128 : 32))) {
        throw new Error();
      }
      if (ipv6) {
        const bare = address.startsWith('[') && address.endsWith(']') ? address.slice(1, -1) : address;
        if (!/^[\da-f:.]+$/.test(bare)) throw new Error();
        const canonical = new URL(`http://[${bare}]/`).hostname;
        rules.add(bits === undefined ? canonical : `${canonical.slice(1, -1)}/${Number(bits)}`);
      } else if (numeric) {
        const parts = address.split('.');
        if (parts.some(part => Number(part) > 255 || String(Number(part)) !== part)) throw new Error();
        rules.add(bits === undefined ? address : `${address}/${Number(bits)}`);
      } else {
        const wildcard = address.startsWith('*.');
        const name = (wildcard ? address.slice(2) : address).replace(/\.$/, '');
        if (!name || name.includes('*') || /[\[\]~!$&'()+={}]/.test(name)) throw new Error();
        const host = new URL(`http://${name}/`).hostname;
        if (!host.split('.').every(part => label.test(part)) || host.length > 253 || /^\d+\.\d+\.\d+\.\d+$/.test(host)) throw new Error();
        for (const rule of [host, `${host}.`]) rules.add(wildcard ? `*.${rule}` : rule);
      }
    } catch {
      throw new InterfaceError('invalidRule', index + 1);
    }
  }
  return [...rules];
}
