import * as TabsPrimitive from "@radix-ui/react-tabs";
import type { ReactNode } from "react";
import { cn, focusRing } from "./utils";

export interface TabItem {
  value: string;
  label: string;
  content: ReactNode;
  /** Keep the panel mounted while inactive (e.g. long-running forms). */
  forceMount?: boolean | undefined;
}

export interface TabsProps {
  items: TabItem[];
  defaultValue?: string;
  value?: string;
  onValueChange?: (value: string) => void;
  listClassName?: string | undefined;
}

export function Tabs({
  items,
  defaultValue,
  value,
  onValueChange,
  listClassName,
}: TabsProps): React.JSX.Element {
  const first = items[0]?.value;
  return (
    <TabsPrimitive.Root
      dir="rtl"
      defaultValue={defaultValue ?? first}
      value={value}
      onValueChange={onValueChange}
    >
      <TabsPrimitive.List
        className={cn("flex gap-1 border-b border-border", listClassName)}
      >
        {items.map((item) => (
          <TabsPrimitive.Trigger
            key={item.value}
            value={item.value}
            className={cn(
              "relative h-11 px-4 text-sm font-medium text-fg-secondary transition-colors duration-[var(--duration-fast)] ease-[var(--ease-standard)] hover:text-fg data-[state=active]:text-fg after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-accent-fill after:opacity-0 after:transition-opacity after:duration-[var(--duration-fast)] data-[state=active]:after:opacity-100",
              focusRing,
            )}
          >
            {item.label}
          </TabsPrimitive.Trigger>
        ))}
      </TabsPrimitive.List>
      {items.map((item) => (
        <TabsPrimitive.Content
          key={item.value}
          value={item.value}
          forceMount={item.forceMount ? true : undefined}
          className="pt-4 outline-none data-[state=inactive]:hidden"
        >
          {item.content}
        </TabsPrimitive.Content>
      ))}
    </TabsPrimitive.Root>
  );
}
