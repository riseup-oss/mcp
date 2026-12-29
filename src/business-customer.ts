import { loadConfigFromEnv, riseupGet, RiseupApiError } from './client.js';

const TIMEOUT_MS = 5_000;

// Whether the token's customer is a business customer in RiseUp. A business customer
// gets another tools list (see registerAllTools). Asked once, when the server starts, so a change shows the next time
// the AI app starts the server. Undefined when it can't be known (an API that doesn't answer in time or fails, no token
// to ask with): the customer is then listed both prediction tools, since the API refuses the one that is not theirs. False
// when the API refuses the question itself (a token it rejects, an API that doesn't have this check and so has no business
// tool either): the customer gets the tools list of everyone else, and the tools themselves say what is wrong.
const REFUSED_STATUSES = [401, 403, 404];

export async function isBusinessCustomer(): Promise<boolean | undefined> {
  try {
    // The timeout aborts the request itself, so nothing of it is left running after the server went on without it
    const answer = await riseupGet<{ isBusinessCustomer?: unknown } | null>(
      loadConfigFromEnv(), '/api/external/connection', AbortSignal.timeout(TIMEOUT_MS),
    );
    return answer?.isBusinessCustomer === true;
  } catch (error) {
    return error instanceof RiseupApiError && REFUSED_STATUSES.includes(error.status) ? false : undefined;
  }
}
