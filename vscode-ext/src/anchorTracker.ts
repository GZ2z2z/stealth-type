export interface AnchorLines {
  promptLine: number;
  inputLine: number;
}

export interface LineChangeSpan {
  startLine: number;
  endLine: number;
  newLineCount: number; // number of lines replacing [startLine..endLine] inclusive (>= 1)
}

export interface AnchorDeltaResult {
  promptLine: number;
  inputLine: number;
  invalidated: boolean;
}

export function computeAnchorLines(activeLine: number, lineCount: number): AnchorLines | null {
  if (activeLine < 0 || activeLine + 2 >= lineCount) {
    return null;
  }
  return {
    promptLine: activeLine + 1,
    inputLine: activeLine + 2
  };
}

export function applyLineDelta(promptLine: number, changes: LineChangeSpan[]): AnchorDeltaResult {
  let currentPrompt = promptLine;
  for (const change of changes) {
    const currentInput = currentPrompt + 1;
    const removedLines = change.endLine - change.startLine + 1;
    const delta = change.newLineCount - removedLines;

    // A multi-line deletion spanning into or across the anchor block invalidates it
    if (
      removedLines > 1 &&
      change.startLine <= currentInput &&
      change.endLine >= currentPrompt
    ) {
      return {
        promptLine: currentPrompt,
        inputLine: currentPrompt + 1,
        invalidated: true
      };
    }

    if (change.endLine < currentPrompt) {
      currentPrompt = Math.max(0, currentPrompt + delta);
    } else if (change.startLine === change.endLine && change.startLine < currentPrompt && delta !== 0) {
      currentPrompt = Math.max(0, currentPrompt + delta);
    }
  }
  return {
    promptLine: currentPrompt,
    inputLine: currentPrompt + 1,
    invalidated: false
  };
}

export function isCursorOnInputLine(
  editorMatches: boolean,
  isActive: boolean,
  cursorLine: number,
  inputLine: number,
  selectionCount: number,
  isSelectionEmpty: boolean
): boolean {
  return (
    isActive &&
    editorMatches &&
    selectionCount === 1 &&
    isSelectionEmpty &&
    cursorLine === inputLine
  );
}
