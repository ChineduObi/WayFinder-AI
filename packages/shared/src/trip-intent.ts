import { z } from "zod";

/**
 * TripIntent: the only thing the model is allowed to produce (SPEC §3).
 *
 * Every object is strict, so unknown keys are rejected. There is no field for
 * coordinates, place IDs, durations, distances or ETAs, and a model that adds
 * one (e.g. `lat`, `placeId`, `eta`) fails validation instead of having it
 * silently dropped.
 */

export const MAX_STOPS = 5;
export const MAX_TRIP_TEXT_CHARS = 1000;
export const MAX_SHORT_TEXT_CHARS = 200;
export const MAX_ATTRIBUTES_PER_STOP = 5;
export const MAX_CLARIFICATIONS = 5;
export const MAX_DWELL_MINUTES = 240;
export const MAX_DETOUR_MINUTES = 120;

export const STOP_CATEGORIES = [
  "fuel",
  "ev_charging",
  "coffee",
  "pharmacy",
  "grocery",
  "other",
] as const;

export const ATTRIBUTE_KEYS = ["accessible_parking", "open_on_arrival", "quiet", "other"] as const;

/**
 * Counts Unicode code points, so "🚗" is one character, not two UTF-16 units.
 * Code points rather than graphemes on purpose: this is a size limit, and a
 * grapheme count would let one "character" carry unbounded combining marks.
 */
const charCount = (s: string): number => Array.from(s).length;

export const ShortTextSchema = z
  .string()
  .trim()
  .min(1)
  .refine((s) => charCount(s) <= MAX_SHORT_TEXT_CHARS, {
    error: `Must be at most ${String(MAX_SHORT_TEXT_CHARS)} characters`,
  });

export const StrengthSchema = z.enum(["must", "prefer"]);

/** Stop refs are positional labels chosen by the model: "s1" to "s5". */
export const StopRefSchema = z.string().regex(/^s[1-5]$/, "Stop ref must be s1 to s5");

/** 24-hour wall-clock time, resolved later in the trip's time zone. */
export const LocalTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be 24-hour HH:mm");

export const StopAttributeSchema = z.strictObject({
  key: z.enum(ATTRIBUTE_KEYS),
  text: ShortTextSchema,
  strength: StrengthSchema,
});

export const StopSchema = z.strictObject({
  ref: StopRefSchema,
  query: ShortTextSchema,
  category: z.enum(STOP_CATEGORIES),
  attributes: z.array(StopAttributeSchema).max(MAX_ATTRIBUTES_PER_STOP),
  /** Only when the user stated it. Otherwise null and the server estimates. */
  dwellMinutes: z.number().int().min(1).max(MAX_DWELL_MINUTES).nullable(),
});

export const OrderingSchema = z.strictObject({
  before: StopRefSchema,
  after: StopRefSchema,
  strength: StrengthSchema,
});

export const ArriveBySchema = z.strictObject({
  localTime: LocalTimeSchema,
  date: z.iso.date().nullable(),
  strength: StrengthSchema,
});

export const MaxDetourSchema = z.strictObject({
  value: z.number().int().min(1).max(MAX_DETOUR_MINUTES),
  strength: StrengthSchema,
});

export const ClarificationSchema = z.strictObject({
  about: ShortTextSchema,
  question: ShortTextSchema,
});

export const TripIntentSchema = z
  .strictObject({
    destination: z.strictObject({ query: ShortTextSchema }),
    stops: z.array(StopSchema).max(MAX_STOPS),
    ordering: z.array(OrderingSchema),
    arriveBy: ArriveBySchema.nullable(),
    maxDetourMinutes: MaxDetourSchema.nullable(),
    avoidTolls: StrengthSchema.nullable(),
    clarifications: z.array(ClarificationSchema).max(MAX_CLARIFICATIONS),
  })
  .superRefine((intent, ctx) => {
    const refs = new Set<string>();
    intent.stops.forEach((stop, i) => {
      if (refs.has(stop.ref)) {
        ctx.addIssue({
          code: "custom",
          path: ["stops", i, "ref"],
          message: `Duplicate stop ref "${stop.ref}"`,
        });
      }
      refs.add(stop.ref);
    });

    // Cycles among "must" orderings are allowed here on purpose: they are a
    // constraint conflict for the solver to report (SPEC §5.5), not bad output.
    intent.ordering.forEach((rule, i) => {
      if (rule.before === rule.after) {
        ctx.addIssue({
          code: "custom",
          path: ["ordering", i],
          message: "A stop cannot be ordered relative to itself",
        });
      }
      for (const side of ["before", "after"] as const) {
        if (!refs.has(rule[side])) {
          ctx.addIssue({
            code: "custom",
            path: ["ordering", i, side],
            message: `Ordering refers to unknown stop "${rule[side]}"`,
          });
        }
      }
    });
  });

/** The user's free-text trip request, before it reaches the model. */
export const TripTextSchema = z
  .string()
  .trim()
  .min(1, "Trip request is empty")
  .refine((s) => charCount(s) <= MAX_TRIP_TEXT_CHARS, {
    error: `Trip request must be at most ${String(MAX_TRIP_TEXT_CHARS)} characters`,
  });

export type Strength = z.infer<typeof StrengthSchema>;
export type StopCategory = (typeof STOP_CATEGORIES)[number];
export type StopAttribute = z.infer<typeof StopAttributeSchema>;
export type Stop = z.infer<typeof StopSchema>;
export type Ordering = z.infer<typeof OrderingSchema>;
export type ArriveBy = z.infer<typeof ArriveBySchema>;
export type TripIntent = z.infer<typeof TripIntentSchema>;
