import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TOOL_CATEGORIES, TOOLS, findTool } from './registry';
import { parseToolHash, toolHref } from './toolRoute';
import { ToolList } from './ToolList';

describe('tool registry', () => {
  it('gives every tool a unique, URL-safe id and a known category', () => {
    const ids = TOOLS.map((tool) => tool.id);
    expect(new Set(ids).size).toBe(ids.length);
    const categories = new Set(TOOL_CATEGORIES.map((category) => category.id));
    for (const tool of TOOLS) {
      expect(parseToolHash(toolHref(tool.id))).toBe(tool.id);
      expect(categories.has(tool.category)).toBe(true);
      expect(findTool(tool.id)).toBe(tool);
    }
  });

  it('ignores hashes that are not tool links', () => {
    expect(parseToolHash('')).toBeNull();
    expect(parseToolHash('#/')).toBeNull();
    expect(parseToolHash('#/tools/')).toBeNull();
    expect(parseToolHash('#/tools/../x')).toBeNull();
    expect(parseToolHash('#/tools/Compress')).toBeNull();
    expect(findTool('missing')).toBeNull();
  });

  it('renders links on the landing page and buttons in the editor', () => {
    const links = renderToStaticMarkup(<ToolList />);
    expect(links).toContain('href="#/tools/compress"');
    expect(links).toContain('Server');
    const buttons = renderToStaticMarkup(<ToolList onSelect={() => {}} />);
    expect(buttons).not.toContain('href=');
    expect(buttons).toContain('type="button"');
  });
});
