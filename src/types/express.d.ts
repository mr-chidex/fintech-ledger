import { AuthUser } from "./auth";

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      requestId?: string;
      validatedQuery?: unknown;
    }
  }
}

export {};
