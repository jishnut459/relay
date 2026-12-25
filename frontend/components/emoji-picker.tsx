"use client";

import Picker, {
  Categories,
  EmojiStyle,
  SuggestionMode,
  Theme,
} from "emoji-picker-react";

/** Every emoji, drawn with the device's own font so nothing loads from outside. */
export default function EmojiPicker({
  onPick,
  sheet = false,
}: {
  onPick: (emoji: string) => void;
  /** In a phone's sheet it fills the width, and leaves the keyboard closed. */
  sheet?: boolean;
}) {
  return (
    <Picker
      onEmojiClick={(picked) => onPick(picked.emoji)}
      emojiStyle={EmojiStyle.NATIVE}
      theme={Theme.LIGHT}
      suggestedEmojisMode={SuggestionMode.RECENT}
      previewConfig={{ showPreview: false }}
      searchPlaceholder="Search emoji"
      autoFocusSearch={!sheet}
      width={sheet ? "100%" : "min(340px, calc(100vw - 2rem))"}
      height={
        sheet
          ? "min(380px, calc(var(--viewport-height, 100dvh) * 0.6))"
          : "min(380px, 50vh)"
      }
      categories={[
        { category: Categories.SUGGESTED, name: "Recently used" },
        { category: Categories.SMILEYS_PEOPLE, name: "Smileys & people" },
        { category: Categories.ANIMALS_NATURE, name: "Animals & nature" },
        { category: Categories.FOOD_DRINK, name: "Food & drink" },
        { category: Categories.ACTIVITIES, name: "Activities" },
        { category: Categories.TRAVEL_PLACES, name: "Travel & places" },
        { category: Categories.OBJECTS, name: "Objects" },
        { category: Categories.SYMBOLS, name: "Symbols" },
        { category: Categories.FLAGS, name: "Flags" },
      ]}
    />
  );
}
