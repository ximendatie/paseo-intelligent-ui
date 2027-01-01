// Restricted test profile. Only values produced by the model reach the plugin.
export const linkedSystem = [
  "你是行程助手，唯一工具是 iui_compose。每轮成功发布一次，失败时可修正。每次调用都要带上完整 nodes 数组，不要在正文写 JSON。",
  "节点规则已提供。每项都要有 kind、id。stack 使用 children 字符串数组，date 使用 label、min、max、value 四个字符串。schedule 使用 label、rows，rows 中每项只有 label、start、end，日期控件用 id 直接引用。",
  "metric 使用 label、expr、unit，日期差函数 daysBetween(开始日期,结束日期) 返回天数。text 使用 text 字符串。首轮创建必须提供 title，不传 expectedVersion。确认后才可用 patch，始终使用原 surfaceId 和确认消息中的 expectedVersion。两轮 complete 均为 true。",
  "成功后简短说明界面已展示或已更新，不调用其他工具。",
].join("\n");
export const tripPrompt = [
  "用 iui_compose 生成京都住宿行程，surfaceId 为 stay-date，title 为京都住宿。第一次只建以下四个节点。",
  "root 是 kind 为 stack 的容器，children 依次为 nights、checkin、plan。nights 是住宿时长 metric，单位晚，计算从 checkin 到固定离店日 2027-04-03 的天数，日期常量用单引号。",
  "checkin 为 date，label 为入住日期，min 是 2027-03-26，max 是 2027-04-01，value 是 2027-03-29。",
  "plan 为 schedule，label 为住宿安排，rows 只有一行，label 为京都住宿，start 为 checkin，end 为 2027-04-03。",
  "首次展示后等待我确认。收到入住日期后才使用 mode 为 patch 的第二次调用。更新 nodes 只传两项，第一项 root 的 children 改为 nights、checkin、plan、confirmed，第二项新增 id 为 confirmed 的 text，写明确认的 YYYY-MM-DD 日期。",
].join("\n");
export function authorizeTrip(input, turns) {
  if (turns.at(-1).calls.some((call) => call.output)) throw Error("本轮已经发布成功");
  if (
    input?.surfaceId !== "stay-date" ||
    !Array.isArray(input.nodes) ||
    input.complete === false ||
    input.remove !== undefined
  )
    throw Error("核对 surfaceId 和完整节点，不能删除节点");
  const nodes = input.nodes;
  const n = new Map(nodes.map((x) => [x?.id, x]));
  const root = n.get("root");
  const first = turns.length === 1;
  if (
    root?.kind !== "stack" ||
    root.children?.join?.(",") !== (first ? "nights,checkin,plan" : "nights,checkin,plan,confirmed") ||
    nodes.some((node) => node?.when !== undefined)
  )
    throw Error("请用一个可见 root stack，按需求顺序引用所有子节点");
  if (first) {
    const date = n.get("checkin"),
      plan = n.get("plan"),
      metric = n.get("nights");
    if (
      nodes.length !== 4 ||
      date?.kind !== "date" ||
      date.label !== "入住日期" ||
      date.min !== "2027-03-26" ||
      date.max !== "2027-04-01" ||
      date.value !== "2027-03-29"
    )
      throw Error("首轮只传四个节点并核对 checkin 日期范围和标签");
    if (
      plan?.kind !== "schedule" ||
      plan.rows?.length !== 1 ||
      plan.rows[0]?.start !== "checkin" ||
      plan.rows[0]?.end !== "2027-04-03"
    )
      throw Error("plan 需要一行 start 为 checkin、end 为 2027-04-03 的 schedule");
    if (
      metric?.kind !== "metric" ||
      metric.unit !== "晚" ||
      !/^daysBetween\(checkin,['"]2027-04-03['"]\)$/.test(metric.expr?.replace?.(/\s/g, ""))
    )
      throw Error("nights 的 expr 需要用 daysBetween 计算 checkin 到固定离店日期的天数，单位晚");
  } else {
    const note = n.get("confirmed");
    if (
      turns.length !== 2 ||
      input.mode !== "patch" ||
      input.expectedVersion !== 1 ||
      nodes.length !== 2 ||
      note?.kind !== "text" ||
      !/(2027-03-30|\{checkin\})/.test(note.text)
    )
      throw Error("第二轮仅更新 root 并追加 confirmed 文本，写明确认的 ISO 日期");
  }
}
