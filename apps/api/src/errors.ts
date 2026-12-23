/** An error whose message is safe to show to the user. */
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Also used for other users' items, so their existence is not revealed. */
export const notFound = () => new HttpError(404, "not_found", "Not found.");
