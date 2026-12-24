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
    const startsAtCol0 = change.startCharacter === undefined || change.startCharacter === 0;
    const endsAtCol0 = change.endCharacter === undefined || change.endCharacter === 0;
    const deletesWholeLinesAbovePrompt =
      change.startLine < promptLine &&
      change.endLine === promptLine &&
      change.endCharacter === 0 &&
      startsAtCol0;
    const insertsAtPromptCol0 =
      change.startLine === promptLine &&
      change.endLine === promptLine &&
      change.startCharacter === 0 &&
      endsAtCol0 &&
      delta > 0;

    if (deletesWholeLinesAbovePrompt) {
      totalDelta += delta;
      continue;
    }

    if (insertsAtPromptCol0) {
      totalDelta += delta;
      continue;
    }

    const overlapsAnchor = change.startLine <= inputLine && change.endLine >= promptLine;
    if (overlapsAnchor) {
      // Any multi-line deletion/merge or line-splitting insertion across the 2-line anchor block invalidates it
      if (removedLines > 1 || delta !== 0) {
        return {
          promptLine,
          inputLine,
          invalidated: true
        };
      }
      continue;
    }

    if (change.endLine < promptLine) {
      totalDelta += delta;
    }
  }

  const nextPrompt = promptLine + totalDelta;
  if (nextPrompt < 0) {
    return {
      promptLine,
      inputLine,
      invalidated: true
    };
  }
  return {
    promptLine: nextPrompt,
    inputLine: nextPrompt + 1,
    invalidated: false
  };
}

export function affectsAnchorLineContent(promptLine: number, changes: LineChangeSpan[]): boolean {
  const inputLine = promptLine + 1;
  for (const change of changes) {
    if (change.startLine <= inputLine && change.endLine >= promptLine) {
      return true;
    }
  }
  return false;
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
