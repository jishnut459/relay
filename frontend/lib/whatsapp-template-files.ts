import type { FileFormat, HeaderFormat } from "./api";

const megabyte = 1 << 20;

/** Whether a header is a file, rather than text or a map. */
export const isFile = (format?: HeaderFormat): format is FileFormat =>
  !!format && format !== "LOCATION";

/** Why a chosen file cannot be a header, or "" when it can. */
export function headerFileProblem(
  format: FileFormat,
  file: { type: string; size: number },
): string {
  const { accept, hint, limit } = headerFiles[format];
  return accept.split(",").includes(file.type) && file.size <= limit * megabyte
    ? ""
    : `Choose another file: ${hint}`;
}

export const headerFiles: Record<
  FileFormat,
  { label: string; accept: string; hint: string; limit: number }
> = {
  IMAGE: {
    label: "Image",
    accept: "image/png,image/jpeg",
    hint: "PNG or JPEG, up to 5 MB.",
    limit: 5,
  },
  VIDEO: {
    label: "Video",
    accept: "video/mp4",
    hint: "MP4, up to 16 MB.",
    limit: 16,
  },
  DOCUMENT: {
    label: "Document",
    accept: "application/pdf",
    hint: "PDF, up to 5 MB.",
    limit: 5,
  },
};
