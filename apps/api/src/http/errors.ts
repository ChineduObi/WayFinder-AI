import type { ApiErrorBody } from "@wayfinder/shared";
import type { ErrorRequestHandler, RequestHandler, Response } from "express";
import type { z } from "zod";
import { MapsError } from "../maps/provider.js";
import type { Log } from "./log.js";

/** An error the client may see. Messages never repeat what the user sent. */
export class ApiError extends Error {
  override name = "ApiError";
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryable = false,
  ) {
    super(message);
  }
}

/** Validates input, naming the fields that are wrong but not their values. */
export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  const fields = [...new Set(parsed.error.issues.map((i) => i.path.join(".") || "body"))];
  throw new ApiError(400, "invalid_request", `Check these fields: ${fields.join(", ")}.`);
}

const requestIdOf = (res: Response): string => (res.locals as { requestId: string }).requestId;

export const notFound: RequestHandler = () => {
  throw new ApiError(404, "not_found", "There is nothing at this address.");
};

function toApiError(error: unknown): ApiError | null {
  if (error instanceof ApiError) return error;
  if (error instanceof MapsError) {
    return new ApiError(
      error.retryable ? 503 : 502,
      "maps_unavailable",
      "The maps service didn't respond properly. Your entry hasn't been lost.",
      error.retryable,
    );
  }
  // Raised by express.json(), which marks its errors with a type.
  const type = error instanceof Error && "type" in error ? error.type : undefined;
  if (type === "entity.too.large") {
    return new ApiError(413, "request_too_large", "The request is too large.");
  }
  if (typeof type === "string") {
    return new ApiError(400, "invalid_json", "The request body isn't valid JSON.");
  }
  return null;
}

export const errorHandler =
  (log: Log): ErrorRequestHandler =>
  (error: unknown, _req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    const requestId = requestIdOf(res);
    if (error instanceof MapsError) {
      log("maps_error", { requestId, reason: error.reason, httpStatus: error.httpStatus });
    }
    let shown = toApiError(error);
    if (!shown) {
      // The message is left out: database errors can quote the values sent.
      const stack = error instanceof Error ? (error.stack ?? "") : "";
      log("unexpected_error", {
        requestId,
        name: error instanceof Error ? error.name : typeof error,
        at: stack.split("\n").filter((line) => /^\s+at /.test(line)).slice(0, 5).join("\n"),
      });
      shown = new ApiError(500, "internal_error", "Something went wrong on our side.", true);
    }
    const body: ApiErrorBody = {
      code: shown.code,
      message: shown.message,
      retryable: shown.retryable,
      requestId,
    };
    res.status(shown.status).json(body);
  };
