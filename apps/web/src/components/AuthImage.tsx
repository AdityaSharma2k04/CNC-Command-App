import { useRef, useState } from 'react';
import { ImageOff } from 'lucide-react';

interface AuthImageProps {
  src: string | null | undefined;
  alt: string;
  className?: string;
  onRefreshUrl?: () => void | Promise<unknown>;
}

/**
 * Renders authenticated signed media URLs with a single automatic refetch on onError
 * (Spec v2.2 Section 10 item 13).
 */
export function AuthImage({
  src,
  alt,
  className = '',
  onRefreshUrl,
}: AuthImageProps) {
  const retriedRef = useRef(false);
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center border border-[#333333] bg-[#292929] p-4 text-[#A1A1A1] ${className}`}
      >
        <ImageOff className="h-5 w-5" />
        <span className="mt-1 text-[10px] uppercase tracking-[0.16em]">
          No Image
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      className={className}
      onLoad={() => {
        setFailed(false);
      }}
      onError={() => {
        if (!retriedRef.current && onRefreshUrl) {
          retriedRef.current = true;
          void onRefreshUrl();
          return;
        }
        setFailed(true);
      }}
    />
  );
}
