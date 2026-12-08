export class Rejected extends Error {
  constructor(status, code) { super(code); this.status = status; }
}
