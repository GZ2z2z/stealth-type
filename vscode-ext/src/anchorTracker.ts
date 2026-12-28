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
  text?: string;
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
  const initialPrompt = promptLine;
  const initialInput = promptLine + 1;
  let currentPrompt = promptLine;

  for (const change of changes) {
    const currentInput = currentPrompt + 1;
    const removedLines = change.endLine - change.startLine + 1;
    const delta = change.newLineCount - removedLines;
    const startsAtCol0 = change.startCharacter === undefined || change.startCharacter === 0;
    const endsAtCol0 = change.endCharacter === undefined || change.endCharacter === 0;
    const deletesWholeLinesAbovePrompt =
      change.startLine < currentPrompt &&
      change.endLine === currentPrompt &&
      change.endCharacter === 0 &&
      startsAtCol0;
    const insertsAtPromptCol0 =
      change.startLine === currentPrompt &&
      change.endLine === currentPrompt &&
      change.startCharacter === 0 &&
      endsAtCol0 &&
      delta > 0;

    if (deletesWholeLinesAbovePrompt || insertsAtPromptCol0) {
      currentPrompt += delta;
      if (currentPrompt < 0) {
        return {
          promptLine: initialPrompt,
          inputLine: initialInput,
          invalidated: true
        };
      }
      continue;
    }

    const overlapsAnchor = change.startLine <= currentInput && change.endLine >= currentPrompt;
    if (overlapsAnchor) {
      // Any multi-line deletion/merge or line-splitting insertion across the 2-line anchor block invalidates it
      if (removedLines > 1 || delta !== 0) {
        return {
          promptLine: initialPrompt,
          inputLine: initialInput,
          invalidated: true
        };
      }
      continue;
    }

    if (change.endLine < currentPrompt) {
      currentPrompt += delta;
      if (currentPrompt < 0) {
        return {
          promptLine: initialPrompt,
          inputLine: initialInput,
          invalidated: true
        };
      }
    }
  }

  if (currentPrompt < 0) {
    return {
      promptLine: initialPrompt,
      inputLine: initialInput,
      invalidated: true
    };
  }
  return {
    promptLine: currentPrompt,
    inputLine: currentPrompt + 1,
    invalidated: false
  };
}

export function affectsAnchorLineContent(promptLine: number, changes: LineChangeSpan[]): boolean {
  let currentPrompt = promptLine;
  for (const change of changes) {
    const currentInput = currentPrompt + 1;
    const removedLines = change.endLine - change.startLine + 1;
    const delta = change.newLineCount - removedLines;
    const startsAtCol0 = change.startCharacter === undefined || change.startCharacter === 0;
    const endsAtCol0 = change.endCharacter === undefined || change.endCharacter === 0;
    const deletesWholeLinesAbovePrompt =
      change.startLine < currentPrompt &&
      change.endLine === currentPrompt &&
      change.endCharacter === 0 &&
      startsAtCol0;
    const insertsAtPromptCol0 =
      change.startLine === currentPrompt &&
      change.endLine === currentPrompt &&
      change.startCharacter === 0 &&
      endsAtCol0 &&
      delta > 0;

    const prependsOntoPrompt =
      change.text !== undefined &&
      change.text.length > 0 &&
      !/(?:\r\n|\r|\n)$/.test(change.text);

    if (deletesWholeLinesAbovePrompt || insertsAtPromptCol0) {
      currentPrompt += delta;
      if (prependsOntoPrompt) {
        return true;
      }
      continue;
    }
    if (change.startLine <= currentInput && change.endLine >= currentPrompt) {
      return true;
    }
    if (change.endLine < currentPrompt) {
      currentPrompt += delta;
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
