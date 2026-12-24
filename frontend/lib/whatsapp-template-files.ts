import type { HeaderFormat } from "./api";

export const headerFiles: Record<
  HeaderFormat,
  { label: string; accept: string; hint: string }
> = {
  IMAGE: {
    label: "Image",
    accept: "image/png,image/jpeg",
    hint: "PNG or JPEG, up to 5 MB.",
  },
  VIDEO: { label: "Video", accept: "video/mp4", hint: "MP4, up to 16 MB." },
  DOCUMENT: {
    label: "Document",
    accept: "application/pdf",
    hint: "PDF, up to 5 MB.",
  },
};
