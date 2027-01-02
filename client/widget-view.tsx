import { MetricsView } from "./metrics";
import { PlanningView } from "./planning";
import { VisualView } from "./visual";
import { DeveloperView } from "./developer";
import { ReadingView } from "./reading";
import type { WidgetProps } from "./kit";
import type { Widget } from "../shared/widgets";
export function WidgetView({ data, ...props }: WidgetProps<Widget>) {
  switch (data.kind) {
    case "card":
    case "list":
    case "table":
    case "comparison":
    case "flow":
    case "snippet":
    case "file":
      return <ReadingView data={data} {...props} />;
    case "line":
    case "bar":
    case "pie":
    case "gauge":
    case "slider":
    case "calculator":
    case "simulation":
      return <MetricsView data={data} {...props} />;
    case "gantt":
    case "calendar":
    case "timeline":
    case "board":
    case "form":
    case "decision":
      return <PlanningView data={data} {...props} />;
    case "map":
    case "route":
    case "carousel":
    case "compare":
    case "article":
      return <VisualView data={data} {...props} />;
    case "diff":
    case "tree":
    case "logs":
    case "app":
      return <DeveloperView data={data} {...props} />;
  }
}
