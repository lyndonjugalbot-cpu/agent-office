import { describe, expect, it } from 'vitest';
import { SPIKE_FINDINGS } from '../../src/gate/findings.js';
import { keepsCommands, OFFLINE_NETWORK, offlineTools } from '../../src/gate/offline.js';

const FILE_TOOLS = ['Read', 'Write', 'Edit', 'NotebookEdit', 'Glob', 'Grep'];
const proven = { ...SPIKE_FINDINGS, offlineCommandPlatforms: ['darwin'] };

describe('offline tools', () => {
  it('keeps commands only where a real run proved them offline', () => {
    expect(offlineTools(proven, 'darwin')).toEqual([...FILE_TOOLS, 'Bash']);
    expect(offlineTools(proven, 'win32')).toEqual(FILE_TOOLS);
    expect(offlineTools({ ...proven, offlineCommandPlatforms: [] }, 'darwin')).toEqual(FILE_TOOLS);
  });
  it('never keeps them without the sandbox', () => {
    expect(keepsCommands(proven, 'darwin')).toBe(true);
    expect(keepsCommands({ ...proven, sandboxEnforcesWrites: false }, 'darwin')).toBe(false);
  });
  it('means this computer unless told otherwise', () =>
    expect(keepsCommands({ ...proven, offlineCommandPlatforms: [process.platform] })).toBe(true));
  it('the sandbox allows no website and does not ask', () =>
    expect(OFFLINE_NETWORK).toEqual({ allowedDomains: [], strictAllowlist: true }));
});
