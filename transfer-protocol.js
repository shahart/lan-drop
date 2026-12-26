/**
 * Wait for a receiver decision delivered through the server's signaling queue.
 * File bytes never pass through this protocol or the server.
 */
export function createTransferDecisionWaiter(id, timeoutMs = 60_000) {
  let settled = false;
  let resolvePromise;
  let rejectPromise;
  const promise = new Promise((resolve, reject) => {
    resolvePromise = resolve;
    rejectPromise = reject;
  });
  const timer = setTimeout(() => finish(new Error("Receiver did not respond within 60 seconds.")), timeoutMs);

  function finish(error, accepted) {
    if (settled) return false;
    settled = true;
    clearTimeout(timer);
    if (error) rejectPromise(error);
    else resolvePromise(accepted);
    return true;
  }

  return {
    promise,
    receive(message) {
      if (message?.type !== "file-decision" || message.id !== id) return false;
      return finish(null, Boolean(message.accepted));
    },
    reject(error) {
      return finish(error instanceof Error ? error : new Error(String(error)));
    }
  };
}
