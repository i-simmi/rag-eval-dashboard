/** An error with a known HTTP status. The error middleware turns it into a JSON reply. */
export class HttpError extends Error {
  constructor(
    readonly status: 400 | 404 | 413,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
