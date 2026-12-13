import { PdfToolDialog } from '../pdf-heavy-tools/PdfToolDialog';
import { ToolList } from './ToolList';
import type { ToolDefinition } from './types';

export function ToolsMenuDialog({
  onSelect,
  onClose,
}: {
  readonly onSelect: (tool: ToolDefinition) => void;
  readonly onClose: () => void;
}) {
  return (
    <PdfToolDialog
      id="all-tools"
      title="All tools"
      onClose={onClose}
      className="extract-dialog tools-menu-dialog"
    >
      <p id="all-tools-privacy" className="compression-copy">
        Tools marked Server send a copy of the PDF to the Kagaz server for
        processing; it is not stored. Everything else stays on this device.
      </p>
      <ToolList onSelect={onSelect} headingLevel="h3" />
    </PdfToolDialog>
  );
}
