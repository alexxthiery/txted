// Calls to the local server's JSON API.

export class ApiError extends Error {
  /** @param {number} status HTTP status, or 0 when the server could not be reached */
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Call the JSON API. Resolves with the response body, rejects with ApiError. */
export async function api(method, route, query = {}, body) {
  let response;
  try {
    response = await fetch(`${route}?${new URLSearchParams(query)}`, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'cannot reach the txted server');
  }
  let data;
  try {
    data = await response.json();
  } catch {
    // Something other than the txted server answered on this address.
    throw new ApiError(response.status, `unexpected reply from the server (HTTP ${response.status}, not JSON)`);
  }
  if (!response.ok) throw new ApiError(response.status, data.error);
  return data;
}
