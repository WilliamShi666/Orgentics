import { describe, expect, test } from 'bun:test';
import { realRuntimeTitle } from './helpers';

describe('realRuntimeTitle', () => {
  test.each(['Codex', ' Claude Code ', 'DeepSeek Harness', 'Hermes'])(
    'ignores the default runtime label %s before updating the sidebar',
    (label) => {
      expect(realRuntimeTitle(label)).toBeNull();
    },
  );

  test.each(['Codex migration', 'Review Claude Code', 'Hermes setup'])(
    'keeps a descriptive title containing a runtime name: %s',
    (title) => {
      expect(realRuntimeTitle(title)).toBe(title);
    },
  );
});
