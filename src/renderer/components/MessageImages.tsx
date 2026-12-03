import { useRef, useState } from 'react';
import { isPreviewImageUrl, type MessageImage } from '../../shared/chat';

function ImageThumbnail({ image }: { image: MessageImage }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [failed, setFailed] = useState(false);
  const { name, url } = image;
  if (failed)
    return <span className="message-image-unavailable">{name} (preview unavailable)</span>;
  return (
    <>
      <button
        type="button"
        className="message-image-thumbnail"
        aria-label={`Preview ${name}`}
        aria-haspopup="dialog"
        title={name}
        onClick={() => dialog.current?.showModal()}
      >
        <img src={url} alt={name} onError={() => setFailed(true)} />
      </button>
      <dialog
        className="composer-image-dialog"
        ref={dialog}
        aria-label={`Image preview: ${name}`}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <img src={url} alt={name} />
        <button
          type="button"
          aria-label="Close image preview"
          onClick={() => dialog.current?.close()}
        >
          <svg
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          >
            <path d="m5 5 10 10M15 5 5 15" />
          </svg>
        </button>
      </dialog>
    </>
  );
}

export function MessageImages({ images }: { images: readonly MessageImage[] }) {
  const safeImages = images.filter(({ url }) => isPreviewImageUrl(url));
  if (!safeImages.length) return null;
  return (
    <div className="message-images" role="group" aria-label="Attached images">
      {safeImages.map((image, index) => (
        <ImageThumbnail key={`${index}:${image.name}`} image={image} />
      ))}
    </div>
  );
}
