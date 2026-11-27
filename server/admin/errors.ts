/** A refusal the console shows to staff: status + machine code. */
export class AdminError extends Error {
  constructor(readonly status: 400 | 404 | 409, readonly code: string) {
    super(code);
  }
}
