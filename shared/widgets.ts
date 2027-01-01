import { z } from "zod";
import { metricsSchema } from "./metrics";
import { planningSchema } from "./planning";
import { visualSchema } from "./visual";
import { developerSchema } from "./developer";
export const widgets = z.discriminatedUnion("kind", [
  ...metricsSchema.options,
  ...planningSchema.options,
  ...visualSchema.options,
  ...developerSchema.options,
]);
export type Widget = z.infer<typeof widgets>;
