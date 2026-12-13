import { TOOL_CATEGORIES, TOOLS } from './registry';
import { toolHref } from './toolRoute';
import type { ToolDefinition } from './types';

/**
 * Tools grouped by category. Renders links on the landing page (so each
 * tool has a shareable URL) and buttons inside the editor.
 */
export function ToolList({
  onSelect,
  headingLevel = 'h2',
}: {
  readonly onSelect?: (tool: ToolDefinition) => void;
  readonly headingLevel?: 'h2' | 'h3';
}) {
  const Heading = headingLevel;
  return (
    <div className="tool-list">
      {TOOL_CATEGORIES.map((category) => {
        const tools = TOOLS.filter((tool) => tool.category === category.id);
        if (tools.length === 0) return null;
        const headingId = `tool-category-${category.id}`;
        return (
          <section
            key={category.id}
            className="tool-category"
            aria-labelledby={headingId}
          >
            <Heading id={headingId} className="tool-category-label">
              {category.label}
            </Heading>
            <ul>
              {tools.map((tool) => (
                <li key={tool.id}>
                  {onSelect ? (
                    <button
                      type="button"
                      className="tool-entry"
                      onClick={() => onSelect(tool)}
                    >
                      <ToolEntryBody tool={tool} />
                    </button>
                  ) : (
                    <a className="tool-entry" href={toolHref(tool.id)}>
                      <ToolEntryBody tool={tool} />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function ToolEntryBody({ tool }: { readonly tool: ToolDefinition }) {
  return (
    <>
      <span className="tool-entry-title">
        {tool.title}
        {tool.usesServer ? (
          <span
            className="tool-entry-tag"
            title="Processed temporarily on the Kagaz server"
          >
            Server
          </span>
        ) : null}
      </span>
      <span className="tool-entry-summary">{tool.summary}</span>
    </>
  );
}
