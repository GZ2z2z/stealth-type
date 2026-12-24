export interface AnchorLines {
  promptLine: number;
  inputLine: number;
}

export interface LineChangeSpan {
  startLine: number;
  endLine: number;
  startCharacter?: number;
  endCharacter?: number;
  newLineCount: number; // number of lines replacing [startLine..endLine] inclusive (>= 1)
}

export interface AnchorDeltaResult {
  promptLine: number;
  inputLine: number;
  invalidated: boolean;
}

export function computeAnchorLines(
  activeLine: number,
  lineCount: number,
  isActiveLineBlank = false
): AnchorLines | null {
  if (activeLine < 0) {
    return null;
  }
  if (isActiveLineBlank) {
    if (activeLine + 1 >= lineCount) {
      return null;
    }
    return {
      promptLine: activeLine,
      inputLine: activeLine + 1
    };
  }
  if (activeLine + 2 >= lineCount) {
    return null;
  }
  return {
    promptLine: activeLine + 1,
    inputLine: activeLine + 2
  };
}

export function applyLineDelta(promptLine: number, changes: LineChangeSpan[]): AnchorDeltaResult {
  const inputLine = promptLine + 1;
  let totalDelta = 0;

  for (const change of changes) {
    const removedLines = change.endLine - change.startLine + 1;
    const delta = change.newLineCount - removedLines;
    const endsAtPromptCol0 = change.endLine === promptLine && change.endCharacter === 0;
    const insertsAtPromptCol0 =
      change.startLine === promptLine &&
      change.endLine === promptLine &&
      change.startCharacter === 0 &&
      delta > 0;

    if (endsAtPromptCol0 && change.startLine < promptLine) {
      totalDelta += delta;
      continue;
    }

    if (insertsAtPromptCol0) {
      totalDelta += delta;
      continue;
    }

    // A multi-line deletion spanning strictly into or across the anchor block invalidates it
    if (removedLines > 1 && change.startLine <= inputLine && change.endLine >= promptLine) {
      return {
        promptLine,
        inputLine,
        invalidated: true
      };
    }

    if (change.endLine < promptLine) {
      totalDelta += delta;
    }
  }

  const nextPrompt = Math.max(0, promptLine + totalDelta);
  return {
    promptLine: nextPrompt,
    inputLine: nextPrompt + 1,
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
