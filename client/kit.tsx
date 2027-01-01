import { Pressable, Text, View } from "react-native";
import type { PluginTheme } from "@getpaseo/plugin";
export type Values = Record<string, string | number | boolean | string[]>;
export type Palette = {
  bg: string;
  ink: string;
  muted: string;
  line: string;
  soft: string;
  accent: string;
  tint: string;
  good: string;
  bad: string;
  amber: string;
  series: string[];
  dark: boolean;
};
export type WidgetProps<T> = {
  data: T;
  c: Palette;
  width: number;
  narrow: boolean;
  value: Values;
  change: (patch: Values) => void;
};
export function palette(dark: boolean): Palette {
  return dark
    ? {
        dark,
        bg: "#191e1c",
        ink: "#f3f5ef",
        muted: "#abb6af",
        line: "#363e3a",
        soft: "#262c29",
        accent: "#76dcbb",
        tint: "#1e3c34",
        good: "#73d3ae",
        bad: "#ff948a",
        amber: "#f1ba70",
        series: ["#64d5af", "#ffae6f", "#a4acee", "#e895bb", "#77bfde", "#d4c56e"],
      }
    : {
        dark,
        bg: "#ffffff",
        ink: "#18231f",
        muted: "#626b65",
        line: "#e3e7e2",
        soft: "#f5f5f1",
        accent: "#006d58",
        tint: "#e2f3ec",
        good: "#087959",
        bad: "#ba4139",
        amber: "#955309",
        series: ["#087d65", "#d87735", "#6373bb", "#aa5e80", "#4681a4", "#ad9133"],
      };
}
export function fromTheme(theme: PluginTheme) {
  const bg = theme.colors.surface0.toLowerCase();
  const parts = bg.startsWith("#")
    ? bg.length === 4
      ? bg
          .slice(1)
          .split("")
          .map((s) => parseInt(s + s, 16))
      : (bg.slice(1).match(/../g) ?? []).map((n) => parseInt(n, 16))
    : (bg.match(/[0-9.]+/g) ?? []).map(Number);
  const dark = parts.length >= 3 && 0.2126 * parts[0]! + 0.7152 * parts[1]! + 0.0722 * parts[2]! < 136;
  return { ...palette(dark), bg: theme.colors.surface0, ink: theme.colors.foreground };
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  c: Palette;
  active?: boolean;
  disabled?: boolean;
  primary?: boolean;
};
export function Btn({ label, onPress, c, active, disabled, primary }: ButtonProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, selected: !!active }}
      aria-pressed={active}
      disabled={disabled}
      onPress={onPress}
      hitSlop={3}
      style={({ pressed }) => ({
        minHeight: 39,
        maxWidth: "100%",
        paddingHorizontal: active === undefined ? 14 : 11,
        paddingVertical: 8,
        borderRadius: 13,
        backgroundColor: primary ? c.accent : active ? c.tint : c.soft,
        justifyContent: "center",
        alignItems: "center",
        opacity: disabled ? 0.46 : pressed ? 0.74 : 1,
      })}
    >
      <Text
        style={{
          fontSize: 14,
          fontWeight: primary || active ? "600" : "500",
          lineHeight: 21,
          textAlign: "center",
          color: primary ? c.bg : active ? c.accent : c.ink,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
export function Segments({
  items,
  current,
  onChange,
  c,
}: {
  items: readonly string[];
  current: string;
  onChange: (name: string) => void;
  c: Palette;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        alignSelf: "flex-start",
        maxWidth: "100%",
        padding: 3,
        gap: 2,
        backgroundColor: c.soft,
        borderRadius: 13,
      }}
    >
      {items.map((label) => (
        <Pressable
          key={label}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ selected: label === current }}
          aria-pressed={label === current}
          onPress={() => onChange(label)}
          style={({ pressed }) => ({
            paddingHorizontal: 11,
            paddingVertical: 6,
            minHeight: 34,
            justifyContent: "center",
            maxWidth: "100%",
            borderRadius: 10,
            borderWidth: 1,
            borderColor: label === current ? c.line : "transparent",
            backgroundColor: label === current ? c.bg : "transparent",
            opacity: pressed ? 0.66 : 1,
          })}
        >
          <Text
            style={{
              fontWeight: label === current ? "600" : "500",
              fontSize: 13,
              lineHeight: 19,
              color: label === current ? c.accent : c.muted,
            }}
          >
            {label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
