import type { Request, Response } from "express";

/**
 * The portal's session cookie: a random token, HttpOnly, SameSite=Lax. Over HTTPS it is Secure and takes the
 * __Host- prefix, so no other host or path can set or read it.
 */
export class SessionCookie {
  readonly name: string;
  private readonly secure: boolean;

  constructor(publicUrl: string) {
    this.secure = new URL(publicUrl).protocol === "https:";
    this.name = this.secure ? "__Host-car_session" : "car_session";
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
}
