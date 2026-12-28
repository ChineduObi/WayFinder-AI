import { z } from "zod";
import { ShortTextSchema } from "./trip-intent.js";

/** Request and response shapes for the HTTP API (SPEC §6). */

/** Whether a fact came from the maps provider or from made-up demo data. */
export const SourceSchema = z.enum(["provider", "simulated"]);

export const ApiErrorSchema = z.strictObject({
  code: z.string(),
  message: z.string(),
  retryable: z.boolean(),
  requestId: z.string(),
});

/** Opaque, issued by the server and valid only for the session it was issued to. */
export const PlaceRefSchema = z.string().regex(/^[A-Za-z0-9_-]{22}$/, "Not a place ref");

const TypedPlaceSchema = z.strictObject({ kind: z.literal("text"), text: ShortTextSchema });
const ChosenPlaceSchema = z.strictObject({ kind: z.literal("ref"), ref: PlaceRefSchema });
/** From the browser's location permission. Never accepted from the model. */
const DeviceLocationSchema = z.strictObject({
  kind: z.literal("device"),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});

export const ManualPlanRequestSchema = z.strictObject({
  origin: z.discriminatedUnion("kind", [TypedPlaceSchema, ChosenPlaceSchema, DeviceLocationSchema]),
  destination: z.discriminatedUnion("kind", [TypedPlaceSchema, ChosenPlaceSchema]),
});

export const PlaceSchema = z.strictObject({
  /** null for the device's own location. */
  ref: PlaceRefSchema.nullable(),
  /** null when the client sent a ref or a device location: it already has a label. */
  label: z.string().nullable(),
  address: z.string().nullable(),
});

export const TripEndSchema = z.enum(["origin", "destination"]);

export const ManualPlanResponseSchema = z.discriminatedUnion("status", [
  z.strictObject({
    status: z.literal("clarification"),
    source: SourceSchema,
    /** Resubmit with one ref from each list. */
    questions: z.array(z.strictObject({ about: TripEndSchema, choices: z.array(PlaceSchema) })),
    /** Ends that were found, so they need not be searched for again. */
    resolved: z.array(z.strictObject({ about: TripEndSchema, place: PlaceSchema })),
  }),
  z.strictObject({
    status: z.literal("route"),
    source: SourceSchema,
    origin: PlaceSchema,
    destination: PlaceSchema,
    durationMinutes: z.number().int().nonnegative(),
    /** null when the provider did not say. */
    distanceMeters: z.number().int().nonnegative().nullable(),
    departAt: z.iso.datetime(),
    arriveAt: z.iso.datetime(),
    /** False when the provider fell back to times without traffic. */
    trafficAware: z.boolean(),
    encodedPolyline: z.string().nullable(),
  }),
]);

export type Source = z.infer<typeof SourceSchema>;
export type ApiErrorBody = z.infer<typeof ApiErrorSchema>;
export type ManualPlanRequest = z.infer<typeof ManualPlanRequestSchema>;
export type ManualPlanResponse = z.infer<typeof ManualPlanResponseSchema>;
export type PlaceView = z.infer<typeof PlaceSchema>;
export type TripEnd = z.infer<typeof TripEndSchema>;
