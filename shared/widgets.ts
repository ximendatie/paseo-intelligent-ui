import { z } from "zod";
import { metricsSchema } from "./metrics";
import { planningSchema } from "./planning";
import { visualSchema } from "./visual";
import { developerSchema } from "./developer";
import { readingSchema } from "./reading";
export const widgets = z.discriminatedUnion("kind", [
  ...metricsSchema.options,
  ...planningSchema.options,
  ...visualSchema.options,
  ...developerSchema.options,
  ...readingSchema.options,
]);
export type Widget = z.infer<typeof widgets>;
