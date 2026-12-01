/** An expected failure with a status code. The error middleware sends it as JSON. */
export class HttpError extends Error {
  constructor(
    readonly status: 400 | 404 | 409 | 429 | 500,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
