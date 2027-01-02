import { validateSceneAnswer, type Scene } from "./scene";
import type { Answer, Widget } from "./surfaces";
import { compareLines, diffLineLabel } from "./developer";
import { validatePlanningAnswer } from "./planning";
import { validateMetricsAnswer } from "./metrics";

// Validate even a direct RPC against the saved revision, never the caller's copy.
export function validateAnswer(widget: Widget | Scene, values: Answer["values"]) {
  const keys = Object.keys(values);
  const only = (...allowed: string[]) => keys.length > 0 && keys.every((k) => allowed.includes(k));
  switch (widget.kind) {
    case "card":
    case "list":
    case "table":
    case "comparison":
    case "flow":
    case "snippet":
    case "file":
      throw Error("只读组件不能提交答案");
    case "scene":
      validateSceneAnswer(widget, values);
      return;
    case "app":
      break;
    case "tree":
      if (only("文件") && widget.files.some((f) => f.path === values.文件)) return;
      break;
    case "logs":
      if (
        only("日志行") &&
        typeof values.日志行 === "number" &&
        Number.isInteger(values.日志行) &&
        values.日志行 >= 1 &&
        values.日志行 <= widget.entries.length
      )
        return;
      break;
    case "diff": {
      const chosen = values.关注行;
      const valid = new Set(compareLines(widget.before, widget.after).map(diffLineLabel));
      if (
        only("关注行") &&
        Array.isArray(chosen) &&
        chosen.length &&
        chosen.length === new Set(chosen).size &&
        chosen.every((k) => valid.has(k))
      )
        return;
      break;
    }
    case "article":
      if (
        only("显示全图", ...(widget.body ? ["全文"] : [])) &&
        Object.values(values).every((v) => typeof v === "boolean")
      )
        return;
      break;
    case "carousel":
      if (only("当前照片") && widget.slides.some((s) => s.title === values.当前照片)) return;
      break;
    case "compare":
      if (
        only("对比方式", "分割位置") &&
        (values.对比方式 === undefined || values.对比方式 === "滑动" || values.对比方式 === "并排") &&
        (values.分割位置 === undefined ||
          (typeof values.分割位置 === "number" &&
            Number.isInteger(values.分割位置) &&
            values.分割位置 >= 4 &&
            values.分割位置 <= 96))
      )
        return;
      break;
    case "map":
    case "route": {
      const key = widget.kind === "map" ? "当前地点" : "当前站点";
      if (
        only(key, "放大倍率") &&
        (values[key] === undefined || widget.places.some((p) => p.name === values[key])) &&
        (values.放大倍率 === undefined ||
          (typeof values.放大倍率 === "number" && [1, 2, 4, 8].includes(values.放大倍率)))
      )
        return;
      break;
    }
    case "line":
    case "bar":
    case "pie":
    case "gauge":
    case "calculator":
    case "slider":
    case "simulation":
      return validateMetricsAnswer(widget, values);
    case "form":
    case "decision":
    case "calendar":
    case "gantt":
    case "board":
    case "timeline":
      return validatePlanningAnswer(widget, values);
    default: {
      const unsupported: never = widget;
      throw Error("不支持的组件：" + String(unsupported));
    }
  }
  throw Error("所选内容与当前组件不匹配，请重新选择");
}
