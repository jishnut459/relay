import { Download, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

const control =
  "size-11 bg-white/15 text-white hover:bg-white/25 hover:text-white";

/** A picture in the chat. It opens larger, over the page. */
export function ChatImage({ src }: { src: string }) {
  return (
    <Dialog>
      <DialogTrigger
        aria-label="Open image"
        className="my-2 block w-full cursor-zoom-in rounded-md"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt="Attachment"
          className="max-h-64 w-full rounded-md object-cover"
        />
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        className="image-viewer w-max justify-items-center gap-3 border-0 bg-transparent p-0 shadow-none sm:max-w-[calc(100%-2rem)] sm:p-0"
      >
        <DialogTitle className="sr-only">Image</DialogTitle>
        <div className="flex gap-2 justify-self-end">
          {/* The server sends every attachment as a download. */}
          <Button asChild variant="ghost" size="icon" className={control}>
            <a href={src} download aria-label="Download image">
              <Download />
            </a>
          </Button>
          <DialogClose
            render={
              <Button
                variant="ghost"
                size="icon"
                className={control}
                aria-label="Close"
              />
            }
          >
            <XIcon />
          </DialogClose>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt="Attachment, full size"
          className="max-h-[calc(100dvh-7rem)] max-w-[calc(100vw-2rem)] rounded-md object-contain"
        />
      </DialogContent>
    </Dialog>
  );
}
