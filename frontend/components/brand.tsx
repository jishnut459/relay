import { MessageCircle } from "lucide-react";

export function Brand() {
  return (
    <div className="brand flex items-center gap-2.5">
      <span className="brand-mark">
        <MessageCircle size={21} strokeWidth={2.5} />
      </span>
      <span className="font-bold text-xl tracking-tight">
        Relay<span className="text-primary">.</span>
      </span>
    </div>
  );
}
