import { Pressable, Text, View } from "react-native";
import { modes, modeHelp, labels, type Mode, type OpenState } from "../shared/preferences";
import type { Palette } from "./kit";

export function ModePicker({
  c,
  current,
  select,
  disabled,
  inherited,
}: {
  c: Palette;
  current: Mode | "inherit";
  select: (value: Mode | "inherit") => void;
  disabled?: boolean;
  inherited?: Mode;
}) {
  const choices: readonly (Mode | "inherit")[] = inherited ? ["inherit", ...modes] : modes;
  return (
    <View style={{ gap: 2 }}>
      {choices.map((key) => {
        const selected = key === current;
        const title = key === "inherit" ? "跟随默认" : labels[key];
        const detail = key === "inherit" ? "当前为" + labels[inherited!] : modeHelp[key];
        return (
          <Pressable
            key={key}
            accessibilityRole="radio"
            accessibilityLabel={title}
            disabled={disabled}
            accessibilityState={{ checked: selected, disabled }}
            onPress={() => select(key)}
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: 12,
              minHeight: 45,
              paddingHorizontal: 10,
              paddingVertical: 4,
              borderRadius: 12,
              backgroundColor: selected ? c.tint : pressed ? c.soft : "transparent",
            })}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <Text
                style={{
                  fontSize: 15,
                  fontWeight: selected ? "600" : "500",
                  color: selected ? c.accent : c.ink,
                }}
              >
                {title}
              </Text>
              <Text style={{ fontSize: 12, lineHeight: 17, color: c.muted }}>{detail}</Text>
            </View>
            <View
              style={{
                borderRadius: 10,
                borderWidth: 1.5,
                borderColor: selected ? c.accent : c.muted,
                width: 17,
                height: 17,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {selected && (
                <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: c.accent }} />
              )}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

export function statusText(current: Mode, state: OpenState | null | undefined) {
  if (state === undefined) return "正在检查会话工具…";
  if (!state) return "还没有本次打开记录，空闲时可刷新。";
  if (current !== state.mode) return "偏好已更改，刷新会话后生效。";
  if (current === "text") return "本次会话未添加交互工具。";
  if (!state.capable) return "此会话不支持附加工具，将用文字回答。";
  if (!state.tools.length) return "工具已被禁用或有同名冲突，将用文字回答。";
  const features = [
    ["iui_render", "组件"],
    ["iui_compose", "联动"],
    ["iui_failures", "测试选择"],
    ["iui_receipt", "回执"],
    ["iui_catalog", "目录"],
  ]
    .filter(([name]) => state.tools.includes(name!))
    .map(([, label]) => label);
  return "上次提供了" + features.join("、") + "。" + (state.guided ? "" : "当前提供方不接受附加提示。");
}
