/** Must match toolchain/versions.json and toolchain/typst-packages.lock.json (asserted by tests). */
export const TYPST_VERSION = '0.15.1';

export const TYPST_REQUIRED_PACKAGES = [
  { name: 'touying', version: '0.8.1' },
  { name: 'fletcher', version: '0.6.0' },
  { name: 'cetz', version: '0.5.3' },
] as const;
