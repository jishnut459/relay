const session = new AbortController();

/**
 * Give this to every request to the API. It stops them all once another tab has
 * signed in or out, because this page still shows the earlier account.
 */
export const sessionSignal = session.signal;

/** Stops this page's requests for good. Only a reload may follow. */
export const endSession = () => session.abort();
