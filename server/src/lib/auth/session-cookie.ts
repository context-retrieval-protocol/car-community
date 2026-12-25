import type { Request, Response } from "express";

/**
 * The portal's session cookie: a random token, HttpOnly, SameSite=Lax. Over HTTPS it is Secure and takes the
 * __Host- prefix, so no other host or path can set or read it.
 *
 * A registry served under a path (https://host/teams/a/) names its cookie after that path, so two registries on one
 * host never share a session: the __Host- prefix requires the cookie's path to be /, so the name has to differ.
 */
export class SessionCookie {
  readonly name: string;
  private readonly secure: boolean;

  constructor(publicUrl: string) {
    const url = new URL(publicUrl);
    this.secure = url.protocol === "https:";
    this.name = `${this.secure ? "__Host-" : ""}car_session${SessionCookie.suffix(url.pathname)}`;
  }

  read(req: Request): string | undefined {
    const header = req.get("cookie");
    if (!header) return undefined;
    for (const part of header.split(";")) {
      const at = part.indexOf("=");
      if (at > 0 && part.slice(0, at).trim() === this.name) {
        const value = part.slice(at + 1).trim();
        return value === "" ? undefined : value;
      }
    }
    return undefined;
  }

  set(res: Response, token: string, maxAgeMs: number): void {
    res.cookie(this.name, token, { httpOnly: true, secure: this.secure, sameSite: "lax", path: "/", maxAge: maxAgeMs });
  }

  clear(res: Response): void {
    res.clearCookie(this.name, { httpOnly: true, secure: this.secure, sameSite: "lax", path: "/" });
  }

  /** Nothing for /; otherwise the path's segments, each kept to the characters a cookie name allows. */
  private static suffix(pathname: string): string {
    const segments = pathname
      .split("/")
      .map((segment) => decodeURIComponent(segment).replace(/[^A-Za-z0-9_-]/g, "_"))
      .filter(Boolean);
    return segments.length ? `-${segments.join("-")}` : "";
  }
}
