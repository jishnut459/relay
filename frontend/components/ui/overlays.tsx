"use client";

import type { ComponentProps } from "react";
import { Menu } from "@base-ui/react/menu";
import { Popover as Primitive } from "@base-ui/react/popover";

function MenuContent({
  side,
  align,
  sideOffset,
  ...props
}: ComponentProps<typeof Menu.Popup> &
  Pick<
    ComponentProps<typeof Menu.Positioner>,
    "side" | "align" | "sideOffset"
  >) {
  return (
    <Menu.Positioner
      side={side}
      align={align}
      sideOffset={sideOffset}
      className="z-60"
    >
      <Menu.Popup {...props} />
    </Menu.Positioner>
  );
}

function PopoverContent({
  side,
  align,
  sideOffset,
  anchor,
  ...props
}: ComponentProps<typeof Primitive.Popup> &
  Pick<
    ComponentProps<typeof Primitive.Positioner>,
    "side" | "align" | "sideOffset" | "anchor"
  >) {
  return (
    <Primitive.Positioner
      anchor={anchor}
      side={side}
      align={align}
      sideOffset={sideOffset}
      className="z-60"
    >
      <Primitive.Popup {...props} />
    </Primitive.Positioner>
  );
}

export const DropdownMenu = {
  Root: Menu.Root,
  Trigger: Menu.Trigger,
  Portal: Menu.Portal,
  Content: MenuContent,
  Item: Menu.Item,
  Label: Menu.GroupLabel,
  Separator: Menu.Separator,
  Group: Menu.Group,
};

export const Popover = {
  Root: Primitive.Root,
  Trigger: Primitive.Trigger,
  Portal: Primitive.Portal,
  Content: PopoverContent,
};
