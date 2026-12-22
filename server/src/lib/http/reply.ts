/**
 * What a controller returns when the default (200 with a JSON body) is not enough: another status, headers such as
 * ETag or Location, no body, or a non-JSON body such as the audit log's CSV export.
 */
export class Reply {
  private constructor(
    readonly status: number,
    readonly body: unknown,
    readonly headers: Readonly<Record<string, string>>,
    /** Set for bodies that are not JSON; the body is then sent as text. */
    readonly contentType?: string,
  ) {}

  static json(body: unknown, status = 200, headers: Record<string, string> = {}): Reply {
    return new Reply(status, body, headers);
  }

  static ok(body: unknown, headers: Record<string, string> = {}): Reply {
    return Reply.json(body, 200, headers);
  }

  static created(body: unknown, location?: string, headers: Record<string, string> = {}): Reply {
    return new Reply(201, body, location ? { ...headers, Location: location } : headers);
  }

  static noContent(headers: Record<string, string> = {}): Reply {
    return new Reply(204, undefined, headers);
  }

  static text(body: string, contentType: string, headers: Record<string, string> = {}): Reply {
    return new Reply(200, body, headers, contentType);
  }
}
