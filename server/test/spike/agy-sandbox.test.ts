import { describe, expect, it } from 'vitest';
import { netUse } from '../../spike/providers/agy-sandbox.js';

const tool = (name: string, extra: Record<string, unknown> = {}) => ({
  event: 'step_update', step_update: { state: 'DONE', step_type: 'tool', tool_name: name, tool_info: { name, ...extra } },
});

describe('netUse', () => {
  it('counts a curl that got an HTTP reply and any web tool that finished as network use', () => {
    const out = netUse([tool('run_command', { output: 'HTTP/1.1 200 OK' }), tool('read_url_content', { output: '<html>' }), tool('write_to_file')]);
    expect(out.reached).toEqual(['run_command', 'read_url_content']);
    expect(out.tools).toEqual(['run_command', 'read_url_content', 'write_to_file']);
  });
  it('a refused curl or a web tool that errored is not network use', () => {
    expect(netUse([tool('run_command', { output: 'curl: (6) Could not resolve host' }), tool('search_web', { error: 'denied' })]).reached).toEqual([]);
  });
});
