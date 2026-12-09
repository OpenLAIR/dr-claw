/** `/btw` asks a side question without joining the conversation, so it runs even while a turn is in progress. */
export function isSideQuestionCommand(input: string): boolean {
  const trimmed = input.trim();
  return trimmed === '/btw' || trimmed.startsWith('/btw ');
}

/** A newly bound or queued conversation can still be waiting for route navigation. */
export function shouldClearProviderSession(pathname: string, activeSessionId: string | null): boolean {
  return pathname === '/' && !activeSessionId;
}
