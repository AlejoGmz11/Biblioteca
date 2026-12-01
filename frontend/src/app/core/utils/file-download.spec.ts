import { formatBytes } from './file-download';

describe('formatBytes', () => {
  it('uses a decimal comma for megabytes', () => {
    expect(formatBytes(1.5 * 1024 * 1024)).toBe('1,5 MB');
    expect(formatBytes(2 * 1024 * 1024)).toBe('2,0 MB');
  });

  it('shows smaller sizes without decimals', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(820 * 1024)).toBe('820 KB');
  });

  it('is empty when the size is unknown', () => {
    expect(formatBytes(null)).toBe('');
  });
});
