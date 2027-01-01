import { Reply } from "lucide-react";
import type { SentTemplate } from "@/lib/api";
import { PlaceCard, buttonIcons } from "@/components/whatsapp-template-preview";
import { formatted } from "@/components/whatsapp-text";

/** A sent template in the chat, drawn as the customer sees it. */
export function SentTemplateText({ template }: { template: SentTemplate }) {
  const { place, header, body, footer } = template;
  return (
    <>
      {place && (
        <PlaceCard
          place={{
            "location.name": place.name,
            "location.address": place.address,
          }}
        />
      )}
      {header && <p className="mb-1 font-semibold">{header}</p>}
      {formatted(body)}
      {footer && <p className="mt-2 text-xs text-muted-foreground">{footer}</p>}
    </>
  );
}

/** What the customer can tap. Only shown here, so they do nothing. */
export function SentTemplateButtons({
  buttons,
}: Pick<SentTemplate, "buttons">) {
  if (!buttons.length) return null;
  return (
    <ul aria-label="Template buttons" className="sent-template-buttons">
      {buttons.map((button, index) => {
        // Templates from WhatsApp Manager can carry kinds Relay does not know.
        const Icon = buttonIcons[button.type] ?? Reply;
        return (
          <li key={index}>
            <Icon size={14} aria-hidden="true" className="shrink-0" />
            {button.text || "Button"}
          </li>
        );
      })}
    </ul>
  );
}
